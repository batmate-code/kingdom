/**
 * Боты в фоновом потоке (автор 30.11): умный бот думает сотни миллисекунд (на телефоне — секунды),
 * в главном потоке это замораживает страницу — поле не двигается и не зумится. Здесь живут те же
 * боты (BOT_FACTORIES) с тем же зерном; экземпляр на кресло хранится, генератор продолжается.
 */
import { BOT_FACTORIES, type Bot } from '@vampire/bots';
import type { Action, Observation } from '@vampire/core';

export interface BotRequest {
  id: number;
  /** Имя бота из BOT_FACTORIES и зерно: вместе — один и тот же бот, что и в главном потоке. */
  seat: string;
  seed: number;
  observation: Observation;
  legal: Action[];
}

export interface BotReply {
  id: number;
  action: Action | null;
}

const bots = new Map<string, Bot>();

self.onmessage = (e: MessageEvent<BotRequest>) => {
  const { id, seat, seed, observation, legal } = e.data;
  const key = `${seat}:${seed}`;
  let bot = bots.get(key);
  if (!bot) {
    bot = BOT_FACTORIES[seat]?.(seed);
    if (bot) bots.set(key, bot);
  }
  const reply: BotReply = { id, action: bot ? bot.chooseAction(observation, legal) : null };
  self.postMessage(reply);
};
