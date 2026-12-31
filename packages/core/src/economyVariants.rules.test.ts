import { describe, expect, it } from 'vitest';
import { LOCATIONS } from '@vampire/data';
import { cityEntryPrice } from './economy';
import { createGame } from './engine';
import type { GameEvent } from './types';
import { choose, edit, newGame, place, placeActions, res, setResources, turnTo } from './testing';

describe('Правила автора 23.11: старт, вход в Город', () => {
  it('по умолчанию (п. 131): вход в Город — 1 золото, участки за руду', () => {
    const s = createGame({}, 1);
    expect(s.config.rules.cityEntryResource).toBe('gold');
    expect(s.config.rules.plotSurcharge).toBe('ore');
    expect(s.config.rules.massBloodToGold).toBe('base');
    expect(res(s, 0)).toMatchObject({ gold: 2, blood: 1 });
  });

  it('Старт (автор 24.11): 2 золота и 1 кровь у каждого игрока', () => {
    const s = createGame({}, 1);
    for (const p of s.players) expect(p.resources).toMatchObject({ gold: 2, blood: 1 });
  });

  it('cityEntryResource=blood: вход в Город платится кровью', () => {
    const s = turnTo(
      setResources(newGame({ rules: { cityEntryResource: 'blood' } }), 0, { gold: 2, blood: 1 }),
      0,
    );
    const log: GameEvent[] = [];
    const after = place(s, 'chancery', 1, { log });
    expect(res(after, 0)).toMatchObject({ gold: 2, blood: 0 });
    expect(log).toContainEqual({ type: 'cityEntryPaid', player: 0, price: { blood: 1 } });
  });

  it('cityEntryResource=mixed: база 1 кровь, каждая «Городская пошлина» — +1 золото (правило автора)', () => {
    const base = newGame({ rules: { cityEntryResource: 'mixed', ruler: true } });
    expect(cityEntryPrice(base)).toEqual({ blood: 1 });
    const one = edit(base, (d) => {
      d.ruler!.cityToll = 1;
    });
    expect(cityEntryPrice(one)).toEqual({ blood: 1, gold: 1 });
    const two = edit(base, (d) => {
      d.ruler!.cityToll = 2;
    });
    expect(cityEntryPrice(two)).toEqual({ blood: 1, gold: 2 });
  });

  it('cityEntryResource=mixed: при входе списываются и кровь, и золото; без крови в Город нельзя', () => {
    let s = edit(
      turnTo(newGame({ rules: { cityEntryResource: 'mixed', ruler: true } }), 0),
      (d) => {
        d.ruler!.cityToll = 1;
      },
    );
    s = setResources(s, 0, { gold: 3, blood: 2 });
    const log: GameEvent[] = [];
    const after = place(s, 'chancery', 1, { log });
    expect(res(after, 0)).toMatchObject({ gold: 2, blood: 1 });
    expect(log).toContainEqual({ type: 'cityEntryPaid', player: 0, price: { blood: 1, gold: 1 } });

    const noBlood = setResources(s, 0, { gold: 5, blood: 0 });
    const inCity = placeActions(noBlood).filter((a) => LOCATIONS[a.location].region === 'city');
    expect(inCity).toEqual([]);
  });

  it('massBloodToGold=weak (прежний эксперимент): кровь → золото на 1 хуже, золото → кровь без изменений', () => {
    const weak = (r: { gold: number; blood: number }) =>
      setResources(turnTo(newGame({ rules: { massBloodToGold: 'weak' } }), 0), 0, r);
    let s = choose(place(weak({ gold: 0, blood: 2 }), 'mass', 1), {
      kind: 'mass',
      from: 'blood',
      times: 1,
    });
    expect(res(s, 0)).toMatchObject({ gold: 4, blood: 0 });
    s = choose(place(weak({ gold: 2, blood: 0 }), 'mass', 1), {
      kind: 'mass',
      from: 'gold',
      times: 1,
    });
    expect(res(s, 0)).toMatchObject({ gold: 0, blood: 5 });
  });
});
