/** Эксперимент «Арсенал» (12.12): И2 — сбрасывает победитель, И1 — перезарядка, Т1 — укрепление. */
import type { CombatTokenId, LocationId, RegionId } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { rearmApplies, rearmCost } from './arsenal';
import { cryptStrength } from './combat';
import { DEFAULT_RULES, NEW_RULES, type RuleToggles } from './config';
import { getLegalActions } from './engine';
import { findInvariantViolations } from './invariants';
import { act, edit, moveWorker, newGame, place, setResources, turnTo } from './testing';
import type { Action, GameEvent, GameState, Position } from './types';

const at = (location: LocationId, slot: 1 | 2 = 1): Position => ({ kind: 'slot', location, slot });

/** p0 в Руднике, p1 в Ведьмином круге (Лес), сила 1:1. */
function duel(rules: Partial<RuleToggles> = {}): GameState {
  let s = newGame({ rules });
  s = moveWorker(s, 'p0w0', at('mine'));
  return moveWorker(s, 'p1w0', at('witchCircle'));
}

/** Доиграть бои раунда с заданными жетонами; остановиться на перезарядке или новом раунде. */
function fight(
  s: GameState,
  tokens: Partial<Record<`${number}:${RegionId}`, CombatTokenId>>,
  log: GameEvent[] = [],
): GameState {
  const round = s.round;
  while (s.pending && s.pending.kind !== 'rearm' && s.round === round) {
    const p = s.pending;
    let action: Action;
    if (p.kind === 'placement') action = { type: 'pass' };
    else if (p.kind === 'combatToken' && tokens[`${p.player}:${p.region}`]) {
      action = { type: 'combatToken', token: tokens[`${p.player}:${p.region}`] as CombatTokenId };
    } else action = getLegalActions(s)[0] as Action;
    s = act(s, action, log);
  }
  return s;
}

const hand = (s: GameState, p: number) => s.players[p]?.combatTokens.hand;
const discard = (s: GameState, p: number) => s.players[p]?.combatTokens.discard;

describe('Арсенал: стартовая рука', () => {
  it('none — в руке только Пустышка, весь набор в сбросе', () => {
    const s = newGame({ rules: { startTokens: 'none' } });
    expect(hand(s, 0)).toMatchObject({ decoy: 1, thrust: 0, plus2: 0, shield: 0, retreat: 0 });
    expect(discard(s, 0)).toMatchObject({
      thrust: 1,
      plus2: 1,
      shield: 1,
      retreat: 1,
      reinforce: 1,
    });
    expect(findInvariantViolations(s)).toEqual([]);
  });
  it('three — без Натиска; two — Выпад и Щит', () => {
    expect(hand(newGame({ rules: { startTokens: 'three' } }), 0)).toMatchObject({
      thrust: 0,
      plus2: 1,
      shield: 1,
      retreat: 1,
      reinforce: 1,
    });
    expect(hand(newGame({ rules: { startTokens: 'two' } }), 0)).toMatchObject({
      thrust: 0,
      plus2: 1,
      shield: 1,
      retreat: 0,
    });
  });
});

describe('Арсенал И2: в сброс уходит только жетон победителя', () => {
  it('Победитель сбрасывает Натиск, проигравший забирает Выпад обратно', () => {
    const s = fight(duel({ tokenLoss: 'winner' }), { '0:forest': 'thrust', '1:forest': 'plus2' });
    expect(discard(s, 0)?.thrust).toBe(1);
    expect(hand(s, 1)?.plus2).toBe(1);
    expect(discard(s, 1)?.plus2).toBe(0);
  });
  it('Манёвр уходит в сброс и у проигравшего', () => {
    const s = fight(duel({ tokenLoss: 'winner' }), {
      '0:forest': 'thrust',
      '1:forest': 'reinforce',
    });
    expect(discard(s, 1)).toMatchObject({ retreat: 1, reinforce: 1 });
  });
  it('По умолчанию (all) сыгранное уходит в сброс у всех', () => {
    const s = fight(duel(), { '0:forest': 'thrust', '1:forest': 'plus2' });
    expect(discard(s, 1)?.plus2).toBe(1);
  });
});

