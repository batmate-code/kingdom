import {
  CITY_ENTRY,
  DECREE_EFFECT,
  DECREE_ORDER,
  DECREES,
  PRESENCE,
  RULER,
  type DecreeId,
  type RegionId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { buildCost } from './buildings';
import type { RuleToggles } from './config';
import { changeInfluence, cityEntryCost } from './economy';
import { createGame, getObservation } from './engine';
import { executionerTargets } from './professions';
import { presenceToll, presenceWin } from './ruler';
import {
  edit,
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

const game = (rules: Partial<RuleToggles> = {}) =>
  newGame({ rules: { conflictModel: 'ruler', reconTracks: 'shared', ...rules } });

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

describe('Королевский указ и присутствие Правителя (v2, этап 4; диздок §8–9, пп. 103–106)', () => {
  it('В начале раунда открываются указ и регион Правителя — видны всем (пп. 103, 105)', () => {
    const s = game();
    expect(DECREE_ORDER).toContain(s.ruler?.decree);
    expect(['forest', 'valley', 'city']).toContain(s.ruler?.presence);
    const obs = getObservation(s, 1);
    expect(obs.ruler?.decree).toBe(s.ruler?.decree);
    expect(obs.ruler?.presence).toBe(s.ruler?.presence);
  });

  it('Переключатели выключены — указа и Правителя на поле нет', () => {
    const s = game({ royalDecree: false, rulerPresence: false });
    expect(s.ruler?.decree).toBeUndefined();
    expect(s.ruler?.presence).toBeUndefined();
  });

  it('«Пошлина Города»: вход в Город дороже; при Правителе 5 влияния вход больше не удорожают (п. 104)', () => {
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

  it('«Налог на стройку»: каждое здание дороже золотом', () => {
    const s = game();
    const choice = { building: 'crypt' as const, region: 'forest' as const, plot: null };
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

  it('«Мобилизация»: сила Правителя +1 в Лесу и Долине, в регионе присутствия ещё +2 (OQ-63)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 60 && checked < 3; seed++) {
      const s = createGame({ rules: { conflictModel: 'ruler' } }, seed);
      if (s.ruler?.decree !== 'mobilization') continue;
      checked++;
      // Фигурка с «Мобилизацией» встаёт только туда, где у Правителя есть сила.
      expect(['forest', 'valley']).toContain(s.ruler.presence);
      for (const r of ['forest', 'valley'] as const) {
        const extra = r === s.ruler.presence ? 2 : 0;
        const drawn = (s.ruler.strength[r] ?? 0) - DECREE_EFFECT.mobilizationStrength - extra;
        expect(RULER.strengthBag).toContain(drawn);
      }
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
    // Без золота встать в Лес нельзя.
    const broke = setResources(s, player, { gold: 0 });
    expect(placeActions(broke).some((a) => a.location === 'mine')).toBe(false);
    // В другом регионе пошлины нет.
    expect(placeActions(broke).some((a) => a.location === 'mass')).toBe(true);
  });

  it('«Комендантский час» в регионе Правителя: разведка там не копится', () => {
    let s = decree(game(), 'curfew', 'forest');
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.reconCards = { forest: 'place', valley: 'place' };
    });
    const player = s.pending?.player ?? 0;
    const after = place(s, 'mine', 1);
    expect(after.ruler?.recon[player]?.shared ?? 0).toBe(0);
  });

  it('Первое место в регионе Правителя — +1 ПО (п. 106)', () => {
    let s = decree(game(), null, 'forest');
    s = edit(s, (d) => {
      if (!d.ruler) return;
      d.ruler.battle.forest = 'shadow'; // меньше силы — 1-е место у одиночного рабочего
      d.ruler.strength.forest = 4;
    });
    s = moveWorker(s, 'p0w0', at('mine'));
    const before = s.players[0]?.bonusVp ?? 0;
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    expect(log).toContainEqual({
      type: 'presenceVp',
      player: 0,
      region: 'forest',
      vp: PRESENCE.winVp,
    });
    expect(after.players[0]?.bonusVp).toBe(before + PRESENCE.winVp);
  });
  it('«Комендантский час»: Палач тоже не вытесняет (п. 103, OQ-63)', () => {
    let s = decree(game(), null);
    s = moveWorker(s, 'p0w0', at('mine'));
    s = moveWorker(s, 'p1w0', { kind: 'slot', location: 'witchCircle', slot: 1 });
    expect(executionerTargets(s, 0, 'p0w0').length).toBeGreaterThan(0);
    expect(executionerTargets(decree(s, 'curfew'), 0, 'p0w0')).toEqual([]);
  });

  it('Указ без присутствия (rulerPresence выключен): пошлины в регионах нет (п. 105)', () => {
    const s = game({ rulerPresence: false });
    expect(s.ruler?.presence).toBeUndefined();
    expect(presenceToll(decree(s, 'cityToll'), 'forest')).toBeNull();
  });

  it('Первое место в Городе, где стоит Правитель, — +1 ПО (п. 106)', () => {
    const s = decree(game(), null, 'city');
    const c = { draft: structuredClone(s), events: [] as GameEvent[] };
    presenceWin(c, 'city', 1);
    expect(c.draft.players[1]?.bonusVp).toBe((s.players[1]?.bonusVp ?? 0) + PRESENCE.winVp);
    const other = { draft: structuredClone(s), events: [] as GameEvent[] };
    presenceWin(other, 'forest', 1);
    expect(other.events).toEqual([]);
  });
});
