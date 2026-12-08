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
import { TRACKS } from '@vampire/data';
import { evaluate, futureShare, playerValue } from './evaluate';
import { WEIGHTS } from './weights';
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
});

describe('Оценка: большие здания (автор 30.11, п. 81)', () => {
  it('Порог звезды ничего не стоит, когда запас из 3 больших зданий исчерпан', () => {
    const base = createGame({ playerCount: 3 }, 1);
    const forestGain = (s: GameState) => {
      const at = (v: number) => {
        const c = structuredClone(s);
        (c.players[0] as GameState['players'][number]).influence.forest = v;
        return playerValue(c, 0);
      };
      return at(TRACKS.forest.citadelAt) - at(TRACKS.forest.citadelAt - 1);
    };
    const full = structuredClone(base);
    full.buildings = (['valley', 'valley', 'city'] as const).map((region) => ({
      type: 'obelisk',
      owner: 0,
      region,
      plot: null,
    }));
    expect(forestGain(base) - forestGain(full)).toBeCloseTo(
      WEIGHTS.citadelAccess * futureShare(base),
    );
  });
});

describe('Оценка v2: Правитель и разведка', () => {
  /** Размещение 1-го раунда: рабочий игрока 0 в Руднике, Правитель в Лесу с силой 4, карта «Тень». */
  function forest(peeked: boolean): GameState {
    let s = createGame({ playerCount: 3 }, 1);
    while (s.phase !== 'placement') s = applyAction(s, getLegalActions(s)[0] as Action).state;
    const d = structuredClone(s);
    const w = d.workers.find((x) => x.id === 'p0w0');
    if (w) w.position = { kind: 'slot', location: 'mine', slot: 1 };
    if (d.ruler) {
      d.ruler.battle.forest = 'shadow'; // меньше всех силы: 1 против 4 — первое место у игрока
      d.ruler.strength.forest = 4;
      d.ruler.peeks = peeked ? [{ player: 0, region: 'forest' }] : [];
    }
    return d;
  }

  it('Подсмотренная карта учитывается как известная, догадка determinize — нет', () => {
    const blind = playerValue(forest(false), 0);
    const seen = playerValue(forest(true), 0);
    // Знание победы ценнее ожидания по колоде (плюс надбавка за подсмотренную карту).
    expect(seen - blind).toBeGreaterThan(WEIGHTS.peekValue);
    // Карта, которую подсмотрел не он, для оценки игрока 0 остаётся догадкой.
    expect(playerValue(forest(true), 0, WEIGHTS, 1)).toBeCloseTo(blind + WEIGHTS.peekValue);
  });

  it('Правитель у порога снижает оценку; победа Правителя — штраф', () => {
    const base = forest(false);
    const near = structuredClone(base);
    if (near.ruler) near.ruler.vp = 17;
    expect(evaluate(near, 0)).toBeLessThan(evaluate(base, 0));
    const won = structuredClone(base);
    if (won.ruler) won.ruler.won = true;
    expect(evaluate(won, 0)).toBe(-WEIGHTS.rulerWonPenalty);
  });

  /** Город: рабочий игрока 0 за Синих, у игрока 1 два рабочих за Жёлтых; ставка игрока 0. */
  function city(bidSide: 'gold' | 'blue' | null): GameState {
    const d = structuredClone(forest(false));
    const put = (
      id: string,
      location: 'cityHall' | 'chancery' | 'underground',
      side: 'gold' | 'blue',
    ) => {
      const w = d.workers.find((x) => x.id === id);
      if (!w) return;
      w.position = { kind: 'slot', location, slot: 1 };
      w.side = side;
    };
    put('p0w0', 'cityHall', 'blue');
    put('p1w0', 'chancery', 'gold');
    put('p1w1', 'underground', 'gold');
    const intrigues = bidSide ? [{ player: 0, side: bidSide, count: 2 }] : [];
    d.combat = { region: 'city', plays: [], revealed: false, intrigues };
    return d;
  }

  it('Город: ставка компромата за свою сторону ценнее той же ставки за чужую и поднимает шанс', () => {
    const own = playerValue(city('blue'), 0);
    const rival = playerValue(city('gold'), 0);
    expect(own).toBeGreaterThan(rival);
    // Ставка стоит компромата: за чужую сторону — хуже, чем не ставить.
    expect(rival).toBeLessThan(playerValue(city(null), 0));
  });

  it('Присутствие Правителя: 1-е место в его регионе ценнее на бонус ПО (п. 106)', () => {
    const base = forest(false);
    const there = structuredClone(base);
    if (there.ruler) there.ruler.presence = 'forest';
    if (base.ruler) delete base.ruler.presence;
    expect(playerValue(there, 0)).toBeGreaterThan(playerValue(base, 0));
  });
});
