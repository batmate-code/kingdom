import { ARSENAL_RULES, getLegalActions, type GameState } from '@vampire/core';
import { describe, expect, it } from 'vitest';
import { DONE, NO_FORTIFY, stepOptions } from './choiceSteps';
import { useGame } from './store';

/** Партия, где игрок 0 стоит в первом слоте Канцелярии с запасом золота. */
function chancery(): GameState {
  useGame.getState().start(['human', 'human', 'human'], 3);
  const s = structuredClone(useGame.getState().state!) as GameState;
  s.players[0]!.resources = { gold: 10, blood: 0, ore: 0 };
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
    const ore = first.find((o) => o.label.includes('руд'))?.label;
    expect(ore).toBeDefined();
    const second = stepOptions(s, legal, [ore!]);
    expect(second.map((o) => o.label)).toContain(DONE);
    expect(second.map((o) => o.label)).toContain(ore);
    expect(second.every((o) => o.action !== null)).toBe(true);
    // Порядок не важен: после руды можно взять и золото/кровь.
    expect(second.map((o) => o.label).some((l) => l.includes('зол'))).toBe(true);
  });

  it('Канцелярия: право стройки первым — затем можно взять обмен (партия 30.11)', () => {
    const s = chancery();
    s.config = { ...s.config, rules: { ...s.config.rules, buildRightWithoutOptions: true } };
    s.players[0]!.resources.gold = 10;
    const legal = getLegalActions(s).filter((a) => a.type === 'locationAction');
    const build = stepOptions(s, legal, []).find((o) => o.label.includes('право стройки'));
    expect(build).toBeDefined();
    expect(build?.action).toBeNull(); // не последний шаг: дальше обмен или «Готово»
    const second = stepOptions(s, legal, [build!.label]).map((o) => o.label);
    expect(second).toContain(DONE);
    expect(second.some((l) => l.includes('руд'))).toBe(true);
  });

  it('Ратуша: сначала обмен, регионы — только на втором шаге', () => {
    const s = chancery();
    s.players[0]!.resources = { gold: 0, blood: 0, ore: 2 };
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
    expect(first.some((l) => l === 'Лес')).toBe(false);
    expect(stepOptions(s, legal, [first[0]!]).map((o) => o.label)).toContain('Лес');
  });

  it('Арсенал: постройка, затем «укрепить жетоном» или «без укрепления» с эффектом здания', () => {
    useGame.getState().start(['human', 'human', 'human'], 3, ARSENAL_RULES);
    const s = structuredClone(useGame.getState().state!) as GameState;
    s.players[0]!.resources = { gold: 10, blood: 0, ore: 0 };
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
