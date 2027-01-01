import {
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  FORTIFY,
  PHYSICAL_TOKENS,
  REARM,
  START_HANDS,
  type BuildingId,
  type CombatTokenId,
} from '@vampire/data';
import type { RuleToggles } from './config';
import type { Ctx } from './context';
import { changeResources } from './economy';
import type { Building, CombatPlay, GameState, PlayerId, PlayerState } from './types';

/**
 * Эксперимент «Арсенал» (12.12): жетоны боя как товар.
 * И2 — сбрасывает только победитель; И1 — перезарядка за золото в конце раунда;
 * Т1 — жетон можно вложить в здание (эффект ×2).
 */

type TokenCount = Record<CombatTokenId, number>;

/** Какие физические жетоны в руке на старте партии. */
export function startHandTokens(rules: RuleToggles): CombatTokenId[] {
  switch (rules.startTokens) {
    case 'all':
      return [...PHYSICAL_TOKENS];
    case 'three':
      return [...START_HANDS.three];
    case 'two':
      return [...START_HANDS.two];
    case 'none':
      return [];
  }
}

/** Оба варианта физического жетона (у Манёвра — Отступление и Подкрепление). */
export function variants(t: CombatTokenId): CombatTokenId[] {
  // «Знамя» (п. 137) — режим Манёвра, своего жетона нет.
  if (t === 'banner') return variants('retreat');
  const shared = COMBAT_TOKENS[t].sharesWith;
  return shared ? [t, shared] : [t];
}

/** Стартовые рука и сброс: Пустышка всегда в руке, остальное — по startTokens. */
export function startCombatTokens(rules: RuleToggles): { hand: TokenCount; discard: TokenCount } {
  const inHand = new Set(startHandTokens(rules).flatMap(variants));
  const hand = {} as TokenCount;
  const discard = {} as TokenCount;
  for (const t of COMBAT_TOKEN_ORDER) {
    const count = COMBAT_TOKENS[t].count;
    const held = t === 'decoy' || inHand.has(t);
    hand[t] = held ? count : 0;
    discard[t] = held ? 0 : count;
  }
  return { hand, discard };
}

/** Физические жетоны в сбросе игрока (Манёвр считается один раз). */
export function discardedTokens(p: PlayerState): CombatTokenId[] {
  return PHYSICAL_TOKENS.filter((t) => p.combatTokens.discard[t] > 0);
}

/** Рука без жетонов под своими недостройками («Залог», п. 148): ими нельзя ни драться, ни платить. */
export function freeHand(
  state: Pick<GameState, 'players' | 'sites'>,
  player: PlayerId,
): Record<CombatTokenId, number> {
  const p = state.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  const hand = { ...p.combatTokens.hand };
  for (const s of state.sites) {
    if (s.owner === player && s.pledge) for (const v of variants(s.pledge)) hand[v] -= 1;
  }
  return hand;
}

/** Физические жетоны в свободной руке (без Пустышки). */
export function heldTokens(
  state: Pick<GameState, 'players' | 'sites'>,
  player: PlayerId,
): CombatTokenId[] {
  const hand = freeHand(state, player);
  return PHYSICAL_TOKENS.filter((t) => hand[t] > 0);
}

/** Цена выкупа набора `tokens` при сбросе размера `discardSize`; null — так покупать нельзя. */
export function rearmCost(
  rules: RuleToggles,
  discardSize: number,
  tokens: readonly CombatTokenId[],
): number | null {
  const k = tokens.length;
  if (k === 0) return 0;
  const at = (size: number) => REARM.byDiscard[Math.min(size, REARM.byDiscard.length) - 1] ?? 0;
  switch (rules.rearmPrice) {
    case 'perToken':
      return k * at(discardSize);
    case 'stepwise': {
      let sum = 0;
      for (let i = 0; i < k; i++) sum += at(discardSize - i);
      return sum;
    }
    case 'bundle':
      return k === discardSize ? at(discardSize) : null;
    case 'flat':
      return tokens.reduce((s, t) => s + REARM.flat[t], 0);
  }
}

/** Все подмножества списка. */
function subsets<T>(items: readonly T[]): T[][] {
  return items.reduce<T[][]>((acc, x) => [...acc, ...acc.map((s) => [...s, x])], [[]]);
}

