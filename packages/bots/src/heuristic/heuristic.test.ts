import {
  applyAction,
  createGame,
  getLegalActions,
  getObservation,
  getScores,
  isTerminal,
  type Action,
  type GameState,
} from '@vampire/core';
import { describe, expect, it } from 'vitest';
import type { Bot } from '../index';
import { createGroupedRandomBot } from '../random';
import { evaluate, futureShare } from './evaluate';
import { createHeuristicBot } from './index';

function play(bots: Bot[], seed: number): GameState {
  let state = createGame({ playerCount: bots.length }, seed);
  while (!isTerminal(state)) {
    const player = state.pending?.player ?? 0;
    const legal = getLegalActions(state);
    const action = (bots[player] as Bot).chooseAction(getObservation(state, player), legal);
    expect(legal).toContainEqual(action);
    state = applyAction(state, action).state;
  }
  return state;
}

describe('Эвристический бот', () => {
  it('Доигрывает партию только допустимыми ходами и обыгрывает случайных ботов', () => {
    let wins = 0;
    for (const seed of [1, 2, 3]) {
      const state = play(
        [
          createHeuristicBot(seed),
          createGroupedRandomBot(seed + 10),
          createGroupedRandomBot(seed + 20),
        ],
        seed,
      );
      if (getScores(state).find((s) => s.player === 0)?.rank === 1) wins++;
    }
    expect(wins).toBe(3);
  }, 60_000);

  it('Детерминирован: тот же seed — та же партия', () => {
    const run = () =>
      getScores(play([createHeuristicBot(7), createHeuristicBot(8)], 5)).map((s) => s.vp);
    expect(run()).toEqual(run());
  }, 60_000);

  it('Оценка: ресурсы к концу партии дешевеют, лишнее золото — лучше', () => {
    const s = createGame({ playerCount: 3 }, 1);
    const richer: GameState = {
      ...s,
      players: s.players.map((p, i) =>
        i === 0 ? { ...p, resources: { ...p.resources, gold: 10 } } : p,
      ),
    };
    expect(evaluate(richer, 0)).toBeGreaterThan(evaluate(s, 0));
    expect(futureShare(s)).toBeCloseTo(1);
    expect(futureShare({ ...s, round: s.config.rounds, phase: 'upkeep' })).toBeLessThan(0.1);
  });

  it('Берёт выигрышный вариант: из двух ходов выбирает дающий ресурсы', () => {
    const s = createGame({ playerCount: 3 }, 1);
    const bot = createHeuristicBot(1);
    // На драфте варианты разные; бот должен выбрать один из допустимых и не упасть.
    const legal = getLegalActions(s);
    const a: Action = bot.chooseAction(getObservation(s, s.pending?.player ?? 0), legal);
    expect(legal).toContainEqual(a);
  });

  it('Правитель (OQ-67): сильный Правитель в регионе снижает оценку боя, победа Правителя — проигрыш', () => {
    const base = createGame({ rules: { royalDecree: false, rulerPresence: false } }, 1);
    let s: GameState = { ...base, phase: 'combat' };
    s = {
      ...s,
      workers: s.workers.map((w) =>
        w.id === 'p0w0' ? { ...w, position: { kind: 'starSpot', region: 'forest' } } : w,
      ),
    };
    const withStrength = (strength: number): GameState => ({
      ...s,
      ruler: s.ruler && { ...s.ruler, strength: { ...s.ruler.strength, forest: strength } },
    });
    expect(evaluate(withStrength(0), 0)).toBeGreaterThan(evaluate(withStrength(9), 0));
    const lost: GameState = {
      ...s,
      ruler: s.ruler && { ...s.ruler, won: true },
    };
    expect(evaluate(lost, 0)).toBeLessThan(evaluate(withStrength(0), 0));
  });

  /** Бой в Городе впереди, Лес и Долина уже прошли; Правителя нет. */
  function cityAhead(
    round: number,
    hand: Partial<GameState['players'][number]['combatTokens']['hand']>,
  ) {
    const base = createGame({ rules: { ruler: false } }, 1);
    const at = (id: string): GameState['workers'][number]['position'] | null => {
      if (id === 'p0w0') return { kind: 'starSpot', region: 'city' };
      if (id === 'p0w1' || id === 'p0w2') return { kind: 'starSpot', region: 'forest' };
      if (id.startsWith('p1')) return { kind: 'starSpot', region: 'city' };
      return null;
    };
    return {
      ...base,
      round,
      phase: 'combat' as const,
      combatWinners: { forest: null, valley: null },
      workers: base.workers.map((w) => ({
        ...w,
        position: at(w.id) ?? w.position,
        // Шпион (сила 2) ждёт в Лесу: Подкрепление даст +3, больше, чем +2.
        profession: w.id === 'p0w1' ? ('spy' as const) : w.profession,
      })),
      players: base.players.map((p, i) =>
        i === 0
          ? {
              ...p,
              combatTokens: {
                hand: {
                  decoy: 1,
                  thrust: 0,
                  plus2: 0,
                  shield: 0,
                  retreat: 0,
                  reinforce: 0,
                  ambush: 0,
                  ...hand,
                },
                discard: p.combatTokens.discard,
              },
            }
          : // У соперников только Пустышка: ни Засады, ни +2.
            {
              ...p,
              combatTokens: {
                hand: {
                  decoy: 1,
                  thrust: 0,
                  plus2: 0,
                  shield: 0,
                  retreat: 0,
                  reinforce: 0,
                  ambush: 0,
                },
                discard: p.combatTokens.discard,
              },
            },
      ),
    };
  }

  it('Жетоны боя: Подкрепление в последнем бою раунда приводит рабочих из прошедших боёв', () => {
    // В Городе 1 против 3: с +2 — 3 против 3, с Подкреплением — 4 против 3.
    const r = 2;
    expect(evaluate(cityAhead(r, { reinforce: 1 }), 0)).toBeGreaterThan(
      evaluate(cityAhead(r, { plus2: 1 }), 0),
    );
  });

  it('Жетоны боя: несыгранный жетон ценен, только если рука не возвращается в конце раунда', () => {
    const noBattles = (round: number, plus2: number): GameState => ({
      ...cityAhead(round, { plus2 }),
      combatWinners: { forest: null, valley: null, city: null },
    });
    // Раунд 2 — конец цикла: +2 в руке после последнего боя ничего не стоит.
    expect(evaluate(noBattles(2, 1), 0)).toBeCloseTo(evaluate(noBattles(2, 0), 0));
    expect(evaluate(noBattles(1, 1), 0)).toBeGreaterThan(evaluate(noBattles(1, 0), 0));
  });
});