describe('Арсенал И1: цена перезарядки', () => {
  const rules = (rearmPrice: RuleToggles['rearmPrice']): RuleToggles => ({
    ...DEFAULT_RULES,
    rearmPrice,
  });
  it('perToken (п. 134): цена каждого жетона по размеру сброса 1 → 4, 2 → 3, 3 → 2, 4 → 1', () => {
    expect(rearmCost(rules('perToken'), 1, ['thrust'])).toBe(4);
    expect(rearmCost(rules('perToken'), 2, ['thrust', 'shield'])).toBe(6);
    expect(rearmCost(rules('perToken'), 2, ['thrust'])).toBe(3);
    expect(rearmCost(rules('perToken'), 3, ['thrust', 'shield', 'plus2'])).toBe(6);
    expect(rearmCost(rules('perToken'), 4, ['thrust', 'shield', 'plus2', 'retreat'])).toBe(4);
  });
  it('stepwise: цена пересчитывается после каждого жетона', () => {
    expect(rearmCost(rules('stepwise'), 4, ['thrust', 'shield', 'plus2', 'retreat'])).toBe(10);
    expect(rearmCost(rules('stepwise'), 2, ['thrust', 'shield'])).toBe(7);
  });
  it('bundle: только весь сброс разом', () => {
    expect(rearmCost(rules('bundle'), 3, ['thrust', 'shield', 'plus2'])).toBe(2);
    expect(rearmCost(rules('bundle'), 3, ['thrust'])).toBeNull();
  });
  it('flat: Натиск 2, остальные 1', () => {
    expect(rearmCost(rules('flat'), 4, ['thrust', 'shield'])).toBe(3);
  });
});

describe('Арсенал И1: перезарядка в конце раунда', () => {
  it('В режиме buy после боя — решение перезарядки; выкуп платится золотом', () => {
    // У p0 5 золота, у p1 0 (2-е место в Лесу — кровь): сброс из одного жетона стоит 4 — решает только p0.
    let s = setResources(setResources(duel({ tokenRefresh: 'buy' }), 0, { gold: 5 }), 1, {
      gold: 0,
    });
    s = fight(s, { '0:forest': 'thrust', '1:forest': 'plus2' });
    expect(s.pending).toMatchObject({ kind: 'rearm', player: 0 });
    expect(getLegalActions(s)).toEqual([
      { type: 'rearm', tokens: [] },
      { type: 'rearm', tokens: ['thrust'] },
    ]);
    s = act(s, { type: 'rearm', tokens: ['thrust'] });
    expect(hand(s, 0)?.thrust).toBe(1);
    expect(s.players[0]?.resources.gold).toBe(5 - 4);
  });
  it('П. 163: в новых правилах жетоны выкупают; «Перемирие» вернёт их само — платить не просят', () => {
    expect(NEW_RULES.tokenRefresh).toBe('buy');
    const spent = (decree: 'truce' | 'garrison') =>
      edit(newGame({ rules: { ruler: true, royalDecree: true, tokenRefresh: 'buy' } }), (d) => {
        if (!d.ruler || !d.players[0]) throw new Error('нет Правителя');
        d.ruler.decree = decree;
        d.players[0].combatTokens.hand.thrust = 0;
        d.players[0].combatTokens.discard.thrust = 1;
      });
    expect(rearmApplies(spent('garrison'), 0)).toBe(true);
    expect(rearmApplies(spent('truce'), 0)).toBe(false);
  });
  it('Без золота выкупить можно только бесплатное', () => {
    let s = fight(duel({ tokenRefresh: 'buy' }), { '0:forest': 'thrust' });
    s = setResources(s, 0, { gold: 0 });
    s = edit(s, (d) => {
      d.pending = { kind: 'rearm', player: 0 };
    });
    expect(getLegalActions(s)).toEqual([{ type: 'rearm', tokens: [] }]);
  });
  it('Бесплатного возврата раз в 2 раунда нет; выдача half — после 3-го раунда', () => {
    const play = (rules: Partial<RuleToggles>, rounds: number) => {
      let s = duel(rules);
      s = edit(s, (d) => {
        for (const p of d.players) {
          p.combatTokens.hand.thrust = 0;
          p.combatTokens.discard.thrust = 1;
        }
      });
      for (let r = 0; r < rounds; r++) {
        while (s.pending && s.round === 1 + r) {
          const a =
            s.pending.kind === 'placement'
              ? ({ type: 'pass' } as Action)
              : s.pending.kind === 'rearm'
                ? ({ type: 'rearm', tokens: [] } as Action)
                : (getLegalActions(s)[0] as Action);
          s = act(s, a);
        }
      }
      return s;
    };
    expect(hand(play({ tokenRefresh: 'buy' }, 2), 0)?.thrust).toBe(0);
    expect(hand(play({ tokenRefresh: 'cycle' }, 2), 0)?.thrust).toBe(1);
    expect(hand(play({ tokenRefresh: 'buy', tokenGrant: 'half' }, 2), 0)?.thrust).toBe(0);
    expect(hand(play({ tokenRefresh: 'buy', tokenGrant: 'half' }, 3), 0)?.thrust).toBe(1);
  });
});

