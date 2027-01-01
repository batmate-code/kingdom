import { useEffect, useLayoutEffect, useRef } from 'react';
import { PROFESSION_ORDER, PROFESSIONS } from '@vampire/data';
import { profStyle } from '../colors';
import { RichText } from '../Icon';
import { keepInside, placeNear } from '../placeNear';
import { isNarrow } from '../view';
import styles from './Coach.module.css';
import { marks, type Lesson, type LessonProgress, type LessonView, type Step } from './lesson';

const GAP = 14;
/** Отступ кольца от подсвеченного места. */
const RING = 6;

function findTarget(show: readonly string[]): Element | null {
  const found = show.flatMap(
    (s) => document.querySelector(s.startsWith('[') ? s : `[data-tour="${s}"]`) ?? [],
  );
  // На телефоне группа карт драфта растворена в общей сетке и своего места не имеет — берём следующую цель.
  return found.find((el) => el.getClientRects().length > 0) ?? found[0] ?? null;
}

/** Видимая часть цели: длинная карточка в листаемом окне выходит за его край. */
function within(box: DOMRect, frame: DOMRect | undefined): DOMRect {
  if (!frame) return box;
  const top = Math.max(box.top, frame.top);
  return new DOMRect(
    box.left,
    top,
    box.width,
    Math.max(0, Math.min(box.bottom, frame.bottom) - top),
  );
}

/** Где встать реплике: рядом с целью, а если не помещается — там, где меньше её закрывает. */
function spot(
  target: DOMRect | null,
  w: number,
  h: number,
  center: boolean,
  below: boolean,
): [number, number] {
  const frame = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const inside = (p: readonly [number, number]) => keepInside(p, w, h, frame);
  // Говорит обо всём поле — встаёт под ним.
  if (!target)
    return inside([(frame.width - w) / 2, center ? (frame.height - h) / 2 : frame.height]);
  const gap = GAP + RING;
  if (below) return inside([target.left + (target.width - w) / 2, target.bottom + gap]);
  return placeNear(target, w, h, frame, gap);
}

/** Реплика урока и кольцо вокруг места, о котором она говорит. */
export function Coach({
  lesson,
  at,
  step,
  view,
  nudge,
  onNext,
  onQuit,
  onSide,
}: {
  lesson: Lesson;
  at: LessonProgress;
  step: Step;
  view: LessonView;
  /** Растёт с каждой попыткой сделать не тот ход. */
  nudge: number;
  onNext(): void;
  onQuit(): void;
  /** Цель в боковой панели (true) или на поле: на телефоне они закрывают друг друга. */
  onSide(inSide: boolean): void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);

  const show = useRef<readonly string[]>([]);
  show.current = marks(step, view);
  const side = useRef(onSide);
  side.current = onSide;

  // Поле зумится, окна открываются — место цели сверяется каждый кадр.
  useLayoutEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    let last = '';
    let seen: Element | null = null;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const c = card.current;
      const r = ring.current;
      if (!c || !r) return;
      const el = findTarget(show.current);
      // Телефон: окно решения ужимается, чтобы реплика встала под ним и ничего не закрыла.
      const dialog = el?.closest('[role="dialog"]');
      const veil = dialog?.parentElement;
      const below = veil ? window.innerHeight - veil.getBoundingClientRect().bottom : 0;
      const room = veil ? `${Math.max(0, c.offsetHeight + 2 * GAP + RING - below)}px` : '';
      if (room !== root.style.getPropertyValue('--coach-room'))
        root.style.setProperty('--coach-room', room);
      if (el && el !== seen) {
        seen = el;
        side.current(el.closest('aside') !== null);
        // Поле не листается — только окна и панель.
        if (el instanceof HTMLElement) {
          // Телефон: рядом места нет, а цель с репликой на экран не входят — реплика сверху, цель под ней.
          const taken = c.offsetHeight + 2 * GAP + RING;
          const long =
            !veil &&
            el.offsetWidth + c.offsetWidth > window.innerWidth &&
            el.offsetHeight + taken > window.innerHeight;
          el.style.scrollMarginTop = long ? `${taken}px` : '';
          el.scrollIntoView({ block: long ? 'start' : 'nearest' });
        }
      }
      const box = el?.getBoundingClientRect();
      const target = box && box.width > 0 ? within(box, dialog?.getBoundingClientRect()) : null;
      // Кольцо — на гнезде, а реплика не закрывает и всю его локацию.
      const around = el?.parentElement?.closest('[data-tour]')?.getBoundingClientRect();
      const [x, y] = spot(
        target && (around?.width ? around : target),
        c.offsetWidth,
        c.offsetHeight,
        step.center === true,
        veil !== null && veil !== undefined && isNarrow(),
      );
      const key = [x, y, target?.left, target?.top, target?.width, target?.height].join();
      if (key === last) return;
      last = key;
      c.style.transform = `translate(${x}px, ${y}px)`;
      r.hidden = !target;
      if (!target) return;
      r.style.transform = `translate(${target.left - RING}px, ${target.top - RING}px)`;
      r.style.width = `${target.width + RING * 2}px`;
      r.style.height = `${target.height + RING * 2}px`;
    };
    follow();
    return () => {
      cancelAnimationFrame(frame);
      root.style.removeProperty('--coach-room');
      // Панель, открытую ради реплики, за собой закрываем.
      if (seen?.closest('aside')) side.current(false);
    };
  }, [step]);

  // Не тот ход — реплика встряхивается.
  const first = useRef(nudge);
  useEffect(() => {
    if (nudge === first.current) return;
    card.current?.firstElementChild?.animate(
      [0, -9, 8, -5, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 320 },
    );
  }, [nudge]);

  const before = lesson.scenes.slice(0, at.scene).reduce((n, s) => n + s.steps.length, 0);
  const total = lesson.scenes.reduce((n, s) => n + s.steps.length, 0);
  return (
    <>
      {step.center && <div className={styles.scrim} />}
      <div ref={ring} className={styles.ring} hidden />
      <div ref={card} className={styles.place}>
        <div className={styles.card} role="status" key={`${at.scene}.${at.step}`}>
          <div className={styles.kicker}>
            {lesson.name} · {before + at.step + 1} из {total}
          </div>
          <b className={styles.title}>{step.title}</b>
          <p className={styles.text}>
            <RichText named text={typeof step.text === 'string' ? step.text : step.text(view)} />
          </p>
          {step.professions && (
            <dl className={styles.professions}>
              {PROFESSION_ORDER.map((id) => {
                const text = step.professions?.[id];
                return (
                  text && (
                    <div key={id}>
                      <dt style={profStyle(id)}>{PROFESSIONS[id].name}</dt>
                      <dd>
                        <RichText named text={text} />
                      </dd>
                    </div>
                  )
                );
              })}
            </dl>
          )}
          <div className={styles.foot}>
            <button type="button" className={styles.quit} onClick={onQuit}>
              Закончить урок
            </button>
            {step.move ? (
              <span className={styles.your}>Ваш ход</span>
            ) : (
              <button type="button" className="primary" onClick={onNext}>
                Дальше ▸
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
