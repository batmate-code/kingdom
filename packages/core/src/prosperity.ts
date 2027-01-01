import { PROSPERITY, type RegionId } from '@vampire/data';
import type { Ctx } from './context';
import type { GameState, PlayerId, VpReason } from './types';

/** Поднять Процветание региона (п. 126): трек только растёт. */
export function raiseProsperity(
  c: Ctx,
  region: RegionId,
  amount: number,
  reason: 'build' | 'displacement' | 'ruler',
): void {
  if (amount <= 0) return;
  const from = c.draft.prosperity[region];
  const to = from + amount;
  c.draft.prosperity[region] = to;
  c.events.push({ type: 'prosperityRaised', region, from, to, reason });
}

/** Уровень Процветания региона: 1, 2 или 3 (пороги PROSPERITY.levels, OQ-78). */
export function prosperityLevel(state: Pick<GameState, 'prosperity'>, region: RegionId): number {
  return PROSPERITY.levels.filter((at) => state.prosperity[region] >= at).length;
}

/** Прямые ПО игроку (п. 126). */
export function addBonusVp(c: Ctx, player: PlayerId, vp: number, reason: VpReason): void {
  const p = c.draft.players[player];
  if (!p || vp <= 0) return;
  p.bonusVp += vp;
  c.events.push({ type: 'vpGained', player, vp, reason });
}
