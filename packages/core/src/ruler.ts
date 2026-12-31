import {
  DECREE_EFFECT,
  DECREE_ORDER,
  DECREES,
  PRESENCE,
  REGION_ORDER,
  RULER,
  type DecreeId,
  type LocationId,
  type RegionId,
  type PresencePenalty,
  type Resources,
} from '@vampire/data';
import type { Ctx } from './context';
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

/** Мешок силы Правителя на раунд: базовый плюс жетоны указа (п. 118). */
export function rulerBag(decree: DecreeId | undefined): number[] {
  return [...RULER.strengthBag, ...(decree ? (DECREES[decree].bagExtra ?? []) : [])];
}

/** Колода указов (п. 120): каждый указ в DECREES.copies копиях. */
export function decreeDeck(): DecreeId[] {
  return DECREE_ORDER.flatMap((id) => Array.from({ length: DECREES[id].copies }, () => id));
}

/** Закрытых жетонов силы Правителя на регион в раунд указа (п. 117; «Усиление гарнизонов» — больше). */
export function hiddenPerRegion(decree: DecreeId | undefined): number {
  return RULER.hiddenPerRegion + (decree === 'garrison' ? DECREE_EFFECT.garrisonHidden : 0);
}

/**
 * Начало раунда: указ из колоды без возврата (п. 120), регион присутствия (пп. 103–105), на каждый
 * регион жетон силы Правителя в открытую и закрытые (п. 117). Прибавка указа в регионе фигурки
 * («Ополчение», «Ветераны») — к открытой силе сразу; закрытые жетоны вскрываются в бою региона.
 */
export function dealRuler(c: Ctx): void {
  const d = c.draft;
  const ruler = d.ruler;
  if (!ruler) return;
  delete ruler.decree;
  delete ruler.presence;
  if (d.config.rules.royalDecree) {
    if (!ruler.decreeDeck) {
      ruler.decreeDeck = decreeDeck();
      shuffleInPlace(d, ruler.decreeDeck);
    }
    const decree = ruler.decreeDeck.pop();
    if (decree) ruler.decree = decree;
    // «Городская пошлина»: вход в Город дороже до конца партии.
    if (decree === 'cityToll') ruler.cityToll = (ruler.cityToll ?? 0) + 1;
  }
  // Указ тянется раньше жетонов: указы мешка добавляют в него сильные жетоны (п. 118).
  const bag = rulerBag(ruler.decree);
  shuffleInPlace(d, bag);
  const take = (): number => {
    const t = bag.pop();
    if (t === undefined) throw new Error('Не хватает жетонов силы Правителя');
    return t;
  };
  if (d.config.rules.rulerPresence) {
    const regions = [...REGION_ORDER];
    shuffleInPlace(d, regions);
    const presence = regions[0];
    if (presence) ruler.presence = presence;
  }
  ruler.hidden = {};
  delete ruler.peeked;
  ruler.drawn = [];
  ruler.token = {};
  for (const region of REGION_ORDER) {
    ruler.strength[region] = 0;
    if (!rulerFightsIn(d, region)) continue;
    const open = take();
    ruler.strength[region] = open;
    ruler.token[region] = open;
    ruler.drawn.push(open);
    let hidden = 0;
    for (let i = 0; i < hiddenPerRegion(ruler.decree); i++) hidden += take();
    ruler.hidden[region] = hidden;
  }
  if (d.config.rules.factions) ruler.bag = bag;
  const penalty = presencePenalty(d, ruler.presence);
  if (penalty?.kind === 'rulerStrength' && ruler.presence) {
    ruler.strength[ruler.presence] += penalty.amount;
  }
  c.events.push({
    type: 'decreeRevealed',
    decree: ruler.decree ?? null,
    presence: ruler.presence ?? null,
    strength: { ...ruler.strength },
  });
}

/** Бьётся ли Правитель в регионе (п. 123): только там, где фигурка; без присутствия — везде (OQ-75). */
export function rulerFightsIn(
  state: Pick<GameState, 'ruler' | 'config'>,
  region: RegionId,
): boolean {
  const ruler = state.ruler;
  if (!ruler) return false;
  if (state.config.rules.rulerRegions === 'all' || !ruler.presence) return true;
  return ruler.presence === region;
}

