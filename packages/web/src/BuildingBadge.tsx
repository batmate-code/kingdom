import type { BuildingId } from '@vampire/data';
import { BuildingGlyph } from './board/BoardSvg';

/** Светлый цвет силуэтов на тёмном планшете. */
const LIGHT = '#eadcc0';
/** Детали силуэта (окна, двери) — цветом фона планшета. */
const HOLE = '#1a1520';

/**
 * Здание на планшете (решение автора 24.11): светлый силуэт без фона и рамки — те же силуэты,
 * что на поле.
 */
export function BuildingBadge({ type, size = 40 }: { type: BuildingId; size?: number }) {
  return (
    <svg viewBox="-24 -32 48 50" width={size} height={size} aria-hidden>
      <BuildingGlyph type={type} cx={0} cy={0} ink={LIGHT} detail={HOLE} />
    </svg>
  );
}
