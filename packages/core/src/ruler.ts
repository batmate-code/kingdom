import {
  BATTLE_CARD_ORDER,
  BATTLE_CARD_REGIONS,
  BATTLE_CARDS,
  CITY_CARD_ORDER,
  CITY_CARDS,
  CITY_CONFLICT,
  CITY_SIDES,
  DECREE_EFFECT,
  DECREE_ORDER,
  DECREES,
  LOCATIONS,
  PRESENCE,
  REGION_ORDER,
  RECON,
  RECON_CARD_ORDER,
  RECON_CARDS,
  RULER,
  type BattleCriterion,
  type BattleReward,
  type CitySide,
  type Resources,
  type ReconTrigger,
  type RegionId,
} from '@vampire/data';
import { regionOfWorker } from './board';
import type { Ctx } from './context';
import { turnOrder } from './draft';
import { changeResources } from './economy';
import { shuffleInPlace } from './rng';
import type {
  Action,
  BattlePlace,
  CityIntrigue,
  CitySideTotal,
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
    cityTokens: {},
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
  // Город (этап 3): открытая карта наград и закрытые жетоны Правителя на обе стороны.
  const cityCards = [...CITY_CARD_ORDER];
  const tokens = [...CITY_CONFLICT.rulerTokenBag];
  shuffleInPlace(c.draft, cityCards);
  shuffleInPlace(c.draft, tokens);
  const cityCard = cityCards[0];
  if (cityCard === undefined) throw new Error('Нет карт наград Города');
  ruler.cityCard = cityCard;
  ruler.cityTokens = {};
  CITY_SIDES.forEach((side, i) => {
    const t = tokens[i];
    if (t === undefined) throw new Error('Не хватает жетонов Правителя');
    ruler.cityTokens[side] = t;
  });
  dealDecree(c);
}

/**
 * Этап 4: указ раунда и регион присутствия Правителя (пп. 103–105). Сила Правителя открыта —
 * «Мобилизация» и её присутствие прибавляются к ней сразу.
 */
function dealDecree(c: Ctx): void {
  const d = c.draft;
  const ruler = d.ruler;
  if (!ruler) return;
  delete ruler.decree;
  delete ruler.presence;
  if (d.config.rules.royalDecree) {
    const deck = [...DECREE_ORDER];
    shuffleInPlace(d, deck);
    const decree = deck[0];
    if (decree) ruler.decree = decree;
  }
  if (d.config.rules.rulerPresence) {
    // Сила Правителя и разведка есть только в Лесу и Долине — туда и встаёт фигурка такого указа.
    const kind = ruler.decree ? DECREES[ruler.decree].presence.kind : null;
    const regions =
      kind === 'rulerStrength' || kind === 'noRecon' ? [...BATTLE_CARD_REGIONS] : [...REGION_ORDER];
    shuffleInPlace(d, regions);
    const presence = regions[0];
    if (presence) ruler.presence = presence;
  }
  if (ruler.decree === 'mobilization') {
    for (const r of BATTLE_CARD_REGIONS) {
      ruler.strength[r] = (ruler.strength[r] ?? 0) + DECREE_EFFECT.mobilizationStrength;
    }
  }
  const penalty = presencePenalty(d, ruler.presence);
  if (penalty?.kind === 'rulerStrength' && ruler.presence) {
    ruler.strength[ruler.presence] = (ruler.strength[ruler.presence] ?? 0) + penalty.amount;
  }
  c.events.push({
    type: 'decreeRevealed',
    decree: ruler.decree ?? null,
    presence: ruler.presence ?? null,
  });
}

/** Штраф присутствия в регионе: есть, только если там стоит Правитель и открыт указ. */
export function presencePenalty(state: Pick<GameState, 'ruler'>, region: RegionId | undefined) {
  const ruler = state.ruler;
  if (!ruler?.decree || region === undefined || ruler.presence !== region) return null;
  return DECREES[ruler.decree].presence;
}

