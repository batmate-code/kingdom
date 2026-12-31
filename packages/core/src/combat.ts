import {
  BANNER_TOKENS,
  BASE_WORKER_STRENGTH,
  BUILDING_EFFECTS,
  BATTLE_REWARD,
  PARTS_BATTLE_REWARD,
  type PartsBattleReward,
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  COMBAT_TOKENS_REFRESH_EVERY,
  DECREE_EFFECT,
  ERRAND_PRESTIGE,
  LOCATION_ORDER,
  LOCATIONS,
  COMMISSARIAT_STRENGTH_PER_WORKER,
  PLOTS,
  PROFESSIONS,
  REGION_ORDER,
  RULER,
  type CombatTokenId,
  type LocationId,
  type RegionId,
  type SlotIndex,
} from '@vampire/data';
import { countsInCombat, regionOfWorker } from './board';
import type { Ctx } from './context';
import { turnOrder } from './draft';
import { canAfford, changeResources, pay } from './economy';
import { hasErrand, hasFaction, hasUpgrade, upgradeOwner } from './factions';
import { addPrestige } from './prestige';
import { addBonusVp, prosperityLevel } from './prosperity';
import {
  addRulerVp,
  combatPlaces,
  presencePenalty,
  presenceWin,
  revealRulerStrength,
  rulerFightsIn,
  topFighter,
  withBefore,
} from './ruler';
import {
  buildingMultiplier,
  discardedTokens,
  freeHand,
  returnLoserTokens,
  variants,
} from './arsenal';
import type {
  CombatPlay,
  CombatState,
  CombatStrength,
  GameState,
  PlayerId,
  Task,
  Worker,
} from './types';

function workerStrength(state: GameState, w: Worker): number {
  // «Разоружение» (п. 120): Стражи и Шпионы в бою без силы.
  if (state.ruler?.decree === 'disarm' && (w.profession === 'guard' || w.profession === 'spy')) {
    return DECREE_EFFECT.disarmedStrength;
  }
  return w.profession ? PROFESSIONS[w.profession].combatStrength : BASE_WORKER_STRENGTH;
}

/** Действие жетонов боя после вскрытия (автор 11.12, п. 116). */
export interface TokenEffect {
  /** Сила жетона: Натиск — если нет чужого Щита, Выпад — если нет чужого Выпада, Щит — если сломал. */
  bonus: number;
  /** Сыграл Отступление: выходит из боя (пойман Щитом или нет). */
  out: boolean;
  /** Отступление не поймано: рабочие переходят в регион, где боя ещё не было. */
  retreats: boolean;
}

const catchable = (t: CombatTokenId): boolean =>
  t === 'retreat' || t === 'reinforce' || t === 'banner';

/**
 * Кто ловит Манёвр игрока: первый по порядку `plays` соперник со Щитом (plays идут по очереди
 * хода — так их кладёт движок). От ловца можно откупиться (Торговцы, п. 137).
 */
function catcherOf(plays: readonly CombatPlay[], player: PlayerId): PlayerId | undefined {
  if (plays.some((p) => p.player === player && p.bribed)) return undefined;
  return plays.find((p) => p.player !== player && p.token === 'shield')?.player;
}

/**
 * Натиск гаснет от Щита соперника, Выпад — от Выпада соперника. Щит ловит Манёвр соперников и
 * получает силу, только если погасил Натиск или поймал Манёвр (п. 116).
 */
export function tokenEffects(plays: readonly CombatPlay[]): Map<PlayerId, TokenEffect> {
  const byOpponent = (player: PlayerId, pred: (t: CombatTokenId) => boolean) =>
    plays.some((p) => p.player !== player && pred(p.token));
  const out = new Map<PlayerId, TokenEffect>();
  for (const { player, token, banner = 0 } of plays) {
    const cancelled =
      (token === 'thrust' && byOpponent(player, (t) => t === 'shield')) ||
      (token === 'plus2' && byOpponent(player, (t) => t === 'plus2'));
    const broke =
      token === 'shield' &&
      (byOpponent(player, (t) => t === 'thrust') ||
        plays.some((p) => catchable(p.token) && catcherOf(plays, p.player) === player));
    const caught = catchable(token) && catcherOf(plays, player) !== undefined;
    out.set(player, {
      bonus:
        cancelled || (token === 'shield' && !broke) ? 0 : COMBAT_TOKENS[token].strength + banner,
      out: token === 'retreat',
      retreats: token === 'retreat' && !caught,
    });
  }
  return out;
}

