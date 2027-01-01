import {
  BANNER_TOKENS,
  BLOOD_PER_PRESTIGE,
  COMBAT_TOKENS,
  FACTIONS,
  FACTION_ORDER,
  FACTION_DEFAULTS,
  GRID_SIZE,
  PARTS_BUILDING_PRESTIGE,
  PROSPERITY,
  TREASURY_PRESTIGE,
  ERRAND_PRESTIGE,
  type CombatTokenId,
  type FactionId,
  type PartId,
  type RegionId,
  type UpgradeId,
} from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getLegalActions, getObservation } from './engine';
import { determinize } from './determinize';
import { canAfford, pay } from './economy';
import { constellationCells, openableUpgrades, upgradePositions } from './factions';
import { act, edit, moveWorker, newGame, place, res, setWorker, turnTo } from './testing';
import type { Action, GameEvent, GameState, PlayerId } from './types';

const FACTION_BY_SEAT: FactionId[] = ['nobility', 'merchants', 'power'];

/** Партия варианта: кресло 0 — Знать, 1 — Торговцы, 2 — Власть; ход у `player`. */
function game(player: PlayerId = 0, ruler = false): GameState {
  const s = edit(newGame({ rules: { factions: true, ruler } }), (d) => {
    d.players.forEach((p, i) => {
      const id = FACTION_BY_SEAT[i]!;
      const grid = (Object.entries(FACTIONS[id].parts) as [PartId, number][]).flatMap(([part, n]) =>
        Array.from({ length: n }, () => part),
      );
      p.faction = { id, grid, upgrades: [], tokenUsed: false, burned: 0 };
      p.resources = { gold: 20, blood: 20, ore: 20, compromat: 20 };
    });
  });
  return turnTo(s, player);
}

const upgrade = (s: GameState, player: PlayerId, id: UpgradeId) =>
  edit(s, (d) => {
    d.config.checkInvariants = false; // апгрейд выдан без созвездия
    d.players[player]!.faction!.upgrades.push({ id, cells: [] });
  });

/** Дать право стройки и вернуть ход размещения после него. */
const buildRight = (s: GameState, player: PlayerId) =>
  edit(s, (d) => {
    d.pending = { kind: 'build', player, source: { kind: 'chancery' } };
    d.tasks = [{ t: 'placementTurn', first: false }];
  });

function putPart(s: GameState, player: PlayerId, part: PartId, plot: string, log?: GameEvent[]) {
  let n = buildRight(s, player);
  const a = getLegalActions(n).find(
    (x) => x.type === 'part' && x.choice.part === part && x.choice.plot === plot,
  );
  if (!a) throw new Error(`Нельзя положить ${part} на ${plot}`);
  n = act(n, a, log);
  while (n.pending?.kind === 'takePart') n = act(n, getLegalActions(n)[0]!, log);
  return n;
}

/** Бой региона: рабочие уже стоят, жетоны по креслам; решения после вскрытия — `decide`. */
function fight(
  s: GameState,
  region: RegionId,
  tokens: Partial<Record<PlayerId, CombatTokenId>>,
  decide: (legal: Action[], s: GameState) => Action = (l) => l[0]!,
) {
  const log: GameEvent[] = [];
  let n = edit(s, (d) => {
    d.phase = 'combat';
    d.tasks = [{ t: 'combat', region }, { t: 'startUpkeep' }];
    // Решение без последствий — запускает очередь.
    d.pending = { kind: 'garrison', player: 0, region };
  });
  n = act(n, { type: 'garrison', deploy: false }, log);
  while (n.phase === 'combat' && n.pending) {
    const p = n.pending;
    const a: Action =
      p.kind === 'combatToken'
        ? { type: 'combatToken', token: tokens[p.player] ?? 'decoy' }
        : decide(getLegalActions(n), n);
    n = act(n, a, log);
  }
  return { s: n, log };
}

