import { ARSENAL_RULES, getLegalActions, type Action, type GameState } from '@vampire/core';
import { describe, expect, it } from 'vitest';
import { DONE, NO_FORTIFY, stepOptions } from './choiceSteps';
import { useGame } from './store';

/** Партия, где игрок 0 стоит в первом слоте Канцелярии с запасом золота. */
function chancery(): GameState {
  useGame.getState().start(['human', 'human', 'human'], 3);
  const s = structuredClone(useGame.getState().state!) as GameState;
  s.players[0]!.resources = { gold: 10, blood: 0, ore: 0, compromat: 4 };
  s.pending = {
    kind: 'locationAction',
    player: 0,
    context: { workerId: 'p0w0', location: 'chancery', slot: 1, copy: false },
  };
  s.workers.find((w) => w.id === 'p0w0')!.position = {
    kind: 'slot',
    location: 'chancery',
    slot: 1,
  };
  return s;
}

describe('Окно выбора: шаги вложенного выбора', () => {
  it('Канцелярия: сначала первое действие, затем второе или «Готово»', () => {
    const s = chancery();
    const legal = getLegalActions(s).filter((a) => a.type === 'locationAction');
    const first = stepOptions(s, legal, []);
    const blood = first.find((o) => o.label.includes('кр'))?.label;
    expect(blood).toBeDefined();
    const second = stepOptions(s, legal, [blood!]);
    expect(second.map((o) => o.label)).toContain(DONE);
    expect(second.map((o) => o.label)).toContain(blood);
    expect(second.every((o) => o.action !== null)).toBe(true);
    // Порядок не важен: после крови можно взять и золото.
    expect(second.map((o) => o.label).some((l) => l.includes('зол'))).toBe(true);
  });

  it('Ратуша-1 (п. 136): жетоны из сброса — по одному на шаг, затем «Готово»', () => {
    const s = chancery();
    const ct = s.players[0]!.combatTokens;
    for (const t of ['thrust', 'shield'] as const) {
      ct.hand[t] = 0;
      ct.discard[t] = 1;
    }
    s.pending = {
      kind: 'locationAction',
      player: 0,
      context: { workerId: 'p0w0', location: 'cityHall', slot: 1, copy: false },
    };
    s.workers.find((w) => w.id === 'p0w0')!.position = {
      kind: 'slot',
      location: 'cityHall',
      slot: 1,
    };
    const legal = getLegalActions(s).filter((a) => a.type === 'locationAction');
    const first = stepOptions(s, legal, []).map((o) => o.label);
    expect(first).toEqual(expect.arrayContaining(['Натиск', 'Щит']));
    const second = stepOptions(s, legal, ['Натиск']).map((o) => o.label);
    expect(second).toEqual(expect.arrayContaining([DONE, 'Щит']));
  });

  it('Арсенал: постройка, затем «укрепить жетоном» или «без укрепления» с эффектом здания', () => {
    useGame.getState().start(['human', 'human', 'human'], 3, ARSENAL_RULES);
    const s = structuredClone(useGame.getState().state!) as GameState;
    s.players[0]!.resources = { gold: 10, blood: 0, ore: 0, compromat: 0 };
    s.pending = { kind: 'build', player: 0, source: { kind: 'chancery' } };
    const legal = getLegalActions(s).filter(
      (a) => a.type === 'build' && a.choice?.building === 'crypt' && !a.choice.surcharge,
    );
    const first = stepOptions(s, legal, []);
    const place = first[0]!;
    expect(place.action).toBeNull();
    const second = stepOptions(s, legal, [place.label]).map((o) => o.label);
    expect(second).toContain(NO_FORTIFY);
    expect(second.some((l) => l.startsWith('Укрепить жетоном «Натиск»: +2 к силе'))).toBe(true);
  });
});

describe('Привратник (п. 139): две локации — по шагам, в любом порядке', () => {
  const both: Action[] = (['mine', 'lair', 'market'] as const).flatMap((a, i, all) =>
    all.slice(i + 1).map((b): Action => ({
      type: 'character',
      choice: { kind: 'seniority', burn: 2, locations: [a, b] },
    })),
  );

  it('первый шаг — сброс стажа, затем обе локации', () => {
    const s = chancery();
    const [first] = stepOptions(s, both, []);
    expect(stepOptions(s, both, [])).toHaveLength(1);
    expect(first?.action).toBeNull();
    const path = [first!.label];
    const locations = stepOptions(s, both, path).map((o) => o.label);
    expect(locations).toHaveLength(3);
    const last = stepOptions(s, both, [...path, locations[2]!]);
    expect(last.map((o) => o.label).sort()).toEqual([locations[0]!, locations[1]!].sort());
    expect(last.every((o) => o.action !== null)).toBe(true);
  });
});
