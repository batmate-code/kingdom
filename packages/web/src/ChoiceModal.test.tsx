import { createRandomBot } from '@vampire/bots';
import {
  applyAction,
  createGame,
  getLegalActions,
  getObservation,
  NEW_RULES,
  partCost,
  priceText,
  type Action,
  type GameState,
} from '@vampire/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ChoiceModal } from './ChoiceModal';
import { useGame } from './store';

type Part = Extract<Action, { type: 'part' }>;

/** Партия случайных ботов до первой стройки, где на одном участке подходят `count` деталей. */
function untilBuild(count: number, own: boolean): { state: GameState; actions: Part[] } {
  for (let seed = 1; seed < 40; seed++) {
    let state = createGame({ playerCount: 3, rules: NEW_RULES }, seed);
    const bot = createRandomBot(seed);
    while (state.pending) {
      const legal = getLegalActions(state);
      const { player } = state.pending;
      const parts = legal.filter((a): a is Part => a.type === 'part');
      for (const plot of new Set(parts.map((a) => a.choice.plot))) {
        const actions = parts.filter((a) => a.choice.plot === plot);
        const mine = state.sites.some((s) => s.plot === plot && s.owner === player);
        if (actions.length === count && mine === own) return { state, actions };
      }
      state = applyAction(state, bot.chooseAction(getObservation(state, player), legal)).state;
    }
  }
  throw new Error('нет подходящей стройки');
}

const render = (state: GameState, actions: readonly Action[]) =>
  renderToStaticMarkup(
    <ChoiceModal
      state={state}
      actions={actions}
      options={[]}
      viewer={state.pending!.player}
      onStep={() => undefined}
      onPick={() => undefined}
      onPart={() => undefined}
    />,
  );

afterEach(() => useGame.getState().reset());

describe('Стройка: деталь выбирают сразу на сетке (автор 01.01)', () => {
  it('подсвечены все клетки с деталями, которые можно положить, и только они', () => {
    for (const count of [1, 2, 3]) {
      const { state, actions } = untilBuild(count, false);
      const grid = state.players[state.pending!.player]!.faction!.grid;
      const parts = new Set(actions.map((a) => a.choice.part));
      const html = render(state, actions);
      expect(html.match(/aria-label="Взять: /g)).toHaveLength(
        grid.filter((p) => p && parts.has(p)).length,
      );
      // Кнопок «Корпус на участок…» больше нет.
      expect(html).not.toContain('на участок');
    }
  });

  it('на своей недостройке видно, какое здание получится', () => {
    const { state, actions } = untilBuild(2, true);
    expect(render(state, actions).match(/title="Достроится: /g)).toHaveLength(2);
    expect(priceText(partCost(state, actions[0]!.choice))).not.toBe('');
  });

  it('отмена возвращает к выбору детали, а не к выбору клетки', () => {
    const { state, actions } = untilBuild(2, false);
    const store = useGame.getState();
    store.start(['human', 'human', 'human'], 1);
    useGame.setState({ state, history: [] });
    const cell = state.players[state.pending!.player]!.faction!.grid.indexOf(
      actions[0]!.choice.part,
    );
    store.act(actions[0]!);
    expect(useGame.getState().state?.pending?.kind).toBe('takePart');
    store.act({ type: 'takePart', cell });
    expect(useGame.getState().error).toBeNull();
    store.undo();
    expect(useGame.getState().state).toBe(state);
  });
});
