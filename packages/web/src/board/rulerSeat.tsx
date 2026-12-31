import { STAR_R, type Pt } from './geometry';
import { INK, p, seeded, wobble } from './ink';

/** Место Правителя (автор 31.12): одно на все регионы — золотая оправа, рубины и алый бархат. */
const GOLD = { shine: '#fff0b8', light: '#f3cd68', mid: '#d99f3a', dark: '#a86c22' };
const RUBY = '#c4213c';

const rnd = seeded('ruler');
const corner = (r: number, i: number): Pt => {
  const a = (Math.PI / 3) * i;
  return [r * Math.cos(a), r * Math.sin(a)];
};
const hex = (r: number) => Array.from({ length: 6 }, (_, i) => corner(r, i));

const OUTER = STAR_R + 3;
const INNER = STAR_R - 15;
const FIELD = STAR_R - 20;

/** Грани оправы по часовой стрелке от правой нижней: свет падает сверху слева. */
const FACETS = [GOLD.dark, GOLD.dark, GOLD.mid, GOLD.light, GOLD.shine, GOLD.mid].map(
  (fill, i) => ({
    fill,
    d: wobble(
      [corner(OUTER, i), corner(OUTER, i + 1), corner(INNER, i + 1), corner(INNER, i)],
      rnd,
      0.5,
      40,
    ),
  }),
);
/** Зернь: бусины вдоль середины каждой грани. */
const BEADS = Array.from({ length: 6 }, (_, i) => {
  const [a, b] = [corner((OUTER + INNER) / 2, i), corner((OUTER + INNER) / 2, i + 1)];
  return [0.22, 0.36, 0.5, 0.64, 0.78].map((t): Pt => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ]);
}).flat();
const RIM = wobble(hex(OUTER), rnd, 0.5, 40);
const VELVET = wobble(hex(FIELD), rnd, 0.5, 40);
const CROWN = 'M-24 0L-29 -22L-15 -11L-9 -27L0 -13L9 -27L15 -11L29 -22L24 0Z';
/** Корона; (0, 0) — середина нижнего края. */
function Crown({ y, k = 1 }: { y: number; k?: number }) {
  return (
    <g transform={`translate(0 ${y}) scale(${k})`} strokeWidth={3}>
      <path d={CROWN} fill={GOLD.light} />
      <path d="M2 -1L2 -12L9 -25L15 -10L28 -20L23 -1Z" fill={GOLD.mid} stroke="none" />
      <path d={CROWN} fill="none" />
      <path d="M-26 -1H26V7H-26Z" fill={GOLD.mid} />
      {[-29, -9, 9, 29].map((x) => (
        <circle
          key={x}
          cx={x}
          cy={Math.abs(x) > 20 ? -23 : -28}
          r={3.6}
          fill={GOLD.shine}
          strokeWidth={2}
        />
      ))}
      <path d="M0 -10L5 -4L0 2L-5 -4Z" fill={RUBY} strokeWidth={2} />
    </g>
  );
}

/** Оправа с бордовым полем; `crowned` — Правитель дерётся в этом регионе: сверху корона. */
export function RulerSeat({ x, y, crowned }: { x: number; y: number; crowned: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={INK} strokeLinejoin="round" strokeLinecap="round">
      <path d={RIM} fill={GOLD.mid} strokeWidth={8} filter="url(#cardShadow)" />
      {FACETS.map((f, i) => (
        <path key={i} d={f.d} fill={f.fill} strokeWidth={2} />
      ))}
      {BEADS.map(([bx, by], i) => (
        <circle key={i} cx={bx} cy={by} r={3.7} fill={GOLD.shine} strokeWidth={1.8} />
      ))}
      <path d={VELVET} fill="url(#velvet)" strokeWidth={5} />
      <path d={VELVET} fill="none" stroke={GOLD.light} strokeWidth={1.8} />
      {hex(STAR_R - 5).map(([gx, gy], i) => (
        <g key={i} transform={`translate(${p(gx, gy)})`}>
          <circle r={10} fill={GOLD.light} strokeWidth={3} />
          <circle r={6} fill={RUBY} strokeWidth={2} />
          <circle cx={-2} cy={-2.2} r={1.7} fill="#ffc9cf" stroke="none" />
        </g>
      ))}
      {crowned && <Crown y={-OUTER * 0.866 + 6} />}
    </g>
  );
}

/** Табличка «Правитель» у трека региона, где он стоит: та же оправа, вытянутая. */
export function RulerPlate({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const poly = (d: number) => {
    const pts: Pt[] = [
      [d * 1.4, h / 2],
      [22 + d * 0.5, d],
      [w - 22 - d * 0.5, d],
      [w - d * 1.4, h / 2],
      [w - 22 - d * 0.5, h - d],
      [22 + d * 0.5, h - d],
    ];
    return `M${pts.map(([a, b]) => p(a, b)).join('L')}Z`;
  };
  const [outer, inner] = [poly(0), poly(9)];
  return (
    <g transform={`translate(${x} ${y})`} stroke={INK} strokeLinejoin="round">
      <path d={outer} fill={GOLD.mid} strokeWidth={7} filter="url(#cardShadow)" />
      <path d={outer} fill="url(#rulerGold)" stroke="none" />
      <path d={inner} fill="url(#velvet)" strokeWidth={3.5} />
      <path d={inner} fill="none" stroke={GOLD.light} strokeWidth={1.4} />
      {Array.from({ length: 11 }, (_, i) => 34 + ((w - 68) * i) / 10).flatMap((bx) =>
        [4.6, h - 4.6].map((by) => (
          <circle key={`${bx} ${by}`} cx={bx} cy={by} r={2.6} fill={GOLD.shine} strokeWidth={1.3} />
        )),
      )}
      {[6, w - 6].map((gx) => (
        <g key={gx} transform={`translate(${p(gx, h / 2)})`}>
          <circle r={9} fill={GOLD.light} strokeWidth={3} />
          <circle r={5.4} fill={RUBY} strokeWidth={2} />
          <circle cx={-1.8} cy={-2} r={1.5} fill="#ffc9cf" stroke="none" />
        </g>
      ))}
    </g>
  );
}

/** Метка Процветания: золотая монета. */
export function TrackCoin({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={INK}>
      <circle r={14} fill={GOLD.light} strokeWidth={3.5} />
      <path d="M-14 0A14 14 0 0 0 14 0A15 11 0 0 1 -14 0Z" fill={GOLD.dark} stroke="none" />
      <circle r={8.5} fill={GOLD.mid} strokeWidth={1.8} />
      <path d="M-5 -4A6.5 6.5 0 0 1 2 -6" fill="none" stroke={GOLD.shine} strokeWidth={2.4} />
    </g>
  );
}

/** Заливки бархата и золота; один раз в defs поля. */
export function RulerFills() {
  return (
    <>
      <linearGradient id="rulerGold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={GOLD.shine} />
        <stop offset=".3" stopColor={GOLD.light} />
        <stop offset="1" stopColor={GOLD.dark} />
      </linearGradient>
      <radialGradient id="velvet" cx=".42" cy=".3" r=".8">
        <stop offset="0" stopColor="#a8243c" />
        <stop offset=".5" stopColor="#74162a" />
        <stop offset="1" stopColor="#340912" />
      </radialGradient>
    </>
  );
}
