import { BOT_FACTORIES } from '@vampire/bots';
import { getLegalActions, getObservation, type Action } from '@vampire/core';
import { afterEach, describe, expect, it } from 'vitest';
import { renderScreen } from '../screenCheck';
import { useGame } from '../store';
import { factionIntro } from '../view';
import {
  advance,
  allows,
  dealSeed,
  marks,
  momentOf,
  seek,
  type Lesson,
  type LessonWindow,
  type Step,
} from './lesson';
import { LESSONS } from './lessons';

/**
 * Проверка уроков: партия играется как на экране — окна, реплики, сценарий соперников. Поменялись
 * карты или правила и урок разъехался — тест назовёт реплику, до которой дело не дошло.
 */

const PUPIL = 0;
const MAX_TURNS = 600;

interface Style {
  /** Читает реплики у окон или сразу закрывает окна. */
  reads: boolean;
  /** Ход из подходящих. */
  choose(actions: readonly Action[]): Action;
}

/** Пройти урок; что показано и какие решения 1-го раунда остались без подсказки. */
function takeLesson(lesson: Lesson, { reads, choose }: Style) {
  useGame.getState().startLesson(lesson);
  const own = BOT_FACTORIES.heuristic!(1);
  const shown: Step[] = [];
  const alone: string[] = [];
  const closed = { faction: false, round: 0, fight: -1 };
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const { state, lesson: at, combatReports, setLesson, act, botStep } = useGame.getState();
    if (!state || !at || state.phase === 'gameOver') break;
    const fight = combatReports.find((r) => r.id > closed.fight);
    const window: LessonWindow | null =
      !closed.faction && factionIntro(state, PUPIL)
        ? 'faction'
        : fight
          ? 'fight'
          : state.round > closed.round
            ? 'round'
            : null;
    const mine = state.pending?.player === PUPIL;
    const view = { state, legal: mine && !window ? getLegalActions(state) : [] };
    const moment = momentOf(state, window, mine, fight?.region ?? null);
    const line = seek(lesson, at, moment, view);
    if (line && !(window && !reads)) {
      if (shown.at(-1) !== line.step) shown.push(line.step);
      const spots = marks(line.step, view).filter((s) => !s.startsWith('['));
      if (spots.length > 0 && !window) {
        const html = renderScreen(state, null, null, null, null);
        expect(
          spots.some((m) => html.includes(`data-tour="${m}"`)),
          `«${line.step.title}»: на экране нет ${spots.join(', ')}`,
        ).toBe(true);
      }
      if (line.step.move) act(choose(view.legal.filter((a) => allows(line.step, a, view))));
      setLesson(advance(lesson, line.at));
    } else if (window === 'faction') closed.faction = true;
    else if (window === 'fight') closed.fight = fight!.id;
    else if (window === 'round') closed.round = state.round;
    else if (!mine) botStep();
    else {
      if (state.round === 1) alone.push(state.pending!.kind);
      act(own.chooseAction(getObservation(state, PUPIL), view.legal));
    }
    expect(useGame.getState().error).toBeNull();
  }
  return { shown, alone };
}

describe.each(LESSONS.map((l) => [l.name, l] as const))('Урок «%s»', (_, lesson) => {
  afterEach(() => useGame.getState().reset());

  it('проходится от первой реплики до последней', { timeout: 30_000 }, () => {
    const { shown, alone } = takeLesson(lesson, { reads: true, choose: (a) => a[0]! });
    const titles = (steps: readonly Step[]) => steps.map((s) => s.title);
    const required = lesson.scenes.filter((s) => !s.optional).flatMap((s) => s.steps);
    expect(titles(shown.filter((s) => required.includes(s)))).toEqual(titles(required));
    expect(useGame.getState().lesson).toBeNull();
    // В 1-м раунде без подсказки — только клетка детали (её берёт тот же клик) и обмены локаций.
    expect(alone.filter((k) => k !== 'takePart' && k !== 'locationAction')).toEqual([]);
  });

  it('не застревает, если играть по-своему и не читать окна', { timeout: 30_000 }, () => {
    for (let seed = 1; seed <= 2; seed++) {
      let n = seed;
      takeLesson(lesson, {
        reads: false,
        choose: (a) => a[(n = (n * 48271) % 2147483647) % a.length]!,
      });
      const { state, lesson: at } = useGame.getState();
      expect(at === null || state?.phase === 'gameOver').toBe(true);
    }
  });

  it('раздача подобрана заранее: первый же номер подходит', () => {
    expect(dealSeed(lesson)).toBe(lesson.seed);
  });

  it('отмена хода возвращает и реплику урока', () => {
    const game = () => useGame.getState();
    game().startLesson(lesson);
    while (game().state?.pending?.player !== PUPIL) game().botStep();
    const before = game().lesson;
    game().act(getLegalActions(game().state!)[0]!);
    game().setLesson(null);
    game().undo();
    expect(game().lesson).toEqual(before);
  });
});
