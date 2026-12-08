import {
  BATTLE_CARDS,
  CITY_CARDS,
  CITY_CONFLICT,
  RULER,
  type CitySide,
  type LocationId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { determinize } from './determinize';
import { getLegalActions, getObservation } from './engine';
import { findInvariantViolations } from './invariants';
import { act, edit, moveWorker, newGame, passAll, res, setResources } from './testing';
import type { GameEvent, GameState } from './types';

// Указ и присутствие (этап 4) проверяются отдельно.
const game = () =>
  newGame({ rules: { conflictModel: 'ruler', royalDecree: false, rulerPresence: false } });

const at = (location: LocationId, slot: 1 | 2 = 1) => ({
  kind: 'slot' as const,
  location,
  slot,
});

/** Поставить рабочего в Город на сторону (без выбора — для сценариев боя). */
function inCity(
  s: GameState,
  workerId: string,
  location: LocationId,
  side: CitySide,
  slot: 1 | 2 = 1,
): GameState {
  return edit(moveWorker(s, workerId, at(location, slot)), (d) => {
    const w = d.workers.find((x) => x.id === workerId);
    if (w) w.side = side;
  });
}

/** Карта наград «Дань» и жетоны Правителя на сторонах. */
function cityDeal(s: GameState, gold: number, blue: number): GameState {
  return edit(s, (d) => {
    if (!d.ruler) throw new Error('нет Правителя');
    d.ruler.cityCard = 'tribute';
    d.ruler.cityTokens = { gold, blue };
  });
}

function resolve(s: GameState) {
  const log: GameEvent[] = [];
  const after = passAll(s, log);
  const city = log.find(
    (e): e is Extract<GameEvent, { type: 'cityResolved' }> => e.type === 'cityResolved',
  );
  return { s: after, log, city };
}

describe('Город: две стороны (v2, этап 3; диздок §6, пп. 88, 89, 98–101)', () => {
  it('В начале раунда — открытая карта наград Города и жетоны Правителя на обе стороны (п. 99, OQ-58)', () => {
    const s = game();
    expect(Object.keys(CITY_CARDS)).toContain(s.ruler?.cityCard);
    for (const side of ['gold', 'blue'] as const) {
      expect(CITY_CONFLICT.rulerTokenBag).toContain(s.ruler?.cityTokens[side]);
    }
    // Карта видна всем, жетоны — нет.
    const obs = getObservation(s, 1);
    expect(obs.ruler?.cityCard).toBe(s.ruler?.cityCard);
    expect(obs.ruler?.cityTokens).toEqual({});
    // determinize подставляет жетоны из мешка.
    const guess = determinize(obs, 5);
    expect(CITY_CONFLICT.rulerTokenBag).toContain(guess.ruler?.cityTokens.gold);
  });

  it('Рабочий в Городе — владелец сразу выбирает его сторону (п. 89)', () => {
    let s = moveWorker(game(), 'p0w0', at('cityHall'));
    const player = s.pending?.player ?? 0;
    const log: GameEvent[] = [];
    s = act(s, { type: 'pass' }, log);
    expect(s.pending).toEqual({ kind: 'citySide', player: 0, workerId: 'p0w0' });
    expect(getLegalActions(s)).toEqual([
      { type: 'citySide', side: 'gold' },
      { type: 'citySide', side: 'blue' },
    ]);
    s = act(s, { type: 'citySide', side: 'blue' }, log);
    expect(s.workers.find((w) => w.id === 'p0w0')?.side).toBe('blue');
    expect(log).toContainEqual({
      type: 'citySideChosen',
      player: 0,
      workerId: 'p0w0',
      side: 'blue',
    });
    // Дальше — обычный ход следующего игрока.
    expect(s.pending).toEqual({ kind: 'placement', player: (player + 1) % 3 });
  });

  it('Рабочие одного игрока могут быть на разных сторонах; вне Города стороны нет (п. 89)', () => {
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = inCity(s, 'p0w1', 'chancery', 'blue');
    expect(findInvariantViolations(s)).toEqual([]);
    s = passAll(s);
    expect(s.workers.filter((w) => w.side !== undefined)).toEqual([]);
  });

  it('Перед вскрытием участник с компроматом тайно ставит 0–2 карты за сторону (п. 98)', () => {
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = inCity(s, 'p1w0', 'chancery', 'blue');
    s = setResources(s, 0, { compromat: 3 });
    s = setResources(s, 1, { compromat: 3 });
    s = cityDeal(s, 0, 0);
    // Доиграть до первой ставки.
    while (s.pending && s.pending.kind !== 'cityIntrigue') {
      s = act(
        s,
        s.pending.kind === 'placement' ? { type: 'pass' } : (getLegalActions(s)[0] as never),
      );
    }
    const bidder = s.pending?.player ?? 0;
    const other = 1 - bidder;
    const options = getLegalActions(s);
    expect(options).toContainEqual({ type: 'cityIntrigue', side: 'gold', count: 0 });
    expect(options).toContainEqual({
      type: 'cityIntrigue',
      side: 'blue',
      count: CITY_CONFLICT.intrigueMax,
    });
    expect(options).not.toContainEqual({
      type: 'cityIntrigue',
      side: 'blue',
      count: CITY_CONFLICT.intrigueMax + 1,
    });
    const log: GameEvent[] = [];
    s = act(s, { type: 'cityIntrigue', side: 'blue', count: 2 }, log);
    // Событие не называет ставку; соперник (ставит следующим) её не видит, сам игрок — видит.
    expect(log).toContainEqual({ type: 'cityIntriguePlayed', player: bidder });
    expect(s.pending).toEqual({ kind: 'cityIntrigue', player: other });
    expect(getObservation(s, other).combat?.intrigues).toEqual([]);
    expect(getObservation(s, bidder).combat?.intrigues).toEqual([
      { player: bidder, side: 'blue', count: 2 },
    ]);
  });

  it('Побеждает сторона с большей суммой (рабочие + компромат + жетон Правителя); места — по личному вкладу (п. 99)', () => {
    // Жёлтые: p0 — 2 рабочих (сила 2), p1 — 1 рабочий (сила 1). Синие: p2 — 1 рабочий + 2 компромата.
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = inCity(s, 'p0w1', 'chancery', 'gold');
    s = inCity(s, 'p1w0', 'underground', 'gold');
    s = inCity(s, 'p2w0', 'commissariat', 'blue');
    s = edit(s, (d) => {
      d.combat = null;
    });
    s = cityDeal(s, 0, 1);
    s = setResources(s, 2, { compromat: 2 });
    const before = res(s, 1).gold;
    // Синие ставят 2 компромата; остальные без компромата.
    const log: GameEvent[] = [];
    while (s.pending && s.pending.kind !== 'cityIntrigue') {
      s = act(
        s,
        s.pending.kind === 'placement' ? { type: 'pass' } : (getLegalActions(s)[0] as never),
        log,
      );
    }
    s = act(s, { type: 'cityIntrigue', side: 'blue', count: 2 }, log);
    const { s: after, log: rest } = resolve(s);
    log.push(...rest);
    const city = log.find(
      (e): e is Extract<GameEvent, { type: 'cityResolved' }> => e.type === 'cityResolved',
    );
    expect(city?.sides).toEqual([
      { side: 'gold', strength: 3, intrigue: 0, ruler: 0, total: 3 },
      { side: 'blue', strength: 1, intrigue: 2, ruler: 1, total: 4 },
    ]);
    expect(city?.winner).toBe('blue');
    expect(city?.places).toEqual([2]);
    // Компромат потрачен при вскрытии; 1-е место — награда «как в бою».
    expect(res(after, 2).compromat).toBe(0);
    expect(log).toContainEqual(
      expect.objectContaining({ type: 'influenceChanged', player: 2, region: 'city' }),
    );
    // Проигравшая сторона наград не получает.
    expect(res(after, 1).gold).toBeLessThanOrEqual(before);
  });

  it('2-е и 3-е места берут ресурсы с карты наград (п. 99)', () => {
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = inCity(s, 'p0w1', 'chancery', 'gold');
    s = inCity(s, 'p0w2', 'underground', 'gold');
    s = inCity(s, 'p1w0', 'commissariat', 'gold');
    s = inCity(s, 'p1w1', 'cityHall', 'gold', 2);
    s = inCity(s, 'p2w0', 'chancery', 'gold', 2);
    s = cityDeal(s, 0, 0);
    const gold = [0, 1, 2].map((p) => res(s, p).gold);
    const { s: after, city } = resolve(s);
    // Вклад: p0 — 3, p1 — 1 (второй рабочий во втором слоте силы не даёт), p2 — 0.
    expect(city?.places).toEqual([0, 1, 2]);
    const [, second, third] = CITY_CARDS.tribute.places;
    const r2 = second?.[0];
    const r3 = third?.[0];
    if (r2?.kind !== 'resources' || r3?.kind !== 'resources') throw new Error('карта без ресурсов');
    expect(res(after, 1).gold - (gold[1] ?? 0)).toBe(r2.resources.gold);
    expect(res(after, 2).gold - (gold[2] ?? 0)).toBe(r3.resources.gold);
  });

  it('Равенство сумм сторон — победа Правителя: очки ему, наград нет (п. 101)', () => {
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = inCity(s, 'p1w0', 'chancery', 'blue');
    s = cityDeal(s, 2, 2);
    const log: GameEvent[] = [];
    const { city } = resolve(s);
    passAll(s, log);
    expect(city?.winner).toBe('ruler');
    expect(city?.places).toEqual([]);
    expect(log).toContainEqual({
      type: 'rulerVp',
      vp: RULER.vpPerWin,
      total: expect.any(Number),
      reason: 'battle',
    });
  });

  it('В пустом Городе конфликта нет: Правитель очков не получает (OQ-62)', () => {
    const s = cityDeal(game(), 1, 1);
    const { log, city } = resolve(s);
    expect(city).toBeUndefined();
    // Очки за конфликты — только за Лес и Долину, где Правитель взял первое место.
    const rulerFirsts = log.filter((e) => e.type === 'battleResolved' && e.places[0] === 'ruler');
    expect(log.filter((e) => e.type === 'rulerVp' && e.reason === 'battle')).toHaveLength(
      rulerFirsts.length,
    );
  });

  it('Жетоны Правителя и чужие ставки открываются только при вскрытии', () => {
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = cityDeal(s, 3, 0);
    const { s: after } = resolve(s);
    expect(getObservation(after, 1).ruler?.cityTokens).toEqual({});
    // После вскрытия (до конца раунда) жетоны видны всем.
    let mid = s;
    while (mid.pending && !mid.ruler?.revealed.includes('city')) {
      mid = act(
        mid,
        mid.pending.kind === 'placement' ? { type: 'pass' } : (getLegalActions(mid)[0] as never),
      );
    }
    expect(getObservation(mid, 1).ruler?.cityTokens).toEqual({ gold: 3, blue: 0 });
  });

  it('Личные бонусы (жетоны силы) идут на сторону, где у игрока больше силы рабочих (OQ-61)', () => {
    let s = inCity(game(), 'p0w0', 'cityHall', 'gold');
    s = inCity(s, 'p0w1', 'chancery', 'blue');
    s = inCity(s, 'p0w2', 'underground', 'blue');
    s = edit(s, (d) => {
      d.powerTokens.push({ owner: 0, region: 'city', count: 2 });
    });
    s = cityDeal(s, 0, 0);
    const { city } = resolve(s);
    expect(city?.sides.map((x) => x.strength)).toEqual([1, 4]);
  });
});

describe('Карты битвы Леса и Долины: награда 3-го места (п. 99)', () => {
  it('У каждой карты битвы — награды за три места', () => {
    for (const card of Object.values(BATTLE_CARDS)) expect(card.places).toHaveLength(3);
  });
});
