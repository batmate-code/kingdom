import {
  DECREES,
  LOCATIONS,
  REGION_ORDER,
  RULER,
  BATTLE_REWARD,
  type LocationId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { determinize } from './determinize';
import { createGame, createGameWithEvents, getObservation, isTerminal } from './engine';
import { findInvariantViolations } from './invariants';
import { hiddenPerRegion, rulerBag, rulerFightsIn, rulerRange } from './ruler';
import { getScores } from './scores';
import {
  act,
  edit,
  moveWorker,
  newGame,
  passAll,
  setProsperity,
  setWorker,
  firstPlaceVp,
} from './testing';
import type { GameEvent, GameState } from './types';

/** Партия с Правителем; указа и присутствия нет, чтобы не мешать проверке боя. */
const ruler = (rules = {}) =>
  edit(
    newGame({ rules: { ruler: true, royalDecree: false, rulerPresence: false, ...rules } }),
    () => {},
  );

const at = (location: LocationId) => ({ kind: 'slot' as const, location, slot: 1 as const });

/** Сила Правителя по регионам для сценария; закрытых жетонов нет (п. 117 — отдельные тесты). */
function strength(s: GameState, forest: number, city = 0): GameState {
  return edit(s, (d) => {
    if (!d.ruler) throw new Error('нет Правителя');
    d.ruler.strength.forest = forest;
    d.ruler.strength.city = city;
    d.ruler.hidden = {};
  });
}

function fight(s: GameState) {
  const log: GameEvent[] = [];
  const after = passAll(s, log);
  const combat = log.find(
    (e): e is Extract<GameEvent, { type: 'combatResolved' }> =>
      e.type === 'combatResolved' && e.region === 'forest',
  );
  return { s: after, log, combat };
}

describe('Правитель в бою v3 (п. 112, пп. 90–91, OQ-67)', () => {
  it('В начале раунда в каждом регионе жетон силы в открытую и в закрытую, очков нет (п. 117)', () => {
    const s = createGame({ rules: { royalDecree: false, rulerPresence: false } }, 3);
    expect(s.ruler?.vp).toBe(0);
    expect(Object.keys(s.ruler?.strength ?? {}).sort()).toEqual([...REGION_ORDER].sort());
    for (const r of REGION_ORDER) {
      expect(RULER.strengthBag).toContain(s.ruler?.strength[r]);
      expect(RULER.strengthBag).toContain(s.ruler?.hidden?.[r]);
    }
    expect(s.ruler?.drawn).toHaveLength(REGION_ORDER.length);
  });

  it('Мешок Правителя: 12 жетонов, 9 единиц и 3 двойки — в среднем 2,5 на регион (п. 118)', () => {
    const count = (v: number) => RULER.strengthBag.filter((t) => t === v).length;
    expect([count(1), count(2)]).toEqual([9, 3]);
    expect(RULER.strengthBag).toHaveLength(12);
  });

  it('Указ мешка добавляет сильные жетоны в мешок раунда (п. 118)', () => {
    expect(rulerBag(undefined)).toEqual([...RULER.strengthBag]);
    expect(rulerBag('veterans')).toEqual([
      ...RULER.strengthBag,
      ...(DECREES.veterans.bagExtra ?? []),
    ]);
    expect(rulerBag('buildTax')).toEqual([...RULER.strengthBag]);
    // При «Ветеранах» жетоны тянутся из мешка с четвёрками: на каких-то seed четвёрка выпадает.
    let fours = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = createGame({}, seed);
      if (s.ruler?.decree !== 'veterans') continue;
      const bag = rulerBag('veterans');
      for (const t of s.ruler.drawn ?? []) expect(bag).toContain(t);
      if (s.ruler.drawn?.includes(4)) fours++;
    }
    expect(fours).toBeGreaterThan(0);
  });

  it('Фигурка Правителя без указа силы не прибавляет (п. 120 отменяет +1 из п. 117)', () => {
    const s = createGame({ rules: { royalDecree: false } }, 4);
    const here = s.ruler?.presence;
    if (!here) throw new Error('нет присутствия');
    expect(s.ruler?.strength[here]).toBe(s.ruler?.token?.[here]);
  });

  it('Закрытый жетон вскрывается в бою: сила = открытая + закрытая (п. 117)', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = edit(s, (d) => {
      if (!d.ruler) return;
      d.ruler.strength.forest = 1;
      d.ruler.hidden = { forest: 2 };
    });
    // Наблюдение: закрытый жетон неизвестен.
    expect(getObservation(s, 0).ruler?.hidden?.forest).toBeNull();
    const { combat } = fight(s);
    expect(combat?.ruler).toMatchObject({ strength: 3, open: 1, hidden: 2 });
  });

  it('Ничья с Правителем после вскрытия закрытого жетона: первого нет (пп. 117, 164)', () => {
    // Игрок 1 (рабочий силы 1, Пустышка) против Правителя 0 открыто + 1 закрыто: 1 на 1.
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = edit(s, (d) => {
      if (!d.ruler) return;
      d.ruler.strength.forest = 0;
      d.ruler.hidden = { forest: 1 };
    });
    const { combat } = fight(s);
    expect(combat).toMatchObject({
      winner: null,
      second: [0],
      ruler: { strength: 1, wins: false },
    });
  });

  it('Переключатель ruler выключен — Правителя, указа и событий нет', () => {
    const { state, events } = createGameWithEvents({ rules: { ruler: false } }, 1);
    expect(state.ruler).toBeNull();
    expect(events.some((e) => e.type === 'decreeRevealed')).toBe(false);
  });

  it('Наблюдение показывает Правителя без закрытых жетонов, determinize берёт их из остатка мешка', () => {
    const s = createGame({}, 5);
    const obs = getObservation(s, 0);
    const { hidden: _h, decreeDeck: _d, ...open } = s.ruler ?? {};
    expect(obs.ruler).toMatchObject(open);
    const fights = REGION_ORDER.filter((r) => rulerFightsIn(s, r));
    for (const r of fights) expect(obs.ruler?.hidden?.[r]).toBeNull();
    const guess = determinize(obs, 7).ruler;
    expect(guess?.strength).toEqual(s.ruler?.strength);
    const bag = rulerBag(s.ruler?.decree);
    const n = hiddenPerRegion(s.ruler?.decree);
    for (const r of fights) {
      expect(guess?.hidden?.[r]).toBeGreaterThanOrEqual(n * Math.min(...bag));
      expect(guess?.hidden?.[r]).toBeLessThanOrEqual(n * Math.max(...bag));
    }
  });

  it('Сильный Правитель берёт 1-е место: награды за бой нет, Правителю +vpPerWin (п. 91)', () => {
    const s = strength(moveWorker(setProsperity(ruler(), 'forest'), 'p0w0', at('mine')), 5);
    const { s: after, combat, log } = fight(s);
    expect(combat?.winner).toBeNull();
    expect(combat?.ruler).toMatchObject({ strength: 5, workers: RULER.workers, wins: true });
    expect(after.players[0]?.bonusVp).toBe(0);
    expect(log.some((e) => e.type === 'rulerVp' && e.reason === 'battle')).toBe(true);
    // Победа в бою + прирост конца раунда.
    expect(after.ruler?.vp).toBe(RULER.vpPerWin + RULER.vpPerRound);
  });

  it('Игрок сильнее Правителя — обычная награда боя (ПО по Процветанию и право стройки, пп. 119, 126)', () => {
    let s = moveWorker(setProsperity(ruler(), 'forest'), 'p0w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: 'spy' });
    const { s: after, combat } = fight(strength(s, 1));
    expect(combat?.winner).toBe(0);
    expect(combat?.ruler?.wins).toBe(false);
    expect(after.players[0]?.bonusVp).toBe(firstPlaceVp(2));
    // Очки Правителя — только конец раунда.
    expect(after.ruler?.vp).toBe(RULER.vpPerRound);
  });

  it('Полная ничья с Правителем (сила и рабочие равны) — победителя нет, очков за победу нет', () => {
    const s = strength(moveWorker(setProsperity(ruler(), 'forest'), 'p0w0', at('mine')), 1); // 1 рабочий силы 1 против 1/1
    const { s: after, combat } = fight(s);
    expect(combat?.winner).toBeNull();
    expect(combat?.ruler?.wins).toBe(false);
    expect(after.players[0]?.bonusVp).toBe(0);
    expect(after.ruler?.vp).toBe(RULER.vpPerRound);
  });

  it('Равная сила: число рабочих не важно — победителя нет (п. 164)', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = moveWorker(s, 'p0w1', { kind: 'starSpot', region: 'forest' });
    const { combat } = fight(strength(s, 2));
    expect(combat?.strengths[0]?.workers).toBe(2);
    expect(combat?.winner).toBeNull();
    expect(combat?.ruler?.wins).toBe(false);
  });

  it('Ничья с Правителем: первого нет, игроку — награда за 2-е место (п. 164)', () => {
    let s = strength(moveWorker(ruler(), 'p0w0', at('mine')), 3);
    const log: GameEvent[] = [];
    while (s.pending?.kind === 'placement') s = act(s, { type: 'pass' });
    // 1 + Выпад 2 = 3, как у Правителя.
    s = act(s, { type: 'combatToken', token: 'plus2' }, log);
    const combat = log.find((e) => e.type === 'combatResolved' && e.region === 'forest');
    expect(combat).toMatchObject({
      winner: null,
      second: [0],
      ruler: { strength: 3, wins: false },
    });
  });

  it('Бой идёт, если в регионе есть хоть один игрок; в пустом регионе Правитель не участвует', () => {
    const empty = fight(strength(ruler(), 5));
    expect(empty.combat?.ruler).toBeNull();
    expect(empty.s.ruler?.vp).toBe(RULER.vpPerRound);
  });

  it('Правитель участвует и в бою Города (п. 112)', () => {
    const city = (Object.keys(LOCATIONS) as LocationId[]).find(
      (l) => LOCATIONS[l].region === 'city',
    ) as LocationId;
    let s = moveWorker(ruler(), 'p0w0', at(city));
    s = strength(s, 0, 5);
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    const e = log.find((x) => x.type === 'combatResolved' && x.region === 'city');
    expect(e && e.type === 'combatResolved' && e.ruler?.wins).toBe(true);
    // OQ-72: 1-е место у Правителя, игрок на 2-м месте всё равно получает награду Города.
    expect(after.players[0]?.resources.compromat).toBe(BATTLE_REWARD.second[0]?.amount); // уровень 1
  });

  it('Порог очков: Правитель побеждает, партия окончена, все проиграли (п. 90)', () => {
    let s = ruler();
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.vp = RULER.vpTarget - RULER.vpPerRound;
    });
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    expect(after.ruler?.won).toBe(true);
    expect(after.ruler?.vp).toBe(RULER.vpTarget);
    expect(log.some((e) => e.type === 'rulerWon')).toBe(true);
    expect(isTerminal(after)).toBe(true);
    expect(after.round).toBe(1);
    expect(findInvariantViolations(after)).toEqual([]);
    expect(getScores(after)).toHaveLength(after.players.length);
  });

  it('Порог, набранный победой в бою, обрывает бой: награды игроку нет', () => {
    let s = strength(moveWorker(setProsperity(ruler(), 'forest'), 'p0w0', at('mine')), 5);
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.vp = RULER.vpTarget - RULER.vpPerWin;
    });
    const { s: after } = fight(s);
    expect(after.ruler?.won).toBe(true);
    expect(isTerminal(after)).toBe(true);
    expect(after.players[0]?.bonusVp).toBe(0);
  });

  it('Случайные партии с Правителем заканчиваются без нарушения инвариантов', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const s = createGame({ playerCount: 2 + (seed % 3) }, seed);
      expect(findInvariantViolations(s)).toEqual([]);
    }
  });
});

