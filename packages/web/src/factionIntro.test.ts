import { applyAction, createGame, getLegalActions, NEW_RULES } from '@vampire/core';
import { expect, it } from 'vitest';
import { factionIntro } from './view';

it('Экран фракции: каждому, пока он ничего не взял на драфте 1-го раунда, и больше никогда', () => {
  let state = createGame({ playerCount: 3, rules: NEW_RULES }, 1);
  const first = state.pending!.player;
  const other = (first + 1) % 3;
  expect(state.players[first]!.faction).toBeDefined();
  expect(factionIntro(state, first)).toBe(state.players[first]!.faction);

  state = applyAction(state, getLegalActions(state)[0]!).state;
  expect(factionIntro(state, first)).toBeUndefined();
  expect(factionIntro(state, other)).toBe(state.players[other]!.faction);

  // Драфт окончен — взятое ушло на рабочих, но экран не возвращается.
  while (state.round < 3) {
    if (state.pending!.kind !== 'draftPick')
      expect([0, 1, 2].map((p) => factionIntro(state, p))).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    state = applyAction(state, getLegalActions(state)[0]!).state;
  }
  expect([0, 1, 2].map((p) => factionIntro(state, p))).toEqual([undefined, undefined, undefined]);
});

it('Прежние правила без фракций — экрана нет', () => {
  const state = createGame({ playerCount: 3 }, 1);
  expect(factionIntro(state, state.pending!.player)).toBeUndefined();
});