const at = (s: GameState, id: string, location: 'mine' | 'lair' | 'witchCircle' | 'market') =>
  moveWorker(s, id, { kind: 'slot', location, slot: 1 });

const resolved = (log: GameEvent[]) =>
  log.flatMap((e) => (e.type === 'combatResolved' ? [e] : []))[0]!;

describe('П. 137: раздача фракций и сеток', () => {
  it('У каждого своя фракция и сетка 4×4 с раскладкой 6/6/4; раскладка зависит от seed', () => {
    const s = createGame({ rules: { factions: true } }, 1);
    expect(new Set(s.players.map((p) => p.faction?.id)).size).toBe(3);
    for (const p of s.players) {
      const f = p.faction!;
      expect(f.grid).toHaveLength(GRID_SIZE ** 2);
      expect(Object.values(FACTIONS[f.id].parts).sort()).toEqual([4, 6, 6]);
      for (const [part, n] of Object.entries(FACTIONS[f.id].parts)) {
        expect(f.grid.filter((x) => x === part)).toHaveLength(n);
      }
    }
    const other = createGame({ rules: { factions: true } }, 2);
    expect(other.players.map((p) => p.faction?.grid)).not.toEqual(
      s.players.map((p) => p.faction?.grid),
    );
  });

  it('Без переключателя фракций нет, партия прежняя; вчетвером вариант не играется', () => {
    expect(createGame({}, 1).players.every((p) => p.faction === undefined)).toBe(true);
    expect(() => createGame({ playerCount: 4, rules: { factions: true } }, 1)).toThrow();
  });
});

describe('П. 137: созвездия', () => {
  it('П. 160: у каждого созвездия четыре положения на сетке', () => {
    for (const id of FACTION_ORDER) {
      for (const u of FACTIONS[id].upgrades) {
        expect(u.constellation.map((r) => r.length)).toEqual([3, 3, 3]);
        expect(constellationCells(u)).toHaveLength(4);
      }
    }
  });

  it('П. 160: после любых двух апгрейдов третьему есть место не реже чем в 9 случаях из 10', () => {
    const apart = (a: number[], b: number[]) => !a.some((x) => b.includes(x));
    for (const id of FACTION_ORDER) {
      const all = FACTIONS[id].upgrades.map(constellationCells);
      const fits = all.flatMap((third, i) => {
        const [a, b] = all.filter((_, j) => j !== i) as [number[][], number[][]];
        return a.flatMap((x) =>
          b.filter((y) => apart(x, y)).map((y) => third.some((z) => apart(x, z) && apart(y, z))),
        );
      });
      expect(fits.filter(Boolean).length / fits.length).toBeGreaterThan(0.9);
    }
  });

  it('Клетка идёт только в одно созвездие', () => {
    const s = game();
    const f = structuredClone(s.players[0]!.faction!);
    f.grid = f.grid.map(() => null);
    const [first] = openableUpgrades(f);
    f.upgrades.push({ id: first!.upgrade, cells: first!.cells });
    for (const o of openableUpgrades(f)) {
      expect(o.upgrade).not.toBe(first!.upgrade);
      expect(o.cells.some((x) => first!.cells.includes(x))).toBe(false);
    }
  });

  it('Взятая деталь закрывает созвездие — апгрейд открывается', () => {
    const cells = upgradePositions('status')[0]!;
    const last = cells[0]!;
    let s = edit(game(), (d) => {
      const f = d.players[0]!.faction!;
      // Лишние клетки считаются сгоревшими.
      for (const i of cells.slice(1)) f.grid[i] = null;
      f.burned = cells.length - 1;
    });
    const part = s.players[0]!.faction!.grid[last]!;
    s = buildRight(s, 0);
    s = act(
      s,
      getLegalActions(s).find((a) => a.type === 'part' && a.choice.part === part)!,
    );
    const log: GameEvent[] = [];
    s = act(s, { type: 'takePart', cell: last }, log);
    expect(s.players[0]!.faction!.upgrades).toEqual([{ id: 'status', cells: [...cells] }]);
    expect(log.some((e) => e.type === 'upgradeOpened')).toBe(true);
  });
});

