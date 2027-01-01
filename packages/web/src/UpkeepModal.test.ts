import { createRandomBot } from '@vampire/bots';
import {
  applyAction,
  createGame,
  getLegalActions,
  getObservation,
  NEW_RULES,
  upkeepCost,
  type GameState,
} from '@vampire/core';
import { afterEach, describe, expect, it } from 'vitest';
import { useGame } from './store';
import { bloodAfter, upkeepWorkers, type UpkeepPlan } from './UpkeepModal';

/** Партия случайных ботов до содержания, где у игрока не меньше двух карт и хватает крови на все. */
function untilUpkeep(): GameState {
  for (let seed = 1; seed < 40; seed++) {
    let state = createGame({ playerCount: 3, rules: NEW_RULES }, seed);
    const bot = createRandomBot(seed);
    while (state.pending) {
      const cards = upkeepWorkers(state);
      if (cards.length >= 2 && upkeepCost(state, cards[0]!) > 0 && bloodAfter(state, {}) >= 0)
        return state;
      const { player } = state.pending;
      state = applyAction(
        state,
        bot.chooseAction(getObservation(state, player), getLegalActions(state)),
      ).state;
    }
  }
  throw new Error('нет подходящего содержания');
}

afterEach(() => useGame.getState().reset());

describe('Содержание одним окном (автор 01.01)', () => {
  it('движок спрашивает карты в том же порядке, а кровь сходится с планом', () => {
    let state = untilUpkeep();
    const cards = upkeepWorkers(state);
    const player = state.pending!.player;
    const plan: UpkeepPlan = Object.fromEntries(
      cards.map((w, i) => [w.id, i === 1 ? 'discard' : 'pay']),
    );
    const after = bloodAfter(state, plan);
    for (const w of cards) {
      expect(state.pending).toMatchObject({ kind: 'upkeep', player, workerId: w.id });
      state = applyAction(state, { type: 'upkeep', choice: plan[w.id]! }).state;
    }
    expect(state.players[player]!.resources.blood).toBe(after);
  });

  it('крови не хватает — план отрицательный', () => {
    const state = structuredClone(untilUpkeep()) as GameState;
    state.players[state.pending!.player]!.resources.blood = 0;
    expect(bloodAfter(state, {})).toBeLessThan(0);
  });

  it('отмена возвращает к окну со всеми картами, а не к последней', () => {
    const state = untilUpkeep();
    const store = useGame.getState();
    store.start(['human', 'human', 'human'], 1);
    useGame.setState({ state, history: [] });
    for (const w of upkeepWorkers(state).slice(0, 2)) {
      expect(useGame.getState().state?.pending).toMatchObject({ workerId: w.id });
      store.act({ type: 'upkeep', choice: 'pay' });
    }
    expect(useGame.getState().error).toBeNull();
    store.undo();
    expect(useGame.getState().state).toBe(state);
  });
});
