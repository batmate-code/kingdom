import { RECON, RECON_CARD_ORDER, type ReconCardId } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import type { RuleToggles } from './config';
import { determinize } from './determinize';
import { getLegalActions, getObservation } from './engine';
import { act, edit, newGame, passAll, place, setWorker, turnTo } from './testing';
import type { GameEvent, GameState } from './types';

const game = (rules: Partial<RuleToggles> = {}) =>
  newGame({
    rules: {
      conflictModel: 'ruler',
      reconTracks: 'shared',
      // Указ и присутствие (этап 4) проверяются отдельно.
      royalDecree: false,
      rulerPresence: false,
      ...rules,
    },
  });

/** Задать открытую карту разведки Леса (и Долины). */
function reconCards(s: GameState, forest: ReconCardId, valley: ReconCardId = forest): GameState {
  return edit(s, (d) => {
    if (d.ruler) d.ruler.reconCards = { forest, valley };
  });
}

function setTrack(s: GameState, player: number, key: 'shared' | 'forest' | 'valley', n: number) {
  return edit(s, (d) => {
    const t = d.ruler?.recon[player];
    if (t) t[key] = n;
  });
}

const peeks = (s: GameState) => getLegalActions(s).filter((a) => a.type === 'peek');

describe('Разведка (v2, этап 2; диздок §5)', () => {
  it('В начале раунда в Лесу и Долине — открытая карта разведки, разные; в Городе — нет', () => {
    const s = game();
    const cards = s.ruler?.reconCards ?? {};
    expect(RECON_CARD_ORDER).toContain(cards.forest);
    expect(cards.valley).not.toBe(cards.forest);
    expect(cards.city).toBeUndefined();
    expect(getObservation(s, 1).ruler?.reconCards).toEqual(cards);
  });

  it('Срабатывание карты продвигает личный трек того, кто действовал', () => {
    const s = reconCards(game(), 'place');
    const player = s.pending?.player ?? 0;
    const log: GameEvent[] = [];
    const after = place(s, 'mine', 1, { log });
    expect(after.ruler?.recon[player]?.shared).toBe(1);
    expect(log).toContainEqual(
      expect.objectContaining({ type: 'reconGained', player, region: 'forest', gain: 1, total: 1 }),
    );
    // Треки других игроков не меняются.
    expect(after.ruler?.recon.filter((t, i) => i !== player && (t.shared ?? 0) > 0)).toEqual([]);
  });

  it('Действие не по карте трек не двигает', () => {
    const s = reconCards(game(), 'build');
    const player = s.pending?.player ?? 0;
    const after = place(s, 'mine', 1);
    expect(after.ruler?.recon[player]?.shared ?? 0).toBe(0);
  });

  it('Второй слот (кандидат OQ-56): «Засада в тылу» срабатывает и на занятие второго слота', () => {
    const s = reconCards(game(), 'secondSlot');
    const player = s.pending?.player ?? 0;
    const after = place(s, 'mine', 2);
    expect(after.ruler?.recon[player]?.shared).toBe(1);
  });

  it('Трек не выше порога: лишние срабатывания сгорают (OQ-55)', () => {
    let s = reconCards(game(), 'place');
    const player = s.pending?.player ?? 0;
    s = setTrack(s, player, 'shared', RECON.threshold);
    const after = place(s, 'mine', 1);
    expect(after.ruler?.recon[player]?.shared).toBe(RECON.threshold);
  });

  it('Ниже порога смотреть карту нельзя; на пороге — можно, в свой ход', () => {
    let s = game();
    const player = s.pending?.player ?? 0;
    s = setTrack(s, player, 'shared', RECON.threshold - 1);
    expect(peeks(s)).toEqual([]);
    s = setTrack(s, player, 'shared', RECON.threshold);
    expect(peeks(s)).toEqual([
      { type: 'peek', region: 'forest' },
      { type: 'peek', region: 'valley' },
    ]);
  });

  it('Просмотр: трек обнуляется, карта видна только посмотревшему, ход остаётся за ним', () => {
    let s = game();
    const player = s.pending?.player ?? 0;
    const other = (player + 1) % 3;
    s = setTrack(s, player, 'shared', RECON.threshold);
    const log: GameEvent[] = [];
    s = act(s, { type: 'peek', region: 'forest' }, log);
    expect(s.ruler?.recon[player]?.shared).toBe(0);
    expect(s.pending).toEqual({ kind: 'placement', player });
    expect(getObservation(s, player).ruler?.battle).toEqual({ forest: s.ruler?.battle.forest });
    expect(getObservation(s, other).ruler?.battle).toEqual({});
    // Событие называет только регион, не карту.
    expect(log).toContainEqual({ type: 'battlePeeked', player, region: 'forest' });
    // determinize посмотревшего сохраняет настоящую карту.
    expect(determinize(getObservation(s, player), 3).ruler?.battle.forest).toBe(
      s.ruler?.battle.forest,
    );
    // Повторно ту же карту смотреть незачем — варианта нет.
    s = setTrack(s, player, 'shared', RECON.threshold);
    expect(peeks(s)).toEqual([{ type: 'peek', region: 'valley' }]);
  });

  it('Без просмотра прогресс сохраняется между раундами; просмотры раунда сбрасываются', () => {
    let s = game();
    const player = s.pending?.player ?? 0;
    s = setTrack(s, player, 'shared', 2);
    s = edit(s, (d) => {
      d.ruler?.peeks.push({ player, region: 'valley' });
    });
    s = passAll(s);
    expect(s.round).toBe(2);
    expect(s.ruler?.recon[player]?.shared).toBe(2);
    expect(s.ruler?.peeks).toEqual([]);
  });

  it('Вариант А (perRegion): разведка Леса идёт в трек Леса и тратится только на Лес', () => {
    let s = reconCards(game({ reconTracks: 'perRegion' }), 'place');
    const player = s.pending?.player ?? 0;
    s = place(s, 'mine', 1);
    expect(s.ruler?.recon[player]).toEqual({ forest: 1 });
    s = setTrack(s, player, 'forest', RECON.threshold);
    s = edit(s, (d) => {
      d.pending = { kind: 'placement', player };
    });
    expect(peeks(s)).toEqual([{ type: 'peek', region: 'forest' }]);
  });

  it('Без разведки (reconTracks = off): карт разведки нет, смотреть нельзя', () => {
    let s = game({ reconTracks: 'off' });
    expect(s.ruler?.reconCards).toEqual({});
    s = setTrack(s, s.pending?.player ?? 0, 'shared', RECON.threshold);
    expect(peeks(s)).toEqual([]);
  });

  it('Вытеснение: «Допрос» даёт вытеснившему +2, а не вытесненному', () => {
    let s = reconCards(game(), 'displace');
    const a = s.pending?.player ?? 0;
    s = edit(s, (d) => {
      d.locations.mine.professionTokens = ['spy'];
    });
    s = place(s, 'mine', 1);
    const b = s.pending?.player ?? 0;
    s = setWorker(s, `p${b}w0`, { profession: 'spy' });
    s = place(s, 'mine', 2, { displace: true });
    expect(s.ruler?.recon[b]?.shared).toBe(2);
    expect(s.ruler?.recon[a]?.shared ?? 0).toBe(0);
  });

  it('Второй рабочий (кандидат OQ-56): «Облава» срабатывает на второго своего рабочего в регионе', () => {
    let s = reconCards(game(), 'secondWorker');
    const player = s.pending?.player ?? 0;
    s = place(s, 'mine', 1);
    expect(s.ruler?.recon[player]?.shared ?? 0).toBe(0);
    s = turnTo(s, player);
    s = place(s, 'mine', 2);
    expect(s.ruler?.recon[player]?.shared).toBe(1);
  });

  it('Вскрытый регион: карта разведки больше не копит (диздок §5)', () => {
    let s = reconCards(game(), 'place');
    const player = s.pending?.player ?? 0;
    s = edit(s, (d) => {
      d.ruler?.revealed.push('forest');
    });
    s = place(s, 'mine', 1);
    expect(s.ruler?.recon[player]?.shared ?? 0).toBe(0);
  });
});