describe('П. 137: стройка из деталей', () => {
  it('Крыша + фундамент = Склеп: два права, цены деталей, 4 престижа и Процветание за достройку', () => {
    const s = game();
    const half = putPart(s, 0, 'roof', 'forest-mine');
    expect(half.buildings).toEqual([]);
    expect(half.sites).toEqual([{ plot: 'forest-mine', region: 'forest', owner: 0, part: 'roof' }]);
    // П. 157: крыша — 1 золото и 1 компромат, фундамент — 1 руда.
    expect(res(half, 0)).toEqual({ gold: 19, blood: 20, ore: 20, compromat: 19 });
    expect(half.players[0]!.prestige).toBe(0);
    const done = putPart(half, 0, 'base', 'forest-mine');
    expect(res(done, 0).ore).toBe(19);
    expect(done.sites).toEqual([]);
    expect(done.buildings).toMatchObject([{ type: 'crypt', owner: 0, plot: 'forest-mine' }]);
    expect(res(done, 0).ore).toBe(19);
    expect(done.players[0]!.prestige).toBe(PARTS_BUILDING_PRESTIGE);
    expect(done.prosperity.forest).toBe(PROSPERITY.perBuilding);
  });

  it('Лавка = фундамент + корпус, Аббатство = крыша + корпус; две одинаковые детали не складываются', () => {
    const half = putPart(game(), 0, 'body', 'forest-mine');
    const next = getLegalActions(buildRight(half, 0)).flatMap((a) =>
      a.type === 'part' && a.choice.plot === 'forest-mine' ? [a.choice] : [],
    );
    expect(next.map((c) => [c.part, c.building])).toEqual([
      ['roof', 'abbey'],
      ['base', 'shop'],
    ]);
  });

  it('П. 152: лимита зданий одного вида нет', () => {
    let s = game();
    for (const plot of ['forest-mine', 'forest-lair', 'valley-mass', 'valley-tavern']) {
      s = putPart(putPart(s, 0, 'roof', plot), 0, 'base', plot);
    }
    expect(s.buildings.filter((b) => b.owner === 0 && b.type === 'crypt')).toHaveLength(4);
  });

  it('На участок с чужой недостройкой можно положить свою; достроил первый — деталь соперника сгорела', () => {
    let s = putPart(game(), 0, 'roof', 'forest-mine');
    s = putPart(s, 1, 'body', 'forest-mine');
    expect(s.sites).toHaveLength(2);
    const log: GameEvent[] = [];
    s = putPart(s, 1, 'base', 'forest-mine', log);
    expect(s.buildings).toMatchObject([{ type: 'shop', owner: 1 }]);
    expect(s.sites).toEqual([]);
    expect(s.players[0]!.faction!.burned).toBe(1);
    expect(log).toContainEqual({
      type: 'partBurned',
      player: 0,
      part: 'roof',
      plot: 'forest-mine',
    });
  });
});