/** Сила жетона Комиссариата (автор 23.11): по COMMISSARIAT_STRENGTH_PER_WORKER за каждого рабочего в госпитале. */
export function hospitalStrength(state: GameState): number {
  return (
    state.workers.filter((w) => w.position.kind === 'hospital').length *
    COMMISSARIAT_STRENGTH_PER_WORKER
  );
}

/**
 * Склепы (автор 24.11): каждый свой Склеп региона даёт +1 за каждого своего рабочего в соседних
 * с ним локациях (было +1 за Склеп, если рядом есть хоть один). Второй слот — OQ-25.
 */
export function cryptStrength(state: GameState, player: PlayerId, region: RegionId): number {
  const secondSlot = state.config.rules.cryptCountsSecondSlot;
  const workersAt = new Map<string, number>();
  for (const w of state.workers) {
    if (w.owner === player && w.position.kind === 'slot' && (w.position.slot === 1 || secondSlot)) {
      workersAt.set(w.position.location, (workersAt.get(w.position.location) ?? 0) + 1);
    }
  }
  let count = 0;
  for (const b of state.buildings) {
    if (b.type !== 'crypt' || b.owner !== player || b.region !== region || b.plot === null) {
      continue;
    }
    const plot = PLOTS.find((p) => p.id === b.plot);
    for (const loc of plot?.adjacent ?? [])
      count += (workersAt.get(loc) ?? 0) * buildingMultiplier(b);
  }
  return count * BUILDING_EFFECTS.cryptStrength;
}

/**
 * Участники боя — игроки, у которых в регионе есть рабочий в первом слоте или у звезды региона
 * (OQ-3). Владелец жетона Комиссариата без своих рабочих — OQ-24.
 */
export function combatParticipants(state: GameState, region: RegionId): PlayerId[] {
  const out: PlayerId[] = [];
  for (let player = 0; player < state.players.length; player++) {
    // Автор 23.11: участвует любой свой рабочий региона (и во втором слоте); сила — по первым слотам.
    const hasWorker = state.workers.some((w) => w.owner === player && regionOfWorker(w) === region);
    const viaCommissariat =
      state.config.rules.commissariatWithoutWorkers &&
      state.commissariat?.owner === player &&
      state.commissariat.region === region;
    if (hasWorker || viaCommissariat) out.push(player);
  }
  return out;
}

/**
 * Сила игроков в бою региона = рабочие (Шпион 2) + жетоны силы + Склепы +
 * жетон Комиссариата + вскрытый жетон боя. Отступившие (`excluded`) в бою не участвуют.
 */
export function combatStrengths(
  state: GameState,
  region: RegionId,
  excluded: readonly PlayerId[] = [],
  opts: { commissariat?: boolean } = {},
): CombatStrength[] {
  const combat = state.combat?.region === region && state.combat.revealed ? state.combat : null;
  const effects = tokenEffects(combat?.plays ?? []);
  const out: CombatStrength[] = [];
  for (const player of combatParticipants(state, region)) {
    if (excluded.includes(player)) continue;
    const counted = state.workers.filter((w) => w.owner === player && countsInCombat(w, region));
    let strength = counted.reduce((s, w) => s + workerStrength(state, w), 0);
    strength += state.powerTokens
      .filter((t) => t.owner === player && t.region === region)
      .reduce((s, t) => s + t.count, 0);
    strength += cryptStrength(state, player, region);
    if (
      opts.commissariat !== false &&
      state.commissariat?.owner === player &&
      state.commissariat.region === region
    ) {
      strength += hospitalStrength(state);
    }
    const effect = effects.get(player);
    strength += effect?.bonus ?? 0;
    out.push({ player, strength, workers: counted.length });
  }
  return out;
}