describe('Арсенал Т1: укрепление здания жетоном', () => {
  /** Решение стройки по праву Канцелярии у игрока 0. */
  function buildDecision(rules: Partial<RuleToggles>): GameState {
    const s = setResources(newGame({ rules }), 0, { gold: 10, ore: 2 });
    return edit(s, (d) => {
      d.pending = { kind: 'build', player: 0, source: { kind: 'chancery' } };
      d.tasks.unshift({ t: 'placementTurn', first: true });
    });
  }
  it('Без fortify вариантов с жетоном нет', () => {
    const legal = getLegalActions(buildDecision({}));
    expect(legal.some((a) => a.type === 'build' && a.choice?.fortify)).toBe(false);
  });
  it('Жетон уходит из руки в здание, инварианты держатся', () => {
    let s = buildDecision({ fortify: true });
    s = act(s, {
      type: 'build',
      choice: { building: 'crypt', region: 'forest', plot: 'forest-mine', fortify: 'retreat' },
    });
    expect(hand(s, 0)).toMatchObject({ retreat: 0, reinforce: 0 });
    expect(s.players[0]?.combatTokens.invested).toMatchObject({ retreat: 1, reinforce: 1 });
    expect(s.buildings[0]).toMatchObject({ type: 'crypt', fortified: 'retreat' });
    expect(findInvariantViolations(s)).toEqual([]);
  });
  it('Укреплённый Склеп даёт вдвое больше силы', () => {
    let s = buildDecision({ fortify: true });
    s = act(s, {
      type: 'build',
      choice: { building: 'crypt', region: 'forest', plot: 'forest-mine', fortify: 'shield' },
    });
    s = moveWorker(s, 'p0w0', at('mine'));
    expect(cryptStrength(s, 0, 'forest')).toBe(2);
  });
  it('Укреплённая Лавка платит вдвое за визит соперника', () => {
    let s = buildDecision({ fortify: true });
    s = act(s, {
      type: 'build',
      choice: { building: 'shop', region: 'forest', plot: 'forest-mine', fortify: 'shield' },
    });
    const gold = s.players[0]?.resources.gold ?? 0;
    s = turnTo(s, 1);
    s = place(s, 'mine', 1);
    expect(s.players[0]?.resources.gold).toBe(gold + 2);
  });
});

describe('Арсенал Т1, режим discard: вложенный жетон уходит в сброс', () => {
  it('Жетон в сбросе, здание укреплено', () => {
    let s = setResources(newGame({ rules: { fortify: true, fortifyMode: 'discard' } }), 0, {
      gold: 10,
    });
    s = edit(s, (d) => {
      d.pending = { kind: 'build', player: 0, source: { kind: 'chancery' } };
      d.tasks.unshift({ t: 'placementTurn', first: true });
    });
    s = act(s, {
      type: 'build',
      choice: { building: 'crypt', region: 'forest', plot: 'forest-mine', fortify: 'shield' },
    });
    expect(hand(s, 0)?.shield).toBe(0);
    expect(discard(s, 0)?.shield).toBe(1);
    expect(s.buildings[0]?.fortified).toBe('shield');
    expect(findInvariantViolations(s)).toEqual([]);
  });
});

describe('Арсенал Т1, итерация 2: только «свой» жетон', () => {
  it('Склеп — только Натиск, Аббатство — только Щит, Лавка — только Выпад', () => {
    let s = setResources(
      newGame({ rules: { fortify: true, fortifyMode: 'discard', fortifyTokens: 'match' } }),
      0,
      { gold: 10, ore: 2 },
    );
    s = edit(s, (d) => {
      d.pending = { kind: 'build', player: 0, source: { kind: 'chancery' } };
      d.tasks.unshift({ t: 'placementTurn', first: true });
    });
    const fortifies = getLegalActions(s).flatMap((a) =>
      a.type === 'build' && a.choice?.fortify ? [`${a.choice.building}:${a.choice.fortify}`] : [],
    );
    expect(new Set(fortifies)).toEqual(new Set(['crypt:thrust', 'abbey:shield', 'shop:plus2']));
  });
});
