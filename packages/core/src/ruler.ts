import {
  BATTLE_CARD_ORDER,
  BATTLE_CARD_REGIONS,
  BATTLE_CARDS,
  LOCATIONS,
  RECON,
  RECON_CARD_ORDER,
  RECON_CARDS,
  RULER,
  type BattleCriterion,
  type ReconTrigger,
  type RegionId,
} from '@vampire/data';
import type { Ctx } from './context';
import { changeResources } from './economy';
import { shuffleInPlace } from './rng';
import type {
  Action,
  BattlePlace,
  CombatStrength,
  GameEvent,
  GameState,
  PlayerId,
  ReconKey,
  RulerState,
} from './types';

/** v2: Правитель и карты битвы (автор 8.12, пп. 85–94; диздок docs/v2/ruler-design-v0.1.md). */
export function hasRuler(state: Pick<GameState, 'config'>): boolean {
  return state.config.rules.conflictModel === 'ruler';
}

export function newRuler(players: number): RulerState {
  return {
    vp: 0,
    won: false,
    strength: {},
    battle: {},
    revealed: [],
    reconCards: {},
    recon: Array.from({ length: players }, () => ({})),
    peeks: [],
  };
}

/**
 * Начало раунда: в каждый регион с картами битвы — закрытая карта и открытая сила Правителя.
 * Карты и жетоны силы тянутся заново каждый раунд, без повторов внутри раунда.
 */
export function dealBattles(c: Ctx): void {
  const ruler = c.draft.ruler;
  if (!ruler) return;
  const cards = [...BATTLE_CARD_ORDER];
  const bag = [...RULER.strengthBag];
  shuffleInPlace(c.draft, cards);
  shuffleInPlace(c.draft, bag);
  ruler.battle = {};
  ruler.strength = {};
  ruler.revealed = [];
  ruler.peeks = [];
  ruler.reconCards = {};
  // Разведка: открытая карта-триггер на регион, без повторов в раунде (диздок §4.1).
  if (reconMode(c.draft) !== 'off') {
    const recon = [...RECON_CARD_ORDER];
    shuffleInPlace(c.draft, recon);
    BATTLE_CARD_REGIONS.forEach((region, i) => {
      const card = recon[i];
      if (card === undefined) throw new Error('Не хватает карт разведки');
      ruler.reconCards[region] = card;
    });
  }
  BATTLE_CARD_REGIONS.forEach((region, i) => {
    const card = cards[i];
    const strength = bag[i];
    if (card === undefined || strength === undefined) throw new Error('Не хватает карт битвы');
    ruler.battle[region] = card;
    ruler.strength[region] = strength;
  });
}

interface Entry {
  who: PlayerId | 'ruler';
  strength: number;
  workers: number;
}

/**
 * Ключ сортировки по критерию: меньше — выше место. Второй ключ (OQ-52) — как в бою v1.0, больше
 * рабочих; для «больше рабочих» — больше силы. Полное равенство аннулирует занятые места.
 */
function sortKey(c: BattleCriterion, e: Entry): [number, number] {
  switch (c.kind) {
    case 'maxStrength':
      return [-e.strength, -e.workers];
    case 'minStrength':
      return [e.strength, -e.workers];
    case 'closest':
      return [Math.abs(e.strength - c.target), -e.workers];
    case 'maxWorkers':
      return [-e.workers, -e.strength];
  }
}

/** Места по критерию карты. Группа равных занимает свои места, но никому их не отдаёт. */
export function battlePlaces(
  criterion: BattleCriterion,
  strengths: readonly CombatStrength[],
  ruler: { strength: number; workers: number },
): BattlePlace[] {
  const entries: Entry[] = [
    ...strengths.map((s) => ({ who: s.player, strength: s.strength, workers: s.workers })),
    { who: 'ruler' as const, ...ruler },
  ];
  const keyed = entries.map((e) => ({ e, k: sortKey(criterion, e) }));
  keyed.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1]);
  const places: BattlePlace[] = [];
  for (let i = 0; i < keyed.length;) {
    let j = i + 1;
    const ki = keyed[i]?.k;
    while (j < keyed.length && keyed[j]?.k[0] === ki?.[0] && keyed[j]?.k[1] === ki?.[1]) j++;
    for (let x = i; x < j; x++) places.push(j - i === 1 ? (keyed[i]?.e.who ?? null) : null);
    i = j;
  }
  return places;
}

/** Очки Правителю; дошёл до порога — партия сразу кончается, все проиграли (п. 90). */
export function addRulerVp(c: Ctx, vp: number, reason: 'round' | 'battle'): void {
  const ruler = c.draft.ruler;
  if (!ruler || ruler.won || vp === 0) return;
  ruler.vp += vp;
  c.events.push({ type: 'rulerVp', vp, total: ruler.vp, reason });
  if (ruler.vp < RULER.vpTarget) return;
  ruler.won = true;
  c.events.push({ type: 'rulerWon', vp: ruler.vp });
  c.draft.pending = null;
  c.draft.combat = null;
  c.draft.tasks = [{ t: 'endGame' }];
}

/**
 * Разрешение конфликта с картой битвы: вскрыть карту, расставить места, выдать награды.
 * Возвращает победителя-игрока (первое место) — его награду «как в бою» даёт вызывающий.
 */
