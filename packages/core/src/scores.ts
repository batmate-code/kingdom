import { PRESTIGE_TRACK, REGION_ORDER, TRACKS } from '@vampire/data';
import type { GameState, PlayerId } from './types';

/** Очки игрока и из чего они сложились. */
export interface PlayerScore {
  player: PlayerId;
  /** Итого ПО. */
  vp: number;
  /** ПО за отметки трека престижа. */
  prestigeVp: number;
  /** ПО за отметки треков влияния по текущим позициям. */
  influenceVp: number;
  /** ПО за жетоны первенства. */
  firstVp: number;
  /** ПО за 1-е место в регионе присутствия Правителя (п. 106). */
  presenceVp: number;
  prestige: number;
  /** Место после тай-брейка: 1 — победитель; при полной ничьей места совпадают. */
  rank: number;
}

function compareForRank(a: PlayerScore, b: PlayerScore): number {
  if (a.vp !== b.vp) return b.vp - a.vp;
  return b.prestige - a.prestige;
}

/**
 * ПО = отметки престижа + отметки влияния по позициям + жетоны первенства.
 * Тай-брейк: ПО → престиж. Можно вызывать и посреди партии.
 */
export function getScores(state: GameState): PlayerScore[] {
  const scores: PlayerScore[] = state.players.map((p, player) => {
    const prestigeVp = PRESTIGE_TRACK.vpMarks.filter((m) => p.prestige >= m).length;
    const influenceVp = REGION_ORDER.reduce(
      (s, r) => s + TRACKS[r].vpMarks.filter((m) => p.influence[r] >= m).length,
      0,
    );
    const firstVp = REGION_ORDER.filter((r) => state.firstToMax[r] === player).length;
    return {
      player,
      vp: prestigeVp + influenceVp + firstVp + p.presenceVp,
      prestigeVp,
      influenceVp,
      firstVp,
      presenceVp: p.presenceVp,
      prestige: p.prestige,
      rank: 0,
    };
  });
  for (const s of scores) {
    s.rank = 1 + scores.filter((o) => compareForRank(o, s) < 0).length;
  }
  return scores;
}
