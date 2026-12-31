import {
  BATTLE_REWARD,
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
import { combatStrengths } from './combat';
import type { RuleToggles } from './config';
import { cityEntryCost } from './economy';
import { determinize } from './determinize';
import { createGame, getObservation } from './engine';
import {
  decreeDeck,
  hiddenPerRegion,
  presenceToll,
  presenceWin,
  rulerBag,
  rulerFightsIn,
} from './ruler';
import {
  edit,
  setProsperity,
  moveWorker,
  newGame,
  passAll,
  place,
  placeActions,
  setResources,
  setWorker,
  firstPlaceVp,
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

/** Правитель без силы в регионе (жетоны известны: открыто 0, закрытых нет). */
const weakRuler = (s: GameState, region: RegionId) =>
  edit(s, (d) => {
    if (d.ruler) {
      d.ruler.strength[region] = 0;
      d.ruler.hidden = {};
    }
  });

const at = (location: 'mine' | 'lair' | 'mass') => ({
  kind: 'slot' as const,
  location,
  slot: 1 as const,
});

/** Первый seed, на котором в первом раунде открыт указ `id` (с регионом Правителя). */
function seedWith(id: DecreeId): GameState {
  for (let seed = 1; seed <= 500; seed++) {
    const s = createGame({}, seed);
    if (s.ruler?.decree === id && s.ruler.presence) return s;
  }
  throw new Error(`указ ${id} не выпал`);
}

describe('Королевский указ и присутствие Правителя (пп. 103–106, 112, 120)', () => {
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

  it('Пошлина присутствия: каждый рабочий в регионе Правителя платит; без ресурса туда не встать (п. 105)', () => {
    let s = decree(game(), 'buildTax', 'forest');
    expect(DECREES.buildTax.presence).toEqual({ kind: 'toll', resources: { blood: 1 } });
    const player = s.pending?.player ?? 0;
    s = setResources(s, player, { blood: 1 });
    const log: GameEvent[] = [];
    const after = place(s, 'mine', 1, { log });
    expect(log).toContainEqual(
      expect.objectContaining({ type: 'resourcesChanged', player, reason: 'presenceToll' }),
    );
    expect(after.workers.some((w) => w.owner === player && w.position.kind === 'slot')).toBe(true);
    const broke = setResources(s, player, { blood: 0 });
    expect(placeActions(broke).some((a) => a.location === 'mine')).toBe(false);
    expect(placeActions(broke).some((a) => a.location === 'mass')).toBe(true);
  });

  it('Указ без присутствия (rulerPresence выключен): пошлины в регионах нет (п. 105)', () => {
    const s = game({ rulerPresence: false });
    expect(presenceToll(decree(s, 'buildTax'), 'forest')).toBeNull();
  });

  it('1-е место в регионе Правителя: ПО только при «Скудных копях» (п. 120)', () => {
    expect(PRESENCE.winVp).toBe(0);
    const vp = (id: DecreeId) => {
      const s = moveWorker(weakRuler(decree(game(), id, 'forest'), 'forest'), 'p0w0', at('mine'));
      return passAll(s).players[0]?.presenceVp ?? 0;
    };
    const favor = DECREES.poorMines.presence;
    expect(vp('poorMines')).toBe(favor.kind === 'favorVp' ? favor.vp : -1);
    expect(vp('buildTax')).toBe(0);
  });

  it('Присутствие в другом регионе ПО не даёт', () => {
    const s = decree(game(), 'poorMines', 'city');
    const other = { draft: structuredClone(s), events: [] as GameEvent[] };
    presenceWin(other, 'forest', 1);
    expect(other.events).toEqual([]);
  });
});

describe('Колода указов (автор 12.12, п. 120)', () => {
  it('17 карт: копии по указам', () => {
    const copies = Object.fromEntries(DECREE_ORDER.map((id) => [id, DECREES[id].copies]));
    expect(copies).toEqual({
      cityToll: 3,
      buildTax: 2,
      garrison: 1,
      truce: 1,
      openGates: 2,
      disarm: 1,
      poorMines: 3,
      militia: 2,
      veterans: 2,
    });
    expect(decreeDeck()).toHaveLength(17);
  });

  it('Указы тянутся без возврата: за партию ни один не выходит чаще своих копий', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const log: GameEvent[] = [];
      let s = createGame({}, seed);
      const seen: DecreeId[] = s.ruler?.decree ? [s.ruler.decree] : [];
      for (let r = 1; r < s.config.rounds && !s.ruler?.won; r++) {
        s = passAll(s, log);
        if (s.ruler?.decree) seen.push(s.ruler.decree);
      }
      for (const id of DECREE_ORDER) {
        expect(seen.filter((x) => x === id).length).toBeLessThanOrEqual(DECREES[id].copies);
      }
      expect((s.ruler?.decreeDeck?.length ?? 0) + seen.length).toBe(decreeDeck().length);
    }
  });

  it('Порядок колоды скрыт: в наблюдении только состав, determinize перемешивает', () => {
    const s = game();
    const obs = getObservation(s, 0);
    expect(obs.ruler?.decreeDeck).toEqual([...(s.ruler?.decreeDeck ?? [])].sort());
    const guess = determinize(obs, 5);
    expect([...(guess.ruler?.decreeDeck ?? [])].sort()).toEqual(obs.ruler?.decreeDeck);
  });

  it('«Городская пошлина»: вход в Город +1 до конца партии за каждую копию', () => {
    let s = decree(game(), null);
    expect(cityEntryCost(s)).toBe(CITY_ENTRY.base);
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.cityToll = 2;
    });
    expect(cityEntryCost(s)).toBe(CITY_ENTRY.base + 2 * DECREE_EFFECT.cityTollExtra);
    // Счётчик растёт, когда указ открывается.
    const opened = seedWith('cityToll');
    expect(opened.ruler?.cityToll).toBe(1);
    expect(cityEntryCost(opened)).toBe(CITY_ENTRY.base + DECREE_EFFECT.cityTollExtra);
  });

  it('«Налог на стройку»: каждое здание дороже золотом', () => {
    const s = game();
    const choice = { building: 'crypt' as const, region: 'forest' as const, plot: 'forest-mine' };
    const base = buildCost(decree(s, null), choice).gold ?? 0;
    expect(buildCost(decree(s, 'buildTax'), choice).gold).toBe(base + DECREE_EFFECT.buildTaxGold);
  });

  it('«Усиление гарнизонов»: ещё закрытый жетон Правителя в каждом регионе', () => {
    expect(hiddenPerRegion('garrison')).toBe(RULER.hiddenPerRegion + DECREE_EFFECT.garrisonHidden);
    const s = seedWith('garrison');
    const min = Math.min(...rulerBag('garrison'));
    for (const r of REGION_ORDER.filter((x) => rulerFightsIn(s, x))) {
      expect(s.ruler?.hidden?.[r]).toBeGreaterThanOrEqual(min * hiddenPerRegion('garrison'));
    }
  });

  it('«Усиление гарнизонов» в регионе Правителя: все, кто сильнее него, получают награду за 1-е место', () => {
    let s = setProsperity(weakRuler(decree(game(), 'garrison', 'forest'), 'forest'), 'forest');
    s = moveWorker(s, 'p0w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: 'spy' }); // 2
    s = moveWorker(s, 'p1w0', at('lair')); // 1 — тоже сильнее Правителя (0)
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    expect(after.players[0]?.bonusVp).toBe(firstPlaceVp(2));
    expect(after.players[1]?.bonusVp).toBe(firstPlaceVp(2));
    // Вместо награды за 2-е место — ресурсы 1-го (п. 133).
    const got = (p: number) =>
      log.flatMap((e) =>
        e.type === 'resourcesChanged' && e.reason === 'combatReward' && e.player === p
          ? [e.delta]
          : [],
      );
    expect(got(0)).toEqual([{ blood: BATTLE_REWARD.first[1]?.amount }]);
    expect(got(1)).toEqual([{ blood: BATTLE_REWARD.first[1]?.amount }]);
  });

  it('«Перемирие»: в конце раунда все жетоны боя возвращаются в руку', () => {
    const spent = (id: DecreeId) =>
      edit(decree(game(), id), (d) => {
        const p = d.players[0];
        if (p) {
          p.combatTokens.hand.thrust = 0;
          p.combatTokens.discard.thrust = 1;
        }
      });
    expect(passAll(spent('truce')).players[0]?.combatTokens.hand.thrust).toBe(1);
    expect(passAll(spent('buildTax')).players[0]?.combatTokens.hand.thrust).toBe(0);
  });

  it('«Открытые ворота»: вход в Город бесплатный; в регионе Правителя нет награды за 2-е место', () => {
    expect(cityEntryCost(decree(game(), 'openGates'))).toBe(0);
    let s = weakRuler(decree(game(), 'openGates', 'forest'), 'forest');
    s = moveWorker(s, 'p0w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: 'spy' });
    s = moveWorker(s, 'p1w0', at('lair'));
    const log: GameEvent[] = [];
    passAll(s, log);
    const e = log.find((x) => x.type === 'combatResolved' && x.region === 'forest');
    expect(e?.type === 'combatResolved' && e.second).toEqual([]);
  });

  it('«Разоружение»: Стражи и Шпионы в бою без силы', () => {
    let s = moveWorker(game(), 'p0w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: 'spy' });
    const strength = (id: DecreeId) =>
      combatStrengths(decree(s, id), 'forest').find((x) => x.player === 0)?.strength;
    expect(strength('buildTax')).toBe(2);
    expect(strength('disarm')).toBe(DECREE_EFFECT.disarmedStrength);
  });

  it('«Скудные копи»: Рудник даёт на 1 меньше', () => {
    const slot = LOCATIONS.mine.slots[0];
    if (slot?.kind !== 'gain') throw new Error('первый слот Рудника не gain');
    const gain = (id: DecreeId) => {
      const log: GameEvent[] = [];
      place(decree(game(), id), 'mine', 1, { log });
      const e = log.find((x) => x.type === 'resourcesChanged' && x.reason === 'location');
      return e?.type === 'resourcesChanged' ? (e.delta.gold ?? 0) : 0;
    };
    expect(gain('buildTax')).toBe(slot.gain.gold);
    expect(gain('poorMines')).toBe((slot.gain.gold ?? 0) - DECREE_EFFECT.poorMinesLess);
  });

  it('«Ополчение» и «Ветераны»: сила Правителя +1 в регионе фигурки', () => {
    for (const id of ['militia', 'veterans'] as const) {
      const s = seedWith(id);
      const here = s.ruler?.presence;
      if (!here) throw new Error('нет присутствия');
      const p = DECREES[id].presence;
      expect(s.ruler?.strength[here]).toBe(
        (s.ruler?.token?.[here] ?? 0) + (p.kind === 'rulerStrength' ? p.amount : 0),
      );
    }
  });
});
