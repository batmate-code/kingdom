import { LOCATIONS, type LocationId, type RegionId } from '@vampire/data';
import { useMemo } from 'react';
import { CARD, type Pt } from './geometry';
import { box, dash, INK, p, PALETTE, seeded, wobble, type Rnd } from './ink';

/**
 * Рамки карточек локаций и гнёзда слотов в манере арта поля (автор 31.12): неровная тушь и плоская
 * заливка. Город — каменная кладка с зубцами, Лес — брёвна, Долина — рваная скала.
 * Контуры считаются один раз при загрузке; «дрожание руки» зависит только от id, без Math.random.
 */
/** Насколько рамка выступает за карточку сверху (зубцы, пики). */
export const FRAME_TOP = 22;

interface Shape {
  d: string;
  fill: string;
  /** Толщина контура тушью; без неё — только заливка. */
  ink?: number;
}
interface FrameArt {
  shapes: Shape[];
  /** Тонкие штрихи тушью поверх: швы, кора, трещины. */
  hatch: string;
  /** Светлые блики. */
  shine: string;
}

function cityFrame(rnd: Rnd, W: number, H: number): FrameArt {
  // Верх — зубцы стены.
  const merlons = Math.round(W / 40);
  const w = (W + 18) / (merlons + (merlons - 1) * 0.7);
  const top: Pt[] = [];
  for (let i = 0; i < merlons; i++) {
    const x = -9 + i * w * 1.7;
    top.push([x, i ? -7 : -9], [x, -20], [x + w, -20], [x + w, -7]);
  }
  const outer = wobble([...top, [W + 9, H + 9], [-9, H + 9]], rnd, 1.2);
  const inner = wobble(box(8, 8, W - 8, H - 8), rnd, 1.4);
  let hatch = '';
  // Швы кладки поперёк полосы и редкие выщербины.
  for (let x = 24; x < W - 16; x += 30 + rnd() * 26) {
    hatch += dash(x, -4, rnd() * 3 - 1.5, 10) + dash(x + 12, H - 6, rnd() * 3 - 1.5, 13);
  }
  for (let y = 26; y < H - 16; y += 26 + rnd() * 22) {
    hatch += dash(-7, y, 13, rnd() * 3 - 1.5) + dash(W - 6, y + 9, 13, rnd() * 3 - 1.5);
  }
  let shine = '';
  for (let i = 0; i < merlons; i++) shine += dash(-5 + i * w * 1.7, -16, w * 0.6, 0);
  return {
    shapes: [{ d: outer + inner, fill: PALETTE.city.fill, ink: 4 }],
    hatch,
    shine: shine + dash(-5, 14, 0, H * 0.55),
  };
}

function forestFrame(rnd: Rnd, W: number, H: number): FrameArt {
  const ext = 14;
  const log = (x0: number, y0: number, x1: number, y1: number): Shape => ({
    d: wobble(box(x0, y0, x1, y1), rnd, 1.6, 34),
    fill: PALETTE.forest.fill,
    ink: 4,
  });
  const cut = (cx: number, cy: number): Shape => ({
    d: wobble(
      Array.from({ length: 9 }, (_, i): Pt => {
        const a = (i / 9) * Math.PI * 2;
        return [cx + 5 * Math.cos(a), cy + 9 * Math.sin(a)];
      }),
      rnd,
      0.6,
    ),
    fill: PALETTE.forest.light,
    ink: 3,
  });
  let hatch = '';
  let shine = '';
  // Кора: короткие продольные штрихи.
  for (const y of [-3, H + 3])
    for (let x = 6; x < W - 20; x += 20 + rnd() * 24) {
      hatch += dash(x, y + rnd() * 8 - 4, 9 + rnd() * 14, rnd() * 2 - 1);
      if (rnd() > 0.6) shine += dash(x + 8, y - 6, 12 + rnd() * 10, 0);
    }
  for (const x of [-3, W + 3])
    for (let y = 18; y < H - 28; y += 18 + rnd() * 22)
      hatch += dash(x + rnd() * 8 - 4, y, rnd() * 2 - 1, 9 + rnd() * 12);
  // Ёлки у нижнего угла, как на опушке.
  const firs: Shape[] = [];
  for (const [cx, base, h] of [
    [W - 14, H + 9, 40],
    [W + 6, H + 13, 30],
    [W - 32, H + 12, 26],
  ] as const) {
    const side = (s: number): Pt[] => [
      [cx + s * h * 0.12, base - h * 0.62],
      [cx + s * h * 0.09, base - h * 0.58],
      [cx + s * h * 0.22, base - h * 0.32],
      [cx + s * h * 0.15, base - h * 0.29],
      [cx + s * h * 0.3, base],
    ];
    firs.push({
      d: wobble([[cx, base - h], ...side(1), ...side(-1).reverse()], rnd, 0.5, 60),
      fill: '#5f8d76',
      ink: 3,
    });
    hatch += dash(cx - 2, base - h * 0.5, -2, 5) + dash(cx + 2, base - h * 0.24, 2, 6);
  }
  return {
    shapes: [
      log(-12, -ext, 6, H + ext),
      log(W - 6, -ext, W + 12, H + ext),
      log(-ext, -12, W + ext, 6),
      log(-ext, H - 6, W + ext, H + 12),
      cut(-ext, -3),
      cut(W + ext, -3),
      cut(-ext, H + 3),
      ...firs,
    ],
    hatch,
    shine,
  };
}

