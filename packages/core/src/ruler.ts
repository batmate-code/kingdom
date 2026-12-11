import {
  DECREE_EFFECT,
  DECREE_ORDER,
  DECREES,
  PRESENCE,
  REGION_ORDER,
  RULER,
  type LocationId,
  type RegionId,
  type PresencePenalty,
  type Resources,
} from '@vampire/data';
import type { Ctx } from './context';
import { changeResources } from './economy';
import { getScores } from './scores';
import { shuffleInPlace } from './rng';
import type { CombatState, CombatStrength, GameState, PlayerId, RulerState } from './types';

/** v3: Правитель и королевские указы (ответ автора 9.12, п. 112; OQ-67). */
export function hasRuler(state: Pick<GameState, 'ruler'>): boolean {
  return state.ruler !== null;
}

export function newRuler(): RulerState {
  return {
    vp: 0,
    won: false,
    strength: Object.fromEntries(REGION_ORDER.map((r) => [r, 0])) as Record<RegionId, number>,
  };
}

/**
 * Начало раунда: жетон силы Правителя на каждый регион (без повторов в раунде), указ и регион
 * присутствия (пп. 103–105). Сила открыта, поэтому «Мобилизация» и присутствие прибавляются сразу.
 */
export function dealRuler(c: Ctx): void {
  const d = c.draft;
  const ruler = d.ruler;
  if (!ruler) return;
  const bag = [...RULER.strengthBag];
  shuffleInPlace(d, bag);
  REGION_ORDER.forEach((region, i) => {
    const strength = bag[i];
    if (strength === undefined) throw new Error('Не хватает жетонов силы Правителя');
    ruler.strength[region] = strength;
  });
  delete ruler.decree;
  delete ruler.presence;
  delete ruler.target;
  if (d.config.rules.royalDecree) {
    const deck = [...DECREE_ORDER];
    shuffleInPlace(d, deck);
    const decree = deck[0];
    if (decree) ruler.decree = decree;
  }
  if (d.config.rules.rulerPresence) {
    const regions = [...REGION_ORDER];
    shuffleInPlace(d, regions);
    const presence = regions[0];
    if (presence) ruler.presence = presence;
  }
  if (ruler.decree === 'mobilization') {
    for (const r of REGION_ORDER) ruler.strength[r] += DECREE_EFFECT.mobilizationStrength;
  }
  const penalty = presencePenalty(d, ruler.presence);
  if (penalty?.kind === 'rulerStrength' && ruler.presence) {
    ruler.strength[ruler.presence] = Math.max(
      DECREE_EFFECT.minRulerStrength,
      ruler.strength[ruler.presence] + penalty.amount,
    );
  }
  chooseDecreeTarget(c);
  c.events.push({
    type: 'decreeRevealed',
    decree: ruler.decree ?? null,
    presence: ruler.presence ?? null,
    strength: { ...ruler.strength },
    target: ruler.target ?? null,
  });
}

/** Единственный игрок с наибольшим (или наименьшим) значением; при ничьей — null (OQ-68). */
function soleExtreme(values: readonly number[], pick: 'max' | 'min'): PlayerId | null {
  const best = pick === 'max' ? Math.max(...values) : Math.min(...values);
  const holders = values.flatMap((v, i) => (v === best ? [i] : []));
  return holders.length === 1 ? (holders[0] ?? null) : null;
}

/**
 * Цель указа считается при открытии (OQ-68): лидер по руде (Конфискация), по ПО (Подозрение)
 * или отстающий по ПО (Королевская милость). Конфискация и милость сразу меняют ресурсы.
 */
export function chooseDecreeTarget(c: Ctx): void {
  const d = c.draft;
  const ruler = d.ruler;
  if (!ruler?.decree) return;
  const vps = getScores(d).map((s) => s.vp);
  let target: PlayerId | null = null;
  if (ruler.decree === 'confiscation') {
    const ore = d.players.map((p) => p.resources.ore);
    target = soleExtreme(ore, 'max');
    if (target !== null && (ore[target] ?? 0) < DECREE_EFFECT.confiscationMinOre) target = null;
    if (target !== null) {
      changeResources(c, target, { ore: -DECREE_EFFECT.confiscationOre }, 'decree');
    }
  } else if (ruler.decree === 'royalFavor') {
    target = soleExtreme(vps, 'min');
    if (target !== null)
      changeResources(c, target, { gold: DECREE_EFFECT.royalFavorGold }, 'decree');
  } else if (ruler.decree === 'suspicion') {
    target = soleExtreme(vps, 'max');
    if (target !== null && (vps[target] ?? 0) <= DECREE_EFFECT.suspicionMinVp) target = null;
  }
  if (target !== null) ruler.target = target;
}

