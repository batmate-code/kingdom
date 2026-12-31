import {
  getScores,
  type GameEvent,
  type GameState,
  type PlayerId,
  type ResourceReason,
} from '@vampire/core';
import { PROSPERITY, REGION_ORDER, type CharacterId, type LocationId } from '@vampire/data';
import { FactionCollector, emptyFactionStats, type FactionStats } from './factionStats';
import { BattleCollector, emptyBattleStats, type BattleStats } from './battleStats';

type Res = 'gold' | 'blood' | 'ore' | 'compromat';
const RES: readonly Res[] = ['gold', 'blood', 'ore', 'compromat'];

/** Статистика одной партии, собранная по событиям. */
export interface GameStats {
  players: number;
  winners: PlayerId[];
  vp: number[];
  locations: Record<
    string,
    {
      placements: [number, number];
      winnerPlacements: number;
      displaced: number;
      skipped: number;
      copied: number;
    }
  >;
  characters: Record<
    string,
    {
      offered: number;
      drafted: number;
      draftedByWinner: number;
      assigned: number;
      triggered: number;
      discardedUpkeep: number;
      discardedDraft: number;
      replaced: number;
      heldAtEnd: number;
      heldAtEndByWinner: number;
      heldAtEndVp: number;
      /** Игроков, у кого карта сработала хоть раз за партию; из них победителей; по фракциям. */
      played: number;
      playedByWinner: number;
      playedByFaction: Record<string, number>;
      /** Сумма номеров раундов, в которых персонажа взяли на драфте (средний раунд пика). */
      draftedRoundSum: number;
      /** Сумма очерёдности среди персонажей драфта раунда (1 — взят первым). */
      draftedOrderSum: number;
      /** Сколько раз взят на драфте в раунде N (индекс — раунд − 1). */
      draftedByRound: number[];
    }
  >;
  /** Ресурсы: получено и потрачено по причинам, остаток в конце (сумма по игрокам). */
  resources: Record<
    Res,
    {
      gained: Record<string, number>;
      spent: Record<string, number>;
      leftAtEnd: number;
      leftAtEndWinners: number;
    }
  >;
  /** Запас ресурсов в конце каждого раунда (сумма по игрокам). */
  stockByRound: Record<Res, number[]>;
  /** То же у победителей (сумма по победителям партии). */
  stockByRoundWinners: Record<Res, number[]>;
  /** Рабочих в госпитале по раундам: максимум за раунд (сумма по игрокам). */
  hospitalByRound: number[];
  /** Сброшенные на содержании пары (нехватка крови или выбор). */
  upkeepDiscards: number;
  /**
   * Процветание по регионам (п. 126): итог, прирост по причинам, в каком раунде достигнут уровень
   * (сумма номеров раундов и сколько партий дошли).
   */
  prosperity: Record<
    string,
    {
      final: number;
      gained: Record<string, number>;
      levelRound: Record<string, number>;
      levelReached: Record<string, number>;
    }
  >;
  /** Прямые ПО (п. 126) по причинам: battle, underground. */
  bonusVp: Record<string, number>;
  /** Жетоны боя: сколько раз сыгран, сколько боёв выиграл сыгравший. */
  combatTokens: Record<string, { played: number; won: number }>;
  /**
   * Победы в боях за раунд: `player[k]` — сколько раз игрок выиграл ровно k боёв за раунд
   * (по всем игрокам и раундам), `best[k]` — сколько раундов лучший игрок выиграл ровно k.
   */
  roundWins: { player: number[]; best: number[] };
  /** Участки: сколько построено, каких зданий, у победителей. */
  plots: Record<
    string,
    { built: number; byWinner: number; round: number; buildings: Record<string, number> }
  >;
  /** Бои, влияние, жетоны и награды по игрокам, Правитель и указы. */
  battle: BattleStats;
  /** Фракции и стройка из деталей (п. 137). */
  factions: FactionStats;
}

