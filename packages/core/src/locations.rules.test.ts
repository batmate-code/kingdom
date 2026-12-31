import { LOCATION_PARAMS } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { getLegalActions } from './engine';
import type { GameEvent, GameState } from './types';
import {
  act,
  choose,
  edit,
  locationOptions,
  moveWorker,
  newGame,
  place,
  res,
  setResources,
  setWorker,
  turnTo,
} from './testing';

const start = (r: Parameters<typeof setResources>[2] = {}) =>
  setResources(turnTo(newGame(), 0), 0, r);
const myTurnAgain = (s: GameState) => turnTo(s, 0);

describe('Локации Леса', () => {
  it('Рудник (п. 131): +3 золота / +2 золота', () => {
    let s = place(start(), 'mine', 1);
    expect(res(s, 0).gold).toBe(5);
    s = place(myTurnAgain(s), 'mine', 2);
    expect(res(s, 0)).toMatchObject({ gold: 7, ore: 0 });
  });

  it('Ведьмин круг: +3 / +2 крови', () => {
    let s = place(start(), 'witchCircle', 1);
    expect(res(s, 0).blood).toBe(3);
    s = place(myTurnAgain(s), 'witchCircle', 2);
    expect(res(s, 0).blood).toBe(5);
  });

  it('Логово: первый слот +1 руда, второй — забрать всю копилку (она обнуляется)', () => {
    let s = edit(start(), (d) => {
      d.lair.stash = 3;
    });
    s = place(s, 'lair', 1);
    expect(res(s, 0).ore).toBe(1);
    s = place(myTurnAgain(s), 'lair', 2);
    expect(res(s, 0).ore).toBe(4);
    expect(s.lair.stash).toBe(0);
  });

  it('Логово, второй слот (автор 24.11): копилка + по желанию 3 крови → 1 руда, один раз (OQ-46)', () => {
    let s = edit(start({ blood: 9 }), (d) => {
      d.lair.stash = 2;
    });
    s = place(s, 'lair', 2);
    expect(locationOptions(s)).toEqual([
      { kind: 'lairStash', exchanges: 0 },
      { kind: 'lairStash', exchanges: 1 },
    ]);
    s = choose(s, { kind: 'lairStash', exchanges: 1 });
    expect(res(s, 0)).toMatchObject({ ore: 2 + 1, blood: 9 - 3 });
    expect(s.lair.stash).toBe(0);
  });

  it('Логово, второй слот: без 3 крови — только копилка', () => {
    const s = place(start({ blood: 2 }), 'lair', 2);
    // Единственный вариант выбран сам.
    expect(res(s, 0)).toMatchObject({ ore: 0, blood: 2 });
  });
});

describe('Локации Долины', () => {
  it('Месса, первый слот (п. 121): один обмен 2 → 5 в любую сторону', () => {
    let s = place(start({ gold: 2, blood: 2 }), 'mass', 1);
    expect(locationOptions(s)).toEqual([
      { kind: 'mass', from: 'gold', times: 1 },
      { kind: 'mass', from: 'blood', times: 1 },
      { kind: 'skip' },
    ]);
    s = choose(s, { kind: 'mass', from: 'gold', times: 1 });
    expect(res(s, 0)).toMatchObject({ gold: 0, blood: 7 });
  });

  it('Месса, второй слот (автор 24.11): 1 руда → 2 жетона силы в любой регион; без руды — нет', () => {
    let s = place(start({ ore: 1 }), 'mass', 2);
    s = choose(s, { kind: 'powerToken', region: 'city' });
    expect(s.powerTokens).toContainEqual({ owner: 0, region: 'city', count: 2 });
    expect(res(s, 0).ore).toBe(0);
    const t = place(start({ ore: 0 }), 'mass', 2);
    expect(t.pending?.kind).not.toBe('locationAction');
  });

  it('Рынок, первый слот (автор 23.11): 2 золота/крови в любой комбинации → 2 руды', () => {
    let s = place(start({ gold: 1, blood: 1 }), 'market', 1);
    expect(locationOptions(s)).toContainEqual({ kind: 'marketBuy', pay: { gold: 1, blood: 1 } });
    expect(locationOptions(s)).not.toContainEqual({
      kind: 'marketBuy',
      pay: { gold: 2, blood: 0 },
    });
    s = choose(s, { kind: 'marketBuy', pay: { gold: 1, blood: 1 } });
    expect(res(s, 0)).toMatchObject({ gold: 0, blood: 0, ore: 2 });
  });

  it('Рынок, второй слот (п. 122): +1 компромат', () => {
    const s = place(start({ gold: 0 }), 'market', 2);
    expect(res(s, 0)).toMatchObject({ gold: 0, compromat: LOCATION_PARAMS.marketCompromat });
  });

  it('Рынок (автор 23.11): продажи руды нет', () => {
    const s = place(start({ gold: 0, ore: 3 }), 'market', 1);
    expect(locationOptions(s).some((o) => o.kind === 'marketSell')).toBe(false);
  });

  it('Таверна, второй слот: +1 золото, +1 кровь', () => {
    const s = place(start(), 'tavern', 2);
    expect(res(s, 0)).toMatchObject({ gold: 3, blood: 1 });
  });

  it('Таверна, первый слот: рабочий без улучшения ничего не получает (ответ автора)', () => {
    const s = place(start(), 'tavern', 1);
    expect(res(s, 0)).toMatchObject({ gold: 2, blood: 0 });
    expect(s.pending).toEqual({ kind: 'placement', player: 1 });
  });
});

