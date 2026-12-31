import { LOCATIONS } from '@vampire/data';
import { getWorker } from './board';
import type { Ctx } from './context';
import { turnOrder } from './draft';
import { occupySlot, placementsFor } from './placement';
import type { GameState, TransferTarget } from './types';

/**
 * Переход из 2-го слота Ратуши (п. 136): когда все спасовали, до Шпионов и боёв, рабочие с правом
 * перехода решают по очереди хода с первого игрока. Право даёт размещение (occupySlot), в том числе
 * с вытеснением, когда рабочий встал в 1-й слот.
 */
export function startTransfers(c: Ctx): void {
  const d = c.draft;
  const tasks = turnOrder(d).flatMap((player) =>
    d.workers
      .filter((w) => w.owner === player && w.transfer && w.position.kind === 'slot')
      .map((w) => ({ t: 'askTransfer' as const, player, workerId: w.id })),
  );
  d.tasks.unshift(...tasks);
}

/** Куда можно перейти: другая локация по обычным правилам выкладки, бесплатно; персонаж не действует. */
export function transferTargets(state: GameState, workerId: string): TransferTarget[] {
  const w = getWorker(state, workerId);
  if (w.position.kind !== 'slot') return [];
  const here = w.position.location;
  return placementsFor(state, w.owner, [{ ...w, character: null }], true)
    .filter((p) => p.location !== here)
    .map(({ location, slot, displace }) => ({ location, slot, displace }));
}

/** Переход: рабочий встаёт в слот и делает только его действие (null — остаться). */
export function applyTransfer(c: Ctx, workerId: string, to: TransferTarget | null): void {
  if (to === null) return;
  const w = getWorker(c.draft, workerId);
  const slot = occupySlot(c, w, to, { ...w, character: null });
  c.events.push({
    type: 'workerMoved',
    player: w.owner,
    workerId: w.id,
    to: LOCATIONS[to.location].region,
    method: 'transfer',
  });
  c.draft.tasks.unshift({
    t: 'askLocationAction',
    player: w.owner,
    context: { workerId: w.id, location: to.location, slot, copy: false },
  });
}
