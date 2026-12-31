import type { LocationId, ProfessionId, RegionId } from '@vampire/data';
import { PROFESSION_ORDER } from '@vampire/data';
import { regionOfWorker } from './board';
import type { Ctx } from './context';
import { changeResources } from './economy';
import type { CardStash, CharacterChoice, GameState, PlayerId, Worker } from './types';

/** Общие части эффектов персонажей: прежняя колода (characters.ts) и колода со стажем. */

/** Где и чей эффект: размещённый рабочий, его локация и регион («текущий регион»). */
export interface EffectCtx {
  player: PlayerId;
  workerId: string;
  location: LocationId;
  region: RegionId;
}

/**
 * Эффект персонажа, зарегистрированный по id из data. Срабатывает один раз при размещении,
 * до действия локации; эффекты обязательны (OQ-11). С выбором — `options`: пустой список
 * значит «эффект невозможен и не срабатывает».
 */
export interface CharacterEffect {
  options?(state: GameState, e: EffectCtx): CharacterChoice[];
  apply(c: Ctx, e: EffectCtx, choice: CharacterChoice | null): void;
}

export const passive: CharacterEffect = { apply: () => {} };

export function gain(resources: Parameters<typeof changeResources>[2]): CharacterEffect {
  return { apply: (c, e) => changeResources(c, e.player, resources, 'character') };
}

export function addPowerTokens(c: Ctx, player: PlayerId, region: RegionId, count: number): void {
  const existing = c.draft.powerTokens.find((t) => t.owner === player && t.region === region);
  if (existing) existing.count += count;
  else c.draft.powerTokens.push({ owner: player, region, count });
}

export function ownBuildingsIn(state: GameState, player: PlayerId, region: RegionId): number {
  return state.buildings.filter((b) => b.owner === player && b.region === region).length;
}

export function workersInRegion(state: GameState, player: PlayerId, region: RegionId): Worker[] {
  return state.workers.filter((w) => w.owner === player && regionOfWorker(w) === region);
}

export function expect<K extends CharacterChoice['kind']>(
  choice: CharacterChoice | null,
  kind: K,
): Extract<CharacterChoice, { kind: K }> {
  if (!choice || choice.kind !== kind) throw new Error(`Ожидался выбор ${kind}`);
  return choice as Extract<CharacterChoice, { kind: K }>;
}

/** Все подмножества (для Могильщика: рабочих в регионе не больше двух). */
export function subsets<T>(items: readonly T[]): T[][] {
  return items.reduce<T[][]>((acc, x) => [...acc, ...acc.map((s) => [...s, x])], [[]]);
}

/** Положить ресурсы на карту рабочего (прежние записи этого рабочего уходят в банк). */
export function putOnCard(c: Ctx, stash: CardStash): void {
  clearCard(c, stash.workerId);
  c.draft.cardStash.push(stash);
}

/** Рабочий ушёл с поля не вытеснением (Тактик, Могильщик): его карта уходит в банк. */
export function clearCard(c: Ctx, workerId: string): void {
  c.draft.cardStash = c.draft.cardStash.filter((s) => s.workerId !== workerId);
}

/** Контекст действия локации текущего размещения рабочего (в очереди или в свободном выборе). */
export function locationContextOf(state: GameState, workerId: string) {
  for (const t of state.tasks) {
    if (t.t === 'askLocationAction' && t.context.workerId === workerId) return t.context;
    if (t.t === 'chooseEffect' && t.workerId === workerId) return t.context;
  }
  return null;
}

/** Ещё не разыгранное действие локации рабочего (в очереди или в свободном выборе). */
export function pendingLocationStep(state: GameState, workerId: string) {
  for (const t of state.tasks) {
    if (t.t === 'askLocationAction' && t.context.workerId === workerId) return t;
    if (t.t === 'chooseEffect' && t.workerId === workerId && t.remaining.includes('location')) {
      return t;
    }
  }
  return null;
}

/** Профессии, на которые Лицемер может сменить профессию рабочего. */
export function newProfessions(state: GameState, w: Worker): ProfessionId[] {
  return PROFESSION_ORDER.filter(
    (p) =>
      p !== w.profession &&
      // При драфте по числу игроков новая профессия берётся из пула.
      (state.config.rules.draftSize !== 'players' || state.professionPool.includes(p)),
  );
}

/** Сменить профессию рабочего (при драфте по числу игроков — обменом с пулом). */
export function changeProfession(
  c: Ctx,
  player: PlayerId,
  w: Worker,
  profession: ProfessionId,
): void {
  if (w.owner !== player || w.profession === null) {
    throw new Error(`Нельзя сменить профессию ${w.id}`);
  }
  if (c.draft.config.rules.draftSize === 'players') {
    const pool = c.draft.professionPool;
    const i = pool.indexOf(profession);
    if (i < 0) throw new Error(`Профессии ${profession} нет в пуле`);
    pool.splice(i, 1);
    pool.push(w.profession);
  }
  w.profession = profession;
  c.events.push({ type: 'professionChanged', player, workerId: w.id, profession });
}

/** Прибавить стаж карте рабочего (не выше предела). */
export function addSeniority(c: Ctx, w: Worker, count: number): void {
  const from = w.seniority ?? 0;
  const to = Math.min(c.draft.config.factionSettings.seniorityMax, from + count);
  if (to === from) return;
  w.seniority = to;
  c.events.push({ type: 'seniorityChanged', player: w.owner, workerId: w.id, delta: to - from });
}

/** «Стаж в бой» (п. 147): весь стаж, оставшийся после эффекта карты, — жетоны силы в регионе. */
export function seniorityToPower(c: Ctx, w: Worker, region: RegionId): void {
  const count = w.seniority ?? 0;
  if (count === 0) return;
  burnSeniority(c, w, count);
  addPowerTokens(c, w.owner, region, count);
}

/** Сбросить стаж ради эффекта. */
export function burnSeniority(c: Ctx, w: Worker, count: number): void {
  if (count === 0) return;
  const have = w.seniority ?? 0;
  if (have < count) throw new Error(`У ${w.id} стажа ${have}, нужно ${count}`);
  w.seniority = have - count;
  c.events.push({ type: 'seniorityChanged', player: w.owner, workerId: w.id, delta: -count });
}