describe('Правитель бьётся только в регионе фигурки (п. 123, OQ-75)', () => {
  it('Жетоны силы тянутся только в регион присутствия, в остальных силы нет', () => {
    const s = createGame({ rules: { royalDecree: false } }, 3);
    const here = s.ruler?.presence;
    expect(here).toBeDefined();
    for (const r of REGION_ORDER) {
      expect(rulerFightsIn(s, r)).toBe(r === here);
      if (r === here) {
        expect(RULER.strengthBag).toContain(s.ruler?.strength[r]);
        expect(s.ruler?.hidden?.[r]).toBeDefined();
      } else {
        expect(s.ruler?.strength[r]).toBe(0);
        expect(s.ruler?.hidden?.[r]).toBeUndefined();
      }
    }
    expect(s.ruler?.drawn).toHaveLength(1);
  });

  it('Вне региона фигурки Правитель в бою не участвует', () => {
    let s = moveWorker(ruler({ rulerPresence: true }), 'p0w0', at('mine'));
    s = edit(strength(s, 9), (d) => {
      d.ruler!.presence = 'city';
    });
    const { combat } = fight(s);
    expect(combat?.ruler).toBeNull();
  });

  it('Переключатель «во всех регионах» возвращает прежнее правило', () => {
    const s = createGame({ rules: { royalDecree: false, rulerRegions: 'all' } }, 3);
    for (const r of REGION_ORDER) expect(rulerFightsIn(s, r)).toBe(true);
    expect(s.ruler?.drawn).toHaveLength(REGION_ORDER.length);
  });
});

