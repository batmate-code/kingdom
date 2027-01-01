import {
  CHARACTERS,
  COMBAT_TOKENS,
  FACTIONS,
  GRID_SIZE,
  LOCATIONS,
  LOCATION_ORDER,
  PHYSICAL_TOKENS,
  SENIORITY_ORDER,
  SENIORITY_PARAMS as P,
  UPKEEP_TIERS,
  type CharacterId,
  type LocationId,
  type ProfessionId,
  type SeniorityCharacterId,
  type SlotIndex,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { characterDeck, resolveConfig } from './config';
import { determinize } from './determinize';
import { upgradePositions } from './factions';
import { partMoves } from './parts';
import { applyAction, createGame, getLegalActions, getObservation } from './engine';
import { act, edit, newGame, place, res, setWorker, turnTo } from './testing';
import type { Action, CharacterChoice, GameState, PlayerId } from './types';

const RULES = { factions: true, seniorityDeck: true, effectOrder: 'fixed' } as const;

/** Партия с колодой со стажем: у всех полно ресурсов, ход игрока 0. */
function game(ruler = false): GameState {
  const s = newGame({ rules: { ...RULES, ruler, royalDecree: false } });
  return turnTo(
    edit(s, (d) => {
      for (const p of d.players) p.resources = { gold: 20, blood: 20, ore: 20, compromat: 20 };
    }),
    0,
  );
}

/** Карта `character` со стажем — первому рабочему игрока 0. */
function withCard(
  s: GameState,
  character: SeniorityCharacterId,
  seniority = 0,
  profession: ProfessionId = 'guard',
): GameState {
  return edit(setWorker(s, 'p0w0', { character, profession }), (d) => {
    d.workers.find((w) => w.id === 'p0w0')!.seniority = seniority;
  });
}

const put = (s: GameState, id: string, location: LocationId, slot: SlotIndex = 1) =>
  edit(s, (d) => {
    d.workers.find((w) => w.id === id)!.position = { kind: 'slot', location, slot };
  });
const hospital = (s: GameState, id: string) =>
  edit(s, (d) => {
    d.workers.find((w) => w.id === id)!.position = { kind: 'hospital' };
  });

const worker = (s: GameState, id = 'p0w0') => s.workers.find((w) => w.id === id)!;
const stage = (s: GameState, id = 'p0w0') => worker(s, id).seniority ?? 0;
const tokens = (s: GameState, player: PlayerId = 0) =>
  s.powerTokens.filter((t) => t.owner === player).reduce((n, t) => n + t.count, 0);

const choices = (s: GameState): CharacterChoice[] =>
  s.pending?.kind === 'character'
    ? getLegalActions(s).flatMap((a) => (a.type === 'character' ? [a.choice] : []))
    : [];
const burns = (s: GameState) =>
  choices(s).filter((c) => c.kind === 'seniority' && c.burn > 0).length;

/** Выставить карту в Рудник и, если есть выбор, взять вариант с нужным сбросом. */
function trigger(s: GameState, burn: boolean, at: LocationId = 'mine', slot: SlotIndex = 1) {
  const n = place(s, at, slot, { workerId: 'p0w0' });
  if (n.pending?.kind !== 'character') return n;
  const c = choices(n).find((x) => x.kind === 'seniority' && x.burn > 0 === burn);
  if (!c) throw new Error(`Нет варианта со сбросом ${burn}`);
  return act(n, { type: 'character', choice: c });
}

/** Сколько ресурса дала карта (действие Рудника ещё не выбрано или одинаково вычитается). */
function gained(
  character: SeniorityCharacterId,
  seniority: number,
  burn: boolean,
  key: 'gold' | 'blood' | 'ore' | 'compromat',
  setup: (s: GameState) => GameState = (s) => s,
): { amount: number; left: number } {
  const run = (sen: number, c: SeniorityCharacterId, b: boolean) =>
    trigger(withCard(setup(game()), c, sen), b);
  // Латник без стажа ничего не приносит сам — берём карту без ресурсов для сравнения.
  const base = run(0, 'chronicler2', false);
  const s = run(seniority, character, burn);
  return { amount: res(s, 0)[key] - res(base, 0)[key], left: stage(s) };
}

describe('П. 139: колода со стажем', () => {
  it('30 карт, играется только с фракциями; прежняя колода не меняется', () => {
    expect(SENIORITY_ORDER).toHaveLength(30);
    const config = resolveConfig({ rules: { factions: true, seniorityDeck: true } });
    expect(characterDeck(config)).toEqual(SENIORITY_ORDER);
    expect(() => resolveConfig({ rules: { seniorityDeck: true } })).toThrow(/factions/);
    const old = characterDeck(resolveConfig({ rules: { factions: true } }));
    expect(old.some((id) => (SENIORITY_ORDER as string[]).includes(id))).toBe(false);
    for (const id of SENIORITY_ORDER) {
      expect(UPKEEP_TIERS.some((t) => t.upkeep === CHARACTERS[id].upkeep)).toBe(true);
    }
  });

  it('OQ-89, п. 140: карт ровно на 6 раундов по 5 — каждая выходит один раз', () => {
    const seen: CharacterId[] = [];
    let s = createGame({ rules: { ...RULES, ruler: false } }, 3);
    seen.push(...s.offer.characters);
    while (s.pending) {
      const pass = s.pending.kind === 'placement';
      const r = applyAction(s, pass ? { type: 'pass' } : getLegalActions(s)[0]!);
      for (const e of r.events) if (e.type === 'draftOffered') seen.push(...e.characters);
      s = r.state;
    }
    expect(s.deck).toEqual([]);
    expect([...seen].sort()).toEqual([...SENIORITY_ORDER].sort());
  });
});

describe('П. 139: хранить стаж (▲)', () => {
  it.each([
    ['bloodsucker2', 'blood'],
    ['treasurer2', 'gold'],
  ] as const)('П. 142, %s: 1, с 3 стажа — 2, стаж не тратится', (id, key) => {
    expect(gained(id, 0, false, key).amount).toBe(1);
    expect(gained(id, 2, false, key).amount).toBe(1);
    expect(gained(id, 3, false, key)).toEqual({ amount: 2, left: 3 });
    expect(gained(id, 4, false, key)).toEqual({ amount: 2, left: 4 });
  });

  it('Летописец: 1 / 2 / 3 престижа', () => {
    const prestige = (n: number) =>
      trigger(withCard(game(), 'chronicler2', n), false).players[0]!.prestige;
    expect([0, 2, 4].map(prestige)).toEqual([1, 2, 3]);
  });

  it('Гвардеец: жетон силы только там, где стоит Правитель; с 3 стажа — два', () => {
    const at = (region: 'valley' | 'forest', n: number) =>
      tokens(
        trigger(
          edit(withCard(game(true), 'guardsman', n), (d) => {
            d.ruler!.presence = region;
          }),
          false,
          'lair',
        ),
      );
    expect(at('forest', 0)).toBe(1);
    expect(at('forest', 3)).toBe(2);
    expect(at('valley', 4)).toBe(0);
  });

  it('Каменщик: предел 3 → 5 с 2 стажа; сброс 4 — ещё +2 за здание, но не больше 6', () => {
    const build = (n: number) => (s: GameState) =>
      edit(s, (d) => {
        d.config.checkInvariants = false; // здания без деталей
        for (let i = 0; i < n; i++) {
          d.buildings.push({ type: 'shop', owner: 0, region: 'forest', plot: `x${i}` as never });
        }
      });
    const gold = (n: number, sen: number, burn: boolean) => {
      const s = place(withCard(build(n)(game()), 'mason2', sen), 'mine', 1, { workerId: 'p0w0' });
      const c = choices(s).find((x) => x.kind === 'seniority' && x.burn > 0 === burn);
      const after = c ? act(s, { type: 'character', choice: c }) : s;
      return res(after, 0).gold - 20;
    };
    const mine = gold(0, 0, false); // доход самого Рудника
    expect(gold(4, 0, false) - mine).toBe(3);
    expect(gold(4, 2, false) - mine).toBe(4);
    expect(gold(2, 4, true) - mine).toBe(2 + 4);
    expect(gold(4, 4, true) - mine).toBe(4 + 6);
  });

  it('Ростовщик (п. 142): +1 золото; одну руду можно заменить золотом, с 2 стажа — две; и в Комиссариате', () => {
    const uses = (n: number) => {
      const s = place(withCard(game(), 'moneylender', n), 'commissariat', 2, { workerId: 'p0w0' });
      return getLegalActions(s).flatMap((a) =>
        a.type === 'locationAction' && a.choice.kind === 'buyVp' ? [a] : [],
      );
    };
    expect(uses(1)).toHaveLength(2);
    expect(uses(2)).toHaveLength(3);
    const s = place(withCard(game(), 'moneylender', 2), 'commissariat', 2, { workerId: 'p0w0' });
    const before = res(s, 0);
    const other = place(withCard(game(), 'chronicler2'), 'commissariat', 2, { workerId: 'p0w0' });
    expect(before.gold - res(other, 0).gold).toBe(P.moneylender.gold);
    const after = act(s, { type: 'locationAction', choice: { kind: 'buyVp', alchemy: 2 } });
    expect(before.ore - res(after, 0).ore).toBe(2);
    expect(before.gold - res(after, 0).gold).toBe(2);
    expect(after.alchemy).toBeNull();
    expect(after.alchemyOre).toBeUndefined();
    // П. 161: право стройки в Канцелярии тоже стоит руду — её так же заменяют золотом.
    const rights = getLegalActions(
      place(withCard(game(), 'moneylender', 1), 'chancery', 2, { workerId: 'p0w0' }),
    ).flatMap((a) => (a.type === 'locationAction' && a.choice.kind === 'buildRight' ? [a] : []));
    expect(rights.map((a) => a.choice)).toEqual([
      { kind: 'buildRight' },
      { kind: 'buildRight', alchemy: true },
    ]);
  });

  it('Наставник (п. 142): +1 стаж каждой другой карте, с 3 стажа — ещё +1 одной; без других карт пусто', () => {
    const cards = (s: GameState) =>
      setWorker(setWorker(s, 'p0w1', { character: 'barber', profession: 'spy' }), 'p0w2', {
        character: 'veteran',
        profession: 'architect',
      });
    const stages = (s: GameState) => ['p0w1', 'p0w2', 'p0w0'].map((id) => stage(s, id));
    expect(stages(trigger(withCard(cards(game()), 'mentor', 0), false))).toEqual([1, 1, 0]);
    expect(stages(trigger(withCard(cards(game()), 'mentor', 3), false))).toEqual([2, 1, 3]);
    // Карте у предела второй жетон не нужен — предлагается только другая.
    const full = edit(withCard(cards(game()), 'mentor', 3), (d) => {
      d.workers.find((w) => w.id === 'p0w1')!.seniority = 3;
    });
    expect(stages(trigger(full, false))).toEqual([4, 2, 3]);
    expect(choices(place(withCard(game(), 'mentor'), 'mine', 1, { workerId: 'p0w0' }))).toEqual([]);
  });
});

describe('П. 139: сбросить стаж (✕)', () => {
  it('Без нужного стажа сброс не предлагается', () => {
    const s = place(withCard(game(), 'oreMiner2', P.oreMiner2.burn - 1), 'mine', 1, {
      workerId: 'p0w0',
    });
    expect(choices(s)).toEqual([]);
    expect(stage(s)).toBe(P.oreMiner2.burn - 1);
  });

  it('Рудокоп (п. 142): +1 руда, сброс 3 — ещё +1', () => {
    expect(gained('oreMiner2', 3, false, 'ore')).toEqual({ amount: 1, left: 3 });
    expect(gained('oreMiner2', 3, true, 'ore')).toEqual({ amount: 2, left: 0 });
  });

  it('Исповедник и Цирюльник считают всех рабочих в госпитале', () => {
    const two = (s: GameState) => hospital(hospital(s, 'p1w0'), 'p2w0');
    expect(gained('confessor', 0, false, 'compromat', two).amount).toBe(2);
    expect(gained('confessor', 2, true, 'compromat', two)).toEqual({ amount: 3, left: 0 });
    expect(gained('barber', 0, false, 'blood', two).amount).toBe(4);
    expect(gained('barber', 3, true, 'blood', two)).toEqual({ amount: 8, left: 0 });
  });

  it('Вымогатель: +1 руда за чужого рабочего региона, не больше 3; сброс 3 — ещё +2', () => {
    const crowd = (s: GameState) =>
      put(
        put(put(put(s, 'p1w0', 'lair'), 'p1w1', 'lair', 2), 'p2w0', 'mine', 2),
        'p2w1',
        'witchCircle',
      );
    expect(gained('extortionist', 0, false, 'ore', crowd).amount).toBe(3);
    expect(gained('extortionist', 3, true, 'ore', crowd)).toEqual({ amount: 5, left: 0 });
    expect(gained('extortionist', 0, false, 'ore').amount).toBe(0);
  });

  it('Карманник: по 1 золоту у соперников региона, сброс 2 — ещё по 1, но не больше, чем есть', () => {
    const crowd = edit(put(put(game(), 'p1w0', 'lair'), 'p2w0', 'witchCircle'), (d) => {
      d.players[2]!.resources.gold = 1;
    });
    const s = trigger(withCard(crowd, 'pickpocket2', 2), true);
    expect([res(s, 1).gold, res(s, 2).gold, stage(s)]).toEqual([18, 0, 0]);
  });

  it('Баламут и Офицер: жетоны силы в свой регион', () => {
    expect(tokens(trigger(withCard(game(), 'troublemaker2', 2), false))).toBe(1);
    expect(tokens(trigger(withCard(game(), 'troublemaker2', 2), true))).toBe(2);
    const pair = put(game(), 'p0w1', 'lair');
    expect(tokens(trigger(withCard(pair, 'officer2'), false))).toBe(2);
    expect(tokens(trigger(withCard(pair, 'officer2', 3), true))).toBe(4);
  });

  it('Служака (п. 142): +1 золото и +1 себе; сброс 3 (после прибавки) — +1 каждой другой карте', () => {
    const s = setWorker(
      setWorker(game(), 'p0w1', { character: 'barber', profession: 'spy' }),
      'p0w2',
      { character: 'mason2', profession: 'architect' },
    );
    expect(gained('veteran', 0, false, 'gold').amount).toBe(1);
    expect(stage(trigger(withCard(s, 'veteran'), false))).toBe(1);
    const burned = trigger(withCard(s, 'veteran', 2), true);
    expect(['p0w0', 'p0w1', 'p0w2'].map((id) => stage(burned, id))).toEqual([0, 1, 1]);
  });

  it('Привратник: закрывает локацию, сброс 2 — две', () => {
    expect(trigger(withCard(game(), 'gatekeeper'), false).blocks).toHaveLength(1);
    expect(trigger(withCard(game(), 'gatekeeper', 2), true).blocks).toHaveLength(2);
  });

  it('Диверсант (п. 142): +1 свой жетон силы, чужие → золото; сброс 3 — ещё столько же своих', () => {
    const s = edit(game(), (d) => {
      d.powerTokens = [
        { owner: 1, region: 'forest', count: 2 },
        { owner: 2, region: 'city', count: 1 },
      ];
    });
    const plain = trigger(withCard(s, 'saboteur2', 3), false);
    expect([tokens(plain, 1), tokens(plain, 2), tokens(plain)]).toEqual([0, 1, 1]);
    expect(tokens(trigger(withCard(s, 'saboteur2', 3), true))).toBe(1 + 2);
    // Убирать нечего — свой жетон всё равно ложится, но сбрасывать стаж не за что.
    const empty = place(withCard(game(), 'saboteur2', 3), 'mine', 1, { workerId: 'p0w0' });
    expect([burns(empty), tokens(empty)]).toEqual([0, 1]);
  });

  it('Оружейник (п. 142): +1 жетон силы и жетон боя из сброса, сброс 2 — два; сброс пуст — только сила', () => {
    const s = edit(game(), (d) => {
      const t = d.players[0]!.combatTokens;
      for (const id of PHYSICAL_TOKENS.filter((x) => !COMBAT_TOKENS[x].sharesWith)) {
        t.discard[id] += t.hand[id];
        t.hand[id] = 0;
      }
    });
    const lying = (x: GameState) =>
      Object.values(x.players[0]!.combatTokens.discard).reduce((a, b) => a + b, 0);
    const before = lying(s);
    expect(before).toBeGreaterThan(1);
    expect(lying(trigger(withCard(s, 'armsmith'), false))).toBe(before - 1);
    expect(lying(trigger(withCard(s, 'armsmith', 2), true))).toBe(before - 2);
    expect(tokens(trigger(withCard(s, 'armsmith'), false))).toBe(1);
    expect(tokens(trigger(withCard(game(), 'armsmith', 2), false))).toBe(1);
  });

  it('Клеветник (п. 142): забирает 2 престижа, но не больше, чем есть; сброс 3 — ещё 1, у него же или у другого', () => {
    const s = edit(put(put(game(), 'p1w0', 'lair'), 'p2w0', 'witchCircle'), (d) => {
      d.players[1]!.prestige = 3;
      d.players[2]!.prestige = 1;
    });
    const n = place(withCard(s, 'slanderer', 3), 'mine', 1, { workerId: 'p0w0' });
    expect(choices(n).map((c) => (c.kind === 'seniority' ? c.players : null))).toEqual(
      expect.arrayContaining([[1], [2], [1, 1], [1, 2]]),
    );
    expect(choices(n)).toHaveLength(4);
    const both = act(n, {
      type: 'character',
      choice: { kind: 'seniority', burn: 3, players: [1, 2] },
    });
    expect(both.players.map((p) => p.prestige)).toEqual([3, 1, 0]);
    const poor = act(n, {
      type: 'character',
      choice: { kind: 'seniority', burn: 0, players: [2] },
    });
    expect(poor.players.map((p) => p.prestige)).toEqual([1, 3, 0]);
  });

  it('Гонец и Могильщик: рабочие уходят в запас или в госпиталь', () => {
    const s = put(put(game(), 'p0w1', 'lair'), 'p0w2', 'witchCircle');
    const back = trigger(withCard(s, 'messenger', 4), true, 'market');
    // П. 168: за двоих — та же 1 руда.
    expect(res(back, 0).ore).toBe(20 - P.messenger.ore);
    expect(['p0w1', 'p0w2'].map((id) => worker(back, id).position.kind)).toEqual([
      'reserve',
      'reserve',
    ]);
    const n = place(withCard(s, 'gravedigger2', 2), 'mine', 1, { workerId: 'p0w0' });
    const before = res(n, 0).ore;
    const buried = act(n, {
      type: 'character',
      choice: { kind: 'seniority', burn: 2, workerIds: ['p0w1', 'p0w2'] },
    });
    expect(worker(buried, 'p0w1').position.kind).toBe('hospital');
    expect(res(buried, 0).ore - before).toBeGreaterThanOrEqual(
      2 * (P.gravedigger2.orePerWorker + P.gravedigger2.more),
    );
    // П. 147: и жетон силы за каждого; никого не отправил — ничего.
    expect(tokens(buried)).toBe(2 * P.gravedigger2.powerTokensPerWorker);
    const nobody = act(n, {
      type: 'character',
      choice: { kind: 'seniority', burn: 0, workerIds: [] },
    });
    expect(tokens(nobody)).toBe(0);
  });

  it('Гонец: 1 руда за возврат; можно отказаться, без руды эффекта нет (п. 168)', () => {
    const s = put(withCard(game(), 'messenger'), 'p0w1', 'lair');
    const start = place(s, 'market', 1, { workerId: 'p0w0' });
    const pick = (workerIds: string[]) =>
      act(start, { type: 'character', choice: { kind: 'seniority', burn: 0, workerIds } });
    expect(choices(start)).toHaveLength(2);
    expect(res(start, 0).ore - res(pick(['p0w1']), 0).ore).toBe(P.messenger.ore);
    expect(worker(pick(['p0w1']), 'p0w1').position.kind).toBe('reserve');
    expect(res(pick([]), 0).ore).toBe(res(start, 0).ore);
    expect(worker(pick([]), 'p0w1').position.kind).toBe('slot');
    const poor = edit(s, (d) => {
      d.players[0]!.resources.ore = 0;
    });
    expect(choices(place(poor, 'market', 1, { workerId: 'p0w0' }))).toEqual([]);
  });

  it('Латник: действие дважды; сброс 3 — ещё и действие другого слота (п. 167)', () => {
    const contexts = (burn: boolean) => {
      const s = place(withCard(game(), 'armorer2', 3), 'market', 1, { workerId: 'p0w0' });
      const c = choices(s).find((x) => x.kind === 'seniority' && x.burn > 0 === burn)!;
      const log = applyAction(s, { type: 'character', choice: c });
      let n = log.state;
      const slots: number[] = log.events.flatMap((e) =>
        e.type === 'locationActionResolved' ? [e.slot] : [],
      );
      while (n.pending?.kind === 'locationAction') {
        const r = applyAction(n, getLegalActions(n)[0]!);
        slots.push(
          ...r.events.flatMap((e) => (e.type === 'locationActionResolved' ? [e.slot] : [])),
        );
        n = r.state;
      }
      return slots;
    };
    expect(contexts(false)).toEqual([1, 1]);
    expect(contexts(true)).toEqual([1, 1, 2]);
  });

  it('Латник: сброс после уже разыгранного действия — ещё раз своё и другой слот (п. 167)', () => {
    const free = edit(withCard(game(), 'armorer2', 3), (d) => {
      d.config.rules.effectOrder = 'free';
    });
    let s = place(free, 'market', 1, { workerId: 'p0w0' });
    const slots: number[] = [];
    const play = (action: Action) => {
      const r = applyAction(s, action);
      slots.push(...r.events.flatMap((e) => (e.type === 'locationActionResolved' ? [e.slot] : [])));
      s = r.state;
    };
    const resolve = () => {
      for (let i = 0; i < 9 && s.pending?.kind === 'locationAction'; i++)
        play(getLegalActions(s)[0]!);
    };
    play({ type: 'effectOrder', effect: 'location' });
    resolve();
    expect(slots).toEqual([1]);
    if (s.pending?.kind === 'effectOrder') play({ type: 'effectOrder', effect: 'character' });
    play({
      type: 'character',
      choice: choices(s).find((c) => c.kind === 'seniority' && c.burn > 0)!,
    });
    resolve();
    expect(slots).toEqual([1, 1, 2]);
    expect(stage(s)).toBe(0);
  });
});

describe('П. 139: особые карты', () => {
  it('Фонарщик: число закрытого жетона видит только подсмотревший; сброс 2 убирает жетон', () => {
    const s = trigger(withCard(game(true), 'lamplighter', 2), false);
    expect(s.pending).toMatchObject({ kind: 'burnSeniority', effect: 'lamplighter' });
    const region = s.ruler!.presence!;
    const real = s.ruler!.hidden![region];
    expect(getObservation(s, 0).ruler!.hidden![region]).toBe(real);
    expect(getObservation(s, 1).ruler!.hidden![region]).toBeNull();
    expect(determinize(getObservation(s, 0), 7).ruler!.hidden![region]).toBe(real);
    const dropped = act(s, { type: 'burnSeniority', burn: true });
    expect(dropped.ruler!.hidden![region]).toBeUndefined();
    expect(stage(dropped)).toBe(0);
    const kept = act(s, { type: 'burnSeniority', burn: false });
    expect(kept.ruler!.hidden![region]).toBe(real);
    expect(stage(kept)).toBe(2);
  });

  it('Лицемер: после выставления — бесплатно; до выставления за 3 стажа (п. 142) — вытеснить по новой профессии', () => {
    const s = edit(put(game(), 'p1w0', 'lair'), (d) => {
      d.locations.lair.professionTokens = ['spy'];
    });
    const early = (x: GameState) =>
      getLegalActions(x).filter((a) => a.type === 'place' && a.profession !== undefined);
    expect(early(withCard(s, 'hypocrite2', P.hypocrite2.burn - 1))).toEqual([]);
    const ready = withCard(s, 'hypocrite2', P.hypocrite2.burn);
    const a = early(ready).find((x) => x.type === 'place' && x.location === 'lair');
    expect(a).toMatchObject({ profession: 'spy', displace: true });
    const n = act(ready, a!);
    expect(worker(n).profession).toBe('spy');
    expect(stage(n)).toBe(0);
    expect(worker(n, 'p1w0').position.kind).toBe('hospital');
    expect(choices(n).every((c) => c.kind === 'hypocrite')).toBe(true);
  });

  it('Рудный барон: 2 руды только при победе в регионе; с 4 стажа — на выбор 2 ПО', () => {
    const finish = (winner: PlayerId | null, sen: number) => {
      let s = withCard(put(game(), 'p0w0', 'mine'), 'oreBaron2', sen);
      s = edit(s, (d) => {
        d.phase = 'combat';
        d.cardStash = [
          { workerId: 'p0w0', owner: 0, character: 'oreBaron2', amount: 2, region: 'forest' },
        ];
        d.combatWinners = { forest: winner };
        d.tasks = [{ t: 'startUpkeep' }];
        d.pending = { kind: 'garrison', player: 0, region: 'forest' };
      });
      return act(s, { type: 'garrison', deploy: false });
    };
    expect(res(finish(0, 0), 0).ore).toBe(22);
    expect(res(finish(1, 4), 0).ore).toBe(20);
    expect(stage(finish(1, 4))).toBe(4);
    const s = finish(0, 4);
    expect(s.pending).toMatchObject({ kind: 'burnSeniority', effect: 'oreBaron2' });
    const vp = act(s, { type: 'burnSeniority', burn: true });
    expect([vp.players[0]!.bonusVp - s.players[0]!.bonusVp, res(vp, 0).ore, stage(vp)]).toEqual([
      2, 20, 0,
    ]);
    const ore = act(s, { type: 'burnSeniority', burn: false });
    expect([res(ore, 0).ore, stage(ore)]).toEqual([22, 4]);
  });

  it('Перевёртыш: эффект чужой карты, стаж считает и тратит со своей', () => {
    const s = setWorker(game(), 'p1w0', { character: 'oreMiner2', profession: 'spy' });
    const { burn } = P.oreMiner2;
    const n = place(withCard(s, 'shapeshifter2', burn), 'mine', 1, { workerId: 'p0w0' });
    expect(choices(n)).toEqual([
      { kind: 'shapeshifter', character: 'oreMiner2', inner: { kind: 'seniority', burn: 0 } },
      { kind: 'shapeshifter', character: 'oreMiner2', inner: { kind: 'seniority', burn } },
    ]);
    const after = act(n, { type: 'character', choice: choices(n)[1]! });
    expect(stage(after)).toBe(0);
  });

  it('Костоправ: за 2 стажа вернувшийся вытесняет без совпадения профессии, но не Стража', () => {
    const base = edit(put(put(hospital(game(), 'p0w1'), 'p1w0', 'lair'), 'p2w0', 'market'), (d) => {
      d.locations.lair.professionTokens = ['spy'];
      d.locations.market.professionTokens = ['spy'];
    });
    const s = setWorker(base, 'p2w0', { profession: 'guard' });
    const targets = (n: number) =>
      choices(place(withCard(s, 'bonesetter', n), 'mine', 1, { workerId: 'p0w0' })).flatMap((c) =>
        c.kind === 'seniority' && c.burn > 0 ? [c.place?.location] : [],
      );
    expect(targets(1)).toEqual([]);
    expect(targets(2)).toContain('lair');
    expect(targets(2)).not.toContain('market');
  });

  it('Подрядчик: достраивает свою недостройку; сброс 3 — ещё одна деталь где угодно', () => {
    const site = edit(game(), (d) => {
      const f = d.players[0]!.faction!;
      f.grid[f.grid.indexOf('roof')] = null;
      d.sites.push({ plot: 'forest-mine', region: 'forest', owner: 0, part: 'roof' });
    });
    // Без недостройки и стажа карта не срабатывает.
    expect(trigger(withCard(game(), 'contractor2'), false).pending?.kind).not.toBe('build');
    const s = trigger(withCard(site, 'contractor2'), false);
    const parts = getLegalActions(s).flatMap((a) => (a.type === 'part' ? [a.choice] : []));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((c) => c.plot === 'forest-mine' && c.building)).toBe(true);
    let n = trigger(withCard(site, 'contractor2', 3), true);
    n = act(
      n,
      getLegalActions(n).find((a) => a.type === 'part')!,
    );
    while (n.pending?.kind === 'takePart' || n.pending?.kind === 'constellation') {
      n = act(n, getLegalActions(n)[0]!);
    }
    expect(n.pending).toMatchObject({ kind: 'build', source: { kind: 'extraPart' } });
  });
});

