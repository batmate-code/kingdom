import {
  DECREE_EFFECT,
  DECREE_ORDER,
  DECREES,
  PROSPERITY,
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
import { raiseProsperity } from './prosperity';
import { shuffleInPlace } from './rng';
import type { GameState, PlayerId, RulerState } from './types';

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

/** Что ещё не открыто из мешка раунда: весь его состав без жетонов, вскрытых в этом раунде. */
export function unseenRulerBag(ruler: GameState['ruler']): number[] {
  const bag = rulerBag(ruler?.decree);
  for (const t of ruler?.drawn ?? []) {
    const i = bag.indexOf(t);
    if (i >= 0) bag.splice(i, 1);
  }
  return bag;
}

/**
 * Какой может оказаться сила Правителя в бою региона (автор 01.01): открытая часть плюс закрытые
 * жетоны, которые ещё могли лежать в мешке. После вскрытия границы совпадают.
 */
export function rulerRange(
  state: Pick<GameState, 'ruler'>,
  region: RegionId,
): { min: number; max: number } {
  const ruler = state.ruler;
  const open = ruler?.strength[region] ?? 0;
  const hidden = ruler?.hidden?.[region];
  if (hidden !== null) return { min: open + (hidden ?? 0), max: open + (hidden ?? 0) };
  const bag = unseenRulerBag(ruler).sort((a, b) => a - b);
  const n = hiddenPerRegion(ruler?.decree);
  const sum = (tokens: number[]) => tokens.reduce((s, t) => s + t, open);
  return { min: sum(bag.slice(0, n)), max: sum(bag.slice(-n)) };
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
  const was = ruler.presence;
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
  // Автор 01.01, пп. 165–166: процветает регион, куда Правитель пришёл; остался на месте — нет.
  if (ruler.presence && ruler.presence !== was)
    raiseProsperity(c, ruler.presence, PROSPERITY.perRuler, 'ruler');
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
 * Места в бою (п. 119). 1-е — единственный сильнейший, 2-е — все, кто идёт следом с равной силой.
 * Ничья за 1-е (автор 01.01, п. 164): первого нет, все равные — на 2-м месте. При равной силе
 * `veto` («Право вето», п. 137) выше остальных.
 */
export function combatPlaces<T extends { strength: number; veto?: boolean }>(
  sides: readonly T[],
): { first: T | null; second: T[] } {
  // Силы целые: половинка ставит «Право вето» над равными, но не над более сильными.
  const rank = (s: T) => s.strength + (s.veto ? 0.5 : 0);
  const sorted = [...sides].sort((a, b) => rank(b) - rank(a));
  const at = (s: T | undefined) => (s ? sorted.filter((x) => rank(x) === rank(s)) : []);
  const top = at(sorted[0]);
  if (top.length !== 1) return { first: null, second: top };
  return { first: sorted[0] ?? null, second: at(sorted[1]) };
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
