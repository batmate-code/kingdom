/**
 * Прогон эксперимента «Арсенал»: npx tsx packages/sim/src/arsenalRun.ts <вариант> <партий> <seed> <out.json>
 * Метрики по боям, жетонам, перезарядке и укреплениям.
 */
import { writeFileSync } from 'node:fs';
import {
  applyAction,
  createGameWithEvents,
  getLegalActions,
  getObservation,
  getScores,
  isTerminal,
  type GameEvent,
  type GameState,
  type RuleToggles,
} from '@vampire/core';
import { PHYSICAL_TOKENS } from '@vampire/data';
import { makeBots } from './index';

const PACK: Partial<RuleToggles> = { tokenLoss: 'winner', tokenRefresh: 'buy', fortify: true };

const VARIANTS: Record<string, Partial<RuleToggles>> = {
  base: {},
  all: { ...PACK, startTokens: 'all' },
  three: { ...PACK, startTokens: 'three' },
  two: { ...PACK, startTokens: 'two' },
  none: { ...PACK, startTokens: 'none' },
  allHalf: { ...PACK, startTokens: 'all', tokenGrant: 'half' },
  twoHalf: { ...PACK, startTokens: 'two', tokenGrant: 'half' },
  flat: { ...PACK, startTokens: 'all', rearmPrice: 'flat' },
  stepwise: { ...PACK, startTokens: 'all', rearmPrice: 'stepwise' },
  bundle: { ...PACK, startTokens: 'all', rearmPrice: 'bundle' },
  noFortify: { ...PACK, startTokens: 'all', fortify: false },
  fortDiscard: { ...PACK, startTokens: 'all', fortifyMode: 'discard' },
  matchAll: { ...PACK, startTokens: 'all', fortifyMode: 'discard', fortifyTokens: 'match' },
  matchThree: { ...PACK, startTokens: 'three', fortifyMode: 'discard', fortifyTokens: 'match' },
};

interface Acc {
  games: number;
  errors: number;
  rulerWon: number;
  rulerVp: number;
  vp: number;
  seatWins: number[];
  battles: number;
  battlesMulti: number;
  rulerBattleWins: number;
  noWinner: number;
  underdogWins: number;
  underdogBattles: number;
  bestRound: number[];
  tokenPlays: number;
  decoyPlays: number;
  handAtCombat: number;
  combatDecisions: number;
  rearmGold: number;
  rearmTokens: number;
  rearmByRound: number[];
  buildGold: number;
  buildings: number;
  fortified: Record<string, number>;
  fortifiedBuilding: Record<string, number>;
  presenceVp: number;
  /** Сыграно жетонов по видам: ранние раунды 1–3 и поздние 4–6. */
  playsEarly: Record<string, number>;
  playsLate: Record<string, number>;
}

function empty(): Acc {
  return {
    games: 0,
    errors: 0,
    rulerWon: 0,
    rulerVp: 0,
    vp: 0,
    seatWins: [0, 0, 0],
    battles: 0,
    battlesMulti: 0,
    rulerBattleWins: 0,
    noWinner: 0,
    underdogWins: 0,
    underdogBattles: 0,
    bestRound: [0, 0, 0, 0],
    tokenPlays: 0,
    decoyPlays: 0,
    handAtCombat: 0,
    combatDecisions: 0,
    rearmGold: 0,
    rearmTokens: 0,
    rearmByRound: [0, 0, 0, 0, 0, 0],
    buildGold: 0,
    buildings: 0,
    fortified: {},
    fortifiedBuilding: {},
    presenceVp: 0,
    playsEarly: {},
    playsLate: {},
  };
}

const [variant = 'base', gamesRaw = '10', seedRaw = '1', out = 'out.json'] = process.argv.slice(2);
const rules = VARIANTS[variant];
if (!rules) throw new Error(`Нет варианта ${variant}`);
const acc = empty();
const bots = ['heuristic', 'heuristic', 'heuristic'];