/** Сборщик: события партии по ходу, финальное состояние в конце. */
export class StatsCollector {
  private readonly placements: { player: PlayerId; location: LocationId; slot: number }[] = [];
  private readonly displaced: LocationId[] = [];
  private readonly skips: LocationId[] = [];
  private readonly copies: LocationId[] = [];
  private readonly drafted: {
    player: PlayerId;
    character: CharacterId;
    round: number;
    order: number;
  }[] = [];
  /** Сколько персонажей уже взято на драфте текущего раунда. */
  private draftOrder = 0;
  private readonly offered: CharacterId[] = [];
  private readonly assigned: CharacterId[] = [];
  private readonly triggered: { player: PlayerId; character: CharacterId }[] = [];
  private readonly discards: { character: CharacterId; reason: string }[] = [];
  private readonly flows: { player: PlayerId; res: Res; amount: number; reason: ResourceReason }[] =
    [];
  private readonly stock: Record<Res, number[]> = { gold: [], blood: [], ore: [], compromat: [] };
  private readonly hospital: number[] = [];
  /** Запас каждого игрока в конце раунда: [раунд][игрок][ресурс]. */
  private readonly stockPerPlayer: Record<Res, number>[][] = [];
  private readonly prosperity: GameStats['prosperity'] = {};
  private readonly bonusVp: Record<string, number> = {};
  /** Жетоны боя, вскрытые в текущем бою: кто что сыграл (до объявления победителя). */
  private openPlays: { player: PlayerId; token: string }[] = [];
  private readonly battleWinners: { round: number; winner: PlayerId | null }[] = [];
  private readonly roundsEnded: number[] = [];
  private readonly tokenPlays: {
    player: PlayerId;
    token: string;
    won: boolean;
  }[] = [];
  private readonly builds: { player: PlayerId; key: string; building: string; round: number }[] =
    [];
  private readonly battle = new BattleCollector();
  private readonly factions = new FactionCollector();

  onEvents(events: readonly GameEvent[], state: GameState): void {
    const inHospital = state.workers.filter((w) => w.position.kind === 'hospital').length;
    const r = state.round - 1;
    this.hospital[r] = Math.max(this.hospital[r] ?? 0, inHospital);
    this.battle.onEvents(events, state);
    this.factions.onEvents(events, state);
    for (const e of events) {
      switch (e.type) {
        case 'workerPlaced':
          this.placements.push({ player: e.player, location: e.location, slot: e.slot });
          break;
        case 'workerDisplaced':
          this.displaced.push(e.location);
          break;
        case 'locationActionResolved':
          if (e.copy) this.copies.push(e.location);
          else if (e.choice.kind === 'skip') this.skips.push(e.location);
          break;
        case 'draftOffered':
          this.offered.push(...e.characters);
          this.draftOrder = 0;
          break;
        case 'draftPicked':
          if (e.pick.kind === 'character')
            this.drafted.push({
              player: e.player,
              character: e.pick.character,
              round: state.round,
              order: ++this.draftOrder,
            });
          break;
        case 'workerUpgraded':
          this.assigned.push(e.character);
          break;
        case 'characterTriggered':
          this.triggered.push({ player: e.player, character: e.character });
          break;
        case 'pairDiscarded':
          this.discards.push({ character: e.character, reason: e.reason });
          break;
        case 'resourcesChanged':
          for (const r of RES) {
            const amount = e.delta[r];
            if (amount) this.flows.push({ player: e.player, res: r, amount, reason: e.reason });
          }
          break;
        case 'prosperityRaised': {
          const x = this.prosperityOf(e.region);
          x.gained[e.reason] = (x.gained[e.reason] ?? 0) + e.to - e.from;
          for (const [i, at] of PROSPERITY.levels.entries()) {
            const lvl = String(i + 1);
            if (e.from < at && e.to >= at) {
              x.levelRound[lvl] = (x.levelRound[lvl] ?? 0) + state.round;
              x.levelReached[lvl] = (x.levelReached[lvl] ?? 0) + 1;
            }
          }
          break;
        }
        case 'vpGained':
          this.bonusVp[e.reason] = (this.bonusVp[e.reason] ?? 0) + e.vp;
          break;
        case 'buildingBuilt':
          this.builds.push({
            player: e.player,
            key: e.plot,
            building: e.building,
            round: state.round,
          });
          break;
        case 'combatTokensRevealed':
          this.openPlays = e.plays.map((p) => ({ player: p.player, token: p.token }));
          break;
        case 'combatResolved':
          this.battleWinners.push({ round: state.round, winner: e.winner });
          for (const p of this.openPlays)
            this.tokenPlays.push({ ...p, won: p.player === e.winner });
          this.openPlays = [];
          break;
        case 'roundEnded':
          this.roundsEnded.push(e.round);
          for (const r of RES) {
            this.stock[r][e.round - 1] = state.players.reduce((s, p) => s + p.resources[r], 0);
          }
          this.stockPerPlayer[e.round - 1] = state.players.map((p) => ({ ...p.resources }));
          break;
        default:
          break;
      }
    }
  }

  private prosperityOf(region: string): GameStats['prosperity'][string] {
    return (this.prosperity[region] ??= {
      final: 0,
      gained: {},
      levelRound: {},
      levelReached: {},
    });
  }

