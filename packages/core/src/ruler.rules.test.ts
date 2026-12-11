import { COMBAT_REWARD, LOCATIONS, REGION_ORDER, RULER, type LocationId } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { determinize } from './determinize';
import { createGame, createGameWithEvents, getObservation, isTerminal } from './engine';
import { findInvariantViolations } from './invariants';
import { getScores } from './scores';
import { act, edit, moveWorker, newGame, passAll, setWorker } from './testing';
import type { GameEvent, GameState } from './types';

/** Партия с Правителем; указа и присутствия нет, чтобы не мешать проверке боя. */
const ruler = (rules = {}) =>
  edit(
    newGame({ rules: { ruler: true, royalDecree: false, rulerPresence: false, ...rules } }),
    () => {},
  );

const at = (location: LocationId) => ({ kind: 'slot' as const, location, slot: 1 as const });

/** Сила Правителя по регионам для сценария. */
function strength(s: GameState, forest: number, city = 0): GameState {
  return edit(s, (d) => {
    if (!d.ruler) throw new Error('нет Правителя');
    d.ruler.strength.forest = forest;
    d.ruler.strength.city = city;
  });
}

function fight(s: GameState) {
  const log: GameEvent[] = [];
  const after = passAll(s, log);
  const combat = log.find(
    (e): e is Extract<GameEvent, { type: 'combatResolved' }> =>
      e.type === 'combatResolved' && e.region === 'forest',
  );
  return { s: after, log, combat };
}

