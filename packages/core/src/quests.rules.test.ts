/** Квесты компромата (эксперимент автора 29.11, docs/kompromat/spec.md). */
import {
  QUEST_CARDS,
  QUEST_START_CARDS,
  QUEST_UPGRADE_COST,
  type QuestCondition,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { createGame, getLegalActions, getObservation } from './engine';
import { determinize } from './determinize';
import { findInvariantViolations } from './invariants';
import { questConditionMet, questLevel, questReward, questTierReached } from './quests';
import { act, choose, edit, newGame, place, res, setResources, turnTo } from './testing';
import type { Action, GameState } from './types';
import { getScores } from './scores';

const quests = () => turnTo(newGame(), 0);
const met = (s: GameState, cond: QuestCondition, player = 0) => questConditionMet(s, player, cond);

describe('Квесты компромата: карты = компромат', () => {
  it('полученный компромат — карта в руке; 40 разных карт; на старте по случайной карте (квесты — часть правил)', () => {
    const g = createGame({}, 1);
    expect(new Set([...(g.quests?.deck ?? []), ...(g.quests?.hands.flat() ?? [])]).size).toBe(
      QUEST_CARDS.length,
    );
    expect(g.quests?.hands.map((h) => h.length)).toEqual([1, 1, 1].map(() => QUEST_START_CARDS));
    expect(g.players.map((p) => p.resources.compromat)).toEqual(
      [1, 1, 1].map(() => QUEST_START_CARDS),
    );
    const s = place(quests(), 'market', 2);
    // Тестовая партия начинается без стартовых карт (testing.newGame).
    expect(res(s, 0).compromat).toBe(1);
    expect(s.quests?.hands[0]).toHaveLength(1);
    expect(findInvariantViolations(s)).toEqual([]);
  });

  it('потраченный компромат: игрок сам выбирает, какие карты сбросить', () => {
    let s = setResources(quests(), 0, { gold: 5, compromat: 2 });
    const hand = [...(s.quests?.hands[0] ?? [])];
    s = place(s, 'chancery', 1);
    s = choose(s, { kind: 'chancery', conversions: [{ to: 'goldBlood', gold: 4, blood: 0 }] });
    expect(s.pending).toEqual({ kind: 'questDiscard', player: 0 });
    expect(getLegalActions(s)).toEqual(hand.map((card) => ({ type: 'questDiscard', card })));
    s = act(s, { type: 'questDiscard', card: hand[1] as string });
    expect(s.quests?.hands[0]).toEqual([hand[0]]);
    expect(s.quests?.discard).toEqual([hand[1]]);
    expect(res(s, 0).compromat).toBe(1);
  });

  it('соперник видит только размер руки; детерминизация раскладывает невидимые карты', () => {
    let s = setResources(setResources(quests(), 0, { compromat: 2 }), 1, { compromat: 3 });
    s = setResources(s, 2, { compromat: 0 });
    const obs = getObservation(s, 0);
    expect(obs.quests?.hand).toEqual(s.quests?.hands[0]);
    expect(obs.quests?.handSizes).toEqual([2, 3, 0]);
    expect(JSON.stringify(obs)).not.toContain(JSON.stringify(s.quests?.hands[1]));
    const d = determinize(obs, 7);
    expect(d.quests?.hands.map((h) => h.length)).toEqual([2, 3, 0]);
    expect(d.quests?.hands[0]).toEqual(s.quests?.hands[0]);
  });

  it('партия случайными ходами доходит до конца: раскладка квестов, инварианты целы', () => {
    for (const seed of [1, 2, 3]) {
      // Раскладка квестов — в конце 6-го раунда; Правитель у случайных ходов выиграл бы раньше.
      let s = createGame({ rules: { conflictModel: 'tokens' } }, seed);
      let rng = seed;
      for (let i = 0; i < 5000 && s.phase !== 'gameOver'; i++) {
        const legal = getLegalActions(s);
        rng = (rng * 1103515245 + 12345) % 2147483648;
        s = act(s, legal[rng % legal.length] as Action);
      }
      expect(s.phase).toBe('gameOver');
      expect(s.quests?.done).toEqual([true, true, true]);
    }
  });
});

describe('Квесты компромата: уровни и награды', () => {
  it('уровень по числу вложенных карт (автор 29.11: II — 1 компромат, III — 2)', () => {
    expect(QUEST_UPGRADE_COST).toEqual({ 2: 1, 3: 2 });
    expect([0, 1, 2, 3].map(questLevel)).toEqual([1, 2, 3, 3]);
  });

  it('засчитывается высший выполненный уровень не выше вложенного', () => {
    // q19: 5 / 10 / 15 золота.
    const s = setResources(quests(), 0, { gold: 12 });
    expect(questTierReached(s, 0, { quest: 'q19', upgrades: [] })).toBe(1);
    expect(questTierReached(s, 0, { quest: 'q19', upgrades: ['q01'] })).toBe(2);
    expect(questTierReached(s, 0, { quest: 'q19', upgrades: ['q01', 'q02'] })).toBe(2);
    expect(
      questTierReached(setResources(s, 0, { gold: 1 }), 0, { quest: 'q19', upgrades: [] }),
    ).toBe(0);
  });

  it('раскладка в конце: квест + улучшение, награда уровня II — 1 ПО', () => {
    let s = setResources(quests(), 0, { gold: 12, compromat: 2 });
    const [a, b] = s.quests?.hands[0] ?? [];
    s = edit(s, (d) => {
      // Квест q19 (золото 5 / 10 / 15) и одна карта-улучшение.
      d.quests!.hands[0] = ['q19', b as string];
      d.quests!.deck = d.quests!.deck.filter((x) => x !== 'q19').concat(a as string);
      d.phase = 'upkeep';
      d.tasks = [{ t: 'endGame' }];
      d.pending = { kind: 'questScoring', player: 0 };
    });
    s = act(s, { type: 'questScoring', op: 'quest', card: 'q19' });
    expect(getLegalActions(s)).toContainEqual({
      type: 'questScoring',
      op: 'upgrade',
      quest: 0,
      card: b,
    });
    // Последняя карта вложена — раскладка закончена сама, партия окончена.
    s = act(s, { type: 'questScoring', op: 'upgrade', quest: 0, card: b as string });
    expect(s.phase).toBe('gameOver');
    expect(s.players[0]?.questVp).toBe(questReward('q19', 2).vp);
    expect(getScores(s)[0]?.questVp).toBe(questReward('q19', 2).vp);
  });
});

describe('Квесты компромата: убрать выложенный квест (автор 30.11, п. 79)', () => {
  it('квест снимается, его карта и карты оплаты снова в руке, награды нет', () => {
    let s = setResources(quests(), 0, { gold: 12, compromat: 2 });
    const [a, b] = s.quests?.hands[0] ?? [];
    s = edit(s, (d) => {
      d.quests!.hands[0] = ['q19', b as string];
      d.quests!.deck = d.quests!.deck.filter((x) => x !== 'q19').concat(a as string);
      d.phase = 'upkeep';
      d.tasks = [{ t: 'endGame' }];
      d.pending = { kind: 'questScoring', player: 0 };
    });
    s = act(s, { type: 'questScoring', op: 'quest', card: 'q19' });
    s = act(s, { type: 'questScoring', op: 'remove', quest: 0 });
    expect(s.quests?.scored[0]).toEqual([]);
    expect(getLegalActions(s)).toContainEqual({ type: 'questScoring', op: 'quest', card: 'q19' });
    s = act(s, { type: 'questScoring', op: 'done' });
    expect(s.players[0]?.questVp).toBe(0);
  });
});

describe('Квесты компромата: вложение без выгоды (автор 30.11, п. 78)', () => {
  it('в квест нельзя вложить карту, если ни один уровень выше оплаченного не выполнен', () => {
    let s = setResources(quests(), 0, { gold: 0, compromat: 2 });
    const [a, b] = s.quests?.hands[0] ?? [];
    s = edit(s, (d) => {
      // Квест q19 (золото) без золота: уровни выше I не выполнены.
      d.quests!.hands[0] = ['q19', b as string];
      d.quests!.deck = d.quests!.deck.filter((x) => x !== 'q19').concat(a as string);
      d.phase = 'upkeep';
      d.tasks = [{ t: 'endGame' }];
      d.pending = { kind: 'questScoring', player: 0 };
    });
    s = act(s, { type: 'questScoring', op: 'quest', card: 'q19' });
    expect(getLegalActions(s).some((x) => x.type === 'questScoring' && x.op === 'upgrade')).toBe(
      false,
    );
  });
});

describe('Квесты компромата: условия', () => {
  it('у каждого квеста три уровня с наградой, условия проверяются без ошибок', () => {
    const s = quests();
    expect(QUEST_CARDS).toHaveLength(44);
    for (const q of QUEST_CARDS) {
      for (const t of [1, 2, 3] as const) {
        const r = questReward(q.id, t);
        expect((r.prestige ?? 0) + (r.vp ?? 0)).toBeGreaterThan(0);
      }
    }
    for (const q of QUEST_CARDS) {
      for (const t of q.tiers) expect(typeof met(s, t.condition)).toBe('boolean');
    }
  });

  it('влияние: минус, равенство, лидерство, пара полюсов', () => {
    const s = edit(quests(), (d) => {
      d.players[0]!.influence = { forest: 6, valley: 5, city: -4 };
      d.players[1]!.influence = { forest: 6, valley: 1, city: 0 };
      d.players[2]!.influence = { forest: 0, valley: 0, city: 2 };
    });
    expect(met(s, { kind: 'influence', max: -4, count: 1 })).toBe(true);
    expect(met(s, { kind: 'influence', min: 'max', count: 1 })).toBe(true);
    expect(met(s, { kind: 'equalInfluence', count: 2, min: 0 })).toBe(false);
    expect(met(s, { kind: 'influenceRank', dir: 'above', vs: 'all', strict: true, count: 1 })).toBe(
      true,
    ); // Долина 5 > 1 и 0
    expect(met(s, { kind: 'influenceRank', dir: 'above', vs: 'all', strict: true, count: 2 })).toBe(
      false,
    ); // в Лесу 6 = 6
    expect(
      met(s, { kind: 'influencePair', high: 6, low: -4, highRegions: ['forest', 'valley'] }),
    ).toBe(true);
    expect(met(s, { kind: 'influenceRank', dir: 'below', vs: 'all', strict: true, count: 1 })).toBe(
      true,
    ); // Город −4 меньше всех
  });

  it('здания: Склепы у одной локации Города, монументы, двойные участки', () => {
    const s = edit(quests(), (d) => {
      d.buildings.push(
        { type: 'crypt', owner: 0, region: 'city', plot: 'city-underground-chancery' },
        { type: 'crypt', owner: 0, region: 'city', plot: 'city-chancery-commissariat' },
        { type: 'crypt', owner: 0, region: 'city', plot: 'city-chancery-cityHall' },
        { type: 'citadel', owner: 0, region: 'forest', plot: null },
        { type: 'obelisk', owner: 0, region: 'forest', plot: null },
      );
    });
    expect(met(s, { kind: 'adjacentToLocation', of: 'crypt', min: 3, region: 'city' })).toBe(true);
    expect(met(s, { kind: 'monuments', both: true, sameRegion: true })).toBe(true);
    expect(met(s, { kind: 'doublePlots', min: 3, oneRegion: true })).toBe(true);
    expect(met(s, { kind: 'buildings', of: 'regular', min: 3, per: 'regionsWithAny' })).toBe(false);
  });

  it('рабочие: профессии и содержание персонажей', () => {
    const s = edit(quests(), (d) => {
      const set = (
        id: string,
        character: 'bloodsucker' | 'storekeeper' | 'tactician',
        prof: 'spy' | 'guard',
      ) => {
        const w = d.workers.find((x) => x.id === id)!;
        w.character = character;
        w.profession = prof;
      };
      set('p0w0', 'bloodsucker', 'spy');
      set('p0w1', 'storekeeper', 'spy');
      set('p0w2', 'tactician', 'guard');
    });
    expect(met(s, { kind: 'upkeep', exactSet: [0, 1, 3] })).toBe(true);
    expect(met(s, { kind: 'professions', profession: 'spy', min: 2 })).toBe(true);
    expect(met(s, { kind: 'professions', distinct: 3 })).toBe(false);
    expect(met(s, { kind: 'upgraded', min: 3 })).toBe(true);
  });

  it('ресурсы: остатки и сравнение с соперниками', () => {
    let s = setResources(quests(), 0, { gold: 0, ore: 0, blood: 0 });
    expect(
      met(s, { kind: 'resources', gold: { max: 0 }, ore: { max: 0 }, blood: { max: 0 } }),
    ).toBe(true);
    s = setResources(setResources(s, 1, { ore: 1 }), 0, { ore: 1 });
    expect(met(s, { kind: 'resourceRank', res: 'ore', vs: 'some', strict: false })).toBe(true);
    expect(met(s, { kind: 'resourceRank', res: 'ore', vs: 'all', strict: true })).toBe(false);
  });

  it('новые виды (автор 29.11): престиж, первенство, Шпиль, отметка −3, бонусы, сумма, соседство', () => {
    const s = edit(setResources(quests(), 0, { compromat: 3 }), (d) => {
      const p = d.players[0]!;
      p.prestige = 33;
      p.bonusVp = 2;
      p.undergroundStrength.forest = 1;
      p.trackBoostsTaken = ['forest-2', 'city-2', 'city-4', 'city-7', 'valley--3'];
      p.influence = { forest: 6, valley: 4, city: 3 };
      d.firstToMax = { forest: 0 };
      d.buildings.push(
        { type: 'crypt', owner: 0, region: 'forest', plot: 'forest-mine' },
        { type: 'abbey', owner: 1, region: 'forest', plot: 'forest-mine-lair' },
      );
    });
    expect(met(s, { kind: 'prestige', min: 33 })).toBe(true);
    expect(met(s, { kind: 'firstTokens', min: 1 })).toBe(true);
    expect(met(s, { kind: 'firstTokens', min: 1, region: 'city' })).toBe(false);
    expect(met(s, { kind: 'spireVp', min: 2 })).toBe(true);
    expect(met(s, { kind: 'undergroundStrength', min: 2 })).toBe(false);
    // Отметка снизу (valley--3) бонусом позиции не считается.
    expect(met(s, { kind: 'trackBoosts', regions: 2 })).toBe(true);
    expect(met(s, { kind: 'trackBoosts', regions: 3 })).toBe(false);
    expect(met(s, { kind: 'trackBoosts', allIn: 'city' })).toBe(true);
    expect(met(s, { kind: 'influenceSum', min: 13 })).toBe(true);
    expect(met(s, { kind: 'resources', compromat: { min: 3 } })).toBe(true);
    expect(met(s, { kind: 'rivalNeighbours', min: 1 })).toBe(true); // оба у Рудника
    expect(met(s, { kind: 'rivalNeighbours', min: 2 })).toBe(false);
  });
});