describe('П. 137: награды за бой', () => {
  const solo = (level: 1 | 2 | 3) =>
    edit(at(game(), 'p0w0', 'mine'), (d) => {
      d.prosperity.forest = PROSPERITY.levels[level - 1]!;
    });
  const skipBuild = (l: Action[]) => l.at(-1)!;

  it('Уровень 1: 2 ресурса и право стройки в регионе боя', () => {
    const { s, log } = fight(solo(1), 'forest', {}, (l) => {
      expect(l.flatMap((a) => (a.type === 'part' ? [a.choice.region] : []))).toContain('forest');
      expect(l.every((a) => a.type !== 'part' || a.choice.region === 'forest')).toBe(true);
      return skipBuild(l);
    });
    expect(res(s, 0).blood).toBe(22);
    expect(log).toContainEqual({ type: 'buildDeclined', player: 0, source: 'battle' });
  });

  it('Уровень 2: 3 ресурса и на выбор ПО или право', () => {
    const vp = fight(solo(2), 'forest', {}, (l) => {
      expect(l.map((a) => a.type === 'battleReward' && a.take)).toEqual(['vp', 'build']);
      return l[0]!;
    }).s;
    expect([res(vp, 0).blood, vp.players[0]!.bonusVp]).toEqual([23, 1]);
    const { s, log } = fight(solo(2), 'forest', {}, skipBuild);
    expect(s.players[0]!.bonusVp).toBe(0);
    expect(log.some((e) => e.type === 'buildDeclined')).toBe(true);
  });

  it('Уровень 3: 2 ПО, 3 ресурса и право; 2-е место — 3 ресурса', () => {
    const s0 = at(at(solo(3), 'p0w1', 'lair'), 'p1w0', 'witchCircle');
    const { s, log } = fight(s0, 'forest', {}, skipBuild);
    expect([res(s, 0).blood, s.players[0]!.bonusVp]).toEqual([23, 2]);
    expect(res(s, 1).blood).toBe(23);
    expect(log.filter((e) => e.type === 'buildDeclined')).toHaveLength(1);
  });
});

describe('П. 137: Знать', () => {
  const senior = (n: number) =>
    edit(setWorker(game(), 'p0w0', { profession: 'guard', character: 'storekeeper' }), (d) => {
      d.workers.find((w) => w.id === 'p0w0')!.seniority = n;
    });

  it('Жетон: стаж выставляемого персонажа становится жетонами силы, раз в раунд', () => {
    let s = senior(3);
    const a = getLegalActions(s).find(
      (x) => x.type === 'place' && x.token && x.workerId === 'p0w0' && x.location === 'mine',
    )!;
    s = act(s, a);
    expect(s.powerTokens).toEqual([{ owner: 0, region: 'forest', count: 3 }]);
    expect(s.workers.find((w) => w.id === 'p0w0')!.seniority).toBe(0);
    expect(getLegalActions(turnTo(s, 0)).some((x) => x.type === 'place' && x.token)).toBe(false);
  });

  it('Стаж копится у сохранённого персонажа, вытеснение его не снимает (п. 141); «Быстрый стаж» и «Родословная»', () => {
    const endRound = (s: GameState) => {
      let n = edit(s, (d) => {
        d.phase = 'combat';
        d.pending = { kind: 'garrison', player: 0, region: 'forest' };
        d.tasks = [{ t: 'finishRound' }];
      });
      n = act(n, { type: 'garrison', deploy: false });
      return n;
    };
    const tokens = (s: GameState) => s.workers.find((w) => w.id === 'p0w0')!.seniority;
    const slow = endRound(senior(0));
    expect([tokens(slow), slow.players[0]!.prestige]).toEqual([
      FACTION_DEFAULTS.seniorityPerRound,
      0,
    ]);
    const fast = endRound(upgrade(upgrade(senior(0), 0, 'fastSeniority'), 0, 'lineage'));
    // П. 155: «Родословная» считает стаж до начисления — новый персонаж даёт престиж со следующего раунда.
    expect([tokens(fast), fast.players[0]!.prestige]).toEqual([FACTION_DEFAULTS.seniorityFast, 0]);
    expect(endRound(upgrade(senior(1), 0, 'lineage')).players[0]!.prestige).toBe(1);
    expect(tokens(endRound(senior(3)))).toBe(FACTION_DEFAULTS.seniorityMax);

    let s = edit(turnTo(senior(2), 1), (d) => {
      const w = d.workers.find((x) => x.id === 'p0w0')!;
      w.position = { kind: 'slot', location: 'mine', slot: 1 };
      w.profession = 'architect';
      d.locations.mine.professionTokens = ['spy'];
    });
    s = setWorker(s, 'p1w0', { profession: 'spy' });
    s = place(s, 'mine', 2, { workerId: 'p1w0', displace: true });
    expect(tokens(s)).toBe(2);
  });

  it('П. 147: «Статус обязывает» — 1 престиж покрывает до 3 недостающих крови одной оплаты', () => {
    const status = upgrade(game(), 0, 'status');
    const cost = (blood: number, prestige: number, need: number) => {
      const s = edit(status, (d) => {
        d.players[0]!.resources.blood = blood;
        d.players[0]!.prestige = prestige;
      });
      if (!canAfford(s, 0, { blood: need })) return null;
      const c = { draft: structuredClone(s), events: [] };
      pay(c, 0, { blood: need }, 'upkeep');
      return [c.draft.players[0]!.resources.blood, c.draft.players[0]!.prestige];
    };
    expect(cost(1, 5, 1 + BLOOD_PER_PRESTIGE)).toEqual([0, 4]);
    expect(cost(0, 5, 1 + BLOOD_PER_PRESTIGE)).toEqual([0, 3]);
    expect(cost(0, 1, 1 + BLOOD_PER_PRESTIGE)).toBeNull();
  });

  it('Победа с Пустышкой даёт престиж, с другим жетоном — нет', () => {
    const win = (t: CombatTokenId) =>
      fight(at(game(), 'p0w0', 'mine'), 'forest', { 0: t }, (l) => l.at(-1)!).s.players[0]!
        .prestige;
    expect(win('decoy')).toBe(FACTION_DEFAULTS.decoyPrestige);
    expect(win('plus2')).toBe(0);
  });
});

