import type { CSSProperties } from 'react';
import { INK, PALETTE, seeded, type Rnd } from './board/ink';
import { PLAYER_COLORS } from './players';

/**
 * Рамки панели игроков и окон в манере поля (автор 31.12, 01.01) для CSS `border-image`: картинка
 * 96×96, углы по 24, стороны между ними повторяются — поэтому линии сходятся на 24 и 72.
 */
const SIZE = 96;
const CORNER = 24;

/** Контур рамки на расстоянии d от края: дрожит только между точками стыка. */
function outline(d: number, rnd: Rnd, amp: number): string {
  const e = SIZE - d;
  const j = () => (rnd() - 0.5) * 2 * amp;
  return `M${[
    [d, d],
    [CORNER, d],
    [40, d + j()],
    [56, d + j()],
    [72, d],
    [e, d],
    [e, CORNER],
    [e + j(), 40],
    [e + j(), 56],
    [e, 72],
    [e, e],
    [72, e],
    [56, e + j()],
    [40, e + j()],
    [CORNER, e],
    [d, e],
    [d, 72],
    [d + j(), 56],
    [d + j(), 40],
    [d, CORNER],
  ]
    .map((pt) => pt.map((v) => v.toFixed(1)).join(' '))
    .join('L')}Z`;
}

const toUrl = (body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`,
  )}")`;

/** Полоса материала с бликом сверху-слева; marks — швы или трещины тушью. */
function bandFrame(color: string, key: string, amp: number, marks: string, extra = ''): string {
  const rnd = seeded(key);
  const band = outline(2.5, rnd, amp) + outline(15, rnd, amp);
  return toUrl(
    `<path d="${band}" fill="${color}" fill-rule="evenodd" stroke="${INK}" stroke-width="4"/>` +
      `<path d="M7 7H28M40 7H54M66 7H88M7 12V30M7 44V56" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2.5"/>` +
      `<path d="${marks}" fill="none" stroke="${INK}" stroke-width="2.4"/>` +
      extra,
  );
}

/** Каменная кладка: цвета игрока или Города. */
const stoneFrame = (color: string, key: string) =>
  bandFrame(
    color,
    key,
    1.2,
    [34, 60].map((v) => `M${v} 4l1 10M${v + 6} 82l-1 10M4 ${v + 4}l10 -1M82 ${v}l10 1`).join(''),
  );

/** Угловая накладка: круг материала с сердцевиной. */
const corners = (fill: string, core: string, ring: string) =>
  [11, 85]
    .flatMap((x) =>
      [11, 85].map(
        (y) =>
          `<circle cx="${x}" cy="${y}" r="9" fill="${fill}" stroke="${INK}" stroke-width="3"/>` +
          `<circle cx="${x}" cy="${y}" r="4" fill="${core}" stroke="${ring}" stroke-width="1.8"/>`,
      ),
    )
    .join('');

/** Брёвна Леса: волокна вдоль сторон, спилы по углам. */
const woodFrame = () =>
  bandFrame(
    '#a37f58',
    'window-forest',
    0.8,
    'M30 11H46M54 10H66M32 87H42M50 88H66M10 32V46M11 54V64M87 30V40M86 50V66',
    corners(PALETTE.forest.light, '#e0c08f', PALETTE.forest.dark),
  );

/** Скала Долины: рваный край и трещины. */
const rockFrame = () =>
  bandFrame(
    PALETTE.valley.fill,
    'window-valley',
    2.4,
    'M32 4l4 5-3 5M58 4l-3 6 4 4M40 92l3-5-2-5M64 92l-4-6M4 36l6 3 4-2M4 60l5-3 5 3M92 34l-6 4M92 58l-5-2-5 3',
  );

/** Рамка остальных окон: старая бронза с насечкой и заклёпками. */
const bronzeFrame = () =>
  bandFrame(
    '#b58a48',
    'window',
    0.6,
    [30, 42, 54].map((v) => `M${v} 5l7 8M${v} 83l7 8M5 ${v}l8 7M83 ${v}l8 7`).join(''),
    corners('#d9ab5c', '#6b4a22', INK),
  );

/** Золотая оправа Правителя: зернь по сторонам, рубины в углах — как у его места на поле. */
function goldFrame(): string {
  const rnd = seeded('ruler-panel');
  const side = (points: string, fill: string) => `<path d="M${points}Z" fill="${fill}"/>`;
  const dot = (x: number, y: number, r: number, fill: string, ink: number) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="${ink}"/>`;
  const beads = [32, 48, 64].flatMap((v) => [
    dot(v, 9, 3, '#fff0b8', 1.6),
    dot(v, 87, 3, '#fff0b8', 1.6),
    dot(9, v, 3, '#fff0b8', 1.6),
    dot(87, v, 3, '#fff0b8', 1.6),
  ]);
  const gems = [10, 86].flatMap((x) =>
    [10, 86].map(
      (y) =>
        dot(x, y, 8, '#f3cd68', 2.6) +
        dot(x, y, 4.8, '#c4213c', 1.8) +
        `<circle cx="${x - 1.6}" cy="${y - 1.8}" r="1.4" fill="#ffc9cf"/>`,
    ),
  );
  return toUrl(
    side('3 3L93 3L81 15L15 15', '#f3cd68') +
      side('3 3L15 15L15 81L3 93', '#e8bb52') +
      side('93 3L93 93L81 81L81 15', '#b97a2a') +
      side('3 93L15 81L81 81L93 93', '#a86c22') +
      `<path d="${outline(3, rnd, 0)}${outline(15, rnd, 0)}" fill="none" stroke="${INK}" stroke-width="3.6"/>` +
      beads.join('') +
      gems.join(''),
  );
}

export const PLAYER_FRAMES = PLAYER_COLORS.map((c, i) => stoneFrame(c, `player-${i}`));
export const RULER_FRAME = goldFrame();

/** Рамки окон — CSS-переменными на корне интерфейса, стили окон берут их через var(). */
export const FRAME_VARS = {
  '--frame-window': bronzeFrame(),
  '--frame-ruler': RULER_FRAME,
  '--frame-city': stoneFrame(PALETTE.city.fill, 'window-city'),
  '--frame-forest': woodFrame(),
  '--frame-valley': rockFrame(),
} as CSSProperties;