for (let g = 0; g < Number(gamesRaw); g++) {
  const seed = Number(seedRaw) + g;
  const config = { playerCount: 3, checkInvariants: false, rules };
  const roundWins = new Map<number, number[]>();
  try {
    const created = createGameWithEvents(config, seed);
    let state: GameState = created.state;
    const players = makeBots(bots, seed);
    const onEvents = (events: readonly GameEvent[], s: GameState) => {
      for (const e of events) {
        if (e.type === 'combatResolved') {
          if (e.strengths.length === 0) continue;
          acc.battles++;
          if (e.ruler?.wins) acc.rulerBattleWins++;
          else if (e.winner === null) acc.noWinner++;
          else {
            const rw = roundWins.get(s.round) ?? [0, 0, 0];
            rw[e.winner] = (rw[e.winner] ?? 0) + 1;
            roundWins.set(s.round, rw);
          }
          if (e.strengths.length >= 2 && e.before) {
            acc.battlesMulti++;
            const max = Math.max(...e.before.map((b) => b.strength));
            const weaker = e.before.filter((b) => b.strength < max);
            if (weaker.length > 0) {
              acc.underdogBattles++;
              if (e.winner !== null && weaker.some((b) => b.player === e.winner))
                acc.underdogWins++;
            }
          }
        } else if (e.type === 'combatTokensRevealed') {
          for (const p of e.plays) {
            const by = s.round <= 3 ? acc.playsEarly : acc.playsLate;
            by[p.token] = (by[p.token] ?? 0) + 1;
            if (p.token === 'decoy') acc.decoyPlays++;
            else acc.tokenPlays++;
          }
        } else if (e.type === 'resourcesChanged') {
          if (e.reason === 'rearm') acc.rearmGold += -(e.delta.gold ?? 0);
          if (e.reason === 'build') acc.buildGold += -(e.delta.gold ?? 0);
        } else if (e.type === 'buildingBuilt') {
          acc.buildings++;
          if (e.fortify) {
            acc.fortified[e.fortify] = (acc.fortified[e.fortify] ?? 0) + 1;
            acc.fortifiedBuilding[e.building] = (acc.fortifiedBuilding[e.building] ?? 0) + 1;
          }
        }
      }
    };
    onEvents(created.events, state);
    let n = 0;
    while (!isTerminal(state)) {
      if (++n > 20000) throw new Error('предел ходов');
      const pending = state.pending;
      if (!pending) throw new Error('нет решения');
      if (pending.kind === 'combatToken') {
        const hand = state.players[pending.player]?.combatTokens.hand;
        acc.handAtCombat += PHYSICAL_TOKENS.filter((t) => (hand?.[t] ?? 0) > 0).length;
        acc.combatDecisions++;
      }
      const bot = players[pending.player];
      if (!bot) throw new Error('нет бота');
      const action = bot.chooseAction(
        getObservation(state, pending.player),
        getLegalActions(state),
      );
      if (action.type === 'rearm') {
        acc.rearmTokens += action.tokens.length;
        acc.rearmByRound[state.round - 1] =
          (acc.rearmByRound[state.round - 1] ?? 0) + action.tokens.length;
      }
      const r = applyAction(state, action);
      state = r.state;
      onEvents(r.events, state);
    }
    acc.games++;
    if (state.ruler?.won) acc.rulerWon++;
    acc.rulerVp += state.ruler?.vp ?? 0;
    const scores = getScores(state);
    acc.vp += scores.reduce((s, x) => s + x.vp, 0) / scores.length;
    acc.presenceVp += scores.reduce((s, x) => s + x.presenceVp, 0) / scores.length;
    if (!state.ruler?.won) {
      const winners = scores.filter((s) => s.rank === 1);
      for (const w of winners)
        acc.seatWins[w.player] = (acc.seatWins[w.player] ?? 0) + 1 / winners.length;
    }
    for (const rw of roundWins.values()) {
      const best = Math.max(...rw);
      acc.bestRound[best] = (acc.bestRound[best] ?? 0) + 1;
    }
    // Раунды, где никто из игроков не выиграл ни одного боя.
    const played = state.round;
    acc.bestRound[0] = (acc.bestRound[0] ?? 0) + (played - roundWins.size);
  } catch (e) {
    acc.errors++;
    console.error(seed, e instanceof Error ? e.message : e);
  }
}
writeFileSync(out, JSON.stringify({ variant, rules, ...acc }, null, 1));
console.log(`${variant}: ${acc.games} партий, ошибок ${acc.errors}`);