describe('П. 140: Ренегат', () => {
  // Регион Рудника: свой рабочий, чужой, чужой Страж; ещё один чужой — в другом регионе.
  const crowd = (seniority: number) => {
    let s = withCard(game(), 'renegade2', seniority);
    s = setWorker(s, 'p0w1', { profession: 'spy', character: null });
    s = setWorker(s, 'p1w0', { profession: 'spy', character: 'treasurer2' });
    s = setWorker(s, 'p1w1', { profession: 'guard', character: null });
    s = setWorker(s, 'p2w0', { profession: 'spy', character: null });
    const forest = LOCATION_ORDER.filter((l) => LOCATIONS[l].region === 'forest' && l !== 'mine');
    s = put(s, 'p0w1', forest[0]!);
    s = put(s, 'p1w0', forest[0]!, 2);
    s = put(s, 'p1w1', forest[1]!);
    s = put(s, 'p2w0', 'commissariat');
    return edit(s, (d) => {
      d.workers.find((w) => w.id === 'p1w0')!.seniority = 2;
    });
  };
  const kinds = (s: GameState) =>
    ['p0w0', 'p0w1', 'p1w0', 'p1w1', 'p2w0'].map((id) => worker(s, id).position.kind);

  it('+1 руда и +1 жетон силы; без сброса никого не трогает', () => {
    const before = crowd(3);
    const s = trigger(before, false);
    expect(tokens(s)).toBe(P.renegade2.powerTokens);
    expect(res(s, 0).ore - res(before, 0).ore).toBeGreaterThanOrEqual(P.renegade2.ore);
    expect(kinds(s)).toEqual(['slot', 'slot', 'slot', 'slot', 'slot']);
    expect(stage(s)).toBe(3);
  });

  it('Сброс 3: остальные рабочие региона, и свои, в госпитале; Стражи и другие регионы целы', () => {
    const before = crowd(3);
    const s = trigger(before, true);
    expect(kinds(s)).toEqual(['slot', 'hospital', 'hospital', 'slot', 'slot']);
    expect(stage(s)).toBe(0);
    // П. 151: это не вытеснение — ни компромата, ни Процветания; стаж цел (п. 141).
    expect(res(s, 1).compromat).toBe(res(before, 1).compromat);
    expect(res(s, 0).compromat).toBe(res(before, 0).compromat);
    expect(stage(s, 'p1w0')).toBe(2);
    expect(s.prosperity.forest).toBe(before.prosperity.forest);
  });

  it('Сбрасывать стаж не из-за кого — варианта нет', () => {
    const s = place(withCard(game(), 'renegade2', 4), 'mine', 1, { workerId: 'p0w0' });
    expect(burns(s)).toBe(0);
    expect(tokens(s)).toBe(P.renegade2.powerTokens);
  });

  it('OQ-42: Костоправ, вернувший Ренегата, под взрыв не попадает', () => {
    let s = withCard(game(), 'bonesetter');
    s = setWorker(s, 'p0w1', { profession: 'guard', character: 'renegade2' });
    s = hospital(s, 'p0w1');
    s = edit(s, (d) => {
      d.workers.find((w) => w.id === 'p0w0')!.profession = 'spy';
      d.workers.find((w) => w.id === 'p0w1')!.seniority = 4;
    });
    s = place(s, 'mine', 1, { workerId: 'p0w0' });
    const back = getLegalActions(s).find(
      (a) =>
        a.type === 'character' &&
        a.choice.kind === 'seniority' &&
        a.choice.place &&
        LOCATIONS[a.choice.place.location].region === 'forest',
    )!;
    s = act(s, back);
    expect(worker(s, 'p0w1').position.kind).toBe('slot');
    expect(burns(s)).toBe(0);
  });
});

