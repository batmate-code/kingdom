import { PRESTIGE_BOX } from './geometry';
import { box, dash, INK, p, seeded, wobble } from './ink';

/** Трек престижа — развёрнутый свиток (автор 31.12): пергамент, валики по краям, вымпелы на отметках ПО. */
export const PAPER = { fill: '#cdb185', light: '#ead6ac', dark: '#94744c' };
const RIBBON = { fill: '#2f4b86', light: '#5c82c9' };

const { x: X, y: Y, w: W, h: H } = PRESTIGE_BOX;
const LEFT = X - 62;
const RIGHT = X + W;
const ROLL = 28;

const rnd = seeded('prestige');
const SHEET = wobble(box(LEFT, Y + 6, RIGHT + 6, Y + H - 6), rnd, 1.6, 34);
const ROLLS = [LEFT - ROLL / 2, RIGHT + ROLL / 2].map((cx) => ({
  cx,
  d: wobble(box(cx - ROLL / 2, Y - 5, cx + ROLL / 2, Y + H + 5), rnd, 1.2, 28),
}));
/** Потёртости и надрывы по кромкам листа. */
const WEAR = Array.from({ length: 46 }, (_, i) => {
  const x = LEFT + 30 + (i + rnd() * 0.8) * ((RIGHT - LEFT - 60) / 46);
  return i % 2
    ? dash(x, Y + 8, rnd() * 4 - 2, 5 + rnd() * 5)
    : dash(x, Y + H - 8, 3, -4 - rnd() * 6);
}).join('');

/** Лист с валиками; деления и метки рисуются поверх. */
export function PrestigeScroll() {
  return (
    <g stroke={INK} strokeLinejoin="round" strokeLinecap="round">
      <path d={SHEET} fill={PAPER.fill} strokeWidth={5} filter="url(#cardShadow)" />
      <path
        d={`M${p(LEFT + 20, Y + 12)}L${p(RIGHT - 10, Y + 12)}`}
        stroke={PAPER.light}
        strokeWidth={4}
      />
      <path
        d={`M${p(LEFT + 20, Y + H - 12)}L${p(RIGHT - 10, Y + H - 12)}`}
        stroke={PAPER.dark}
        strokeWidth={5}
      />
      <path d={WEAR} fill="none" strokeWidth={2} />
      {/* Тёмный кружок под медалью: на пергаменте она теряется. */}
      <circle cx={X - 34} cy={Y + H / 2} r={24} fill={INK} stroke={PAPER.dark} strokeWidth={3} />
      {ROLLS.map(({ cx, d }) => (
        <g key={cx}>
          <path d={d} fill={PAPER.dark} strokeWidth={5} />
          <path d={dash(cx - 5, Y + 6, 0, H - 12)} stroke={PAPER.light} strokeWidth={5} />
          <path
            d={dash(cx + 6, Y + 2, 0, H - 24) + dash(cx + 1, Y + 30, 0, H - 44)}
            strokeWidth={2}
          />
        </g>
      ))}
    </g>
  );
}

/** Вымпел отметки ПО: лента с раздвоенным концом; (x, Y) — левый верхний угол деления шириной w. */
export function PrestigePennant({ x, w }: { x: number; w: number }) {
  const [a, b, top, end] = [x + 3, x + w - 3, Y + 3, Y + H - 4];
  return (
    <g stroke={INK} strokeLinejoin="round" pointerEvents="none">
      <path
        d={`M${p(a, top)}L${p(b, top)}L${p(b, end)}L${p((a + b) / 2, end - 9)}L${p(a, end)}Z`}
        fill={RIBBON.fill}
        strokeWidth={3.5}
      />
      <path d={dash(a + 5, top + 5, 0, end - top - 14)} stroke={RIBBON.light} strokeWidth={2.5} />
    </g>
  );
}
