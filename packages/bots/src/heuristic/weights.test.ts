import { createGame, type GameState } from '@vampire/core';
import { BUILDINGS } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { futureShare, playerValue } from './evaluate';
import { CHARACTER_EFFECT_VP, SENIORITY_GAIN, effectVp } from './characterValues';
import { WEIGHTS, WEIGHTS_ARISTO, WEIGHTS_PREV, WEIGHTS_V7 } from './weights';

const withCrypts = (s: GameState, n: number): GameState => ({
  ...s,
  buildings: Array.from({ length: n }, (_, i) => ({
    type: 'crypt' as const,
    owner: 0,
    region: 'forest' as const,
    plot: ['forest-mine', 'forest-lair', 'forest-witchCircle'][i] ?? 'forest-mine',
  })),
});

/** Первый рабочий игрока 0 — с персонажем и выбранной профессией. */
const withWorker = (s: GameState, profession: 'aristocrat' | 'guard'): GameState => ({
  ...s,
  workers: s.workers.map((w) =>
    w.id === 'p0w0' ? { ...w, character: 'bloodsucker', profession } : w,
  ),
});

describe('Находки агентов в оценке бота (22.11)', () => {
  it('Цепочка Склепов: по умолчанию второй Склеп ценнее на долю обещанного третьего (8 престижа)', () => {
    const s = createGame({}, 1);
    const gain = (w: typeof WEIGHTS) =>
      playerValue(withCrypts(s, 2), 0, w) - playerValue(withCrypts(s, 1), 0, w);
    const third = BUILDINGS.crypt.prestige[2] ?? 0;
    const second = BUILDINGS.crypt.prestige[1] ?? 0;
    // Обещание растёт с престижа второго Склепа до престижа третьего (с долей оставшейся партии).
    const w = WEIGHTS;
    const expected = w.buildingChain * futureShare(s) * (third - second) * w.prestigeVp;
    expect(gain(w) - gain({ ...WEIGHTS, buildingChain: 0 })).toBeCloseTo(expected, 6);
    expect(gain(WEIGHTS)).toBeGreaterThan(gain(WEIGHTS_PREV));
  });

  it('Аристократ ценнее другой профессии, когда вход в Город подорожал', () => {
    const base = createGame({}, 1);
    // «Городская пошлина» дважды: вход дороже на 2.
    const raised: GameState = { ...base, ruler: { ...base.ruler!, cityToll: 2 } };
    const edge = (s: GameState) =>
      playerValue(withWorker(s, 'aristocrat'), 0, WEIGHTS_ARISTO) -
      playerValue(withWorker(s, 'guard'), 0, WEIGHTS_ARISTO);
    expect(edge(base)).toBeGreaterThan(0);
    expect(edge(raised)).toBeGreaterThan(edge(base));
    // Без веса Аристократ не отличается от Стража.
    const plain = (s: GameState) =>
      playerValue(withWorker(s, 'aristocrat'), 0, WEIGHTS) -
      playerValue(withWorker(s, 'guard'), 0, WEIGHTS);
    expect(plain(raised)).toBeCloseTo(0, 6);
  });
});

describe('Посчитанные цены (31.12, docs/balance/resource-value.md)', () => {
  const withOre = (n: number): GameState => {
    const s = createGame({}, 1);
    return {
      ...s,
      players: s.players.map((p, i) =>
        i === 0 ? { ...p, resources: { ...p.resources, ore: n } } : p,
      ),
    };
  };
  const step = (n: number, w = WEIGHTS) =>
    playerValue(withOre(n + 1), 0, w) - playerValue(withOre(n), 0, w);

  it('Руда сверх нужного запаса дешевле, но не бесплатна; прежний бот ценил любую одинаково', () => {
    const { reserve, surplus } = WEIGHTS.stock.ore;
    expect(step(reserve)).toBeGreaterThan(0);
    expect(step(reserve)).toBeCloseTo(step(reserve - 1) * surplus, 6);
    expect(step(reserve, WEIGHTS_V7)).toBeCloseTo(step(reserve - 1, WEIGHTS_V7), 6);
  });

  it('Карта со стажем стоит сумму того, что даёт; карты прежней колоды — по таблице', () => {
    const price = WEIGHTS.effectPrice!;
    expect(effectVp('renegade2', price)).toBeCloseTo(price.ore + price.power, 6);
    expect(effectVp('oreMiner', price)).toBe(CHARACTER_EFFECT_VP.oreMiner);
    expect(effectVp('renegade2', null)).toBe(CHARACTER_EFFECT_VP.renegade2);
    for (const id of Object.keys(SENIORITY_GAIN) as (keyof typeof SENIORITY_GAIN)[]) {
      expect(effectVp(id, price), id).toBeGreaterThan(0);
    }
  });
});
