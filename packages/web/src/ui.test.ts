import { createRandomBot } from '@vampire/bots';
import {
  applyAction,
  createGame,
  getLegalActions,
  getObservation,
  isTerminal,
  NEW_RULES,
  type Observation,
} from '@vampire/core';
import { REGION_ORDER } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { actionLabel, decisionTitle, rulerTokens } from './labels';
import { SEATS } from './screenCheck';
import { useGame } from './store';
import { screenView } from './view';

describe('Интерфейс: хранилище и подписи', () => {
  it('Партия «человек + боты» доигрывается; у каждого хода и решения есть подпись', () => {
    const store = useGame.getState();
    store.start(['human', 'random-grouped', 'random-grouped'], 7);
    let steps = 0;
    while (!isTerminal(useGame.getState().state!) && steps < 5000) {
      const s = useGame.getState().state!;
      expect(decisionTitle(s)).not.toBe('');
      const legal = getLegalActions(s);
      for (const a of legal) expect(actionLabel(s, a)).toBeTruthy();
      if (!useGame.getState().botStep()) useGame.getState().act(legal[0]!);
      expect(useGame.getState().error).toBeNull();
      steps++;
    }
    expect(isTerminal(useGame.getState().state!)).toBe(true);
    expect(useGame.getState().log.some((l) => l.text.includes('Партия окончена'))).toBe(true);
  });

  it('Отмена возвращает к моменту перед последним ходом человека, вместе с ходами ботов', () => {
    const store = useGame.getState();
    store.start(['human', 'random-grouped', 'random-grouped'], 3);
    // Доходим до хода человека.
    while (useGame.getState().botStep()) {
      /* боты ходят */
    }
    const before = useGame.getState().state!;
    const logBefore = useGame.getState().log.length;
    useGame.getState().act(getLegalActions(before)[0]!);
    while (useGame.getState().botStep()) {
      /* ответные ходы ботов */
    }
    expect(useGame.getState().canUndo()).toBe(true);
    useGame.getState().undo();
    expect(useGame.getState().state).toBe(before);
    expect(useGame.getState().log).toHaveLength(logBefore);
  });
});

it('Табличка Правителя: открытый жетон, закрытые и прибавка указа отдельно (п. 117, 120)', () => {
  const texts = (ruler: Partial<NonNullable<Observation['ruler']>>) =>
    rulerTokens(
      {
        ruler: {
          vp: 0,
          won: false,
          presence: 'valley',
          strength: { forest: 0, valley: 2, city: 0 },
          token: { valley: 2 },
          ...ruler,
        },
      },
      'valley',
    ).map((t) => t.text);
  expect(texts({ hidden: { valley: null } })).toEqual(['2', '?']);
  expect(texts({ hidden: { valley: null }, decree: 'garrison' })).toEqual(['2', '?', '?']);
  const militia = { decree: 'militia' as const, strength: { forest: 0, valley: 3, city: 0 } };
  expect(texts({ ...militia, hidden: { valley: null } })).toEqual(['2', '?', '+1']);
  // Подсмотренный Фонарщиком и уже вскрытый в бою — числом; сброшенный — не показан.
  expect(texts({ ...militia, hidden: { valley: 1 } })).toEqual(['2', '1', '+1']);
  expect(texts({ ...militia, strength: { forest: 0, valley: 4, city: 0 } })).toEqual([
    '2',
    '1',
    '+1',
  ]);
  expect(texts({})).toEqual(['2']);
});

describe('Сила под треком региона', () => {
  it('сила рабочих и бонусы в сумме дают всю силу игрока до жетонов боя', () => {
    let state = createGame({ playerCount: 3, rules: NEW_RULES }, 5);
    const bot = createRandomBot(5);
    let mixed = 0;
    while (!isTerminal(state)) {
      if (!state.combat?.revealed) {
        const { strengths } = screenView(state, SEATS, null, null);
        for (const region of REGION_ORDER)
          for (const row of strengths?.[region] ?? []) {
            const tokens = state.powerTokens
              .filter((t) => t.owner === row.player && t.region === region)
              .reduce((sum, t) => sum + t.count, 0);
            expect(row.workers + tokens + row.crypts + row.commissariat).toBe(row.strength);
            if (row.workers !== row.strength) mixed++;
          }
      }
      const observation = getObservation(state, state.pending!.player);
      state = applyAction(state, bot.chooseAction(observation, getLegalActions(state))).state;
    }
    expect(mixed).toBeGreaterThan(0);
  });
});