/** Штраф присутствия в регионе: есть, только если там стоит Правитель и открыт указ. */
export function presencePenalty(state: Pick<GameState, 'ruler'>, region: RegionId | undefined) {
  const ruler = state.ruler;
  if (!ruler?.decree || region === undefined || ruler.presence !== region) return null;
  return DECREES[ruler.decree].presence;
}

/** Пошлина за рабочего игрока `player`, выставленного в регион присутствия (или null). */
export function presenceToll(
  state: Pick<GameState, 'ruler'>,
  region: RegionId,
  player: PlayerId,
): Partial<Resources> | null {
  const p = presencePenalty(state, region);
  if (p?.kind === 'toll') return p.resources;
  if (p?.kind === 'leaderToll' && state.ruler?.target === player) return p.resources;
  return null;
}

/** «Подозрение»: доплата золотом, если `player` — лидер, выбранный указом. */
export function suspicionExtra(state: Pick<GameState, 'ruler'>, player: PlayerId): number {
  return state.ruler?.decree === 'suspicion' && state.ruler.target === player
    ? DECREE_EFFECT.suspicionGold
    : 0;
}

/** «Скудные копи»: на сколько меньше дают Рудник и Ведьмин круг. */
export function poorMinesLess(state: Pick<GameState, 'ruler'>, location: LocationId): number {
  return state.ruler?.decree === 'poorMines' && (location === 'mine' || location === 'witchCircle')
    ? DECREE_EFFECT.poorMinesLess
    : 0;
}

/** «Охота на ведьм»: Ведьмин круг закрыт (размещение и Подполье). */
export function witchHuntClosed(state: Pick<GameState, 'ruler'>, location: LocationId): boolean {
  return state.ruler?.decree === 'witchHunt' && location === 'witchCircle';
}

/** ПО за 1-е место в регионе присутствия при данном штрафе (п. 106; «Королевская милость» — больше). */
export function presenceWinVp(penalty: PresencePenalty | null | undefined): number {
  return penalty?.kind === 'favorVp' ? penalty.vp : PRESENCE.winVp;
}

/** «Комендантский час»: вытеснять нельзя весь раунд (и Палачом). */
export function curfew(state: Pick<GameState, 'ruler'>): boolean {
  return state.ruler?.decree === 'curfew';
}

/** +ПО игроку на 1-м месте в регионе присутствия (п. 106). */
export function presenceWin(c: Ctx, region: RegionId, winner: PlayerId): void {
  const d = c.draft;
  if (!d.ruler || d.ruler.presence !== region) return;
  const p = d.players[winner];
  if (!p) return;
  const vp = presenceWinVp(presencePenalty(d, region));
  p.presenceVp += vp;
  c.events.push({ type: 'presenceVp', player: winner, region, vp });
}

/**
 * Побеждает максимальная сила; при равенстве — кто был слабее до вскрытия жетонов (автор 11.12,
 * п. 115); иначе победителя нет.
 */
/** Сила до вскрытия для каждого участника; без записи (жетонов не было) — нынешняя сила. */
export function withBefore(strengths: readonly CombatStrength[], before: CombatState['before']) {
  return strengths.map((s) => ({
    ...s,
    before: before.find((b) => b.player === s.player)?.strength ?? s.strength,
  }));
}

export function topFighter<T extends { strength: number; before: number }>(
  sides: readonly T[],
): T | null {
  const [top, second] = [...sides].sort((a, b) => b.strength - a.strength || a.before - b.before);
  if (!top) return null;
  if (second && second.strength === top.strength && second.before === top.before) return null;
  return top;
}

/**
 * Победитель боя региона с Правителем как участником (OQ-67). Сила Правителя не меняется от
 * жетонов, поэтому его сила до вскрытия — она же. 'ruler' — первое место у Правителя.
 */
export function rulerCombatWinner(
  strengths: readonly CombatStrength[],
  ruler: { strength: number; workers: number },
  before: CombatState['before'] = [],
): PlayerId | 'ruler' | null {
  const top = topFighter([
    ...withBefore(strengths, before).map((s) => ({ who: s.player as PlayerId | 'ruler', ...s })),
    { who: 'ruler' as const, strength: ruler.strength, before: ruler.strength },
  ]);
  return top?.who ?? null;
}

/** Очки Правителю; дошёл до порога — партия сразу кончается, все проиграли (п. 90). */
export function addRulerVp(c: Ctx, vp: number, reason: 'round' | 'battle'): void {
  const ruler = c.draft.ruler;
  if (!ruler || ruler.won || vp === 0) return;
  ruler.vp += vp;
  c.events.push({ type: 'rulerVp', vp, total: ruler.vp, reason });
  if (ruler.vp < RULER.vpTarget) return;
  ruler.won = true;
  c.events.push({ type: 'rulerWon', vp: ruler.vp });
  c.draft.pending = null;
  c.draft.combat = null;
  c.draft.tasks = [{ t: 'endGame' }];
}