function valleyFrame(rnd: Rnd, W: number, H: number): FrameArt {
  const outer: Pt[] = [];
  let hatch = '';
  // Верх — гряда пиков, к углам выше.
  for (let x = -9; x < W - 4;) {
    const w = 16 + rnd() * 34;
    const edge = Math.abs(x + w / 2 - W / 2) / (W / 2);
    const h = Math.min(FRAME_TOP - 6, 3 + rnd() ** 2 * 12 + edge * edge * 9);
    outer.push([x, -6], [x + w * (0.35 + rnd() * 0.3), -6 - h]);
    hatch += dash(x + w * 0.5, -h - 1, 2, h * 0.7) + dash(x + w * 0.62, -h * 0.4, 1.5, 6);
    x += w;
  }
  outer.push([W + 8, -5]);
  for (let y = 24; y < H; y += 24 + rnd() * 20) {
    outer.push([W + 5 + rnd() * 5, y]);
    hatch += dash(W + 5, y - 8, -7, 3 + rnd() * 3);
  }
  outer.push([W + 9, H + 8]);
  for (let x = W - 24; x > 6; x -= 22 + rnd() * 24) {
    outer.push([x, H + 5 + rnd() * 6]);
    hatch += dash(x + 7, H + 5, -2, -9 - rnd() * 3) + dash(x + 1, H + 5, -1, -5);
  }
  outer.push([-9, H + 8]);
  for (let y = H - 24; y > 10; y -= 24 + rnd() * 20) {
    outer.push([-5 - rnd() * 5, y]);
    hatch += dash(-5, y - 8, 7, 3 + rnd() * 3);
  }
  return {
    shapes: [
      {
        d: wobble(outer, rnd, 0.6, 80) + wobble(box(8, 8, W - 8, H - 8), rnd, 2.6, 26),
        fill: PALETTE.valley.fill,
        ink: 4,
      },
    ],
    hatch,
    shine: dash(12, 0, 70, 1) + dash(W * 0.42, 1, 46, 0) + dash(1, 30, 0, 60),
  };
}

const DRAW: Record<RegionId, (rnd: Rnd, w: number, h: number) => FrameArt> = {
  city: cityFrame,
  forest: forestFrame,
  valley: valleyFrame,
};

/** Кольцо гнезда радиусом r от руки. */
function ring(rnd: Rnd, r: number, amp: number, n: number): string {
  return wobble(
    Array.from({ length: n }, (_, i): Pt => {
      const a = (i / n) * Math.PI * 2;
      return [r * Math.cos(a), r * Math.sin(a)];
    }),
    rnd,
    amp,
    60,
  );
}

interface SocketArt {
  outer: string;
  inner: string;
  hatch: string;
}

function drawSocket(rnd: Rnd, region: RegionId): SocketArt {
  const rough = region === 'valley';
  let hatch = '';
  // Швы кольца; в Лесу — годовые кольца спила вместо швов.
  if (region === 'forest') hatch = ring(rnd, 40, 0.8, 20);
  else
    for (let i = 0; i < 9; i++) {
      const a = ((i + rnd() * 0.5) / 9) * Math.PI * 2;
      hatch += `M${p(36 * Math.cos(a), 36 * Math.sin(a))}L${p(43 * Math.cos(a + 0.05), 43 * Math.sin(a + 0.05))}`;
    }
  return {
    outer: ring(rnd, rough ? 45 : 44.5, rough ? 1.8 : 0.9, rough ? 15 : 26),
    inner: ring(rnd, 34.5, 0.8, 22),
    hatch,
  };
}

