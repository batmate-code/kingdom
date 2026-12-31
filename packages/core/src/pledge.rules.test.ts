import { COMBAT_TOKENS, DECREE_EFFECT, PHYSICAL_TOKENS, type CombatTokenId } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { freeHand } from './arsenal';
import { resolveConfig } from './config';
import { determinize } from './determinize';
import { applyAction, createGame, getLegalActions, getObservation } from './engine';
import { partCost } from './parts';
import { act, edit, newGame, res } from './testing';
import type { GameEvent, GameState, PlayerId } from './types';

const PLOT = 'forest-mine';

/** Партия с «Залогом»: у всех полно ресурсов. */
const game = (pledge = true): GameState =>
  edit(newGame({ rules: { factions: true, pledge, ruler: false } }), (d) => {
    for (const p of d.players) p.resources = { gold: 20, blood: 20, ore: 20, compromat: 20 };
  });

const right = (s: GameState, player: PlayerId) =>
  edit(s, (d) => {
    d.pending = { kind: 'build', player, source: { kind: 'chancery' } };
    d.tasks = [{ t: 'placementTurn', first: false }];
  });

const partsAt = (s: GameState, player: PlayerId) =>
  getLegalActions(right(s, player)).filter((a) => a.type === 'part' && a.choice.plot === PLOT);

/** Положить деталь (первую подходящую) на участок и забрать её с сетки. */
function put(s: GameState, player: PlayerId, log?: GameEvent[]): GameState {
  const a = partsAt(s, player)[0];
  if (!a) throw new Error('Деталь положить нельзя');
  let n = act(right(s, player), a, log);
  while (n.pending?.kind === 'takePart') n = act(n, getLegalActions(n)[0]!, log);
  return n;
}

const pledge = (s: GameState, token: CombatTokenId | null, log?: GameEvent[]) =>
  act(s, { type: 'pledge', token }, log);

describe('П. 148: «Залог»', () => {
  it('После первой детали можно заложить любой жетон, кроме Пустышки, или отказаться', () => {
    const s = put(game(), 0);
    expect(s.pending).toMatchObject({ kind: 'pledge', player: 0, plot: PLOT });
    expect(getLegalActions(s).map((a) => (a.type === 'pledge' ? a.token : a.type))).toEqual([
      ...PHYSICAL_TOKENS,
      null,
    ]);
    expect(pledge(s, null).sites[0]!.pledge).toBeUndefined();
    expect(put(game(false), 0).pending?.kind).not.toBe('pledge');
  });

  it('Участок закрыт для соперников; без залога гонка остаётся', () => {
    const s = put(game(), 0);
    expect(partsAt(pledge(s, 'shield'), 1)).toHaveLength(0);
    expect(partsAt(pledge(s, null), 1).length).toBeGreaterThan(0);
  });

  it('Рядом с чужой деталью заложить нельзя', () => {
    const s = put(pledge(put(game(), 0), null), 1);
    expect(s.sites).toHaveLength(2);
    expect(s.pending?.kind).not.toBe('pledge');
  });

  it('Достройка бесплатна, жетон уходит в сброс', () => {
    const s = pledge(put(game(), 0), 'retreat');
    const log: GameEvent[] = [];
    const done = put(s, 0, log);
    expect(res(done, 0)).toEqual(res(s, 0));
    expect(done.buildings).toHaveLength(1);
    const { hand, discard } = done.players[0]!.combatTokens;
    // Манёвр — один жетон на два варианта.
    expect([hand.retreat, hand.reinforce, discard.retreat, discard.reinforce]).toEqual([
      0, 0, 1, 1,
    ]);
    expect(log).toContainEqual({ type: 'pledgeSpent', player: 0, token: 'retreat', plot: PLOT });
    // Без залога та же деталь стоит как обычно.
    const paid = put(pledge(put(game(), 0), null), 0);
    expect(res(paid, 0)).not.toEqual(res(s, 0));
  });

  it('Указ «Налог на стройку» берут и с заложенной достройки (OQ-95)', () => {
    const s = edit(pledge(put(game(), 0), 'plus2'), (d) => {
      d.ruler = { ...newGame({ rules: { ruler: true } }).ruler!, decree: 'buildTax' };
    });
    const a = partsAt(s, 0)[0]!;
    if (a.type !== 'part') throw new Error('Ожидалась деталь');
    expect(partCost(s, a.choice)).toEqual({ gold: DECREE_EFFECT.buildTaxGold });
  });

  it('Заложенным жетоном нельзя драться и заложить его второй раз', () => {
    let s = pledge(put(game(), 0), 'thrust');
    expect(freeHand(s, 0).thrust).toBe(0);
    s = edit(s, (d) => {
      d.phase = 'combat';
      d.workers.find((w) => w.id === 'p0w0')!.position = {
        kind: 'slot',
        location: 'lair',
        slot: 1,
      };
      d.tasks = [{ t: 'combat', region: 'forest' }, { t: 'startUpkeep' }];
      d.pending = { kind: 'garrison', player: 1, region: 'forest' };
    });
    s = act(s, { type: 'garrison', deploy: false });
    expect(s.pending?.kind).toBe('combatToken');
    const tokens = getLegalActions(s).map((a) => (a.type === 'combatToken' ? a.token : a.type));
    expect(tokens).not.toContain('thrust');
    expect(tokens).toContain('shield');
  });

  it('Соперник видит залог, но не жетон: ни на участке, ни в руке, ни в событиях', () => {
    const start = put(game(), 0);
    const views = (['thrust', 'shield'] as const).map((t) => {
      const log: GameEvent[] = [];
      const s = pledge(start, t, log);
      expect(getObservation(s, 0).sites[0]!.pledge).toBe(t);
      return JSON.stringify([getObservation(s, 1), log]);
    });
    expect(views[0]).toBe(views[1]);
    expect(getObservation(pledge(start, 'shield'), 1).sites[0]!.pledge).toBeNull();
  });

  it('determinize раскладывает чужие залоги по свободной руке соперника', () => {
    const s = edit(pledge(put(game(), 0), 'shield'), (d) => {
      const { hand, discard } = d.players[0]!.combatTokens;
      hand.thrust = 0;
      discard.thrust = COMBAT_TOKENS.thrust.count;
    });
    const guesses = new Set(
      Array.from({ length: 40 }, (_, i) => determinize(getObservation(s, 1), i).sites[0]!.pledge),
    );
    expect(guesses).toEqual(new Set(['plus2', 'shield', 'retreat']));
    expect(determinize(getObservation(s, 0), 1).sites[0]!.pledge).toBe('shield');
  });

  it('Играется только с фракциями', () => {
    expect(() => resolveConfig({ rules: { pledge: true } })).toThrow();
  });

  it.each([1, 2, 3, 4, 5, 6])('случайная партия %i доходит до конца без нарушений', (seed) => {
    let s = createGame({ rules: { factions: true, seniorityDeck: true, pledge: true } }, seed);
    for (let i = 0; s.pending; i++) {
      const legal = getLegalActions(s);
      // Сквозь determinize проходит любое состояние партии, в том числе посреди боя.
      determinize(getObservation(s, (s.pending.player + 1) % 3), i);
      s = applyAction(s, legal[(i * 7 + seed) % legal.length]!).state;
    }
    expect(s.phase).toBe('gameOver');
  });
});