/** Штраф присутствия в регионе: есть, только если там стоит Правитель и открыт указ. */
export function presencePenalty(state: Pick<GameState, 'ruler'>, region: RegionId | undefined) {
  const ruler = state.ruler;
  if (!ruler?.decree || region === undefined || ruler.presence !== region) return null;
  return DECREES[ruler.decree].presence;
}

/** Пошлина за рабочего, выставленного в регион присутствия (или null). */
export function presenceToll(
  state: Pick<GameState, 'ruler'>,
  region: RegionId,
): Partial<Resources> | null {
  const p = presencePenalty(state, region);
  return p?.kind === 'toll' ? p.resources : null;
}

/** «Скудные копи»: на сколько меньше дают Рудник и Ведьмин круг. */
export function poorMinesLess(state: Pick<GameState, 'ruler'>, location: LocationId): number {
  return state.ruler?.decree === 'poorMines' && (location === 'mine' || location === 'witchCircle')
    ? DECREE_EFFECT.poorMinesLess
    : 0;
}

/** ПО за 1-е место в регионе присутствия при данном штрафе (п. 120: только у «Скудных копей»). */
export function presenceWinVp(penalty: PresencePenalty | null | undefined): number {
  return penalty?.kind === 'favorVp' ? penalty.vp : PRESENCE.winVp;
}

/** +ПО игроку на 1-м месте в регионе присутствия (п. 106). */
export function presenceWin(c: Ctx, region: RegionId, winner: PlayerId): void {
  const d = c.draft;
  if (!d.ruler || d.ruler.presence !== region) return;
  const p = d.players[winner];
  if (!p) return;
  const vp = presenceWinVp(presencePenalty(d, region));
  if (vp === 0) return;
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
 * Места в бою (автор 12.12, п. 119). 1-е — единственный сильнейший (равенство решает сила до
 * вскрытия, как в topFighter); 2-е — все, кто идёт следом с равной силой. Ничья за 1-е: первого
 * нет, все сильнейшие — на 2-м месте.
 */
export function combatPlaces<T extends { strength: number; before: number }>(
  sides: readonly T[],
): { first: T | null; second: T[] } {
  const sorted = [...sides].sort((a, b) => b.strength - a.strength || a.before - b.before);
  const same = (a: T, b: T) => a.strength === b.strength && a.before === b.before;
  const [top, next] = sorted;
  if (!top) return { first: null, second: [] };
  const topGroup = sorted.filter((s) => same(s, top));
  if (topGroup.length > 1) return { first: null, second: topGroup };
  return { first: top, second: next ? sorted.filter((s) => same(s, next)) : [] };
}

/**
 * Бой региона: вскрыть закрытые жетоны силы Правителя (п. 117). Возвращает силу Правителя до
 * вскрытия (открытую) и итоговую.
 */
export function revealRulerStrength(
  c: Ctx,
  region: RegionId,
): { before: number; total: number; hidden: number; figure: number; token?: number } {
  const ruler = c.draft.ruler;
  if (!ruler) throw new Error('Правителя нет');
  const before = ruler.strength[region];
  const hidden = ruler.hidden?.[region];
  if (typeof hidden === 'number') {
    ruler.strength[region] += hidden;
    ruler.drawn?.push(hidden);
    delete ruler.hidden?.[region];
  }
  const token = ruler.token?.[region];
  return {
    before,
    total: ruler.strength[region],
    hidden: typeof hidden === 'number' ? hidden : 0,
    figure: (() => {
      const p = presencePenalty(c.draft, region);
      return p?.kind === 'rulerStrength' ? p.amount : 0;
    })(),
    ...(token !== undefined ? { token } : {}),
  };
}

/**
 * Победитель боя региона с Правителем как участником (OQ-67). Его сила до вскрытия — открытая
 * часть (п. 117: закрытый жетон вскрывается вместе с жетонами игроков). 'ruler' — первое место.
 */
export function rulerCombatWinner(
  strengths: readonly CombatStrength[],
  ruler: { strength: number; workers: number; before?: number },
  before: CombatState['before'] = [],
): PlayerId | 'ruler' | null {
  const top = topFighter([
    ...withBefore(strengths, before).map((s) => ({ who: s.player as PlayerId | 'ruler', ...s })),
    { who: 'ruler' as const, strength: ruler.strength, before: ruler.before ?? ruler.strength },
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
