/** Связь с фоновым потоком ботов (botWorker.ts). Без Worker (тесты в Node) — null. */
import type { Action, Observation } from '@vampire/core';
import type { BotReply, BotRequest } from './botWorker';

let worker: Worker | null | undefined;
let nextId = 0;
const waiting = new Map<number, (action: Action | null) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  if (typeof Worker === 'undefined') return (worker = null);
  worker = new Worker(new URL('./botWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<BotReply>) => {
    waiting.get(e.data.id)?.(e.data.action);
    waiting.delete(e.data.id);
  };
  return worker;
}

/** Ход бота в фоновом потоке; null — потока нет, считать на месте. */
export function chooseInWorker(
  seat: string,
  seed: number,
  observation: Observation,
  legal: Action[],
): Promise<Action | null> | null {
  const w = getWorker();
  if (!w) return null;
  const id = nextId++;
  const request: BotRequest = { id, seat, seed, observation, legal };
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    w.postMessage(request);
  });
}
