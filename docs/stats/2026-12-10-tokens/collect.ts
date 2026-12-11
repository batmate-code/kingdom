// Сбор боёв из партий эвристических ботов для модели жетонов боя (10.12).
// Запуск: npx tsx docs/stats/2026-12-10-tokens/collect.ts <игроков> <партий> <файл.json>
// На каждый раунд — снимок поля перед первым боем: сила и рабочие игроков по регионам, сила
// Правителя; плюс фактические жетоны ботов и исходы боёв (как играется текущий набор).
import { writeFileSync } from 'node:fs';
import {
  BASE_WORKER_STRENGTH,
  LOCATIONS,
  PROFESSIONS,
  REGION_ORDER,
  type RegionId,
} from '@vampire/data';
import {
  applyAction,
  combatStrengths,
  createGameWithEvents,
  getLegalActions,
  getObservation,
  isTerminal,
  type GameEvent,
  type GameState,
  type Worker,
} from '@vampire/core';
import { makeBots } from '@vampire/sim';

const players = Number(process.argv[2] ?? 3);
const games = Number(process.argv[3] ?? 50);
const out = process.argv[4] ?? `situations-${players}p.json`;

function regionOf(w: Worker): RegionId | null {
  if (w.position.kind === 'slot') return LOCATIONS[w.position.location].region;
  if (w.position.kind === 'starSpot') return w.position.region;
  return null;
}

/** Считается ли рабочий в бою своего региона: первый слот или место Цитадели. */
function counts(w: Worker): boolean {
  return w.position.kind === 'starSpot' || (w.position.kind === 'slot' && w.position.slot === 1);
}

/**
 * Снимок поля: по каждому региону сила Правителя и участники: сила `s`, рабочие в бою `w`,
 * и по каждому своему рабочему региона [сила профессии, 1 — если считается в бою].
 */
function snapshot(state: GameState) {
  const regions: Record<string, unknown> = {};
  for (const region of REGION_ORDER) {
    const parts = combatStrengths(state, region).map((c) => {
      const ws = state.workers
        .filter((w) => w.owner === c.player && regionOf(w) === region)
        .map((w) => [
          w.profession ? PROFESSIONS[w.profession].combatStrength : BASE_WORKER_STRENGTH,
          counts(w) ? 1 : 0,
        ]);
      return { p: c.player, s: c.strength, w: c.workers, ws };
    });
    regions[region] = { ruler: state.ruler?.strength[region] ?? 0, parts };
  }
  return {
    round: state.round,
    at: state.combat?.region ?? null,
    fought: Object.keys(state.combatWinners),
    presence: state.ruler?.presence ?? null,
    hospital: state.players.map(
      (_, p) => state.workers.filter((w) => w.owner === p && w.position.kind === 'hospital').length,
    ),
    regions,
  };
}

const rounds: unknown[] = [];
const battles: unknown[] = [];
const started = performance.now();
for (let g = 0; g < games; g++) {
  const seed = 1000 + g;
  const bots = makeBots(
    Array.from({ length: players }, () => 'heuristic'),
    seed,
  );
  let { state } = createGameWithEvents({ playerCount: players }, seed);
  let snappedRound = -1;
  let plays: unknown = null;
  while (!isTerminal(state)) {
    const player = state.pending?.player;
    if (player === undefined) throw new Error('никто не ходит');
    const bot = bots[player];
    if (!bot) throw new Error('нет бота');
    const action = bot.chooseAction(getObservation(state, player), getLegalActions(state));
    const applied = applyAction(state, action);
    state = applied.state;
    if (state.combat && snappedRound !== state.round) {
      snappedRound = state.round;
      rounds.push({ seed, ...snapshot(state) });
    }
    for (const e of applied.events as GameEvent[]) {
      if (e.type === 'combatTokensRevealed') plays = e.plays;
      if (e.type === 'combatResolved') {
        battles.push({
          seed,
          round: state.round,
          region: e.region,
          strengths: e.strengths,
          winner: e.winner,
          ruler: e.ruler,
          plays,
        });
        plays = null;
      }
    }
  }
  if ((g + 1) % 10 === 0) {
    const s = ((performance.now() - started) / 1000).toFixed(0);
    process.stderr.write(`${g + 1}/${games} партий, ${s} с\n`);
  }
}
writeFileSync(out, JSON.stringify({ players, games, rounds, battles }));
process.stderr.write(`записано: ${rounds.length} раундов, ${battles.length} боёв → ${out}\n`);
