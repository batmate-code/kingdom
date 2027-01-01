import {
  createGame,
  type Action,
  type Decision,
  type GameState,
  type Phase,
  type RuleToggles,
} from '@vampire/core';
import type { ProfessionId, RegionId } from '@vampire/data';

/**
 * Пошаговый урок (автор 01.01). Урок — данные: сцены по порядку, в каждой реплики. Сцена начинается,
 * когда в партии наступает её момент (`when`), поэтому урок переживает правки баланса и чужие ходы:
 * момент не наступил — сцена пропускается, дальше идёт следующая. Здесь только общий механизм;
 * тексты — в своих файлах, список уроков — lessons.ts.
 */

/** Какое окно открыто поверх поля. */
export type LessonWindow = 'faction' | 'round' | 'fight' | 'end';

/** Что сейчас происходит — по этому выбирается сцена. */
export interface Moment {
  round: number;
  phase: Phase;
  window: LessonWindow | null;
  /** Решение, которого ждут от ученика (null — ходит соперник или открыто окно). */
  pending: Decision['kind'] | null;
  /** Регион идущего боя или открытых итогов. */
  region: RegionId | null;
}

export interface LessonView {
  state: GameState;
  /** Допустимые ходы ученика. */
  legal: readonly Action[];
}

/** Момент партии; `mine` — решение за учеником, `reported` — регион открытых итогов боя. */
export function momentOf(
  state: GameState,
  window: LessonWindow | null,
  mine: boolean,
  reported: RegionId | null,
): Moment {
  return {
    round: state.round,
    phase: state.phase,
    window,
    pending: mine && !window ? (state.pending?.kind ?? null) : null,
    region: reported ?? state.combat?.region ?? null,
  };
}

/** Часть хода или момента: совпасть должно только то, что названо. */
export type Pattern<T> = T extends object ? { readonly [K in keyof T]?: Pattern<T[K]> } : T;
type Match<T> = Pattern<T> | ((value: T, view: LessonView) => boolean);
/** Образец, условие функцией или список (подходит любой). */
export type Rule<T> = Match<T> | readonly Match<T>[];

export interface Step {
  title: string;
  /** Слова ресурсов становятся значками, как во всей игре (RichText). */
  text: string | ((view: LessonView) => string);
  /** Строки о профессиях под текстом: каждая — с плашкой своего цвета. */
  professions?: Readonly<Partial<Record<ProfessionId, string>>>;
  /** Что подсветить: метка `data-tour` или CSS-селектор в скобках; из списка — первое, что есть. */
  show?: string | readonly string[] | ((view: LessonView) => string);
  /** Раскрыть свиток этого региона на время реплики. */
  openScroll?: RegionId;
  /** Реплика по центру, всё остальное затемнено и не нажимается — для вступления. */
  center?: true;
  /** Какой ход сделать; без него реплику просто читают и жмут «Дальше». */
  move?: Rule<Action>;
}

export interface Scene {
  when: Rule<Moment>;
  steps: readonly Step[];
  /** Может не случиться (зависит от игры ученика) — проверка урока её не требует. */
  optional?: true;
}

export interface Lesson {
  id: string;
  name: string;
  seats: readonly string[];
  rules: Partial<RuleToggles>;
  /** Раздача: с этого номера ищется первая, где верно `deal`. Поменялась колода — найдётся другая. */
  seed: number;
  deal(state: GameState): boolean;
  /** Ходы соперников по креслам, по порядку. Ход не подходит или кончились — бот решает сам. */
  rivals: Readonly<Record<number, readonly Pattern<Action>[]>>;
  scenes: readonly Scene[];
}

/** Где ученик: сцена и реплика; сколько ходов сценария сделал каждый соперник. */
export interface LessonProgress {
  id: string;
  scene: number;
  step: number;
  rivals: Readonly<Record<number, number>>;
}

export const beginLesson = (id: string): LessonProgress => ({ id, scene: 0, step: 0, rivals: {} });

function fits(pattern: unknown, value: unknown): boolean {
  if (typeof pattern !== 'object' || pattern === null) return pattern === value;
  if (typeof value !== 'object' || value === null) return false;
  const have = new Map<string, unknown>(Object.entries(value));
  return Object.entries(pattern).every(([k, v]) => fits(v, have.get(k)));
}

function matches<T>(rule: Rule<T>, value: T, view: LessonView): boolean {
  const any: readonly unknown[] = Array.isArray(rule) ? rule : [rule];
  return any.some((m) => (typeof m === 'function' ? m(value, view) === true : fits(m, value)));
}

export const allows = (step: Step, action: Action, view: LessonView): boolean =>
  step.move !== undefined && matches(step.move, action, view);

/** Что подсвечивает реплика, по порядку предпочтения. */
export const marks = (step: Step, view: LessonView): readonly string[] =>
  step.show === undefined
    ? []
    : [typeof step.show === 'function' ? step.show(view) : step.show].flat();

/** Реплику читают, глядя на поле или планшет: окна решений пока не открываются. */
export const overBoard = (step: Step, view: LessonView): boolean =>
  !step.move && step.show !== undefined && marks(step, view).every((s) => !s.startsWith('['));

/** Реплика для этого момента и её место в уроке; null — сейчас ученик играет сам. */
export function seek(
  lesson: Lesson,
  from: LessonProgress,
  moment: Moment,
  view: LessonView,
): { at: LessonProgress; step: Step } | null {
  for (let scene = from.scene; scene < lesson.scenes.length; scene++) {
    const at = scene === from.scene ? from : { ...from, scene, step: 0 };
    const step = lesson.scenes[scene]?.steps[at.step];
    if (!step || !matches(lesson.scenes[scene]!.when, moment, view)) continue;
    // Ход ещё невозможен (ходят соперники, решается другое) — реплика ждёт своей очереди.
    return !step.move || view.legal.some((a) => allows(step, a, view)) ? { at, step } : null;
  }
  return null;
}

/** Реплика пройдена; null — урок окончен, партия идёт дальше как обычная. */
export function advance(lesson: Lesson, at: LessonProgress): LessonProgress | null {
  if (lesson.scenes[at.scene]?.steps[at.step + 1]) return { ...at, step: at.step + 1 };
  return lesson.scenes[at.scene + 1] ? { ...at, scene: at.scene + 1, step: 0 } : null;
}

/** Ход соперника по сценарию урока. */
export function rivalMove(
  lesson: Lesson,
  at: LessonProgress,
  player: number,
  legal: readonly Action[],
): { action: Action; at: LessonProgress } | null {
  const done = at.rivals[player] ?? 0;
  const want = lesson.rivals[player]?.[done];
  const action = want && legal.find((a) => fits(want, a));
  return action ? { action, at: { ...at, rivals: { ...at.rivals, [player]: done + 1 } } } : null;
}

const DEAL_TRIES = 20000;

/** Номер раздачи, подходящей уроку. */
export function dealSeed(lesson: Lesson): number {
  for (let seed = lesson.seed; seed < lesson.seed + DEAL_TRIES; seed++) {
    if (lesson.deal(createGame({ playerCount: lesson.seats.length, rules: lesson.rules }, seed)))
      return seed;
  }
  throw new Error(`Урок «${lesson.name}»: нет подходящей раздачи`);
}
