import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from './types';
import {
  choose,
  locationOptions,
  newGame,
  passAll,
  place,
  placeActions,
  res,
  setResources,
  setWorker,
  turnTo,
} from './testing';

const CITY = ['chancery', 'underground', 'commissariat', 'cityHall'];
const start = () => turnTo(newGame(), 0);
const cityPlacements = (s: GameState) => placeActions(s).filter((a) => CITY.includes(a.location));
const copyTargets = (s: GameState) =>
  locationOptions(s).flatMap((o) => (o.kind === 'copy' ? [o.location] : []));

describe('Вход в Город', () => {
  it('Базово стоит 1 золото, платится при выставлении рабочего в Город', () => {
    const log: GameEvent[] = [];
    const s = place(start(), 'chancery', 1, { log });
    expect(res(s, 0).gold).toBe(1);
    expect(log).toContainEqual({ type: 'cityEntryPaid', player: 0, price: { gold: 1 } });
  });

  it('Без золота на вход в Город не выставить', () => {
    const s = setResources(start(), 0, { gold: 0 });
    expect(cityPlacements(s)).toEqual([]);
  });

  it('Аристократ входит бесплатно', () => {
    let s = setResources(start(), 0, { gold: 0 });
    s = setWorker(s, 'p0w0', { profession: 'aristocrat' });
    expect(cityPlacements(s).length).toBeGreaterThan(0);
    s = place(s, 'chancery', 1, { workerId: 'p0w0' });
    expect(res(s, 0).gold).toBe(0);
  });
});

describe('Подполье', () => {
  it('Автор 23.11: копирование бесплатно — платится только вход в Город', () => {
    let s = place(start(), 'underground', 1);
    s = choose(s, { kind: 'copy', location: 'mine', slot: 1 });
    expect(res(s, 0).gold).toBe(2 - 1 + 3);
  });

  it('Можно скопировать занятый первый слот', () => {
    let s = place(start(), 'mine', 1);
    s = place(s, 'underground', 1);
    s = choose(s, { kind: 'copy', location: 'mine', slot: 1 });
    expect(res(s, 1).gold).toBe(2 - 1 + 3);
  });

  it('Копирование не считается посещением: копилка Логова всё равно растёт', () => {
    let s = place(start(), 'underground', 1);
    s = choose(s, { kind: 'copy', location: 'lair', slot: 1 });
    expect(res(s, 0).ore).toBe(1);
    s = passAll(s);
    expect(s.lair.stash).toBe(1);
  });

  it('Первый слот (автор 24.11): только действия Леса и Долины', () => {
    const targets = copyTargets(place(start(), 'underground', 1));
    expect(targets).toContain('mine');
    expect(targets).toContain('tavern');
    expect(targets.some((t) => CITY.includes(t))).toBe(false);
  });

  it('Автор 23.11: копировать можно и без золота после входа', () => {
    const s = place(setResources(start(), 0, { gold: 1 }), 'underground', 1);
    expect(s.pending?.kind).toBe('locationAction');
    expect(res(s, 0).gold).toBe(0);
  });
});
