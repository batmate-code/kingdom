/** Тесты-сценарии аудита этапа 1: закрывают пробелы относительно docs/rules.md и ответов автора. */
import {
  BUILDINGS,
  CITY_ENTRY,
  COMBAT_TOKENS,
  LOCATIONS,
  PLOTS,
  PRESTIGE_TRACK,
  PROSPERITY,
  UPKEEP_TIERS,
  type LocationId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { createGame } from './engine';
import { getScores } from './scores';
import type { GameEvent, Position } from './types';
import {
  choose,
  edit,
  locationOptions,
  moveWorker,
  newGame,
  passAll,
  place,
  res,
  setResources,
  setWorker,
  turnTo,
} from './testing';

const slot1 = (location: LocationId): Position => ({ kind: 'slot', location, slot: 1 });
const slot2 = (location: LocationId): Position => ({ kind: 'slot', location, slot: 2 });

function forestCombat(log: GameEvent[]) {
  return log.flatMap((e) => (e.type === 'combatResolved' && e.region === 'forest' ? [e] : []))[0];
}

describe('Данные: числа таблиц против rules.md и изображений', () => {
  it('Локации: действия первых и вторых слотов', () => {
    const slots = (id: LocationId) => LOCATIONS[id].slots;
    expect(slots('mine')).toEqual([
      { kind: 'gain', gain: { gold: 3 } },
      { kind: 'gain', gain: { gold: 2 } },
    ]);
    expect(slots('witchCircle')).toEqual([
      { kind: 'gain', gain: { blood: 3 } },
      { kind: 'gain', gain: { blood: 2 } },
    ]);
    expect(slots('lair')).toEqual([
      { kind: 'gain', gain: { ore: 1 } },
      { kind: 'lairStash', bloodPerOre: 2, maxExchanges: 1 }, // п. 162
    ]);
    expect(slots('mass')).toEqual([
      { kind: 'mass', unit: 2, rate: 5, maxTimes: 1 },
      { kind: 'powerToken', count: 3, cost: { ore: 1 } }, // п. 162
    ]);
    expect(slots('market')).toEqual([
      { kind: 'market', ore: 2, buyCost: 2, sellGain: null },
      { kind: 'gain', gain: { compromat: 1, gold: 1 } }, // п. 162
    ]);
    expect(slots('tavern')[0]).toEqual({ kind: 'tavernSwap', cost: { ore: 1 } });
    expect(slots('tavern')[1]).toEqual({ kind: 'gain', gain: { gold: 1, blood: 1 } });
    // П. 126: Канцелярия, Подполье-2 и Ратуша.
    expect(slots('chancery')).toEqual([
      {
        kind: 'chancery',
        maxActions: 2,
        exchanges: [
          { cost: { compromat: 1 }, gain: { gold: 4 } }, // п. 161
          { cost: { compromat: 1 }, gain: { blood: 4 } },
        ],
      },
      { kind: 'chanceryBuild', cost: { ore: 1 } },
    ]);
    expect(slots('underground')).toEqual([
      { kind: 'copy', goldCost: 0, scope: ['forest', 'valley'] },
      { kind: 'buyVp', cost: { compromat: 5 }, vp: 1 },
    ]);
    expect(slots('commissariat')[1]).toEqual({ kind: 'buyVp', cost: { ore: 4 }, vp: 1 });
    expect(slots('cityHall')).toEqual([{ kind: 'recallTokens', max: 2 }, { kind: 'transfer' }]);
  });

  it('Процветание (п. 126), вход в Город, трек престижа', () => {
    expect(PROSPERITY).toEqual({
      perBuilding: 1,
      perDisplacement: 1,
      perRuler: 2,
      levels: [0, 5, 10],
    });
    expect(CITY_ENTRY).toEqual({ base: 1 });
    expect(PRESTIGE_TRACK.max).toBe(58);
    expect(PRESTIGE_TRACK.vpMarks).toEqual([3, 6, 10, 15, 20, 26, 33, 40, 48, 53, 58]);
  });

  it('Участки (автор 23.11): по 6 на регион; Лес/Долина +2 золота у двойных по картону, Город бесплатно', () => {
    const doubles = PLOTS.filter((p) => p.adjacent.length === 2).map((p) => ({
      region: p.region,
      adjacent: [...p.adjacent].sort(),
      surcharge: p.surcharge,
    }));
    const sorted = (...a: LocationId[]) => a.sort();
    expect(doubles).toEqual([
      { region: 'forest', adjacent: sorted('mine', 'lair'), surcharge: { gold: 2 } },
      { region: 'forest', adjacent: sorted('mine', 'witchCircle'), surcharge: { gold: 2 } },
      { region: 'forest', adjacent: sorted('lair', 'witchCircle'), surcharge: { gold: 2 } },
      { region: 'valley', adjacent: sorted('market', 'tavern'), surcharge: { gold: 2 } },
      { region: 'valley', adjacent: sorted('mass', 'tavern'), surcharge: { gold: 2 } },
      { region: 'valley', adjacent: sorted('mass', 'market'), surcharge: { gold: 2 } },
      { region: 'city', adjacent: sorted('underground', 'chancery'), surcharge: {} },
      { region: 'city', adjacent: sorted('underground', 'commissariat'), surcharge: {} },
      { region: 'city', adjacent: sorted('underground', 'cityHall'), surcharge: {} },
      { region: 'city', adjacent: sorted('chancery', 'commissariat'), surcharge: {} },
      { region: 'city', adjacent: sorted('chancery', 'cityHall'), surcharge: {} },
      { region: 'city', adjacent: sorted('commissariat', 'cityHall'), surcharge: {} },
    ]);
    const singles = PLOTS.filter((p) => p.adjacent.length === 1).map((p) => p.adjacent[0]);
    expect([...singles].sort()).toEqual(
      ['mine', 'witchCircle', 'lair', 'market', 'mass', 'tavern'].sort(),
    );
  });

  it('Здания, жетоны боя, содержание', () => {
    expect(BUILDINGS.crypt).toMatchObject({ cost: { gold: 2 }, prestige: [1, 3, 5] });
    expect(BUILDINGS.abbey).toMatchObject({ cost: { gold: 4 }, prestige: [4, 4, 4] });
    expect(BUILDINGS.shop).toMatchObject({ cost: { gold: 3, ore: 1 }, prestige: [5, 2, 5] });
    const strength = (id: keyof typeof COMBAT_TOKENS) => COMBAT_TOKENS[id].strength;
    // Автор 11.12, п. 116: Натиск +3, Выпад +2, Щит +1 (если сломал), Манёвр без силы.
    expect(
      ['thrust', 'plus2', 'shield', 'retreat', 'reinforce'].map((t) => strength(t as never)),
    ).toEqual([3, 2, 1, 0, 0]);
    // Последний — «Знамя» (п. 137): режим Манёвра, жетона в наборе нет.
    expect(Object.values(COMBAT_TOKENS).map((t) => t.count)).toEqual([1, 1, 1, 1, 1, 1, 0]);
    expect(UPKEEP_TIERS.map((t) => [t.upkeep, t.endPrestige])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
  });
});

describe('Параметры партии: 2–4 игрока', () => {
  it('Для 2, 3 и 4 игроков: по 3 рабочих, 2 золота и 1 кровь (автор 24.11), ноль ПО, Процветание — только там, где Правитель (п. 165)', () => {
    for (const n of [2, 3, 4]) {
      const s = createGame({ playerCount: n }, 1);
      expect(s.workers).toHaveLength(3 * n);
      for (const p of s.players) {
        expect(p.resources).toEqual({ gold: 2, blood: 1, ore: 0, compromat: 0 });
        expect(p.bonusVp).toBe(0);
      }
      expect(s.prosperity).toEqual({
        forest: 0,
        valley: 0,
        city: 0,
        [s.ruler!.presence!]: PROSPERITY.perRuler,
      });
    }
  });

  it('Число игроков вне 2–4 отвергается', () => {
    expect(() => newGame({ playerCount: 1 })).toThrow();
    expect(() => newGame({ playerCount: 5 })).toThrow();
  });
});

describe('Вход в Город: плата при вытеснении и после подорожания', () => {
  const displaceInCity = (profession: 'spy' | 'aristocrat') => {
    let s = turnTo(newGame(), 0);
    s = edit(s, (d) => {
      d.locations.chancery.professionTokens = [profession];
    });
    s = place(s, 'chancery', 1, { workerId: 'p0w0' });
    expect(s.pending).toMatchObject({ kind: 'placement', player: 1 });
    s = setWorker(s, 'p1w0', { profession });
    const log: GameEvent[] = [];
    s = place(s, 'chancery', 2, { displace: true, log });
    return { s, log };
  };

  it('Вход в Город: вытесняющий в Город платит вход, как и при обычном размещении', () => {
    const { s, log } = displaceInCity('spy');
    expect(log).toContainEqual({ type: 'cityEntryPaid', player: 1, price: { gold: 1 } });
    expect(res(s, 1).gold).toBe(1);
  });

  it('Вход в Город: Аристократ входит бесплатно и при вытеснении', () => {
    const { s, log } = displaceInCity('aristocrat');
    expect(log.some((e) => e.type === 'cityEntryPaid')).toBe(false);
    expect(res(s, 1).gold).toBe(2);
  });
});

describe('Бой: ничьи и состав участников', () => {
  it('Пп. 115, 164: число рабочих ничью не решает — двое обычных против Шпиона (2)', () => {
    let s = newGame();
    s = moveWorker(s, 'p0w0', slot1('mine'));
    s = moveWorker(s, 'p0w1', slot1('witchCircle'));
    s = moveWorker(s, 'p1w0', slot1('lair'));
    s = setWorker(s, 'p1w0', { profession: 'spy' });
    const log: GameEvent[] = [];
    passAll(s, log);
    const f = forestCombat(log);
    expect(f?.strengths).toEqual([
      { player: 0, strength: 2, workers: 2 },
      { player: 1, strength: 2, workers: 1 },
    ]);
    expect(f?.winner).toBeNull();
  });

  it('Ответ автора по OQ-3: в счёт «больше рабочих» идут только рабочие первых слотов; второй слот ничьей не решает', () => {
    let s = newGame();
    s = moveWorker(s, 'p0w0', slot1('mine'));
    s = moveWorker(s, 'p0w1', slot2('witchCircle'));
    s = moveWorker(s, 'p1w0', slot1('lair'));
    const log: GameEvent[] = [];
    passAll(s, log);
    const f = forestCombat(log);
    expect(f?.strengths).toEqual([
      { player: 0, strength: 1, workers: 1 },
      { player: 1, strength: 1, workers: 1 },
    ]);
    expect(f?.winner).toBeNull();
  });

  it('Вытеснение: вытеснивший считается в бою из первого слота, вытесненный — нет (он в госпитале)', () => {
    let s = turnTo(newGame(), 0);
    s = edit(s, (d) => {
      d.locations.mine.professionTokens = ['spy'];
    });
    s = place(s, 'mine', 1, { workerId: 'p0w0' });
    s = setWorker(s, 'p1w0', { profession: 'spy' });
    s = place(s, 'mine', 2, { displace: true });
    expect(s.workers.filter((w) => w.owner === 0 && w.position.kind === 'hospital')).toHaveLength(
      1,
    );
    expect(s.workers.filter((w) => w.owner === 0 && w.position.kind === 'reserve')).toHaveLength(2);
    const log: GameEvent[] = [];
    passAll(s, log);
    const f = forestCombat(log);
    expect(f?.strengths).toEqual([{ player: 1, strength: 2, workers: 1 }]);
    expect(f?.winner).toBe(1);
  });
});

describe('Конец раунда и раунды', () => {
  it('Логово: копилка накапливается по 1 руде за каждый раунд без посещений', () => {
    let s = newGame();
    s = passAll(s);
    expect(s.lair.stash).toBe(1);
    s = passAll(s);
    expect(s.lair.stash).toBe(2);
  });

  it('Первый игрок переходит по часовой стрелке при 2 и 4 игроках и возвращается через n раундов', () => {
    for (const n of [2, 4]) {
      let s = newGame({ playerCount: n }, 5);
      const first = s.firstPlayer;
      for (let i = 1; i <= n; i++) {
        s = passAll(s);
        expect(s.firstPlayer).toBe((first + i) % n);
      }
      expect(s.firstPlayer).toBe(first);
    }
  });
});

describe('Локации: граничные случаи', () => {
  it('Месса: не больше, чем есть ресурса (2 золота на обмен 2 → 5 — есть, 2 крови — нет)', () => {
    let s = setResources(turnTo(newGame(), 0), 0, { gold: 2, blood: 1 });
    s = place(s, 'mass', 1);
    expect(locationOptions(s).filter((o) => o.kind === 'mass')).toEqual([
      { kind: 'mass', from: 'gold', times: 1 },
    ]);
  });

  it('Рынок: при нехватке ресурсов обмен недоступен — только пропуск', () => {
    let s = setResources(turnTo(newGame(), 0), 0, { gold: 1, blood: 0, ore: 0 });
    s = place(s, 'market', 1);
    // Единственный вариант (пропуск) принимается автоматически.
    expect(s.pending?.kind).toBe('placement');
    expect(res(s, 0)).toMatchObject({ gold: 1, blood: 0, ore: 0 });
  });

  it('Подполье, второй слот (п. 126): 5 компроматов → 1 ПО, на 4 — нельзя', () => {
    let s = setResources(turnTo(newGame(), 0), 0, { gold: 1, compromat: 5 }); // + вход в Город 1
    s = place(s, 'underground', 2, { workerId: 'p0w0' });
    s = choose(s, { kind: 'buyVp' });
    expect(res(s, 0).compromat).toBe(0);
    expect(s.players[0]!.bonusVp).toBe(1);
    expect(getScores(s)[0]?.vp).toBe(1);

    const t = place(
      setResources(turnTo(newGame(), 0), 0, { gold: 1, compromat: 4 }),
      'underground',
      2,
    );
    expect(t.players[0]!.bonusVp).toBe(0);
    expect(res(t, 0).compromat).toBe(4);
  });

  it('OQ-6: Подполье позволяет скопировать действие, которое после оплаты копирования невыполнимо', () => {
    let s = setResources(turnTo(newGame(), 0), 0, { gold: 1, blood: 0 });
    s = place(s, 'underground', 1);
    // После входа 0 золота и 0 крови: копия бесплатна (автор 23.11), но выполнить Мессу нечем.
    expect(res(s, 0).gold).toBe(0);
    expect(locationOptions(s)).toContainEqual({ kind: 'copy', location: 'mass', slot: 1 });
    s = choose(s, { kind: 'copy', location: 'mass', slot: 1 });
    // Выполнить нечем: пропуск принят автоматически.
    expect(s.pending?.kind).toBe('placement');
    expect(res(s, 0).gold).toBe(0);
  });
});