describe('П. 137: Торговцы', () => {
  it('«Сделка»: встать в занятый чужой слот, сделать действие, золото — владельцу', () => {
    const s0 = at(game(1), 'p0w0', 'mine');
    const a = getLegalActions(s0).find(
      (x) => x.type === 'place' && x.token && x.location === 'mine' && x.slot === 1,
    )!;
    const s = act(s0, a);
    const gain = res(place(game(1), 'mine', 1), 1).gold - 20;
    expect(res(s, 1).gold).toBe(20 + gain - FACTION_DEFAULTS.dealGold);
    expect(res(s, 0).gold).toBe(20 + FACTION_DEFAULTS.dealGold);
    expect(
      s.workers.filter((w) => w.position.kind === 'slot' && w.position.location === 'mine'),
    ).toHaveLength(2);
  });

  it('«Золото»: нехватка крови 1 к 1, руды 2 к 1; компромат не заменяется', () => {
    let s = edit(upgrade(game(), 1, 'gold'), (d) => {
      d.players[1]!.resources = { gold: 10, blood: 0, ore: 0, compromat: 0 };
    });
    const c = { draft: structuredClone(s), events: [] };
    pay(c, 1, { blood: 2 }, 'upkeep');
    expect(res(c.draft, 1)).toMatchObject({ gold: 8, blood: 0 });
    s = putPart(s, 1, 'base', 'forest-mine');
    expect(res(s, 1)).toMatchObject({ gold: 8, ore: 0 });
    const parts = getLegalActions(buildRight(s, 1)).flatMap((x) =>
      x.type === 'part' ? [x.choice.part] : [],
    );
    expect(parts).toContain('body');
    expect(parts).not.toContain('roof');
    // П. 161: право — за руду, без неё Торговцы платят 2 золота; 8 − вход 1 − 2.
    s = act(place(turnTo(s, 1), 'chancery', 2), {
      type: 'locationAction',
      choice: { kind: 'buildRight' },
    });
    expect(res(s, 1)).toMatchObject({ gold: 5, ore: 0 });
    expect(s.pending).toMatchObject({ kind: 'build', player: 1 });
  });

  it('П. 161: руда на право считается вместе с деталью — на одну руду фундамент не купить', () => {
    const offer = (ore: number, gold = 2) => {
      const s = edit(game(), (d) => {
        d.players[0]!.resources = { gold, blood: 0, ore, compromat: 0 };
      });
      return getLegalActions(place(s, 'chancery', 2)).some(
        (a) => a.type === 'locationAction' && a.choice.kind === 'buildRight',
      );
    };
    expect(offer(1)).toBe(false);
    expect(offer(2)).toBe(true);
    expect(offer(1, 4)).toBe(true); // хватает на корпус: 4 − вход 1 = 3 золота
  });

  it('«Продажа»: при сбросе персонажа ресурс за каждый жетон стажа', () => {
    let s = upgrade(setWorker(game(), 'p1w0', { profession: 'guard' }), 1, 'sale');
    s = edit(s, (d) => {
      d.workers.find((w) => w.id === 'p1w0')!.seniority = 3;
      d.phase = 'upkeep';
      d.pending = { kind: 'upkeep', player: 1, workerId: 'p1w0' };
      d.tasks = [{ t: 'finishRound' }];
    });
    const log: GameEvent[] = [];
    act(s, { type: 'upkeep', choice: 'discard' }, log);
    expect(log).toContainEqual({
      type: 'resourcesChanged',
      player: 1,
      delta: { [FACTION_DEFAULTS.saleResource]: 3 * FACTION_DEFAULTS.saleAmount },
      reason: 'sale',
    });
  });

  const duel = () => at(at(at(game(), 'p1w0', 'mine'), 'p0w0', 'lair'), 'p1w1', 'market');

  it('Откуп: пойманный Манёвр срабатывает, Щит без +1, золото — владельцу Щита', () => {
    const run = (pay: boolean) =>
      fight(duel(), 'forest', { 0: 'shield', 1: 'reinforce' }, (l) =>
        l[0]!.type === 'bribe' ? { type: 'bribe', pay } : l.at(-1)!,
      );
    const paid = run(true);
    expect(resolved(paid.log).winner).toBe(1);
    expect(resolved(paid.log).strengths).toMatchObject([
      { player: 0, strength: 1 },
      { player: 1, strength: 2 },
    ]);
    expect(paid.log).toContainEqual({
      type: 'shieldBribed',
      player: 1,
      target: 0,
      region: 'forest',
      gold: FACTION_DEFAULTS.bribeGold,
    });
    const refused = run(false);
    expect(resolved(refused.log).winner).toBe(0);
    expect(resolved(refused.log).strengths[0]?.strength).toBe(1 + COMBAT_TOKENS.shield.strength);
  });

  it('«Подмена»: вскрытую Пустышку заменяет жетон из сброса, всегда за 2 золота (п. 149)', () => {
    const s0 = edit(upgrade(duel(), 1, 'swap'), (d) => {
      const t = d.players[1]!.combatTokens;
      t.hand.thrust = 0;
      t.discard.thrust = 1;
    });
    const { s, log } = fight(s0, 'forest', { 0: 'plus2', 1: 'decoy' }, (l) =>
      l[0]!.type === 'swapToken' ? { type: 'swapToken', token: 'thrust' } : l.at(-1)!,
    );
    expect(resolved(log).winner).toBe(1);
    expect(log).toContainEqual(
      expect.objectContaining({
        type: 'tokenSwapped',
        token: 'thrust',
        cost: FACTION_DEFAULTS.swapGold,
      }),
    );
    expect(s.players[1]!.combatTokens.hand.decoy).toBe(1);
  });
});

