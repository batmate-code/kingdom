import { BATTLE_CARD_ORDER, RULER, type BattleCardId, type LocationId } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { determinize } from './determinize';
import { changeInfluence } from './economy';
import { getLegalActions, getObservation, isTerminal } from './engine';
import { findInvariantViolations } from './invariants';
import { buildOptions } from './buildings';
import { battlePlaces } from './ruler';
import { edit, moveWorker, newGame, passAll, setWorker } from './testing';
import type { GameEvent, GameState } from './types';

const ruler = (rules = {}) => newGame({ rules: { conflictModel: 'ruler', ...rules } });

/** Задать карту битвы и силу Правителя в Лесу. */
function forestBattle(s: GameState, card: BattleCardId, strength: number): GameState {
  return edit(s, (d) => {
    if (!d.ruler) throw new Error('нет Правителя');
    d.ruler.battle.forest = card;
    d.ruler.strength.forest = strength;
  });
}

const at = (location: LocationId) => ({ kind: 'slot' as const, location, slot: 1 as const });

function fight(s: GameState) {
  const log: GameEvent[] = [];
  const after = passAll(s, log);
  const battle = log.find(
    (e): e is Extract<GameEvent, { type: 'battleResolved' }> =>
      e.type === 'battleResolved' && e.region === 'forest',
  );
  return { s: after, log, battle };
}