export function resolveBattle(
  c: Ctx,
  region: RegionId,
  strengths: readonly CombatStrength[],
): PlayerId | null {
  const d = c.draft;
  const ruler = d.ruler;
  const cardId = ruler?.battle[region];
  if (!ruler || cardId === undefined) throw new Error(`Нет карты битвы в регионе ${region}`);
  const card = BATTLE_CARDS[cardId];
  const rulerSide = { strength: ruler.strength[region] ?? 0, workers: RULER.workers };
  const places = battlePlaces(card.criterion, strengths, rulerSide);
  ruler.revealed.push(region);
  c.events.push({
    type: 'battleResolved',
    region,
    card: cardId,
    rulerStrength: rulerSide.strength,
    rulerWorkers: rulerSide.workers,
    strengths: [...strengths],
    places,
  });
  // Награды мест, кроме «как в бою» у первого (её выдаёт combatOutcome: там выбор игрока).
  let winner: PlayerId | null = null;
  card.places.forEach((rewards, i) => {
    const who = places[i];
    if (who === undefined || who === null || who === 'ruler') return;
    for (const r of rewards) {
      if (r.kind === 'resources') changeResources(c, who, r.resources, 'battle');
      else winner = who;
    }
  });
  if (places[0] === 'ruler') addRulerVp(c, RULER.vpPerWin, 'battle');
  return winner;
}

// ——— Разведка (этап 2, диздок §5) ———

function reconMode(state: Pick<GameState, 'config'>) {
  return state.config.rules.reconTracks;
}

/** Трек, который продвигает и тратит разведка в регионе: свой у региона или общий. */
export function reconKey(state: Pick<GameState, 'config'>, region: RegionId): ReconKey {
  return reconMode(state) === 'shared' ? 'shared' : region;
}

/** Срабатывания открытой карты разведки в событии: [игрок, регион] — кому и где. */
function triggerHits(
  state: GameState,
  e: GameEvent,
): { player: PlayerId; region: RegionId; trigger: ReconTrigger }[] {
  const out: { player: PlayerId; region: RegionId; trigger: ReconTrigger }[] = [];
  if (e.type === 'workerPlaced') {
    const region = LOCATIONS[e.location].region;
    out.push({ player: e.player, region, trigger: 'place' });
    if (e.slot === RECON.secondSlot) out.push({ player: e.player, region, trigger: 'secondSlot' });
    const mine = state.workers.filter((w) => {
      const p = w.position;
      return w.owner === e.player && p.kind === 'slot' && LOCATIONS[p.location].region === region;
    }).length;
    // Рабочие считаются на момент скана: он идёт после каждого шага, событие размещения одно.
    if (mine >= RECON.secondWorkerCount)
      out.push({ player: e.player, region, trigger: 'secondWorker' });
  } else if (e.type === 'workerDisplaced') {
    out.push({ player: e.by, region: LOCATIONS[e.location].region, trigger: 'displace' });
  } else if (e.type === 'buildingBuilt') {
    out.push({ player: e.player, region: e.region, trigger: 'build' });
  }
  return out;
}

/**
 * Продвинуть треки разведки по событиям `events[from..]` — по картам разведки, лежащим сейчас.
 * Движок вызывает это после каждого шага, до следующего (до смены раунда и карт).
 * Трек не растёт выше порога: лишние срабатывания сгорают (OQ-55).
 */
export function scanRecon(c: Ctx, from: number): void {
  const ruler = c.draft.ruler;
  if (!ruler || ruler.won || reconMode(c.draft) === 'off') return;
  const end = c.events.length;
  for (let i = from; i < end; i++) {
    const e = c.events[i];
    if (!e) continue;
    for (const hit of triggerHits(c.draft, e)) {
      const cardId = ruler.reconCards[hit.region];
      if (cardId === undefined || ruler.revealed.includes(hit.region)) continue;
      const card = RECON_CARDS[cardId];
      if (card.trigger !== hit.trigger) continue;
      const track = ruler.recon[hit.player];
      if (!track) continue;
      const key = reconKey(c.draft, hit.region);
      const before = track[key] ?? 0;
      const total = Math.min(RECON.threshold, before + card.gain);
      if (total === before) continue;
      track[key] = total;
      c.events.push({
        type: 'reconGained',
        player: hit.player,
        region: hit.region,
        gain: total - before,
        total,
      });
    }
  }
}

/** Карты битвы, которые игрок может посмотреть сейчас (в свой ход размещения). */
export function peekOptions(state: GameState, player: PlayerId): Action[] {
  const ruler = state.ruler;
  if (!ruler || reconMode(state) === 'off') return [];
  const track = ruler.recon[player] ?? {};
  return BATTLE_CARD_REGIONS.filter(
    (region) =>
      ruler.battle[region] !== undefined &&
      !ruler.revealed.includes(region) &&
      !ruler.peeks.some((p) => p.player === player && p.region === region) &&
      (track[reconKey(state, region)] ?? 0) >= RECON.threshold,
  ).map((region) => ({ type: 'peek', region }) as const);
}

/** Посмотреть карту битвы: трек обнуляется, ход размещения остаётся за игроком. */
export function applyPeek(c: Ctx, player: PlayerId, region: RegionId): void {
  const ruler = c.draft.ruler;
  if (
    !ruler ||
    !peekOptions(c.draft, player).some((a) => a.type === 'peek' && a.region === region)
  ) {
    throw new Error(`Нельзя посмотреть карту битвы: ${region}`);
  }
  const track = ruler.recon[player];
  if (track) track[reconKey(c.draft, region)] = 0;
  ruler.peeks.push({ player, region });
  c.events.push({ type: 'battlePeeked', player, region });
}
