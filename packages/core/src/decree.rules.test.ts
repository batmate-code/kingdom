import {
  CITY_ENTRY,
  DECREE_EFFECT,
  DECREE_ORDER,
  DECREES,
  LOCATIONS,
  PRESENCE,
  REGION_ORDER,
  RULER,
  type DecreeId,
  type RegionId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { buildCost } from './buildings';
import { cityEntryPrice } from './economy';
import type { RuleToggles } from './config';
import { changeInfluence, cityEntryCost } from './economy';
import { createGame, getObservation } from './engine';
import { executionerTargets } from './professions';
import {
  chooseDecreeTarget,
  presenceToll,
  presenceWin,
  presenceWinVp,
  suspicionExtra,
} from './ruler';
import {
  edit,
  locationOptions,
  moveWorker,
  newGame,
  passAll,
  place,
  placeActions,
  setResources,
  setWorker,
  turnTo,
} from './testing';
import type { GameEvent, GameState } from './types';

const game = (rules: Partial<RuleToggles> = {}) => newGame({ rules: { ruler: true, ...rules } });

/** Задать указ раунда и регион Правителя. */
function decree(s: GameState, id: DecreeId | null, presence: RegionId | null = null): GameState {
  return edit(s, (d) => {
    if (!d.ruler) throw new Error('нет Правителя');
    if (id) d.ruler.decree = id;
    else delete d.ruler.decree;
    if (presence) d.ruler.presence = presence;
    else delete d.ruler.presence;
  });
}

const at = (location: 'mine' | 'mass') => ({ kind: 'slot' as const, location, slot: 1 as const });

describe('Королевский указ и присутствие Правителя (пп. 103–106, 112, OQ-67)', () => {
  it('В начале раунда открываются указ и регион Правителя — видны всем (пп. 103, 105)', () => {
    const s = game();
    expect(DECREE_ORDER).toContain(s.ruler?.decree);
    expect(REGION_ORDER).toContain(s.ruler?.presence);
    const obs = getObservation(s, 1);
    expect(obs.ruler?.decree).toBe(s.ruler?.decree);
    expect(obs.ruler?.presence).toBe(s.ruler?.presence);
  });

  it('Переключатели выключены — указа и фигурки Правителя нет', () => {
    const s = game({ royalDecree: false, rulerPresence: false });
    expect(s.ruler?.decree).toBeUndefined();
    expect(s.ruler?.presence).toBeUndefined();
  });

  it('«Пошлина Города»: вход дороже; при Правителе от 5 влияния вход больше не дорожает (п. 104, OQ-67)', () => {
    let s = decree(game(), null);
    expect(cityEntryCost(s)).toBe(CITY_ENTRY.base);
    s = edit(s, (d) => {
      changeInfluence({ draft: d, events: [] }, 0, 'forest', 6, 'combat');
    });
    expect(s.cityEntryRaisedRegions).toEqual([]);
    expect(cityEntryCost(decree(s, 'cityToll'))).toBe(
      CITY_ENTRY.base + DECREE_EFFECT.cityTollExtra,
    );
  });

  it('Без Правителя вход в Город дорожает от влияния, как прежде', () => {
    const s = edit(newGame({ rules: { ruler: false } }), (d) => {
      changeInfluence({ draft: d, events: [] }, 0, 'forest', 6, 'combat');
    });
    expect(s.cityEntryRaisedRegions).toEqual(['forest']);
  });

  it('«Налог на стройку»: каждое здание дороже золотом', () => {
    const s = game();
    const choice = { building: 'crypt' as const, region: 'forest' as const, plot: 'forest-mine' };
    const base = buildCost(decree(s, null), choice).gold ?? 0;
    expect(buildCost(decree(s, 'buildTax'), choice).gold).toBe(base + DECREE_EFFECT.buildTaxGold);
  });

  it('«Комендантский час»: вытеснять нельзя', () => {
    let s = decree(game(), null);
    const token = s.locations.mine.professionTokens[0];
    if (!token) throw new Error('нет жетона профессии');
    s = moveWorker(s, 'p1w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: token });
    s = turnTo(s, 0);
    expect(placeActions(s).some((a) => a.location === 'mine' && a.displace)).toBe(true);
    expect(placeActions(decree(s, 'curfew')).some((a) => a.displace)).toBe(false);
  });

  it('«Комендантский час»: Палач тоже не вытесняет (п. 103)', () => {
    let s = decree(game(), null);
    s = moveWorker(s, 'p0w0', at('mine'));
    s = moveWorker(s, 'p1w0', { kind: 'slot', location: 'witchCircle', slot: 1 });
    expect(executionerTargets(s, 0, 'p0w0').length).toBeGreaterThan(0);
    expect(executionerTargets(decree(s, 'curfew'), 0, 'p0w0')).toEqual([]);
  });

  it('«Мобилизация»: сила Правителя +1 во всех трёх регионах, в регионе присутствия без добавки (OQ-67, OQ-68)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 80 && checked < 3; seed++) {
      const s = createGame({}, seed);
      if (s.ruler?.decree !== 'mobilization') continue;
      checked++;
      for (const r of REGION_ORDER) {
        // OQ-68: штраф присутствия Мобилизации — пошлина, сила в регионе присутствия не растёт.
        const drawn = (s.ruler.strength[r] ?? 0) - DECREE_EFFECT.mobilizationStrength;
        expect(RULER.strengthBag).toContain(drawn);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('«Комендантский час»: штраф присутствия — сила Правителя +1 в регионе (OQ-67)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 80 && checked < 3; seed++) {
      const s = createGame({}, seed);
      if (s.ruler?.decree !== 'curfew' || !s.ruler.presence) continue;
      checked++;
      const penalty = DECREES.curfew.presence;
      const amount = penalty.kind === 'rulerStrength' ? penalty.amount : 0;
      expect(amount).toBeGreaterThan(0);
      expect(RULER.strengthBag).toContain(s.ruler.strength[s.ruler.presence] - amount);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('Пошлина присутствия: каждый рабочий в регионе Правителя платит; без ресурса туда не встать (п. 105)', () => {
    let s = decree(game(), 'cityToll', 'forest');
    const toll = DECREES.cityToll.presence;
    if (toll.kind !== 'toll') throw new Error('у указа не пошлина');
    const player = s.pending?.player ?? 0;
    s = setResources(s, player, { gold: 1 });
    const log: GameEvent[] = [];
    const after = place(s, 'mine', 1, { log });
    expect(log).toContainEqual(
      expect.objectContaining({ type: 'resourcesChanged', player, reason: 'presenceToll' }),
    );
    expect(after.workers.some((w) => w.owner === player && w.position.kind === 'slot')).toBe(true);
    const broke = setResources(s, player, { gold: 0 });
    expect(placeActions(broke).some((a) => a.location === 'mine')).toBe(false);
    expect(placeActions(broke).some((a) => a.location === 'mass')).toBe(true);
  });

  it('Указ без присутствия (rulerPresence выключен): пошлины в регионах нет (п. 105)', () => {
    const s = game({ rulerPresence: false });
    expect(s.ruler?.presence).toBeUndefined();
    expect(presenceToll(decree(s, 'cityToll'), 'forest', 0)).toBeNull();
  });

  it('1-е место в регионе Правителя — +PRESENCE.winVp ПО игроку (п. 106)', () => {
    let s = decree(game(), null, 'forest');
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.strength.forest = 0;
    });
    s = moveWorker(s, 'p0w0', at('mine'));
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    expect(log).toContainEqual({
      type: 'presenceVp',
      player: 0,
      region: 'forest',
      vp: PRESENCE.winVp,
    });
    expect(after.players[0]?.presenceVp).toBe(PRESENCE.winVp);
  });

  it('1-е место у Правителя — ПО присутствия никому не достаётся', () => {
    let s = decree(game(), null, 'forest');
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.strength.forest = 9;
    });
    s = moveWorker(s, 'p0w0', at('mine'));
    const after = passAll(s);
    expect(after.players[0]?.presenceVp).toBe(0);
  });

  it('Присутствие в другом регионе ПО не даёт', () => {
    const s = decree(game(), null, 'city');
    const c = { draft: structuredClone(s), events: [] as GameEvent[] };
    presenceWin(c, 'city', 1);
    expect(c.draft.players[1]?.presenceVp).toBe(PRESENCE.winVp);
    const other = { draft: structuredClone(s), events: [] as GameEvent[] };
    presenceWin(other, 'forest', 1);
    expect(other.events).toEqual([]);
  });
});

/** Цель указа при открытии: подставляем игроков и считаем так же, как в начале раунда. */
function target(s: GameState, id: DecreeId, setup: (d: GameState) => void): GameState {
  return edit(decree(s, id), (d) => {
    setup(d);
    chooseDecreeTarget({ draft: d, events: [] });
  });
}
const withOre = (ore: number[]) => (d: GameState) =>
  d.players.forEach((p, i) => {
    p.resources.ore = ore[i] ?? 0;
  });
const withPrestige = (vp: number[]) => (d: GameState) =>
  d.players.forEach((p, i) => {
    p.presenceVp = vp[i] ?? 0;
  });

describe('Колода из 10 указов (OQ-68)', () => {
  it('Колода — ровно 10 указов, у каждого есть штраф присутствия (OQ-68)', () => {
    expect(DECREE_ORDER).toHaveLength(10);
    expect(DECREES.mobilization.presence.kind).toBe('toll');
    expect(DECREES.suspicion.presence.kind).toBe('leaderToll');
    expect(DECREES.royalFavor.presence.kind).toBe('favorVp');
  });

  it('«Налог на стройку»: право стройки из награды за бой стоит ещё золото (OQ-68)', () => {
    const s = decree(game(), 'buildTax');
    const choice = { building: 'crypt' as const, region: 'forest' as const, plot: 'forest-mine' };
    const chancery = buildCost(s, choice, { player: 0, source: { kind: 'chancery' } }).gold ?? 0;
    const reward =
      buildCost(s, choice, { player: 0, source: { kind: 'reward', region: 'forest' } }).gold ?? 0;
    expect(reward).toBe(chancery + DECREE_EFFECT.buildTaxRewardGold);
  });

  it('«Мобилизация»: штраф присутствия — пошлина 1 золото за рабочего (OQ-68)', () => {
    const s = decree(game(), 'mobilization', 'forest');
    expect(presenceToll(s, 'forest', 0)).toEqual({ gold: 1 });
    expect(presenceToll(s, 'valley', 0)).toBeNull();
  });

  it('«Конфискация»: единственный лидер по руде отдаёт руду (OQ-68)', () => {
    const s = target(game(), 'confiscation', withOre([3, 1, 0]));
    expect(s.ruler?.target).toBe(0);
    expect(s.players[0]?.resources.ore).toBe(3 - DECREE_EFFECT.confiscationOre);
  });

  it('«Конфискация»: лидеров по руде двое — цели нет, руда цела (OQ-68)', () => {
    const s = target(game(), 'confiscation', withOre([3, 3, 0]));
    expect(s.ruler?.target).toBeUndefined();
    expect(s.players[0]?.resources.ore).toBe(3);
  });

  it('«Конфискация»: у лидера руды меньше порога — цели нет (OQ-68)', () => {
    const s = target(game(), 'confiscation', withOre([DECREE_EFFECT.confiscationMinOre - 1, 0, 0]));
    expect(s.ruler?.target).toBeUndefined();
  });

  it('«Королевская милость»: единственный отстающий по ПО получает золото (OQ-68)', () => {
    const before = decree(game(), 'royalFavor');
    const gold = before.players[1]?.resources.gold ?? 0;
    const s = target(before, 'royalFavor', withPrestige([2, 0, 1]));
    expect(s.ruler?.target).toBe(1);
    expect(s.players[1]?.resources.gold).toBe(gold + DECREE_EFFECT.royalFavorGold);
  });

  it('«Королевская милость»: отстающих двое — цели нет (OQ-68)', () => {
    const s = target(game(), 'royalFavor', withPrestige([2, 0, 0]));
    expect(s.ruler?.target).toBeUndefined();
  });

  it('«Королевская милость»: штраф присутствия — 1-е место даёт +2 ПО вместо +1 (OQ-68)', () => {
    const s = decree(game(), 'royalFavor', 'city');
    const c = { draft: structuredClone(s), events: [] as GameEvent[] };
    presenceWin(c, 'city', 1);
    const penalty = DECREES.royalFavor.presence;
    expect(penalty.kind === 'favorVp' && c.draft.players[1]?.presenceVp).toBe(
      penalty.kind === 'favorVp' ? penalty.vp : -1,
    );
    expect(presenceWinVp(penalty)).toBeGreaterThan(PRESENCE.winVp);
  });

  it('«Скудные копи»: Рудник даёт на 1 меньше (OQ-68)', () => {
    const slot = LOCATIONS.mine.slots[0];
    if (slot?.kind !== 'gain') throw new Error('первый слот Рудника не gain');
    const gain = (id: DecreeId) => {
      const log: GameEvent[] = [];
      place(decree(game(), id), 'mine', 1, { log });
      const e = log.find((x) => x.type === 'resourcesChanged' && x.reason === 'location');
      return e?.type === 'resourcesChanged' ? (e.delta.gold ?? 0) : 0;
    };
    expect(gain('cityToll')).toBe(slot.gain.gold);
    expect(gain('poorMines')).toBe((slot.gain.gold ?? 0) - DECREE_EFFECT.poorMinesLess);
  });

  it('«Смута»: сила Правителя в регионе присутствия −1, но не ниже порога (OQ-68)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 400 && checked < 5; seed++) {
      const s = createGame({}, seed);
      if (s.ruler?.decree !== 'unrest' || !s.ruler.presence) continue;
      checked++;
      expect(s.ruler.strength[s.ruler.presence]).toBeGreaterThanOrEqual(
        DECREE_EFFECT.minRulerStrength,
      );
      expect(Math.min(...Object.values(s.ruler.strength))).toBeGreaterThanOrEqual(1);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('«Смута»: Правитель не получает очко в конце раунда (OQ-68)', () => {
    const vp = (id: DecreeId) => passAll(decree(game(), id)).ruler?.vp ?? 0;
    expect(vp('cityToll') - vp('unrest')).toBe(RULER.vpPerRound);
  });

  it('«Охота на ведьм»: в Ведьмин круг встать нельзя (OQ-68)', () => {
    const s = game();
    expect(placeActions(decree(s, 'cityToll')).some((a) => a.location === 'witchCircle')).toBe(
      true,
    );
    expect(placeActions(decree(s, 'witchHunt')).some((a) => a.location === 'witchCircle')).toBe(
      false,
    );
  });

  it('«Охота на ведьм»: Подполье не копирует Ведьмин круг (OQ-68)', () => {
    const copies = (id: DecreeId) => {
      const s = place(decree(game(), id), 'underground', 1);
      return locationOptions(s).some((o) => o.kind === 'copy' && o.location === 'witchCircle');
    };
    expect(copies('cityToll')).toBe(true);
    expect(copies('witchHunt')).toBe(false);
  });

  it('«Подозрение»: единственный лидер по ПО платит больше за вход в Город и здания (OQ-68)', () => {
    const s = target(game(), 'suspicion', withPrestige([0, 3, 1]));
    expect(s.ruler?.target).toBe(1);
    expect(suspicionExtra(s, 1)).toBe(DECREE_EFFECT.suspicionGold);
    expect(suspicionExtra(s, 0)).toBe(0);
    expect(cityEntryPrice(s, 1).gold ?? 0).toBe(
      (cityEntryPrice(s, 0).gold ?? 0) + DECREE_EFFECT.suspicionGold,
    );
    const choice = { building: 'crypt' as const, region: 'forest' as const, plot: 'forest-mine' };
    const src = { kind: 'chancery' } as const;
    expect(buildCost(s, choice, { player: 1, source: src }).gold ?? 0).toBe(
      (buildCost(s, choice, { player: 0, source: src }).gold ?? 0) + DECREE_EFFECT.suspicionGold,
    );
  });

  it('«Подозрение»: двое лидеров по ПО или ПО = 0 — цели нет (OQ-68)', () => {
    expect(target(game(), 'suspicion', withPrestige([2, 2, 0])).ruler?.target).toBeUndefined();
    expect(target(game(), 'suspicion', withPrestige([0, 0, 0])).ruler?.target).toBeUndefined();
  });

  it('«Подозрение»: штраф присутствия — 2 золота за рабочего только с лидера (OQ-68)', () => {
    const s = edit(decree(game(), 'suspicion', 'forest'), (d) => {
      if (d.ruler) d.ruler.target = 1;
    });
    expect(presenceToll(s, 'forest', 1)).toEqual({ gold: 2 });
    expect(presenceToll(s, 'forest', 0)).toBeNull();
    const none = decree(game(), 'suspicion', 'forest');
    expect(presenceToll(none, 'forest', 1)).toBeNull();
  });
});