describe('Локации Города', () => {
  it('Канцелярия, первый слот (пп. 126, 129): 1 компромат → 3 золота или 3 крови, обмена на руду нет', () => {
    let s = place(start({ gold: 1, compromat: 1 }), 'chancery', 1); // вход 1 золото
    s = choose(s, { kind: 'chancery', conversions: [{ exchange: 0 }] });
    expect(res(s, 0)).toMatchObject({ gold: 3, compromat: 0 });
    let t = place(start({ gold: 1, compromat: 1 }), 'chancery', 1);
    t = choose(t, { kind: 'chancery', conversions: [{ exchange: 1 }] });
    expect(res(t, 0)).toMatchObject({ gold: 0, blood: 3, compromat: 0 });
    expect(LOCATION_PARAMS.chanceryExchanges.some((x) => 'ore' in x.gain)).toBe(false);
  });

  it('Канцелярия, первый слот (пп. 131, 134): 2 компромата → право стройки, не больше одного за действие (OQ-83)', () => {
    const build = LOCATION_PARAMS.chanceryExchanges.findIndex((x) => 'build' in x);
    const s = place(start({ gold: 9, compromat: 4 }), 'chancery', 1);
    const opts = locationOptions(s);
    expect(opts).toContainEqual({
      kind: 'chancery',
      conversions: [{ exchange: 0 }, { exchange: build }],
    });
    expect(opts).not.toContainEqual({
      kind: 'chancery',
      conversions: [{ exchange: build }, { exchange: build }],
    });
    const t = choose(s, { kind: 'chancery', conversions: [{ exchange: 0 }, { exchange: build }] });
    expect(res(t, 0).compromat).toBe(1);
    expect(t.pending).toEqual({ kind: 'build', player: 0, source: { kind: 'chancery' } });
  });

  it('Канцелярия (п. 126): без компромата действия нет', () => {
    const s = place(start({ gold: 9 }), 'chancery', 1);
    expect(locationOptions(s).every((o) => o.kind === 'skip')).toBe(true);
  });

  it('Канцелярия: до двух обменов, повторять и смешивать можно; на 1 компромат — только один', () => {
    let s = place(start({ gold: 1, compromat: 3 }), 'chancery', 1);
    expect(locationOptions(s)).toContainEqual({
      kind: 'chancery',
      conversions: [{ exchange: 0 }, { exchange: 1 }],
    });
    s = choose(s, { kind: 'chancery', conversions: [{ exchange: 0 }, { exchange: 0 }] });
    expect(res(s, 0)).toMatchObject({ gold: 6, compromat: 1 });
    const t = place(start({ gold: 1, compromat: 1 }), 'chancery', 1);
    expect(
      locationOptions(t).every((o) => o.kind !== 'chancery' || o.conversions.length === 1),
    ).toBe(true);
  });

  it('Канцелярия, второй слот (пп. 126, 134): 2 компромата → право стройки', () => {
    let s = place(start({ gold: 7, compromat: 2 }), 'chancery', 2);
    expect(locationOptions(s)).toContainEqual({ kind: 'buildRight' });
    s = choose(s, { kind: 'buildRight' });
    expect(res(s, 0).compromat).toBe(0);
    expect(s.pending).toEqual({ kind: 'build', player: 0, source: { kind: 'chancery' } });
  });

  it('Рынок, второй слот (п. 126): +2 компромата', () => {
    const s = place(start(), 'market', 2);
    expect(res(s, 0).compromat).toBe(2);
  });

  it('Комиссариат, второй слот (п. 132): 4 руды → 1 ПО, на 3 — нельзя', () => {
    const log: GameEvent[] = [];
    let s = place(start({ ore: 5 }), 'commissariat', 2, { workerId: 'p0w0', log });
    s = choose(s, { kind: 'buyVp' }, log);
    expect(res(s, 0).ore).toBe(5 - (LOCATION_PARAMS.commissariatVp.cost.ore ?? 0));
    expect(s.players[0]?.bonusVp).toBe(LOCATION_PARAMS.commissariatVp.vp);
    expect(log).toContainEqual({ type: 'vpGained', player: 0, vp: 1, reason: 'commissariat' });
    const t = place(start({ ore: 3 }), 'commissariat', 2);
    expect(t.pending).toEqual({ kind: 'placement', player: 1 });
  });

  it('Ратуша, первый слот (п. 136): вернуть в руку до 2 своих сброшенных жетонов боя', () => {
    let s = edit(start({ gold: 1 }), (d) => {
      const ct = d.players[0]!.combatTokens;
      ct.hand.plus2 -= 1;
      ct.discard.plus2 += 1;
      ct.hand.shield -= 1;
      ct.discard.shield += 1;
      ct.hand.thrust -= 1;
      ct.discard.thrust += 1;
    });
    s = place(s, 'cityHall', 1);
    const opts = locationOptions(s).filter((o) => o.kind === 'recallTokens');
    expect(opts.every((o) => o.kind === 'recallTokens' && o.tokens.length <= 2)).toBe(true);
    s = choose(s, { kind: 'recallTokens', tokens: ['plus2', 'shield'] });
    const ct = s.players[0]!.combatTokens;
    expect(ct.discard).toMatchObject({ plus2: 0, shield: 0, thrust: 1 });
  });

  it('Ратуша, второй слот (п. 136): после пасов рабочий переходит в свободный слот и делает его действие', () => {
    let s = place(start({ gold: 1 }), 'cityHall', 2, { workerId: 'p0w0' });
    while (s.pending?.kind === 'placement') s = act(s, { type: 'pass' });
    expect(s.pending).toEqual({ kind: 'transfer', player: 0, workerId: 'p0w0' });
    expect(getLegalActions(s)).toContainEqual({ type: 'transfer', to: null });
    const log: GameEvent[] = [];
    s = act(s, { type: 'transfer', to: { location: 'mine', slot: 1, displace: false } }, log);
    expect(s.workers.find((w) => w.id === 'p0w0')?.position).toEqual({
      kind: 'slot',
      location: 'mine',
      slot: 1,
    });
    expect(log).toContainEqual(
      expect.objectContaining({ type: 'resourcesChanged', player: 0, delta: { gold: 3 } }),
    );
    // В 1-м слоте Леса рабочий участвует в бою.
    while (s.pending && s.round === 1) s = act(s, getLegalActions(s)[0]!, log);
    const forest = log.find((e) => e.type === 'combatResolved' && e.region === 'forest');
    expect(forest?.type === 'combatResolved' && forest.strengths.map((x) => x.player)).toEqual([0]);
  });

  it('Переход из Ратуши (п. 136) — с вытеснением, бесплатно, без персонажа и Лавки; занявший 2-й слот вытеснением тоже переходит', () => {
    let s = edit(start({ gold: 1 }), (d) => {
      d.locations.cityHall.professionTokens = ['architect'];
      d.locations.chancery.professionTokens = ['architect'];
      d.buildings.push({
        type: 'shop',
        owner: 1,
        region: 'city',
        plot: 'city-chancery-commissariat',
      });
    });
    s = setWorker(s, 'p0w0', { profession: 'architect', character: 'marauder' });
    s = moveWorker(s, 'p1w0', { kind: 'slot', location: 'cityHall', slot: 1 });
    s = moveWorker(s, 'p1w1', { kind: 'slot', location: 'chancery', slot: 1 });
    s = place(s, 'cityHall', 2, { workerId: 'p0w0', displace: true });
    while (s.pending?.kind !== 'placement' && s.pending) s = act(s, getLegalActions(s).at(-1)!);
    while (s.pending?.kind === 'placement') s = act(s, { type: 'pass' });
    expect(s.pending).toEqual({ kind: 'transfer', player: 0, workerId: 'p0w0' });
    const gold = [res(s, 0).gold, res(s, 1).gold];
    s = act(s, { type: 'transfer', to: { location: 'chancery', slot: 2, displace: true } });
    expect([res(s, 0).gold, res(s, 1).gold]).toEqual(gold);
    expect(s.workers.find((w) => w.id === 'p1w1')?.position).toEqual({ kind: 'hospital' });
    expect(s.workers.find((w) => w.id === 'p0w0')?.position).toEqual({
      kind: 'slot',
      location: 'chancery',
      slot: 1,
    });
    expect(s.locations.chancery.slot2Locked).toBe(true);
  });
});

describe('OQ-1: обмены необязательны', () => {
  it('По умолчанию обмен можно пропустить; с переключателем — нельзя, если он доступен', () => {
    const opts = (optional: boolean) => {
      let s = turnTo(newGame({ rules: { locationActionOptional: optional } }), 0);
      s = place(s, 'mass', 1);
      return locationOptions(s);
    };
    expect(opts(true)).toContainEqual({ kind: 'skip' });
    expect(opts(false)).not.toContainEqual({ kind: 'skip' });
  });
});