/** Пошлина за рабочего, выставленного в регион присутствия (или null). */
export function presenceToll(
  state: Pick<GameState, 'ruler'>,
  region: RegionId,
): Partial<Resources> | null {
  const p = presencePenalty(state, region);
  return p?.kind === 'toll' ? p.resources : null;
}

/** «Комендантский час»: вытеснять нельзя весь раунд. */
export function curfew(state: Pick<GameState, 'ruler'>): boolean {
  return state.ruler?.decree === 'curfew';
}

/** +ПО игроку на 1-м месте в регионе присутствия (п. 106). */
export function presenceWin(c: Ctx, region: RegionId, winner: PlayerId): void {
  const d = c.draft;
  if (!d.ruler || d.ruler.presence !== region) return;
  const p = d.players[winner];
  if (!p) return;
  p.bonusVp += PRESENCE.winVp;
  c.events.push({ type: 'presenceVp', player: winner, region, vp: PRESENCE.winVp });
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
  return rankPlaces(criterion, strengths, ruler);
}

/** Места по критерию; Правитель — участник, если передан. */
function rankPlaces(
  criterion: BattleCriterion,
  strengths: readonly CombatStrength[],
  ruler?: { strength: number; workers: number },
): BattlePlace[] {
  const entries: Entry[] = [
    ...strengths.map((s) => ({ who: s.player, strength: s.strength, workers: s.workers })),
    ...(ruler ? [{ who: 'ruler' as const, ...ruler }] : []),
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
  const winner = grantPlaces(c, card.places, places);
  if (places[0] === 'ruler') addRulerVp(c, RULER.vpPerWin, 'battle');
  return winner;
}

/**
 * Награды мест с карты, кроме «как в бою» (её выдаёт combatOutcome: там выбор игрока).
 * Возвращает, кому положена награда «как в бою».
 */
function grantPlaces(
  c: Ctx,
  rewards: readonly BattleReward[][],
  places: readonly BattlePlace[],
): PlayerId | null {
  let winner: PlayerId | null = null;
  rewards.forEach((list, i) => {
    const who = places[i];
    if (who === undefined || who === null || who === 'ruler') return;
    for (const r of list) {
      if (r.kind === 'resources') changeResources(c, who, r.resources, 'battle');
      else winner = who;
    }
  });
  return winner;
}

// ——— Город: две стороны (этап 3, диздок §6) ———

/**
 * Стороны рабочих в Городе: у ушедших из Города сторона снимается; рабочему, пришедшему в Город
 * любым путём (размещение, Шпион, Комиссар), владелец выбирает сторону (п. 89). Вызывается движком
 * между шагами, поэтому выбор встаёт сразу после хода, до передачи хода следующему.
 */
export function syncCitySides(c: Ctx): void {
  const d = c.draft;
  if (!hasRuler(d)) return;
  for (const w of d.workers) if (w.side && regionOfWorker(w) !== 'city') delete w.side;
  if (d.pending || d.ruler?.won) return;
  const w = d.workers.find((x) => !x.side && regionOfWorker(x) === 'city');
  if (w) d.pending = { kind: 'citySide', player: w.owner, workerId: w.id };
}

export function applyCitySide(c: Ctx, player: PlayerId, workerId: string, side: CitySide): void {
  const w = c.draft.workers.find((x) => x.id === workerId && x.owner === player);
  if (!w || regionOfWorker(w) !== 'city') throw new Error(`Рабочий ${workerId} не в Городе`);
  w.side = side;
  c.events.push({ type: 'citySideChosen', player, workerId, side });
}

/** Ставки компромата перед вскрытием: участники с компроматом по порядку хода (п. 98). */
export function cityIntrigueAsks(state: GameState, participants: readonly PlayerId[]) {
  return turnOrder(state)
    .filter((p) => participants.includes(p) && (state.players[p]?.resources.compromat ?? 0) > 0)
    .map((player) => ({ t: 'askCityIntrigue' as const, player }));
}

/** Варианты ставки: ничего или 1…max карт за одну из сторон. */
export function cityIntrigueOptions(state: GameState, player: PlayerId): Action[] {
  const have = state.players[player]?.resources.compromat ?? 0;
  const max = Math.min(have, CITY_CONFLICT.intrigueMax);
  const out: Action[] = [{ type: 'cityIntrigue', side: 'gold', count: 0 }];
  for (const side of CITY_SIDES) {
    for (let count = 1; count <= max; count++) out.push({ type: 'cityIntrigue', side, count });
  }
  return out;
}

/** Ставка кладётся в закрытую; компромат тратится при вскрытии (resolveCity). */
export function applyCityIntrigue(c: Ctx, player: PlayerId, side: CitySide, count: number): void {
  const combat = c.draft.combat;
  if (!combat || combat.region !== 'city') throw new Error('Бой в Городе не идёт');
  const legal = cityIntrigueOptions(c.draft, player).some(
    (a) => a.type === 'cityIntrigue' && a.count === count && (count === 0 || a.side === side),
  );
  if (!legal) throw new Error(`Нельзя поставить ${count} компромата`);
  if (count > 0) (combat.intrigues ??= []).push({ player, side, count });
  c.events.push({ type: 'cityIntriguePlayed', player });
}

/** Вклад игрока в Городе по сторонам: рабочие на стороне + личные бонусы (OQ-61). */
export interface CityContribution extends CombatStrength {
  side: CitySide;
}

/**
 * Разрешение Города: суммы сторон с компроматом и жетонами Правителя; равенство — победа
 * Правителя (п. 101). Участники победившей стороны занимают места по личному вкладу (п. 99).
 * Возвращает игрока на 1-м месте — его награду «как в бою» даёт combatOutcome.
 */
export function resolveCity(c: Ctx, contributions: readonly CityContribution[]): PlayerId | null {
  const d = c.draft;
  const ruler = d.ruler;
  const cardId = ruler?.cityCard;
  if (!ruler || cardId === undefined) throw new Error('Нет карты наград Города');
  ruler.revealed.push('city');
  // OQ-62: в пустом Городе конфликта нет — ни мест, ни очков Правителю за равенство.
  if (contributions.length === 0) return null;
  const intrigues: CityIntrigue[] = d.combat?.intrigues ?? [];
  for (const { player, count } of intrigues) {
    changeResources(c, player, { compromat: -count }, 'intrigue');
  }
  const sides: CitySideTotal[] = CITY_SIDES.map((side) => {
    const strength = contributions
      .filter((x) => x.side === side)
      .reduce((sum, x) => sum + x.strength, 0);
    const intrigue = intrigues
      .filter((x) => x.side === side)
      .reduce((sum, x) => sum + x.count * CITY_CONFLICT.intrigueStrength, 0);
    const token = ruler.cityTokens[side] ?? 0;
    return { side, strength, intrigue, ruler: token, total: strength + intrigue + token };
  });
  const [a, b] = sides;
  const winner: CitySide | 'ruler' =
    !a || !b || a.total === b.total ? 'ruler' : a.total > b.total ? a.side : b.side;
  const team = contributions.filter((x) => x.side === winner);
  const places = winner === 'ruler' ? [] : rankPlaces({ kind: 'maxStrength' }, team);
  c.events.push({
    type: 'cityResolved',
    card: cardId,
    sides,
    intrigues: intrigues.map((x) => ({ ...x })),
    winner,
    contributions: team.map(({ player, strength, workers }) => ({ player, strength, workers })),
    places: places.map((p) => (p === 'ruler' ? null : p)),
  });
  if (winner === 'ruler') {
    addRulerVp(c, RULER.vpPerWin, 'battle');
    return null;
  }
  return grantPlaces(c, CITY_CARDS[cardId].places, places);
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
      // «Комендантский час» в регионе присутствия: разведка там не копится.
      if (presencePenalty(c.draft, hit.region)?.kind === 'noRecon') continue;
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