/** Побеждает максимальная сила; при равенстве — слабейший до жетонов; иначе победителя нет. */
export function combatWinner(
  strengths: readonly CombatStrength[],
  before: CombatState['before'] = [],
): PlayerId | null {
  return topFighter(withBefore(strengths, before))?.player ?? null;
}

/** Регионы, где боя в этом раунде ещё не было (после `region`). */
export function laterRegions(region: RegionId): RegionId[] {
  return REGION_ORDER.slice(REGION_ORDER.indexOf(region) + 1);
}

/**
 * Перед боями: Шпионы на поле по очереди с первого игрока решают, перейти ли в другой регион.
 * Шпионы одного игрока решают подряд, за всех сразу (OQ-26, автор).
 */
export function startSpyMoves(c: Ctx): void {
  const d = c.draft;
  const tasks = turnOrder(d).flatMap((player) =>
    d.workers
      .filter((w) => w.owner === player && w.profession === 'spy' && w.position.kind === 'slot')
      .map((w) => ({ t: 'askSpyMove' as const, player, workerId: w.id })),
  );
  d.tasks.unshift(...tasks);
}

/**
 * Куда может перейти Шпион (автор 23.11, 24.11): игрок выбирает регион, локацию и слот, как при
 * выставлении, — любой свободный слот своего или другого региона (второй — если не закрыт замком);
 * свободных слотов нет — в этот регион перейти нельзя.
 */
export function spyDestinations(
  state: GameState,
  workerId: string,
): { region: RegionId; location: LocationId; slot: SlotIndex }[] {
  const w = state.workers.find((x) => x.id === workerId);
  const here = w ? regionOfWorker(w) : null;
  if (!w || here === null || w.position.kind !== 'slot') return [];
  const out: { region: RegionId; location: LocationId; slot: SlotIndex }[] = [];
  for (const location of LOCATION_ORDER) {
    const region = LOCATIONS[location].region;
    for (const slot of [1, 2] as const) {
      if (slot === 2 && state.locations[location].slot2Locked) continue;
      const taken = state.workers.some(
        (x) =>
          x.position.kind === 'slot' &&
          x.position.location === location &&
          x.position.slot === slot,
      );
      if (!taken) out.push({ region, location, slot });
    }
  }
  return out;
}

function moveToStar(
  c: Ctx,
  w: Worker,
  to: RegionId,
  method: 'spy' | 'retreat' | 'reinforce',
): void {
  w.position = { kind: 'starSpot', region: to };
  c.events.push({ type: 'workerMoved', player: w.owner, workerId: w.id, to, method });
}

/** Шпион бесплатно встаёт в свободный первый слот локации другого региона и освобождает свой. */
export function applySpyMove(
  c: Ctx,
  workerId: string,
  to: RegionId | null,
  location: LocationId | undefined,
  slot: SlotIndex | undefined,
): void {
  if (to === null) return;
  const w = c.draft.workers.find((x) => x.id === workerId);
  const ok = spyDestinations(c.draft, workerId).some(
    (d) => d.region === to && d.location === location && d.slot === slot,
  );
  if (!w || !ok || location === undefined || slot === undefined) {
    throw new Error(`Шпион ${workerId} не может перейти в ${location ?? to}`);
  }
  w.position = { kind: 'slot', location, slot };
  c.events.push({ type: 'workerMoved', player: w.owner, workerId: w.id, to, method: 'spy' });
}

/**
 * Бой региона, шаг 1: каждый участник с жетонами в руке кладёт один в закрытую
 * (по очереди с первого игрока; соперники видят только факт хода). Без соперников — OQ-23.
 */