describe('Правитель: карты битвы (v2, автор 8.12, пп. 85–91)', () => {
  it('В начале раунда в Лес и Долину — закрытая карта и открытая сила Правителя; в Городе — нет', () => {
    const s = ruler();
    expect(s.ruler?.vp).toBe(0);
    expect(Object.keys(s.ruler?.battle ?? {}).sort()).toEqual(['forest', 'valley']);
    expect(s.ruler?.battle.forest).not.toBe(s.ruler?.battle.valley);
    for (const r of ['forest', 'valley'] as const) {
      expect(RULER.strengthBag).toContain(s.ruler?.strength[r]);
    }
    expect(s.ruler?.battle.city).toBeUndefined();
  });

  it('Наблюдение не показывает закрытую карту, силу Правителя показывает; determinize подставляет карту', () => {
    const s = ruler();
    const obs = getObservation(s, 0);
    expect(obs.ruler?.battle).toEqual({});
    expect(obs.ruler?.strength).toEqual(s.ruler?.strength);
    const guess = determinize(obs, 7);
    expect(BATTLE_CARD_ORDER).toContain(guess.ruler?.battle.forest);
    expect(guess.ruler?.battle.forest).not.toBe(guess.ruler?.battle.valley);
  });

  it('Жетонов боя нет: после размещения игрок не выбирает жетон (п. 85)', () => {
    const { log } = fight(moveWorker(ruler(), 'p0w0', at('mine')));
    expect(log.some((e) => e.type === 'combatTokenPlayed')).toBe(false);
  });

  it('Пример диздока: А = 4, Б = 7, Правитель 5 — «ближе к 5» берёт Правитель, «больше силы» — Б', () => {
    const strengths = [
      { player: 0, strength: 4, workers: 1 },
      { player: 1, strength: 7, workers: 1 },
    ];
    const r = { strength: 5, workers: RULER.workers };
    expect(battlePlaces({ kind: 'closest', target: 5 }, strengths, r)[0]).toBe('ruler');
    expect(battlePlaces({ kind: 'maxStrength' }, strengths, r)).toEqual([1, 'ruler', 0]);
    expect(battlePlaces({ kind: 'minStrength' }, strengths, r)[0]).toBe(0);
  });

  it('Полная ничья аннулирует занятые места (OQ-52)', () => {
    const strengths = [
      { player: 0, strength: 3, workers: 1 },
      { player: 1, strength: 3, workers: 1 },
    ];
    const r = { strength: 1, workers: 1 };
    expect(battlePlaces({ kind: 'maxStrength' }, strengths, r)).toEqual([null, null, 'ruler']);
  });

  it('Карта вскрывается при разрешении; Правитель на первом месте — его очки, игроку награды за победу нет', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = forestBattle(s, 'slaughter', 5); // больше всех силы: 1 против 5
    const { s: after, battle } = fight(s);
    expect(battle?.card).toBe('slaughter');
    expect(battle?.places[0]).toBe('ruler');
    expect(after.players[0]?.influence.forest).toBe(0);
    // Второе место получает награду карты.
    expect(battle?.places[1]).toBe(0);
    expect(after.ruler?.vp).toBeGreaterThanOrEqual(RULER.vpPerWin);
  });

  it('Второе место получает ресурсы карты', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = forestBattle(s, 'slaughter', 5); // 2-е место: +2 крови
    const { log } = fight(s);
    expect(log).toContainEqual(
      expect.objectContaining({
        type: 'resourcesChanged',
        player: 0,
        reason: 'battle',
        delta: { blood: 2 },
      }),
    );
  });

  it('Игрок на первом месте получает прежнюю награду: +1 влияние и выбор', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mine'));
    s = setWorker(s, 'p0w0', { profession: 'spy' });
    s = forestBattle(s, 'shadow', 5); // меньше всех силы: 2 против 5
    const { s: after, battle } = fight(s);
    expect(battle?.places[0]).toBe(0);
    // +1 и ещё +1 (первый допустимый выбор награды — влияние).
    expect(after.players[0]?.influence.forest).toBe(2);
  });

  it('Правитель без соперников в регионе выигрывает и получает очки (бой без участников)', () => {
    const { s, log } = fight(forestBattle(ruler(), 'siege', 2));
    const vp = log.filter((e) => e.type === 'rulerVp');
    expect(vp.map((e) => (e.type === 'rulerVp' ? e.reason : ''))).toContain('battle');
    expect(s.ruler?.vp).toBeGreaterThan(0);
  });

  it('Прирост Правителя в конце раунда (п. 91)', () => {
    const { log } = fight(ruler());
    expect(log).toContainEqual(
      expect.objectContaining({ type: 'rulerVp', reason: 'round', vp: RULER.vpPerRound }),
    );
  });

  it('Порог очков Правителя: партия сразу окончена, все проиграли (п. 90)', () => {
    const s = edit(forestBattle(ruler(), 'siege', 5), (d) => {
      if (d.ruler) d.ruler.vp = RULER.vpTarget - RULER.vpPerWin;
    });
    const { s: after, log } = fight(s);
    expect(isTerminal(after)).toBe(true);
    expect(after.ruler?.won).toBe(true);
    expect(after.combat).toBeNull();
    expect(log.some((e) => e.type === 'rulerWon')).toBe(true);
    // Партия кончилась на бою Леса: Долины и Города уже не было.
    expect(log.some((e) => e.type === 'combatResolved' && e.region === 'city')).toBe(false);
  });

  it('Спуска по треку нет: влияние не ниже 0, отметок снизу нет (п. 85)', () => {
    const log: GameEvent[] = [];
    const s = edit(ruler({ influenceModel: 'reverse' }), (d) => {
      changeInfluence({ draft: d, events: log }, 0, 'forest', -3, 'decoy');
    });
    expect(s.players[0]?.influence.forest).toBe(0);
    expect(log.some((e) => e.type === 'undergroundMark')).toBe(false);
  });

  it('Участник конфликта — игрок с любым рабочим в регионе; Долина тоже с картой и Правителем (п. 87)', () => {
    let s = moveWorker(ruler(), 'p0w0', at('mass'));
    s = edit(s, (d) => {
      if (!d.ruler) throw new Error('нет Правителя');
      d.ruler.battle.valley = 'slaughter';
      d.ruler.strength.valley = 5;
    });
    const log: GameEvent[] = [];
    passAll(s, log);
    const battle = log.find((e) => e.type === 'battleResolved' && e.region === 'valley');
    expect(battle?.type === 'battleResolved' && battle.strengths.map((x) => x.player)).toEqual([0]);
    expect(battle?.type === 'battleResolved' && battle.places).toContain('ruler');
  });

  it('Город дерётся по-старому: без карты битвы, без Правителя и без жетонов (п. 85, 87)', () => {
    const s = moveWorker(moveWorker(ruler(), 'p0w0', at('chancery')), 'p1w0', at('cityHall'));
    const log: GameEvent[] = [];
    passAll(s, log);
    expect(log.some((e) => e.type === 'battleResolved' && e.region === 'city')).toBe(false);
    expect(log.some((e) => e.type === 'combatResolved' && e.region === 'city')).toBe(true);
    expect(log.some((e) => e.type === 'combatTokenPlayed')).toBe(false);
  });

  it('Карта битвы после вскрытия видна в наблюдении всем, до вскрытия Долины — закрыта', () => {
    const { s } = fight(forestBattle(ruler(), 'siege', 2));
    const obs = getObservation(s, 1);
    expect(obs.ruler?.battle.forest).toBeUndefined(); // новый раунд: карты сданы заново
    const mid = edit(ruler(), (d) => {
      if (d.ruler) d.ruler.revealed = ['forest'];
    });
    expect(Object.keys(getObservation(mid, 1).ruler?.battle ?? {})).toEqual(['forest']);
  });

  it('Обелиска нет: ни по праву отметки, ни из обычной стройки (п. 85)', () => {
    const s = edit(ruler(), (d) => {
      const p = d.players[0];
      if (p) p.resources = { ...p.resources, gold: 9, ore: 9, blood: 9, compromat: 9 };
      // Даже если влияние как-то оказалось на −4, Обелиск в v2 исключён явно.
      if (p) p.influence.forest = -4;
    });
    const all = [
      ...buildOptions(s, 0, { kind: 'reward', region: 'forest' }),
      ...buildOptions(s, 0, { kind: 'obelisk', region: 'forest' }),
    ];
    expect(all.some((b) => b.building === 'obelisk')).toBe(false);
  });

  it('Победа Правителя в Долине (после конфликта Леса): партия окончена, инварианты целы (п. 90)', () => {
    const s = edit(forestBattle(ruler(), 'shadow', 1), (d) => {
      if (!d.ruler) return;
      d.ruler.vp = RULER.vpTarget - RULER.vpPerWin;
      d.ruler.battle.valley = 'siege';
      d.ruler.strength.valley = 4;
    });
    // В Лесу рабочий игрока 0 с силой 1 при Правителе 1 и «меньше силы»: ничья, очков нет.
    const { s: after, log } = fight(moveWorker(s, 'p0w0', at('mine')));
    const regions = log.flatMap((e) => (e.type === 'battleResolved' ? [e.region] : []));
    expect(regions).toEqual(['forest', 'valley']);
    expect(after.ruler?.won).toBe(true);
    expect(after.phase).toBe('gameOver');
    expect(getLegalActions(after)).toEqual([]);
    expect(findInvariantViolations(after)).toEqual([]);
  });

  it('Победа Правителя приростом в конце раунда: партия окончена до следующего раунда (п. 90–91)', () => {
    const s = edit(ruler(), (d) => {
      if (!d.ruler) return;
      d.ruler.vp = RULER.vpTarget - RULER.vpPerRound;
      // Правитель не берёт ни одного конфликта: в обоих регионах игрок 0 ближе к цели.
      d.ruler.battle = { forest: 'shadow', valley: 'shadow' };
      d.ruler.strength = { forest: 4, valley: 4 };
    });
    let t = moveWorker(s, 'p0w0', at('mine'));
    t = moveWorker(t, 'p0w1', at('mass'));
    const { s: after, log } = fight(t);
    expect(
      log.filter((e) => e.type === 'rulerVp').map((e) => e.type === 'rulerVp' && e.reason),
    ).toEqual(['round']);
    expect(after.ruler?.won).toBe(true);
    expect(after.round).toBe(1);
    expect(after.phase).toBe('gameOver');
    expect(findInvariantViolations(after)).toEqual([]);
  });
});