const mapLocations = <T,>(f: (id: LocationId, region: RegionId) => T): Record<LocationId, T> =>
  Object.fromEntries(
    (Object.keys(LOCATIONS) as LocationId[]).map((id) => [id, f(id, LOCATIONS[id].region)]),
  ) as Record<LocationId, T>;

const FRAMES = mapLocations((id, region) => DRAW[region](seeded(id), CARD.width, CARD.height));
const SOCKETS = mapLocations((id, region) =>
  [1, 2].map((slot) => drawSocket(seeded(`${id}${slot}`), region)),
);

function Frame({ art, region, x, y }: { art: FrameArt; region: RegionId; x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" strokeLinejoin="round">
      {art.shapes.map((s, i) => (
        <path
          key={i}
          d={s.d}
          fill={s.fill}
          fillRule="evenodd"
          stroke={INK}
          strokeWidth={s.ink ?? 0}
        />
      ))}
      <path
        d={art.shine}
        fill="none"
        stroke={PALETTE[region].light}
        strokeWidth={3}
        strokeLinecap="round"
      />
      <path d={art.hatch} fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
    </g>
  );
}

/** Рамка карточки; (x, y) — её левый верхний угол. */
export function CardFrame({ id, x, y }: { id: LocationId; x: number; y: number }) {
  return <Frame art={FRAMES[id]} region={LOCATIONS[id].region} x={x} y={y} />;
}

/** Рамка трека Процветания из материала своего региона. */
export function TrackFrame({
  region,
  x,
  y,
  w,
  h,
}: {
  region: RegionId;
  x: number;
  y: number;
  w: number;
  h: number;
}) {
  const art = useMemo(() => DRAW[region](seeded(`track-${region}`), w, h), [region, w, h]);
  return <Frame art={art} region={region} x={x} y={y} />;
}

/** Гнездо слота; у второго — кольцо цветов профессий (одна или две половины). */
export function Socket({
  id,
  slot,
  cx,
  cy,
  colors,
}: {
  id: LocationId;
  slot: 0 | 1;
  cx: number;
  cy: number;
  colors: readonly string[];
}) {
  const art = SOCKETS[id][slot]!;
  const color = PALETTE[LOCATIONS[id].region];
  return (
    <g transform={`translate(${cx} ${cy})`} strokeLinejoin="round">
      <path d={art.outer} fill={color.fill} stroke={INK} strokeWidth={4} />
      {colors.map((c, k) => (
        <path
          key={k}
          d={
            colors.length === 1
              ? 'M -39.5 0 a 39.5 39.5 0 1 0 79 0 a 39.5 39.5 0 1 0 -79 0'
              : `M 0 -39.5 a 39.5 39.5 0 0 ${k} 0 79`
          }
          fill="none"
          stroke={c}
          strokeWidth={9}
        />
      ))}
      {colors.length > 1 && (
        <path d="M 0 -45 L 1 -34 M 0 45 L -1 34" stroke={INK} strokeWidth={3.5} />
      )}
      <path d={art.inner} fill="url(#socket)" stroke={INK} strokeWidth={3.5} />
      <path d={art.hatch} fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
    </g>
  );
}

/** Стрелка вытеснения от второго гнезда к первому: тушь и цвет камня региона. */
export function PushArrow({ id, from, to }: { id: LocationId; from: Pt; to: Pt }) {
  const [x0, y0] = [from[0] - 41, from[1] - 14];
  const [x1, y1] = [to[0] - 40, to[1] + 24];
  const d = `M${p(x0, y0)}Q${p(to[0] - 56, (y0 + y1) / 2)} ${p(x1, y1)}`;
  const head = `M${p(x1 + 7, y1 - 12)}L${p(x1 + 7, y1 + 7)}L${p(x1 - 11, y1 - 1)}Z`;
  const { light } = PALETTE[LOCATIONS[id].region];
  return (
    <g pointerEvents="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} fill="none" stroke={INK} strokeWidth={11} />
      <path d={head} fill={light} stroke={INK} strokeWidth={6} />
      <path d={d} fill="none" stroke={light} strokeWidth={5} />
      <path d={head} fill={light} />
    </g>
  );
}