  finish(state: GameState): GameStats {
    const scores = getScores(state);
    const winners = state.ruler?.won ? [] : scores.filter((s) => s.rank === 1).map((s) => s.player);
    const isWinner = (p: PlayerId) => winners.includes(p);

    const locations: GameStats['locations'] = {};
    const loc = (id: string) =>
      (locations[id] ??= {
        placements: [0, 0],
        winnerPlacements: 0,
        displaced: 0,
        skipped: 0,
        copied: 0,
      });
    for (const p of this.placements) {
      const l = loc(p.location);
      l.placements[p.slot === 1 ? 0 : 1] += 1;
      if (isWinner(p.player)) l.winnerPlacements += 1;
    }
    for (const id of this.displaced) loc(id).displaced += 1;
    for (const id of this.skips) loc(id).skipped += 1;
    for (const id of this.copies) loc(id).copied += 1;

    const characters: GameStats['characters'] = {};
    const ch = (id: string) =>
      (characters[id] ??= {
        offered: 0,
        drafted: 0,
        draftedByWinner: 0,
        assigned: 0,
        triggered: 0,
        discardedUpkeep: 0,
        discardedDraft: 0,
        replaced: 0,
        heldAtEnd: 0,
        heldAtEndByWinner: 0,
        heldAtEndVp: 0,
        played: 0,
        playedByWinner: 0,
        playedByFaction: {},
        draftedRoundSum: 0,
        draftedOrderSum: 0,
        draftedByRound: [],
      });
    for (const id of this.offered) ch(id).offered += 1;
    for (const d of this.drafted) {
      const c = ch(d.character);
      c.drafted += 1;
      if (isWinner(d.player)) c.draftedByWinner += 1;
      c.draftedRoundSum += d.round;
      c.draftedOrderSum += d.order;
      c.draftedByRound[d.round - 1] = (c.draftedByRound[d.round - 1] ?? 0) + 1;
    }
    for (const id of this.assigned) ch(id).assigned += 1;
    const seen = new Set<string>();
    for (const { player, character } of this.triggered) {
      const c = ch(character);
      c.triggered += 1;
      if (seen.has(`${player} ${character}`)) continue;
      seen.add(`${player} ${character}`);
      c.played += 1;
      if (isWinner(player)) c.playedByWinner += 1;
      const faction = state.players[player]?.faction?.id;
      if (faction) c.playedByFaction[faction] = (c.playedByFaction[faction] ?? 0) + 1;
    }
    for (const d of this.discards) {
      const c = ch(d.character);
      if (d.reason === 'upkeep') c.discardedUpkeep += 1;
      else if (d.reason === 'draft') c.discardedDraft += 1;
      else c.replaced += 1;
    }
    for (const w of state.workers) {
      if (!w.character) continue;
      const c = ch(w.character);
      c.heldAtEnd += 1;
      if (isWinner(w.owner)) c.heldAtEndByWinner += 1;
      c.heldAtEndVp += scores.find((s) => s.player === w.owner)?.vp ?? 0;
    }

    const resources = Object.fromEntries(
      RES.map((r) => [r, { gained: {}, spent: {}, leftAtEnd: 0, leftAtEndWinners: 0 }]),
    ) as GameStats['resources'];
    for (const f of this.flows) {
      const bucket = f.amount > 0 ? resources[f.res].gained : resources[f.res].spent;
      bucket[f.reason] = (bucket[f.reason] ?? 0) + Math.abs(f.amount);
    }
    state.players.forEach((p, i) => {
      for (const r of RES) {
        resources[r].leftAtEnd += p.resources[r];
        if (isWinner(i)) resources[r].leftAtEndWinners += p.resources[r];
      }
    });

    for (const region of REGION_ORDER) this.prosperityOf(region).final = state.prosperity[region];

    const plots: GameStats['plots'] = {};
    for (const b of this.builds) {
      const pl = (plots[b.key] ??= { built: 0, byWinner: 0, round: 0, buildings: {} });
      pl.built += 1;
      pl.round += b.round;
      if (isWinner(b.player)) pl.byWinner += 1;
      pl.buildings[b.building] = (pl.buildings[b.building] ?? 0) + 1;
    }

    const combatTokens: GameStats['combatTokens'] = {};
    for (const t of this.tokenPlays) {
      const c = (combatTokens[t.token] ??= { played: 0, won: 0 });
      c.played += 1;
      if (t.won) c.won += 1;
    }

    const roundWins: GameStats['roundWins'] = { player: [], best: [] };
    for (const round of this.roundsEnded) {
      const wins = state.players.map(
        (_, p) => this.battleWinners.filter((b) => b.round === round && b.winner === p).length,
      );
      for (const k of wins) roundWins.player[k] = (roundWins.player[k] ?? 0) + 1;
      const best = Math.max(...wins);
      roundWins.best[best] = (roundWins.best[best] ?? 0) + 1;
    }

    return {
      players: state.players.length,
      winners,
      vp: scores.map((s) => s.vp),
      locations,
      characters,
      resources,
      stockByRound: this.stock,
      hospitalByRound: this.hospital,
      stockByRoundWinners: Object.fromEntries(
        RES.map((r) => [
          r,
          this.stockPerPlayer.map((round) => winners.reduce((s, w) => s + (round[w]?.[r] ?? 0), 0)),
        ]),
      ) as Record<Res, number[]>,
      upkeepDiscards: this.discards.filter((d) => d.reason === 'upkeep').length,
      prosperity: this.prosperity,
      bonusVp: this.bonusVp,
      combatTokens,
      roundWins,
      plots,
      battle: this.battle.finish(state, winners),
      factions: this.factions.finish(state),
    };
  }
}

