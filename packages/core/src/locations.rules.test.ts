import { LOCATION_PARAMS } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import type { GameState } from './types';
import {
  choose,
  edit,
  locationOptions,
  moveWorker,
  newGame,
  place,
  res,
  setResources,
  turnTo,
} from './testing';

const start = (r: Parameters<typeof setResources>[2] = {}) =>
  setResources(turnTo(newGame(), 0), 0, r);
const myTurnAgain = (s: GameState) => turnTo(s, 0);

describe('Локации Леса', () => {
  it('Рудник: +3 / +2 золота', () => {
    let s = place(start(), 'mine', 1);
    expect(res(s, 0).gold).toBe(5);
    s = place(myTurnAgain(s), 'mine', 2);
    expect(res(s, 0).gold).toBe(7);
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
  it('Месса, первый слот (автор 24.11): один обмен 2 → 6 в любую сторону', () => {
    let s = place(start({ gold: 2, blood: 2 }), 'mass', 1);
    expect(locationOptions(s)).toEqual([
      { kind: 'mass', from: 'gold', times: 1 },
      { kind: 'mass', from: 'blood', times: 1 },
      { kind: 'skip' },
    ]);
    s = choose(s, { kind: 'mass', from: 'gold', times: 1 });
    expect(res(s, 0)).toMatchObject({ gold: 0, blood: 8 });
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

  it('Рынок, второй слот (OQ-65): +2 золота', () => {
    const s = place(start({ gold: 0 }), 'market', 2);
    expect(res(s, 0)).toMatchObject({ gold: LOCATION_PARAMS.marketGold });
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
  it('Канцелярия, первый слот (OQ-65): действие за 2 золота — 4 крови или 1 руда + 1 золото', () => {
    let s = place(start({ gold: 3 }), 'chancery', 1); // после входа 2 золота
    s = choose(s, { kind: 'chancery', conversions: [{ to: 'blood' }] });
    expect(res(s, 0)).toMatchObject({ gold: 0, blood: LOCATION_PARAMS.chanceryBlood });
    let t = place(start({ gold: 3 }), 'chancery', 1);
    t = choose(t, { kind: 'chancery', conversions: [{ to: 'ore' }] });
    expect(res(t, 0)).toMatchObject({ gold: 1, ore: 1 });
  });

  it('Канцелярия (OQ-65): два действия подряд повторяют обмен', () => {
    let s = place(start({ gold: 5 }), 'chancery', 1); // после входа 4 золота
    s = choose(s, { kind: 'chancery', conversions: [{ to: 'ore' }, { to: 'ore' }] });
    expect(res(s, 0)).toMatchObject({ gold: 2, ore: 2 });
  });

  it('Канцелярия (OQ-47, OQ-65): обмен, затем право стройки на оставшееся золото', () => {
    let s = place(start({ gold: 7 }), 'chancery', 1); // после входа 6 золота
    s = choose(s, { kind: 'chancery', conversions: [{ to: 'blood' }], buildRight: true });
    expect(res(s, 0)).toMatchObject({ gold: 2, blood: LOCATION_PARAMS.chanceryBlood });
    expect(s.pending).toEqual({ kind: 'build', player: 0, source: { kind: 'chancery' } });
  });

  it('Канцелярия (OQ-47): право стройки не больше одного и не сверх двух действий', () => {
    const s = place(start({ gold: 20 }), 'chancery', 1);
    const opts = locationOptions(s);
    expect(opts).toContainEqual({ kind: 'buildRight' });
    expect(opts).toContainEqual({
      kind: 'chancery',
      conversions: [{ to: 'ore' }],
      buildRight: true,
    });
    for (const o of opts) {
      if (o.kind === 'chancery')
        expect(o.conversions.length + (o.buildRight ? 1 : 0)).toBeLessThanOrEqual(2);
    }
  });

  it('Канцелярия (OQ-65): на 2 золота — только одно действие', () => {
    const s = place(start({ gold: 3 }), 'chancery', 1);
    expect(
      locationOptions(s).every((o) => o.kind !== 'chancery' || o.conversions.length === 1),
    ).toBe(true);
  });

  it('Комиссариат, второй слот (автор 29.11): бесплатно вернуть своего рабочего из госпиталя в запас; его можно выставить снова', () => {
    let s = moveWorker(start(), 'p0w2', { kind: 'hospital' });
    s = place(s, 'commissariat', 2, { workerId: 'p0w0' });
    expect(locationOptions(s)).toEqual([{ kind: 'revive', workerId: 'p0w2' }, { kind: 'skip' }]);
    s = choose(s, { kind: 'revive', workerId: 'p0w2' });
    expect(s.workers.find((w) => w.id === 'p0w2')?.position).toEqual({ kind: 'reserve' });
  });

  it('Комиссариат, второй слот: нет рабочих в госпитале — действие пропускается', () => {
    const s = place(start(), 'commissariat', 2);
    expect(s.pending).toEqual({ kind: 'placement', player: 1 });
  });

  it('Ратуша, первый слот: 1 руда → 1 влияние или 3 руды → 2 в одном или в двух регионах (автор 24.11)', () => {
    let s = place(start({ ore: 3 }), 'cityHall', 1);
    // 3 региона за 1 руду, 3 «оба в одном» и 3 пары регионов за 3 руды, пропуск.
    expect(locationOptions(s)).toHaveLength(3 + 3 + 3 + 1);
    expect(locationOptions(s)).toContainEqual({
      kind: 'cityHall',
      offer: 1,
      region: 'forest',
      split: 'city',
    });
    s = choose(s, { kind: 'cityHall', offer: 1, region: 'valley' });
    expect(s.players[0]?.influence.valley).toBe(2);
    expect(res(s, 0).ore).toBe(0);
  });

  it('Ратуша, второй слот: 2 руды → 1 влияние или 4 руды → 2 в одном регионе', () => {
    let s = place(start({ ore: 4 }), 'cityHall', 2);
    s = choose(s, { kind: 'cityHall', offer: 1, region: 'city' });
    expect(s.players[0]?.influence.city).toBe(2);
    expect(res(s, 0).ore).toBe(0);
  });

  it('Влияние не превышает максимум трека', () => {
    let s = edit(start({ ore: 3 }), (d) => {
      (d.players[0] as (typeof d.players)[number]).influence.forest = 5;
    });
    s = place(s, 'cityHall', 1);
    s = choose(s, { kind: 'cityHall', offer: 1, region: 'forest' });
    expect(s.players[0]?.influence.forest).toBe(6);
    expect(s.firstToMax.forest).toBe(0);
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
