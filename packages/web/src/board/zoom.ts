/**
 * Зум и сдвиг поля (телефон: щипок и перетаскивание; компьютер: колёсико и перетаскивание мышью).
 * Точка поля q рисуется в координатах viewBox как k·q + (x, y). Поле вписано в экран (meet), так что
 * видимая область viewBox может быть шире поля — при зуме поле заполняет и её.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { VIEW } from './geometry';

export interface Zoom {
  k: number;
  x: number;
  y: number;
}

export const NO_ZOOM: Zoom = { k: 1, x: 0, y: 0 };
export const MAX_ZOOM = 5;
/** Шаг кнопок «+» и «−». */
const STEP = 1.6;
/** Палец сдвинулся меньше — это тап, не перетаскивание. */
const TAP_SLOP_PX = 8;

/** Экран в координатах viewBox: масштаб (px на единицу) и видимые границы. */
export interface Screen {
  s: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function screenOf(width: number, height: number): Screen {
  const s = Math.min(width / VIEW.width, height / VIEW.height) || 1;
  const x0 = (VIEW.width - width / s) / 2;
  const y0 = (VIEW.height - height / s) / 2;
  return { s, x0, y0, x1: VIEW.width - x0, y1: VIEW.height - y0 };
}

/** Поле не уезжает с экрана: если меньше экрана — по центру, иначе края не отходят от краёв. */
export function clampZoom(z: Zoom, scr: Screen): Zoom {
  const k = Math.min(Math.max(z.k, 1), MAX_ZOOM);
  if (k === 1) return NO_ZOOM;
  const axis = (t: number, v0: number, v1: number, len: number) => {
    const size = k * len;
    return size <= v1 - v0 ? (v0 + v1 - size) / 2 : Math.min(v0, Math.max(v1 - size, t));
  };
  return {
    k,
    x: axis(z.x, scr.x0, scr.x1, VIEW.width),
    y: axis(z.y, scr.y0, scr.y1, VIEW.height),
  };
}

/** Приблизить в factor раз так, чтобы точка (px, py) viewBox осталась на месте. */
export function zoomAt(z: Zoom, factor: number, px: number, py: number, scr: Screen): Zoom {
  const k = Math.min(Math.max(z.k * factor, 1), MAX_ZOOM);
  const r = k / z.k;
  return clampZoom({ k, x: px - r * (px - z.x), y: py - r * (py - z.y) }, scr);
}

export function panBy(z: Zoom, dx: number, dy: number, scr: Screen): Zoom {
  return clampZoom({ k: z.k, x: z.x + dx, y: z.y + dy }, scr);
}

type Pt = { x: number; y: number };

/** Жесты поля: возвращает зум, обработчики для <svg> и кнопки «+», «−», «весь экран». */
export function useBoardZoom(svg: RefObject<SVGSVGElement | null>) {
  const [zoom, setZoom] = useState<Zoom>(NO_ZOOM);
  const pointers = useRef(new Map<number, Pt>());
  const drag = useRef({ moved: false, start: { x: 0, y: 0 } });

  const measure = useCallback(() => {
    const r = svg.current?.getBoundingClientRect();
    return { rect: r, scr: screenOf(r?.width ?? 0, r?.height ?? 0) };
  }, [svg]);
  /** Точка экрана → координаты viewBox. */
  const toView = useCallback(
    (p: Pt) => {
      const { rect, scr } = measure();
      return {
        x: scr.x0 + (p.x - (rect?.left ?? 0)) / scr.s,
        y: scr.y0 + (p.y - (rect?.top ?? 0)) / scr.s,
      };
    },
    [measure],
  );

  // Колёсико — только с preventDefault, иначе прокрутится страница: слушатель не пассивный.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = toView({ x: e.clientX, y: e.clientY });
      const { scr } = measure();
      setZoom((z) => zoomAt(z, Math.exp(-e.deltaY * 0.0015), p.x, p.y, scr));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [svg, toView, measure]);

  const handlers = {
    onPointerDown(e: PointerEvent<SVGSVGElement>) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.current.size === 1)
        drag.current = { moved: false, start: { x: e.clientX, y: e.clientY } };
      else drag.current.moved = true; // второй палец — щипок, не тап
    },
    onPointerMove(e: PointerEvent<SVGSVGElement>) {
      const prev = pointers.current.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      const { scr } = measure();
      if (pointers.current.size === 1) {
        const d = drag.current;
        if (!d.moved && Math.hypot(cur.x - d.start.x, cur.y - d.start.y) < TAP_SLOP_PX) return;
        if (!d.moved) {
          d.moved = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        setZoom((z) => panBy(z, (cur.x - prev.x) / scr.s, (cur.y - prev.y) / scr.s, scr));
      } else {
        const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
        if (other) {
          const factor =
            Math.hypot(cur.x - other.x, cur.y - other.y) /
            (Math.hypot(prev.x - other.x, prev.y - other.y) || 1);
          const mid = toView({ x: (cur.x + other.x) / 2, y: (cur.y + other.y) / 2 });
          const dx = (cur.x - prev.x) / 2 / scr.s;
          const dy = (cur.y - prev.y) / 2 / scr.s;
          setZoom((z) => zoomAt(panBy(z, dx, dy, scr), factor, mid.x, mid.y, scr));
        }
      }
      pointers.current.set(e.pointerId, cur);
    },
    onPointerUp(e: PointerEvent<SVGSVGElement>) {
      pointers.current.delete(e.pointerId);
    },
    onPointerCancel(e: PointerEvent<SVGSVGElement>) {
      pointers.current.delete(e.pointerId);
    },
    /** После перетаскивания клик не выставляет рабочего и не выбирает цель. */
    onClickCapture(e: MouseEvent) {
      if (drag.current.moved) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
  };

  const step = (factor: number) => {
    const { scr } = measure();
    // Вокруг центра экрана.
    setZoom((z) => zoomAt(z, factor, (scr.x0 + scr.x1) / 2, (scr.y0 + scr.y1) / 2, scr));
  };
  const controls = {
    zoomIn: () => step(STEP),
    zoomOut: () => step(1 / STEP),
    reset: () => setZoom(NO_ZOOM),
  };
  return { zoom, handlers, controls };
}