describe('Возможная сила Правителя (п. 117; автор 01.01)', () => {
  const range = (d: Partial<NonNullable<GameState['ruler']>>) =>
    rulerRange(
      { ruler: { vp: 0, won: false, strength: { forest: 1, valley: 0, city: 0 }, ...d } },
      'forest',
    );
  const closed = { hidden: { forest: null } };

  it('Открытое плюс самый слабый и самый сильный жетон, что ещё в мешке', () => {
    const bag = [...RULER.strengthBag].sort((a, b) => a - b);
    expect(range({ ...closed, drawn: [1] })).toEqual({ min: 1 + bag[0]!, max: 1 + bag.at(-1)! });
    // Все сильные жетоны уже вскрыты — верхняя граница падает.
    const strong = bag.filter((t) => t === bag.at(-1));
    expect(range({ ...closed, drawn: strong })).toEqual({ min: 2, max: 2 });
  });

  it('«Ветераны» добавляют в мешок сильные жетоны, «Усиление гарнизонов» — второй закрытый', () => {
    const top = (bag: number[], n: number) =>
      bag
        .sort((a, b) => b - a)
        .slice(0, n)
        .reduce((s, t) => s + t, 1);
    expect(range({ ...closed, decree: 'veterans' }).max).toBe(top(rulerBag('veterans'), 1));
    expect(range({ ...closed, decree: 'garrison' }).max).toBe(top(rulerBag('garrison'), 2));
  });

  it('Подсмотренный или уже вскрытый жетон — точное число', () => {
    expect(range({ hidden: { forest: 2 } })).toEqual({ min: 3, max: 3 });
    expect(range({ hidden: {} })).toEqual({ min: 1, max: 1 });
  });

  it('Настоящая сила всегда внутри диапазона, который видит игрок', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = createGame({}, seed);
      const region = s.ruler!.presence!;
      const { min, max } = rulerRange(getObservation(s, 0), region);
      const real = s.ruler!.strength[region] + (s.ruler!.hidden![region] ?? 0);
      expect(real).toBeGreaterThanOrEqual(min);
      expect(real).toBeLessThanOrEqual(max);
    }
  });
});