/** Варианты перезарядки, которые игрок может оплатить (пустой — отказ). */
export function rearmOptions(state: GameState, player: PlayerId): CombatTokenId[][] {
  const p = state.players[player];
  if (!p) return [[]];
  const discard = discardedTokens(p);
  return subsets(discard).filter((s) => {
    const cost = rearmCost(state.config.rules, discard.length, s);
    return cost !== null && cost <= p.resources.gold;
  });
}

/** Нужен ли шаг перезарядки: режим buy, не последний раунд, сброс не пуст, бесплатно не вернут. */
export function rearmApplies(state: GameState, player: PlayerId): boolean {
  const p = state.players[player];
  return (
    state.config.rules.tokenRefresh === 'buy' &&
    state.round < state.config.rounds &&
    !(state.config.rules.tokenGrant === 'half' && grantAfter(state.round)) &&
    // «Перемирие» вернёт всё само, платить не за что.
    state.ruler?.decree !== 'truce' &&
    !!p &&
    discardedTokens(p).length > 0
  );
}

/** Бесплатная выдача «half»: весь сброс в руку после этого раунда. */
export function grantAfter(round: number): boolean {
  return round === REARM.grantAfterRound;
}

export function moveToHand(p: PlayerState, t: CombatTokenId): void {
  for (const v of variants(t)) {
    if (p.combatTokens.discard[v] <= 0) continue;
    p.combatTokens.discard[v] -= 1;
    p.combatTokens.hand[v] += 1;
  }
}

export function applyRearm(c: Ctx, player: PlayerId, tokens: readonly CombatTokenId[]): void {
  const p = c.draft.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  if (tokens.length === 0) return;
  const discard = discardedTokens(p);
  if (!tokens.every((t) => discard.includes(t))) throw new Error('Такого жетона нет в сбросе');
  const cost = rearmCost(c.draft.config.rules, discard.length, tokens);
  if (cost === null) throw new Error('Так выкупить нельзя');
  if (cost > 0) changeResources(c, player, { gold: -cost }, 'rearm');
  for (const t of tokens) moveToHand(p, t);
  c.events.push({ type: 'tokensRearmed', player, tokens: [...tokens], cost });
}

/**
 * И2: после боя проигравшие (и все, если победил Правитель или победителя нет) забирают
 * сыгранные Натиск, Выпад и Щит обратно в руку. Манёвр уходит в сброс всегда.
 */
export function returnLoserTokens(
  c: Ctx,
  plays: readonly CombatPlay[],
  winner: PlayerId | null,
): void {
  for (const { player, token } of plays) {
    if (!returnsToHand(c.draft.config.rules, player, token, winner)) continue;
    const p = c.draft.players[player];
    if (p) moveToHand(p, token);
  }
}

/** И2: вернётся ли сыгранный жетон в руку после боя (Пустышка не сбрасывается вовсе). */
export function returnsToHand(
  rules: RuleToggles,
  player: PlayerId,
  token: CombatTokenId,
  winner: PlayerId | null,
): boolean {
  return (
    rules.tokenLoss === 'winner' &&
    player !== winner &&
    token !== 'decoy' &&
    !COMBAT_TOKENS[token].sharesWith
  );
}

/** Т1: какими жетонами из руки можно укрепить здание этого типа. */
export function fortifyTokens(
  state: GameState,
  player: PlayerId,
  building: BuildingId,
): CombatTokenId[] {
  if (!state.config.rules.fortify) return [];
  const held = heldTokens(state, player);
  return state.config.rules.fortifyTokens === 'match'
    ? held.filter((t) => t === FORTIFY.match[building])
    : held;
}

/** Т1: вложить жетон из руки в здание. */
export function investToken(c: Ctx, player: PlayerId, t: CombatTokenId): void {
  const p = c.draft.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  const toDiscard = c.draft.config.rules.fortifyMode === 'discard';
  for (const v of variants(t)) {
    if (p.combatTokens.hand[v] <= 0) throw new Error(`Нет жетона ${v} в руке`);
    p.combatTokens.hand[v] -= 1;
    if (toDiscard) {
      p.combatTokens.discard[v] += 1;
      continue;
    }
    p.combatTokens.invested ??= {};
    p.combatTokens.invested[v] = (p.combatTokens.invested[v] ?? 0) + 1;
  }
}

/** Множитель эффекта здания (Т1). */
export function buildingMultiplier(b: Building): number {
  return b.fortified ? FORTIFY.multiplier : 1;
}