describe('П. 147: «Стаж в бой» после эффекта карты', () => {
  /** Игрок 0 — Знать (меняется фракцией с её хозяином). */
  const nobility = (s: GameState) =>
    edit(s, (d) => {
      const host = d.players.find((p) => p.faction!.id === 'nobility')!;
      const me = d.players[0]!;
      [host.faction, me.faction] = [me.faction!, host.faction!];
    });

  it.each(['fixed', 'free'] as const)(
    'Карта играет со своим стажем, остаток уходит в силу (порядок %s)',
    (effectOrder) => {
      const token = (character: SeniorityCharacterId, n: number, burn: number) => {
        let s = edit(nobility(withCard(game(), character, n)), (d) => {
          d.config.rules.effectOrder = effectOrder;
        });
        s = act(
          s,
          getLegalActions(s).find(
            (a) =>
              a.type === 'place' &&
              a.token &&
              a.workerId === 'p0w0' &&
              a.location === 'mine' &&
              !a.displace,
          )!,
        );
        if (s.pending?.kind === 'effectOrder')
          s = act(s, { type: 'effectOrder', effect: 'character' });
        if (s.pending?.kind === 'character') {
          s = act(s, { type: 'character', choice: { kind: 'seniority', burn } });
        }
        return [s.players[0]!.prestige, tokens(s), stage(s)];
      };
      const { chronicler2: c, troublemaker2: t } = P;
      // ▲▲ Летописца работает, и те же 2 стажа уходят в силу.
      expect(token('chronicler2', 2, 0)).toEqual([c.prestige + c.more, 2, 0]);
      // Баламут: сбросил ✕✕ ради карты — в силу уходит только остаток.
      expect(token('troublemaker2', 3, t.burn)).toEqual([
        0,
        t.powerTokens + t.more + 3 - t.burn,
        0,
      ]);
      expect(token('troublemaker2', 3, 0)).toEqual([0, t.powerTokens + 3, 0]);
    },
  );
});

