const GAP = 14;

/**
 * Где встать окошку `w`×`h` внутри `frame`: рядом с целью, а если не помещается — там, где меньше её
 * закрывает. Координаты — от края окна браузера.
 */
export function placeNear(
  target: DOMRect,
  w: number,
  h: number,
  frame: DOMRect,
  gap = GAP,
): [number, number] {
  const midX = target.left + (target.width - w) / 2;
  const midY = target.top + (target.height - h) / 2;
  const covered = ([x, y]: readonly [number, number]) =>
    Math.max(0, Math.min(x + w, target.right) - Math.max(x, target.left)) *
    Math.max(0, Math.min(y + h, target.bottom) - Math.max(y, target.top));
  return (
    [
      [target.right + gap, midY],
      [target.left - w - gap, midY],
      [midX, target.bottom + gap],
      [midX, target.top - h - gap],
      [frame.right, frame.bottom],
      [frame.left, frame.bottom],
      [frame.right, frame.top],
      [frame.left, frame.top],
    ] as const
  )
    .map((p) => keepInside(p, w, h, frame))
    .reduce((best, p) => (covered(p) < covered(best) ? p : best));
}

/** Сдвинуть внутрь рамки; не помещается — виден левый верхний угол. */
export const keepInside = (
  [x, y]: readonly [number, number],
  w: number,
  h: number,
  frame: DOMRect,
): [number, number] => [
  Math.max(frame.left + GAP, Math.min(x, frame.right - w - GAP)),
  Math.max(frame.top + GAP, Math.min(y, frame.bottom - h - GAP)),
];