export function startCombat(c: Ctx, region: RegionId): void {
  const d = c.draft;
  d.combat = { region, plays: [], revealed: false, before: [] };
  const participants = combatParticipants(d, region);
  const play = participants.length >= 2 || d.config.rules.combatTokensWithoutOpponents;
  const asks = play
    ? turnOrder(d)
        .filter((p) => participants.includes(p) && combatTokenOptions(d, p).length > 0)
        .map((player) => ({ t: 'askCombatToken' as const, player, region }))
    : [];
  // «Свои люди» (п. 150): до жетонов Власть открыто решает, уступить ли Правителю.
  const ally = rulerFightsIn(d, region) ? upgradeOwner(d, 'ownPeople') : null;
  // Наёмник решает при размещении (автор 24.11), перед боем вопроса больше нет.
  d.tasks.unshift(
    ...(ally !== null && participants.includes(ally)
      ? [{ t: 'askOwnPeople' as const, player: ally, region }]
      : []),
    ...asks,
    { t: 'revealCombat', region },
    { t: 'combatManeuvers', region },
    { t: 'combatOutcome', region },
    { t: 'combatAftermath', region },
  );
}

/** Сколько жетонов силы у игрока на картах Наёмников. */
// Автор 24.11: жетоны выкладываются только в бой региона, где стоит сам Наёмник.
export function garrisonOf(state: GameState, player: PlayerId, region: RegionId): number {
  return state.workers
    .filter((w) => w.owner === player && regionOfWorker(w) === region)
    .reduce((s, w) => s + (w.garrison ?? 0), 0);
}

/** Наёмник: все жетоны с карт игрока — жетонами силы в регион боя (до конца раунда). */
export function deployGarrison(c: Ctx, player: PlayerId, region: RegionId): void {
  const count = garrisonOf(c.draft, player, region);
  if (count === 0) return;
  for (const w of c.draft.workers) {
    if (w.owner === player && regionOfWorker(w) === region) delete w.garrison;
  }
  const existing = c.draft.powerTokens.find((t) => t.owner === player && t.region === region);
  if (existing) existing.count += count;
  else c.draft.powerTokens.push({ owner: player, region, count });
  c.events.push({ type: 'garrisonDeployed', player, region, count });
}

/** Жетоны, которые игрок может положить в идущем бою. Отступление — не в Городе (п. 113). */
export function combatTokenOptions(state: GameState, player: PlayerId): CombatTokenId[] {
  if (!state.players[player]) return [];
  const hand = freeHand(state, player);
  const region = state.combat?.region;
  const last = region !== undefined && laterRegions(region).length === 0;
  const tokens = COMBAT_TOKEN_ORDER.filter((t) => hand[t] > 0 && !(last && t === 'retreat'));
  // «Знамя» Власти (п. 137): Манёвр тянет жетоны из мешка Правителя.
  const banner =
    hasFaction(state, player, 'power') && hand.retreat > 0 && !!state.ruler?.bag?.length;
  return banner ? [...tokens, 'banner'] : tokens;
}

export function applyCombatToken(c: Ctx, player: PlayerId, token: CombatTokenId): void {
  const combat = c.draft.combat;
  if (!combat) throw new Error('Бой не идёт');
  combat.plays.push({ player, token });
  c.events.push({ type: 'combatTokenPlayed', player, region: combat.region });
}

/**
 * Шаг 2 (п. 114): жетоны вскрываются одновременно и уходят в сброс (Пустышка — сразу в руку).
 * Сами Манёвры разыгрывает combatManeuvers.
 */
export function revealCombat(c: Ctx, region: RegionId): void {
  const d = c.draft;
  const combat = d.combat;
  if (!combat) throw new Error('Бой не идёт');
  // Сила до вскрытия — для ничьей (п. 115): до манёвров и жетонов.
  combat.before = combatStrengths(d, region).map(({ player, strength }) => ({ player, strength }));
  combat.revealed = true;
  if (combat.plays.length === 0) return;
  for (const { player, token } of combat.plays) {
    const p = d.players[player];
    if (!p) throw new Error(`Нет игрока ${player}`);
    if (token === 'decoy') continue;
    // Манёвр — один жетон на два варианта: в сброс уходят оба (п. 116).
    for (const t of variants(token)) {
      p.combatTokens.hand[t] -= 1;
      p.combatTokens.discard[t] += 1;
    }
  }
  c.events.push({
    type: 'combatTokensRevealed',
    region,
    plays: combat.plays.map((p) => ({ ...p })),
  });
  if (!d.config.rules.factions) return;
  d.tasks.unshift(
    ...turnOrder(d).flatMap((player): Task[] => [
      { t: 'askSwapToken', player, region },
      { t: 'askBribe', player, region },
    ]),
  );
}