/** Сводная статистика по многим партиям (суммы; доли считаются в отчёте). */
export interface AggregateStats {
  games: number;
  playerSlots: number;
  winnerSlots: number;
  locations: GameStats['locations'];
  characters: GameStats['characters'];
  resources: GameStats['resources'];
  stockByRound: Record<Res, number[]>;
  stockByRoundWinners: Record<Res, number[]>;
  hospitalByRound: number[];
  upkeepDiscards: number;
  prosperity: GameStats['prosperity'];
  bonusVp: GameStats['bonusVp'];
  combatTokens: GameStats['combatTokens'];
  roundWins: GameStats['roundWins'];
  plots: GameStats['plots'];
  battle: BattleStats;
  /** Фракции и стройка из деталей (п. 137). */
  factions: FactionStats;
}

export function emptyAggregate(): AggregateStats {
  return {
    games: 0,
    playerSlots: 0,
    winnerSlots: 0,
    locations: {},
    characters: {},
    resources: Object.fromEntries(
      RES.map((r) => [r, { gained: {}, spent: {}, leftAtEnd: 0, leftAtEndWinners: 0 }]),
    ) as GameStats['resources'],
    stockByRound: { gold: [], blood: [], ore: [], compromat: [] },
    stockByRoundWinners: { gold: [], blood: [], ore: [], compromat: [] },
    hospitalByRound: [],
    upkeepDiscards: 0,
    prosperity: {},
    bonusVp: {},
    combatTokens: {},
    roundWins: { player: [], best: [] },
    plots: {},
    battle: emptyBattleStats(),
    factions: emptyFactionStats(),
  };
}

function addNumbers<T extends object>(into: T, from: T): void {
  for (const [k, v] of Object.entries(from)) {
    const cur = (into as Record<string, unknown>)[k];
    if (typeof v === 'number') (into as Record<string, number>)[k] = ((cur as number) ?? 0) + v;
    else if (Array.isArray(v)) {
      const arr = (Array.isArray(cur) ? cur : []) as number[];
      v.forEach((x: number, i: number) => (arr[i] = (arr[i] ?? 0) + (x ?? 0)));
      (into as Record<string, unknown>)[k] = arr;
    } else if (v && typeof v === 'object') {
      const obj = (cur && typeof cur === 'object' ? cur : {}) as object;
      addNumbers(obj, v as object);
      (into as Record<string, unknown>)[k] = obj;
    }
  }
}

export function mergeStats(agg: AggregateStats, g: GameStats): void {
  agg.games += 1;
  agg.playerSlots += g.players;
  agg.winnerSlots += g.winners.length;
  agg.upkeepDiscards += g.upkeepDiscards;
  addNumbers(agg.locations, g.locations);
  addNumbers(agg.characters, g.characters);
  addNumbers(agg.resources, g.resources);
  addNumbers(agg.stockByRound, g.stockByRound);
  addNumbers(agg.stockByRoundWinners, g.stockByRoundWinners);
  g.hospitalByRound.forEach((x, i) => {
    agg.hospitalByRound[i] = (agg.hospitalByRound[i] ?? 0) + (x ?? 0);
  });
  addNumbers(agg.prosperity, g.prosperity);
  addNumbers(agg.bonusVp, g.bonusVp);
  addNumbers(agg.plots, g.plots);
  addNumbers(agg.combatTokens, g.combatTokens);
  addNumbers(agg.roundWins, g.roundWins);
  addNumbers(agg.battle, g.battle);
  addNumbers(agg.factions, g.factions);
}