describe('П. 137: Власть', () => {
  /** Правитель в Лесу: открытая сила `open`, закрытый жетон 0. */
  const ruled = (open: number, player: PlayerId = 2) =>
    edit(game(player, true), (d) => {
      const r = d.ruler!;
      delete r.decree;
      r.presence = 'forest';
      r.strength = { forest: open, valley: 0, city: 0 };
      r.hidden = { forest: 0 };
      r.token = { forest: open };
      r.vp = 0;
    });

  it('«Высочайшее поручение»: фигурка переходит в регион выставления вместе с силой', () => {
    let s = ruled(2);
    const a = getLegalActions(s).find(
      (x) => x.type === 'place' && x.token && x.location === 'market',
    )!;
    expect(
      getLegalActions(s).some((x) => x.type === 'place' && x.token && x.location === 'mine'),
    ).toBe(false);
    const before = s.prosperity;
    s = act(s, a);
    expect(s.ruler).toMatchObject({
      presence: 'valley',
      strength: { forest: 0, valley: 2 },
      hidden: { valley: 0 },
    });
    // П. 165: Правитель пришёл в Долину — она процветает, Лес ничего не теряет.
    expect(s.prosperity).toEqual({ ...before, valley: before.valley + PROSPERITY.perRuler });
  });

  it('Пп. 145–146: награда за 1-е место там, куда Власть привела Правителя, — ещё престиж', () => {
    const prestige = (s: GameState) => {
      const { log } = fight(s, 'forest', {}, (l) => l.at(-1)!);
      return log.flatMap((e) => (e.type === 'prestigeChanged' && e.reason === 'errand' ? [e] : []));
    };
    const used = (s: GameState, player: PlayerId = 2) =>
      edit(s, (d) => {
        d.players[player]!.faction!.tokenUsed = true;
      });
    const won = at(ruled(0), 'p2w0', 'mine');
    expect(prestige(used(won))).toMatchObject([{ player: 2, from: 0, to: ERRAND_PRESTIGE }]);
    // Правителя привела не она, победил Правитель или другой игрок — ничего.
    expect(prestige(won)).toEqual([]);
    const lost = at(ruled(5), 'p2w0', 'mine');
    expect(prestige(used(lost))).toEqual([]);
    expect(prestige(used(at(ruled(0), 'p0w0', 'mine'), 0))).toEqual([]);
    // «Свои люди»: задание выполнил Правитель — награда за 1-е место у Власти.
    expect(prestige(used(upgrade(lost, 2, 'ownPeople')))).toMatchObject([{ player: 2 }]);
  });

  it('«Знамя»: сила двух жетонов из мешка Правителя (п. 147); Щит ловит его', () => {
    const s0 = at(at(ruled(0), 'p2w0', 'mine'), 'p0w0', 'lair');
    const { s, log } = fight(s0, 'forest', { 0: 'decoy', 2: 'banner' }, (l) => l.at(-1)!);
    const drawn = log.flatMap((e) => (e.type === 'bannerDrawn' ? [e.strength] : []));
    const bag = [...s0.ruler!.bag!];
    expect(drawn).toEqual([bag.slice(-BANNER_TOKENS).reduce((a, b) => a + b, 0)]);
    expect(resolved(log).strengths.find((x) => x.player === 2)?.strength).toBe(1 + drawn[0]!);
    expect(s.players[2]!.combatTokens.discard).toMatchObject({ retreat: 1, reinforce: 1 });
    const caught = fight(s0, 'forest', { 0: 'shield', 2: 'banner' }, (l) => l.at(-1)!);
    expect(caught.log.some((e) => e.type === 'bannerDrawn')).toBe(false);
    expect(resolved(caught.log).strengths.map((x) => x.player)).toEqual([0]);
  });

  it('П. 158: «Свои люди»: победил Правитель — награда за 1-е; побил другой или ничья — ничего', () => {
    const table = (open: number) =>
      upgrade(at(at(ruled(open), 'p2w0', 'mine'), 'p0w0', 'lair'), 2, 'ownPeople');
    const ruler = fight(table(5), 'forest', {}, (l) => l.at(-1)!);
    expect(resolved(ruler.log).ruler?.wins).toBe(true);
    expect(res(ruler.s, 2).blood).toBe(22);
    const rival = fight(table(0), 'forest', {}, (l) => l.at(-1)!);
    expect(resolved(rival.log).winner).toBe(0);
    expect(resolved(rival.log).second).toEqual([]);
    expect(res(rival.s, 2).blood).toBe(20);
    // Сила 1 на 1: Правитель и соперник равны, никто никого не побил.
    const tie = fight(table(1), 'forest', {}, (l) => l.at(-1)!);
    expect(resolved(tie.log).winner).toBeNull();
    expect(res(tie.s, 2).blood).toBe(20);
  });

  it('П. 150: «Свои люди» — Власть решает до жетонов: уступить Правителю или драться', () => {
    const s0 = upgrade(at(at(ruled(0), 'p2w0', 'mine'), 'p0w0', 'lair'), 2, 'ownPeople');
    // Две силы против одной: Власть победила бы сама.
    const strong = edit(s0, (d) => {
      d.powerTokens.push({ owner: 2, region: 'forest', count: 1 });
    });
    const own = fight(strong, 'forest', {}, (l) => l[0]!);
    expect(own.log.findIndex((e) => e.type === 'ownPeopleChosen')).toBeLessThan(
      own.log.findIndex((e) => e.type === 'combatTokenPlayed'),
    );
    expect(resolved(own.log).winner).toBe(2);
    const aside = fight(strong, 'forest', {}, (l) => l.at(-1)!);
    expect(resolved(aside.log).winner).toBe(0);
    expect(resolved(aside.log).second).toEqual([]);
    // Правителя в регионе нет — спрашивать не о чем.
    const away = edit(strong, (d) => {
      d.ruler!.presence = 'valley';
    });
    const quiet = fight(away, 'forest', {}, (l) => l[0]!);
    expect(quiet.log.some((e) => e.type === 'ownPeopleChosen')).toBe(false);
  });

  it('«Право вето»: ничья за Властью', () => {
    const tie = at(at(game(), 'p2w0', 'mine'), 'p0w0', 'lair');
    expect(resolved(fight(tie, 'forest', {}, (l) => l.at(-1)!).log).winner).toBeNull();
    const veto = fight(upgrade(tie, 2, 'veto'), 'forest', {}, (l) => l.at(-1)!);
    expect(resolved(veto.log).winner).toBe(2);
  });

  it('«Казна»: плата соперника за вход в Город и пошлина идут Власти с престижем за каждую, своя — в банк', () => {
    const pay = (player: PlayerId) => {
      const s = edit(upgrade(ruled(0, player), 2, 'treasury'), (d) => {
        d.ruler!.presence = 'city';
        d.ruler!.decree = 'truce'; // пошлина 1 золото
      });
      const after = place(s, 'commissariat', 1);
      return [res(after, 2).gold, after.players[2]!.prestige];
    };
    expect(pay(0)).toEqual([22, 2 * TREASURY_PRESTIGE]);
    expect(pay(2)).toEqual([18, 0]);
  });

  it('Остаток мешка Правителя скрыт; determinize его восстанавливает', () => {
    const s = createGame({ rules: { factions: true } }, 5);
    expect(s.ruler?.bag).toBeDefined();
    const obs = getObservation(s, 0);
    expect(obs.ruler && 'bag' in obs.ruler).toBe(false);
    expect(determinize(obs, 1).ruler?.bag).toHaveLength(s.ruler!.bag!.length);
  });
});

describe('П. 137: партия целиком', () => {
  it('Случайные партии доигрываются без нарушений инвариантов', () => {
    for (let seed = 1; seed <= 6; seed++) {
      let s = createGame({ rules: { factions: true } }, seed);
      let n = seed;
      for (let i = 0; i < 3000 && s.pending; i++) {
        const legal = getLegalActions(s).filter((a, _, l) => a.type !== 'pass' || l.length === 1);
        n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
        s = applyAction(s, legal[(n >> 8) % legal.length]!, { validate: false }).state;
      }
      expect(s.phase).toBe('gameOver');
    }
  });
});