/** Жетоны сброса, которыми Торговцы могут заменить вскрытую Пустышку («Подмена», п. 137). */
export function swapOptions(state: GameState, player: PlayerId): CombatTokenId[] {
  const p = state.players[player];
  const combat = state.combat;
  if (!p || !combat || !hasUpgrade(state, player, 'swap')) return [];
  if (!combat.plays.some((x) => x.player === player && x.token === 'decoy')) return [];
  if (!canAfford(state, player, { gold: state.config.factionSettings.swapGold })) return [];
  const last = laterRegions(combat.region).length === 0;
  return discardedTokens(p)
    .flatMap(variants)
    .filter((t) => !(last && t === 'retreat'));
}

/** Жетон сыгран из сброса и там же остаётся; Пустышка — в руке. */
export function applySwapToken(c: Ctx, player: PlayerId, token: CombatTokenId | null): void {
  const combat = c.draft.combat;
  const play = combat?.plays.find((p) => p.player === player);
  if (token === null || !combat || !play) return;
  const cost = c.draft.config.factionSettings.swapGold;
  pay(c, player, { gold: cost }, 'swapToken');
  play.token = token;
  c.events.push({ type: 'tokenSwapped', player, region: combat.region, token, cost });
}

/** Торговцы могут откупиться: их Манёвр пойман, золото есть. */
export function canBribe(state: GameState, player: PlayerId): boolean {
  const plays = state.combat?.plays ?? [];
  return (
    hasFaction(state, player, 'merchants') &&
    plays.some((p) => p.player === player && catchable(p.token)) &&
    catcherOf(plays, player) !== undefined &&
    canAfford(state, player, { gold: state.config.factionSettings.bribeGold })
  );
}

/** Откуп: золото — владельцу Щита, Манёвр срабатывает, Щит за него силы не получает. */
export function applyBribe(c: Ctx, player: PlayerId): void {
  const combat = c.draft.combat;
  const play = combat?.plays.find((p) => p.player === player);
  const target = catcherOf(combat?.plays ?? [], player);
  if (!combat || !play || target === undefined) throw new Error('Откупаться не от кого');
  const gold = c.draft.config.factionSettings.bribeGold;
  pay(c, player, { gold }, 'bribe');
  changeResources(c, target, { gold }, 'bribe');
  play.bribed = true;
  c.events.push({ type: 'shieldBribed', player, target, region: combat.region, gold });
}

/** «Знамя»: жетоны из мешка Правителя — их сила в этом бою. */
function drawBanner(c: Ctx, play: CombatPlay, region: RegionId): void {
  const ruler = c.draft.ruler;
  const tokens = ruler?.bag?.splice(-BANNER_TOKENS) ?? [];
  if (tokens.length === 0) return;
  ruler?.drawn?.push(...tokens);
  const strength = tokens.reduce((a, b) => a + b, 0);
  play.banner = strength;
  c.events.push({ type: 'bannerDrawn', player: play.player, region, strength });
}

/**
 * Манёвры после вскрытия: пойманные Щитом рабочие уходят с поля, непойманное Подкрепление приводит
 * своих, «Знамя» тянет жетон.
 */
export function combatManeuvers(c: Ctx, region: RegionId): void {
  const d = c.draft;
  const combat = d.combat;
  if (!combat) throw new Error('Бой не идёт');
  for (const play of combat.plays) {
    const { player, token } = play;
    if (!catchable(token)) continue;
    const moving = d.workers.filter((w) => {
      const at = regionOfWorker(w);
      if (w.owner !== player || at === null) return false;
      return token === 'reinforce' ? at !== region : at === region;
    });
    const catcher = catcherOf(combat.plays, player);
    if (catcher === undefined) {
      if (token === 'reinforce') for (const w of moving) moveToStar(c, w, region, 'reinforce');
      if (token === 'banner') drawBanner(c, play, region);
      continue;
    }
    for (const w of moving) {
      w.position = { kind: 'reserve' };
      c.events.push({ type: 'workerReturned', player, workerId: w.id, to: 'reserve' });
    }
    c.events.push({
      type: 'ambushCaught',
      player: catcher,
      target: player,
      region,
      token,
    });
  }
}