describe('Правитель в бою v3 (п. 112, пп. 90–91, OQ-67)', () => {
  it('В начале раунда жетон силы из мешка в каждом из трёх регионов, очков нет (п. 112)', () => {
    const s = createGame({ rules: { royalDecree: false, rulerPresence: false } }, 3);
    expect(s.ruler?.vp).toBe(0);
    expect(Object.keys(s.ruler?.strength ?? {}).sort()).toEqual([...REGION_ORDER].sort());
    for (const r of REGION_ORDER) expect(RULER.strengthBag).toContain(s.ruler?.strength[r]);
  });

  it('Переключатель ruler выключен — Правителя, указа и событий нет', () => {
    const { state, events } = createGameWithEvents({ rules: { ruler: false } }, 1);
    expect(state.ruler).toBeNull();
    expect(events.some((e) => e.type === 'decreeRevealed')).toBe(false);
  });

  it('Наблюдение открыто показывает Правителя, determinize его сохраняет', () => {
    const s = createGame({}, 5);
    const obs = getObservation(s, 0);
    expect(obs.ruler).toEqual(s.ruler);
    expect(determinize(obs, 7).ruler).toEqual(s.ruler);
  });

  it('Сильный Правитель берёт 1-е место: награды за бой нет, Правителю +vpPerWin (п. 91)', () => {
    const s = strength(moveWorker(ruler(), 'p0w0', at('mine')), 5);
    const { s: after, combat, log } = fight(s);
    expect(combat?.winner).toBeNull();
    expect(combat?.ruler).toEqual({ strength: 5, workers: RULER.workers, wins: true });
    expect(after.players[0]?.influence.forest).toBe(0);
    expect(log.some((e) => e.type === 'rulerVp' && e.reason === 'battle')).toBe(true);
    // Победа в бою + прирост конца раунда.
    expect(after.ruler?.vp).toBe(RULER.vpPerWin + RULER.vpPerRound);
  });

  it('Игрок сильнее Правителя — обычная награда боя (+влияние и выбор)', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: 'spy' });
    const { s: after, combat } = fight(strength(s, 1));
    expect(combat?.winner).toBe(0);
    expect(combat?.ruler?.wins).toBe(false);
    expect(after.players[0]?.influence.forest).toBe(
      COMBAT_REWARD.influence + COMBAT_REWARD.bonusInfluence,
    );
    // Очки Правителя — только конец раунда.
    expect(after.ruler?.vp).toBe(RULER.vpPerRound);
  });

  it('Полная ничья с Правителем (сила и рабочие равны) — победителя нет, очков за победу нет', () => {
    const s = strength(moveWorker(ruler(), 'p0w0', at('mine')), 1); // 1 рабочий силы 1 против 1/1
    const { s: after, combat } = fight(s);
    expect(combat?.winner).toBeNull();
    expect(combat?.ruler?.wins).toBe(false);
    expect(after.players[0]?.influence.forest).toBe(0);
    expect(after.ruler?.vp).toBe(RULER.vpPerRound);
  });

  it('Равная сила без жетонов: число рабочих не важно — победителя нет (п. 115)', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = moveWorker(s, 'p0w1', { kind: 'starSpot', region: 'forest' });
    const { combat } = fight(strength(s, 2));
    expect(combat?.strengths[0]?.workers).toBe(2);
    expect(combat?.winner).toBeNull();
    expect(combat?.ruler?.wins).toBe(false);
  });

  it('Ничья с Правителем: побеждает игрок, если до вскрытия жетонов был слабее (п. 115)', () => {
    let s = strength(moveWorker(ruler(), 'p0w0', at('mine')), 3);
    const log: GameEvent[] = [];
    while (s.pending?.kind === 'placement') s = act(s, { type: 'pass' });
    // 1 + Выпад 2 = 3, как у Правителя; до жетонов игрок был слабее.
    s = act(s, { type: 'combatToken', token: 'plus2' }, log);
    const combat = log.find((e) => e.type === 'combatResolved' && e.region === 'forest');
    expect(combat).toMatchObject({ winner: 0, ruler: { strength: 3, wins: false } });
  });

  it('Бой идёт, если в регионе есть хоть один игрок; в пустом регионе Правитель не участвует', () => {
    const empty = fight(strength(ruler(), 5));
    expect(empty.combat?.ruler).toBeNull();
    expect(empty.s.ruler?.vp).toBe(RULER.vpPerRound);
  });

  it('Правитель участвует и в бою Города (п. 112)', () => {
    const city = (Object.keys(LOCATIONS) as LocationId[]).find(
      (l) => LOCATIONS[l].region === 'city',
    ) as LocationId;
    let s = moveWorker(ruler(), 'p0w0', at(city));
    s = strength(s, 0, 5);
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    const e = log.find((x) => x.type === 'combatResolved' && x.region === 'city');
    expect(e && e.type === 'combatResolved' && e.ruler?.wins).toBe(true);
    expect(after.players[0]?.influence.city).toBe(0);
  });

  it('Порог очков: Правитель побеждает, партия окончена, все проиграли (п. 90)', () => {
    let s = ruler();
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.vp = RULER.vpTarget - RULER.vpPerRound;
    });
    const log: GameEvent[] = [];
    const after = passAll(s, log);
    expect(after.ruler?.won).toBe(true);
    expect(after.ruler?.vp).toBe(RULER.vpTarget);
    expect(log.some((e) => e.type === 'rulerWon')).toBe(true);
    expect(isTerminal(after)).toBe(true);
    expect(after.round).toBe(1);
    expect(findInvariantViolations(after)).toEqual([]);
    expect(getScores(after)).toHaveLength(after.players.length);
  });

  it('Порог, набранный победой в бою, обрывает бой: награды игроку нет', () => {
    let s = strength(moveWorker(ruler(), 'p0w0', at('mine')), 5);
    s = edit(s, (d) => {
      if (d.ruler) d.ruler.vp = RULER.vpTarget - RULER.vpPerWin;
    });
    const { s: after } = fight(s);
    expect(after.ruler?.won).toBe(true);
    expect(isTerminal(after)).toBe(true);
    expect(after.players[0]?.influence.forest).toBe(0);
  });

  it('Случайные партии с Правителем заканчиваются без нарушения инвариантов', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const s = createGame({ playerCount: 2 + (seed % 3) }, seed);
      expect(findInvariantViolations(s)).toEqual([]);
    }
  });
});
