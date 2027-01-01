import { getLegalActions, type GameState } from '@vampire/core';
import { LOCATION_ORDER } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { DONE } from './choiceSteps';
import { reachableBySteps, renderScreen } from './screenCheck';
import { useGame } from './store';
import { screenView } from './view';

const SEATS = ['human', 'human', 'human'];

/** Привратник игрока 0 только что встал в Рудник и выбирает, что закрыть. */
function gatekeeper(seniority: number): GameState {
  useGame.getState().start(['human', 'human', 'human'], 3);
  const s = structuredClone(useGame.getState().state!) as GameState;
  const w = s.workers.find((x) => x.id === 'p0w0')!;
  Object.assign(w, { character: 'gatekeeper', profession: 'aristocrat', seniority });
  w.position = { kind: 'slot', location: 'mine', slot: 1 };
  s.phase = 'placement';
  s.pending = { kind: 'character', player: 0, workerId: w.id };
  return s;
}

const others = LOCATION_ORDER.filter((l) => l !== 'mine');

describe('Привратник: локация выбирается на поле (автор 01.01)', () => {
  it('без стажа цель — каждая чужая карточка, один клик — один ход', () => {
    const s = gatekeeper(0);
    const v = screenView(s, SEATS);
    expect(Object.keys(v.spots).sort()).toEqual(others.map((l) => `location:${l}`).sort());
    expect(Object.values(v.spots).every((o) => o?.action)).toBe(true);
    expect(v.options).toEqual([]);
    expect(() => renderScreen(s, null, null, null, null)).not.toThrow();
  });

  it('стажа хватает на две: после первой — вторая, повторный клик или «Готово»', () => {
    const s = gatekeeper(2);
    const first = screenView(s, SEATS).spots['location:market']!;
    expect(first.action).toBeNull();
    const v = screenView(s, SEATS, { path: [first] });
    expect(Object.keys(v.spots).sort()).toEqual(others.map((l) => `location:${l}`).sort());
    const chosen = (l: string) => {
      const a = v.spots[`location:${l}` as keyof typeof v.spots]?.action;
      return a?.type === 'character' && a.choice.kind === 'seniority'
        ? [a.choice.burn, ...[...(a.choice.locations ?? [])].sort()].join()
        : '?';
    };
    expect(chosen('market')).toBe('0,market');
    expect(chosen('mass')).toBe('2,market,mass');
    expect(v.options.map((o) => o.label)).toEqual([DONE]);
    // Пары не теряются: до каждого хода ядра можно дойти.
    const legal = getLegalActions(s);
    expect(new Set(reachableBySteps(s, legal)).size).toBe(legal.length);
  });
});