/**
 * Шаг 4 — после награды победителя (автор 30.11): отступление — по очереди хода. Иначе
 * проигравший успевал бы раньше победителя.
 */
export function combatAftermath(c: Ctx, region: RegionId): void {
  const d = c.draft;
  const combat = d.combat;
  d.combat = null;
  if (!combat || combat.plays.length === 0) return;
  if (laterRegions(region).length === 0) return;
  // Владельцу жетона Комиссариата без рабочих в регионе (OQ-24) переносить некого.
  const effects = tokenEffects(combat.plays);
  const asks = turnOrder(d)
    .filter(
      (player) =>
        effects.get(player)?.retreats &&
        d.workers.some((w) => w.owner === player && regionOfWorker(w) === region),
    )
    .map((player) => ({ t: 'askRetreat' as const, player, region }));
  d.tasks.unshift(...asks);
}

/** Отступление: все рабочие игрока из региона (и из вторых слотов) — к звезде региона `to`. */
export function applyRetreat(c: Ctx, player: PlayerId, region: RegionId, to: RegionId): void {
  if (!laterRegions(region).includes(to)) throw new Error(`Нельзя отступить в ${to}`);
  for (const w of c.draft.workers) {
    if (w.owner === player && regionOfWorker(w) === region) moveToStar(c, w, to, 'retreat');
  }
}

