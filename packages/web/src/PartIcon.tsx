import type { PartId } from '@vampire/data';
import type { SVGProps } from 'react';

/** Иконки деталей с макета автора (31.12): крыша, корпус, фундамент; цвет — от текста. */
const SHAPES: Record<PartId, string> = {
  roof: 'M24 23H76L100 77H92L72 31L51 77H0Z',
  body: 'M14 16A36 14 0 0 1 86 16A36 14 0 0 1 14 16ZM14 26A36 14 0 0 0 86 26V85A36 14 0 0 1 14 85Z',
  base: 'M49 7L96 34L49 60L2 34ZM0 38L47 65V76L0 50ZM0 54L17 64V75L0 66ZM26 69L47 81V92L26 80ZM53 65L73 53V64L53 75ZM82 48L100 38V50L82 59ZM53 80L100 54V65L53 91Z',
};

export function PartIcon({
  part,
  size = 18,
  ...svg
}: { part: PartId; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} fill="currentColor" aria-hidden {...svg}>
      <path d={SHAPES[part]} />
    </svg>
  );
}
