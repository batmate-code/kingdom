import { PRESTIGE_TRACK } from '@vampire/data';
import type { GameState, PlayerId } from './types';

/** Очки игрока и из чего они сложились. */
export interface PlayerScore {
  player: PlayerId;
  /** Итого ПО. */
  vp: number;
  /** ПО за отметки трека престижа. */
  prestigeVp: number;
  /** ПО за 1-е место в бою по Процветанию и из Подполья (п. 126). */
  bonusVp: number;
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
 * ПО = отметки престижа + ПО наград за бой и Подполья (п. 126) + ПО присутствия Правителя.
 * Тай-брейк: ПО → престиж. Можно вызывать и посреди партии.
 */
export function getScores(state: GameState): PlayerScore[] {
  const scores: PlayerScore[] = state.players.map((p, player) => {
    const prestigeVp = PRESTIGE_TRACK.vpMarks.filter((m) => p.prestige >= m).length;
    return {
      player,
      vp: prestigeVp + p.bonusVp + p.presenceVp,
      prestigeVp,
      bonusVp: p.bonusVp,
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
