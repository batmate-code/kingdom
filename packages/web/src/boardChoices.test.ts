import { createRandomBot } from '@vampire/bots';
import {
  applyAction,
  createGame,
  getLegalActions,
  getObservation,
  NEW_RULES,
  type Action,
  type GameState,
} from '@vampire/core';
import { expect, describe, it } from 'vitest';
import { previewEffect } from './ActionBar';
import { screenView } from './view';

const SEATS = ['human', 'human', 'human'];

/** Первое решение партий случайных ботов, для которого есть подходящие ходы. */
function find(fits: (state: GameState, legal: readonly Action[]) => boolean): {
  state: GameState;
  legal: readonly Action[];
} {
  for (let seed = 1; seed < 60; seed++) {
    let state = createGame({ playerCount: 3, rules: NEW_RULES }, seed);
    const bot = createRandomBot(seed);
    while (state.pending) {
      const legal = getLegalActions(state);
      if (fits(state, legal)) return { state, legal };
      state = applyAction(
        state,
        bot.chooseAction(getObservation(state, state.pending.player), legal),
      ).state;
    }
  }
  throw new Error('нет подходящего решения');
}

describe('Выбор прямо на поле (автор 01.01)', () => {
  it('вытеснение — клик по занятому верхнему гнезду, нижнее остаётся обычным ходом', () => {
    const { state, legal } = find((_, all) => all.some((a) => a.type === 'place' && a.displace));
    const push = legal.find((a) => a.type === 'place' && a.displace);
    if (push?.type !== 'place') throw new Error('нет вытеснения');
    const { slots } = screenView(state, SEATS);
    expect(slots[`${push.location}:1`]).toContainEqual(push);
    expect(
      Object.entries(slots)
        .filter(([key]) => key.endsWith(':2'))
        .flatMap(([, all]) => all)
        .some((a) => a.type === 'place' && a.displace),
    ).toBe(false);
  });

  it('жетон фракции — переключатель: пока выключен, на поле только обычные ходы', () => {
    const { state } = find(
      (_, all) =>
        all.some((a) => a.type === 'place' && a.token) &&
        all.some((a) => a.type === 'place' && !a.token),
    );
    const places = (token: boolean) =>
      Object.values(screenView(state, SEATS, { token }).slots)
        .flat()
        .filter((a) => a.type === 'place');
    expect(places(false).some((a) => a.token)).toBe(false);
    expect(places(true).length).toBeGreaterThan(0);
    expect(places(true).every((a) => a.token)).toBe(true);
  });

  it('итог эффекта карты не включает доход локации, который придёт следом', () => {
    // Выбор, который сам ресурсов не даёт: первый доход — уже от локации.
    const income = (s: GameState, a: Action) =>
      applyAction(s, a).events.find(
        (e) => e.type === 'resourcesChanged' && e.player === s.pending?.player,
      );
    const onlyLocation = (s: GameState, a: Action) => {
      const e = income(s, a);
      return e?.type === 'resourcesChanged' && e.reason === 'location';
    };
    const { state, legal } = find(
      (s, all) => s.pending?.kind === 'character' && all.some((a) => onlyLocation(s, a)),
    );
    const plain = legal.find((a) => onlyLocation(state, a))!;
    expect(previewEffect(state, plain, state.pending!.player)?.resources ?? {}).toEqual({});
  });
});
