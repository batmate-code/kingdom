import { nextRandom } from '@vampire/core';
import type { RegionId } from '@vampire/data';
import type { Pt } from './geometry';

/** Общее для рисунков поля в манере арта (автор 31.12): тушь, цвета материалов регионов, дрожание руки. */
export const INK = '#15100f';

export const PALETTE: Record<RegionId, { fill: string; light: string; dark: string }> = {
  city: { fill: '#d3a679', light: '#f4dfb9', dark: '#a67c5a' },
  forest: { fill: '#8a6a4b', light: '#b8946a', dark: '#5f4633' },
  valley: { fill: '#bd6166', light: '#e88d7e', dark: '#8c434d' },
};

export type Rnd = () => number;

/** Повторяемые «случайные» числа 0…1 от строки. */
export function seeded(key: string): Rnd {
  let state = 0;
  for (const ch of key) state = Math.imul(state, 31) + ch.charCodeAt(0);
  return () => {
    const [value, next] = nextRandom(state);
    state = next;
    return value;
  };
}

export const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** Замкнутый контур от руки: отрезки дробятся и слегка дрожат. */
export function wobble(pts: readonly Pt[], rnd: Rnd, amp: number, step = 22): string {
  const out: string[] = [];
  pts.forEach(([x0, y0], i) => {
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 0; k < n; k++)
      out.push(
        p(
          x0 + ((x1 - x0) * k) / n + (rnd() - 0.5) * 2 * amp,
          y0 + ((y1 - y0) * k) / n + (rnd() - 0.5) * 2 * amp,
        ),
      );
  });
  return `M${out.join('L')}Z`;
}

export const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Штрих тушью. */
export const dash = (x: number, y: number, dx: number, dy: number) => `M${p(x, y)}l${p(dx, dy)}`;
