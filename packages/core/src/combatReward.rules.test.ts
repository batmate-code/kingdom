import {
  BATTLE_REWARD,
  LOCATIONS,
  PROSPERITY,
  type LocationId,
  type RegionId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { getLegalActions } from './engine';
import { act, moveWorker, newGame, setProsperity, setWorker } from './testing';
import type { Action, GameEvent, GameState, PlayerId, Position } from './types';

const at = (location: LocationId): Position => ({ kind: 'slot', location, slot: 1 });
const two = (region: RegionId) =>
  (Object.keys(LOCATIONS) as LocationId[]).filter((l) => LOCATIONS[l].region === region);

/** Ресурсы, полученные игроком наградой за бой. */
const rewardOf = (log: GameEvent[], player: PlayerId) =>
  log.flatMap((e) =>
    e.type === 'resourcesChanged' && e.reason === 'combatReward' && e.player === player
      ? [e.delta]
      : [],
  );

/** Бой в регионе: p0 — Шпион (сила 2), p1 — сила 1; уровень Процветания — level. */
function duel(region: RegionId, level: 1 | 2 | 3): GameState {
  const [a, b] = two(region) as [LocationId, LocationId];
  let s = setProsperity(newGame(), region, PROSPERITY.levels[level - 1]);
  s = setWorker(moveWorker(s, 'p0w0', at(a)), 'p0w0', { profession: 'spy' });
  return moveWorker(s, 'p1w0', at(b));
}

/** Доиграть раунд: пасы, иначе первый вариант. */
function play(s: GameState, log: GameEvent[]): GameState {
  const round = s.round;
  while (s.pending && s.round === round) {
    const action: Action =
      s.pending.kind === 'placement' ? { type: 'pass' } : (getLegalActions(s)[0] as Action);
    s = act(s, action, log);
  }
  return s;
}

describe('Награды за бой по Процветанию — лесенка (п. 133)', () => {
  it('Таблица: 1-е — 2 рес / 1 ПО + 3 рес / 2 ПО + 3 рес (п. 134); 2-е — 1 / 2 / 3 рес; ресурс по региону', () => {
    expect(BATTLE_REWARD).toEqual({
      resource: { forest: 'blood', valley: 'gold', city: 'compromat' },
      first: [
        { vp: 0, amount: 2 },
        { vp: 1, amount: 3 },
        { vp: 2, amount: 3 },
      ],
      second: [
        { vp: 0, amount: 1 },
        { vp: 0, amount: 2 },
        { vp: 0, amount: 3 },
      ],
    });
  });

  it('Уровень 1, Долина: 1-е место — 2 золота, 2-е — 1 золото, ПО нет', () => {
    const log: GameEvent[] = [];
    const after = play(duel('valley', 1), log);
    expect(rewardOf(log, 0)).toEqual([{ gold: 2 }]);
    expect(rewardOf(log, 1)).toEqual([{ gold: 1 }]);
    expect(after.players[0]?.bonusVp).toBe(0);
  });

  it('Уровень 2, Лес: 1-е место — 1 ПО и 3 крови, 2-е — 2 крови', () => {
    const log: GameEvent[] = [];
    const after = play(duel('forest', 2), log);
    expect(after.players[0]?.bonusVp).toBe(1);
    expect(rewardOf(log, 0)).toEqual([{ blood: 3 }]);
    expect(rewardOf(log, 1)).toEqual([{ blood: 2 }]);
  });

  it('Уровень 3, Город: 1-е место — 2 ПО и 3 компромата, 2-е — 3 компромата', () => {
    const log: GameEvent[] = [];
    const after = play(duel('city', 3), log);
    expect(after.players[0]?.bonusVp).toBe(2);
    expect(after.players[1]?.bonusVp).toBe(0);
    expect(rewardOf(log, 0)).toEqual([{ compromat: 3 }]);
    expect(rewardOf(log, 1)).toEqual([{ compromat: 3 }]);
  });

  it('Ничья за 1-е место (уровень 1): оба получают награду за 2-е — в Лесу 1 кровь', () => {
    let s = moveWorker(newGame(), 'p0w0', at('mine'));
    s = moveWorker(s, 'p1w0', at('lair'));
    const log: GameEvent[] = [];
    play(s, log);
    const e = log.find((x) => x.type === 'combatResolved' && x.region === 'forest');
    expect(e?.type === 'combatResolved' && [e.winner, [...(e.second ?? [])].sort()]).toEqual([
      null,
      [0, 1],
    ]);
    expect(rewardOf(log, 0)).toEqual([{ blood: 1 }]);
    expect(rewardOf(log, 1)).toEqual([{ blood: 1 }]);
  });
});