describe('П. 140: Звездочёт', () => {
  /** Сетка игрока 0: пустые клетки `empty` (детали сгорели), остальное — как раздали. */
  const holes = (empty: number[], seniority = 0) =>
    edit(withCard(game(), 'stargazer', seniority), (d) => {
      const f = d.players[0]!.faction!;
      for (const i of empty) f.grid[i] = null;
      f.burned = empty.length;
    });
  const moves = (s: GameState) =>
    getLegalActions(s).flatMap((a) => (a.type === 'movePart' && a.move ? [a.move] : []));

  it('Полная сетка — двигать некуда, эффекта нет', () => {
    expect(trigger(withCard(game(), 'stargazer'), false).pending?.kind).not.toBe('movePart');
  });

  it('Двигает любую деталь в пустую клетку; можно не двигать (OQ-93)', () => {
    const s = trigger(holes([0]), false);
    expect(s.pending?.kind).toBe('movePart');
    expect(moves(s)).toHaveLength(GRID_SIZE ** 2 - 1);
    const part = s.players[0]!.faction!.grid[5];
    const n = act(s, { type: 'movePart', move: { from: 5, to: 0 } });
    expect(n.players[0]!.faction!.grid[0]).toBe(part);
    expect(n.players[0]!.faction!.grid[5]).toBeNull();
    const skip = act(s, { type: 'movePart', move: null });
    expect(skip.players[0]!.faction!.grid).toEqual(s.players[0]!.faction!.grid);
  });

  it('Освободившаяся клетка открывает апгрейд; клетки созвездия больше не занять', () => {
    const f = game().players[0]!.faction!;
    const id = FACTIONS[f.id].upgrades[0]!.id;
    const cells = upgradePositions(id)[0]!;
    const spare = Array.from({ length: GRID_SIZE ** 2 }, (_, i) => i).filter(
      (i) => !cells.includes(i),
    );
    const last = cells.at(-1)!;
    // Подбираем лишнюю пустую клетку, с которой до хода ничего не открыто.
    for (const extra of spare) {
      const s = trigger(holes([...cells.slice(0, -1), extra]), false);
      if (s.pending?.kind !== 'movePart') continue;
      let n = act(s, { type: 'movePart', move: { from: last, to: extra } });
      if (n.pending?.kind === 'constellation') {
        n = act(
          n,
          getLegalActions(n).find((a) => a.type === 'constellation' && a.upgrade === id)!,
        );
      }
      const open = n.players[0]!.faction!.upgrades;
      expect(open.map((u) => u.id)).toContain(id);
      const taken = open.flatMap((u) => u.cells);
      expect(partMoves(n, 0).some((m) => taken.includes(m.to))).toBe(false);
      return;
    }
    throw new Error('Не нашлось клетки для проверки');
  });

  it('Сброс 3: до двух деталей подряд (п. 147), отказ обрывает серию', () => {
    const series = (stopAfter: number) => {
      let s = trigger(holes([], P.stargazer.burn), true);
      let placed = 0;
      while (s.pending) {
        const { pending } = s;
        if (pending.kind === 'build') {
          expect(pending.source.kind).toBe('stargazer');
          if (placed === stopAfter) {
            s = act(s, { type: 'build', choice: null });
            continue;
          }
          placed += 1;
          s = act(
            s,
            getLegalActions(s).find((a) => a.type === 'part')!,
          );
        } else if (pending.kind === 'takePart' || pending.kind === 'constellation') {
          s = act(s, getLegalActions(s)[0]!);
        } else break;
      }
      expect(stage(s)).toBe(0);
      return placed;
    };
    expect(series(Infinity)).toBe(P.stargazer.parts);
    expect(series(1)).toBe(1);
  });
});

describe('П. 139: партии целиком', () => {
  it.each([1, 2, 3, 4])('случайная партия %i доходит до конца без нарушений', (seed) => {
    let s = createGame({ rules: { ...RULES, effectOrder: seed % 2 ? 'free' : 'fixed' } }, seed);
    let x = seed;
    const seen = new Set<CharacterId>();
    while (s.pending) {
      const legal: Action[] = getLegalActions(s);
      x = (x * 48271) % 2147483647;
      const r = applyAction(s, legal[x % legal.length]!);
      for (const e of r.events) if (e.type === 'characterTriggered') seen.add(e.character);
      s = r.state;
    }
    expect(s.phase).toBe('gameOver');
    expect(seen.size).toBeGreaterThan(0);
  });
});