/** Шаг 3: победитель (отступившие вышли из боя) и награда. */
export function combatOutcome(c: Ctx, region: RegionId): void {
  const d = c.draft;
  const effects = tokenEffects(d.combat?.plays ?? []);
  const retreated = [...effects].flatMap(([player, e]) => (e.out ? [player] : []));
  const strengths = combatStrengths(d, region, retreated);
  // OQ-67: Правитель — ещё один боец, если в регионе есть хоть один игрок (в том числе отступивший).
  const revealed =
    rulerFightsIn(d, region) && combatParticipants(d, region).length > 0
      ? revealRulerStrength(c, region)
      : null;
  const rulerSide = revealed && { strength: revealed.total, workers: RULER.workers };
  const veto = upgradeOwner(d, 'veto');
  // «Право вето» (п. 137): при равной силе Власть считается слабейшей до вскрытия — ничья за ней.
  const before = d.combat?.before ?? [];
  const tieBreak = (s: { player: PlayerId; before: number }) =>
    s.player === veto ? -Infinity : s.before;
  // «Свои люди»: уступившая Правителю Власть ни с кем не сравнивается (OQ-88, п. 150).
  const ally = d.combat?.aside ?? null;
  const fighters = strengths.filter((s) => s.player !== ally);
  // Правитель — ещё одна сторона: его сила до вскрытия — открытая часть (п. 117).
  const places = combatPlaces([
    ...withBefore(fighters, before).map((s) => ({
      ...s,
      before: tieBreak(s),
      who: s.player as PlayerId | 'ruler',
    })),
    ...(revealed
      ? [{ who: 'ruler' as const, strength: revealed.total, before: revealed.before }]
      : []),
  ]);
  const top = places.first?.who ?? null;
  const rulerWins = top === 'ruler';
  const winner = top === 'ruler' ? null : top;
  // Штраф присутствия (п. 120): «Усиление гарнизонов» — награду за 1-е место получают все, кто
  // сильнее Правителя (OQ-73: им — вместо награды за 2-е); «Открытые ворота» — 2-го места нет.
  const penalty = presencePenalty(d, region);
  const beaters =
    penalty?.kind === 'beatRuler' && revealed
      ? fighters.filter((s) => s.strength > revealed.total).map((s) => s.player)
      : [];
  const secondSet = new Set(places.second.map((s) => s.who));
  const second =
    penalty?.kind === 'noSecond'
      ? []
      : turnOrder(d).filter((p) => secondSet.has(p) && !beaters.includes(p));
  c.events.push({
    type: 'combatResolved',
    region,
    strengths,
    winner,
    ruler: rulerSide && {
      ...rulerSide,
      wins: rulerWins,
      open: revealed.before,
      figure: revealed.figure,
      hidden: revealed.hidden,
      ...(revealed.token !== undefined ? { token: revealed.token } : {}),
    },
    ...(before.length > 0 ? { before: before.map((b) => ({ ...b })) } : {}),
    second,
    level: prosperityLevel(d, region),
  });
  // Эксперимент «Арсенал» (И2): проигравшие забирают жетоны силы обратно.
  returnLoserTokens(c, d.combat?.plays ?? [], winner);
  // 1-е место у Правителя: ему очки (п. 91); порог кончает партию.
  if (rulerWins) addRulerVp(c, RULER.vpPerWin, 'battle');
  if (d.ruler?.won) return;
  // Жетоны боя ещё нужны последствиям (combatAftermath) — бой закрывается там.
  d.combatWinners[region] = winner;
  // П. 133: награды по уровню Процветания региона; 2-е место — и всем при ничьей за 1-е.
  // OQ-72: 2-е место награждается и тогда, когда 1-е у Правителя.
  if (winner !== null) presenceWin(c, region, winner);
  // «Свои люди»: 1-е место у Правителя — Власть получает награду за 1-е, иначе ничего (п. 158).
  const allied = rulerWins && strengths.some((s) => s.player === ally) ? ally : null;
  const firsts = turnOrder(d).filter((p) => p === winner || p === allied || beaters.includes(p));
  const level = prosperityLevel(d, region) - 1;
  const table = d.config.rules.factions ? PARTS_BATTLE_REWARD : BATTLE_REWARD;
  const first = table.first[level];
  const secondReward = table.second[level];
  // Сначала все 1-е места, затем 2-е — в порядке хода.
  const asks: Task[] = [];
  for (const p of firsts) {
    if (first) asks.push(...giveBattleReward(c, p, region, first));
    if (hasErrand(d, p, region)) addPrestige(c, p, ERRAND_PRESTIGE, 'errand');
  }
  for (const p of second) if (secondReward) giveBattleReward(c, p, region, secondReward);
  d.tasks.unshift(...asks);
  // Знать (п. 137): победа с Пустышкой — престиж.
  const decoy = d.combat?.plays.some((p) => p.player === winner && p.token === 'decoy');
  if (winner !== null && decoy && hasFaction(d, winner, 'nobility')) {
    addPrestige(c, winner, d.config.factionSettings.decoyPrestige, 'decoy');
  }
}

/** Выдать награду за бой: ПО и ресурс региона (п. 133); право стройки (п. 137) — шагом в очередь. */
function giveBattleReward(
  c: Ctx,
  player: PlayerId,
  region: RegionId,
  r: PartsBattleReward,
): Task[] {
  if (r.build !== 'insteadOfVp') addBonusVp(c, player, r.vp, 'battle');
  if (r.amount > 0) {
    changeResources(c, player, { [BATTLE_REWARD.resource[region]]: r.amount }, 'combatReward');
  }
  if (r.build === 'insteadOfVp') return [{ t: 'askBattleReward', player, region, vp: r.vp }];
  return r.build ? [{ t: 'askBuild', player, source: { kind: 'battle', region } }] : [];
}

/** Возвращается ли сброс жетонов боя в руку в конце раунда `round`. */
export function combatTokensRefreshAfter(round: number): boolean {
  return round % COMBAT_TOKENS_REFRESH_EVERY === 0;
}

/** Конец каждого COMBAT_TOKENS_REFRESH_EVERY-го раунда: весь набор возвращается в руку. */
export function refreshCombatTokens(c: Ctx): void {
  for (const p of c.draft.players) {
    for (const t of COMBAT_TOKEN_ORDER) {
      p.combatTokens.hand[t] += p.combatTokens.discard[t];
      p.combatTokens.discard[t] = 0;
    }
  }
  c.events.push({ type: 'combatTokensRefreshed' });
}
