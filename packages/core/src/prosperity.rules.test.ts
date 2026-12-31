import { PROSPERITY } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { prosperityLevel } from './prosperity';
import type { GameEvent } from './types';
import {
  edit,
  moveWorker,
  newGame,
  passAll,
  place,
  setProsperity,
  setWorker,
  turnTo,
  firstPlaceVp,
} from './testing';

describe('Процветание (п. 126)', () => {
  it('Вытеснение поднимает Процветание региона на perDisplacement (OQ-77)', () => {
    // Шпион вытесняет из первого слота, если на локации лежит жетон его профессии.
    let s = edit(turnTo(newGame(), 0), (d) => {
      d.locations.mine.professionTokens = ['spy'];
    });
    s = place(s, 'mine', 1, { workerId: 'p0w0' });
    s = setWorker(s, 'p1w0', { profession: 'spy' });
    const log: GameEvent[] = [];
    s = place(s, 'mine', 2, { workerId: 'p1w0', displace: true, log });
    expect(s.prosperity).toMatchObject({ forest: PROSPERITY.perDisplacement, valley: 0, city: 0 });
    expect(log).toContainEqual(
      expect.objectContaining({
        type: 'prosperityRaised',
        region: 'forest',
        reason: 'displacement',
      }),
    );
  });

  it('Уровни по порогам PROSPERITY.levels (OQ-78, п. 135): 0 → 1, 5 → 2, 10 → 3', () => {
    const lvl = (v: number) => prosperityLevel(setProsperity(newGame(), 'forest', v), 'forest');
    expect([0, 4, 5, 9, 10, 13].map(lvl)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('1-е место на уровне 3 — +2 ПО и право стройки (OQ-79)', () => {
    let s = setProsperity(newGame(), 'forest', PROSPERITY.levels[2]);
    s = moveWorker(s, 'p0w0', { kind: 'slot', location: 'mine', slot: 1 });
    const after = passAll(s);
    expect(after.players[0]?.bonusVp).toBe(firstPlaceVp(3));
  });
});
