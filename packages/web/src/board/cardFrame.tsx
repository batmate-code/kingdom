import { LOCATIONS, type LocationId, type RegionId } from '@vampire/data';
import { useMemo } from 'react';
import styles from './BoardSvg.module.css';
import { CARD, type Pt } from './geometry';
import { box, dash, INK, p, PALETTE, seeded, wobble, type Rnd } from './ink';

/**
 * Рамки карточек локаций и гнёзда слотов в манере арта поля (автор 31.12): неровная тушь и плоская
 * заливка. Город — каменная кладка с зубцами, Лес — брёвна, Долина — рваная скала.
 * Контуры считаются один раз при загрузке; «дрожание руки» зависит только от id, без Math.random.
 */
/** Насколько рамка выступает за карточку сверху (зубцы, пики). */
const FRAME_TOP = 22;
/**
 * Вывеска с названием — часть рамки: верхняя балка посередине поднимается на TITLE_RISE, под ней
 * окошко с названием до нижнего края балки (наброски автора 01.01).
 */
const TITLE_RISE = 36;
export const TITLE_TOP = TITLE_RISE + FRAME_TOP;
const TITLE_SIZE = 30;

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
  /** Поверх штрихов и бликов: ёлки у нижнего угла. */
  front?: Shape[];
}

/** Края вывески шириной `sign` посередине таблички шириной W. */
const signSides = (W: number, sign: number) => [(W - sign) / 2, (W + sign) / 2] as const;

/** Проём рамки; с вывеской — вместе с окошком названия над ним. */
function opening(W: number, H: number, sign: number): Pt[] {
  if (!sign) return box(8, 8, W - 8, H - 8);
  const [l, r] = signSides(W, sign);
  const top = 8 - TITLE_RISE;
  return [
    [8, 8],
    [l + 8, 8],
    [l + 8, top],
    [r - 8, top],
    [r - 8, 8],
    [W - 8, 8],
    [W - 8, H - 8],
    [8, H - 8],
  ];
}

/** Черта под названием — отделяет окошко вывески от самой таблички. */
const sill = (l: number, r: number, y: number): Shape => ({
  d: dash(l, y, r - l, 0),
  fill: 'none',
  ink: 4,
});

function cityFrame(rnd: Rnd, W: number, H: number, sign: number): FrameArt {
  const [l, r] = signSides(W, sign);
  const top: Pt[] = [];
  let shine = '';
  // Верх — зубцы стены; у вывески свой ряд, выше. Рядом с ней — просвет, а не зубец.
  const merlons = (x0: number, x1: number, y: number, gap: 'none' | 'left' | 'right') => {
    const n = Math.max(1, Math.round((x1 - x0) / 42));
    const w = (x1 - x0) / (gap === 'none' ? n * 1.7 - 0.7 : n * 1.7);
    if (gap === 'left') top.push([x0, y - 7]);
    for (let i = 0; i < n; i++) {
      const x = x0 + (i * 1.7 + (gap === 'left' ? 0.7 : 0)) * w;
      top.push([x, y - 7], [x, y - 20], [x + w, y - 20], [x + w, y - 7]);
      shine += dash(x + 4, y - 16, w * 0.6, 0);
    }
    if (gap === 'right') top.push([x1, y - 7]);
  };
  if (sign) {
    merlons(-9, l - 9, 0, 'right');
    merlons(l - 9, r + 9, -TITLE_RISE, 'none');
    merlons(r + 9, W + 9, 0, 'left');
  } else merlons(-9, W + 9, 0, 'none');
  let hatch = '';
  // Швы кладки поперёк полосы и редкие выщербины.
  for (let x = 24; x < W - 16; x += 30 + rnd() * 26) {
    const lifted = sign && x > l - 9 && x < r + 9;
    hatch += dash(x, lifted ? -4 - TITLE_RISE : -4, rnd() * 3 - 1.5, 10);
    hatch += dash(x + 12, H - 6, rnd() * 3 - 1.5, 13);
  }
  for (let y = 26; y < H - 16; y += 26 + rnd() * 22) {
    hatch += dash(-7, y, 13, rnd() * 3 - 1.5) + dash(W - 6, y + 9, 13, rnd() * 3 - 1.5);
  }
  if (sign) hatch += dash(l - 7, -12, 13, 1) + dash(r - 6, -16, 13, -1);
  return {
    shapes: [
      {
        d:
          wobble([...top, [W + 9, H + 9], [-9, H + 9]], rnd, 1.2) +
          wobble(opening(W, H, sign), rnd, 1.2),
        fill: PALETTE.city.fill,
        ink: 4,
      },
      ...(sign ? [sill(l + 8, r - 8, 8)] : []),
    ],
    hatch,
    shine: shine + dash(-5, 14, 0, H * 0.55),
  };
}

function forestFrame(rnd: Rnd, W: number, H: number, sign: number): FrameArt {
  const [l, r] = signSides(W, sign);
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
  for (const row of [-3, H + 3])
    for (let x = 6; x < W - 20; x += 20 + rnd() * 24) {
      // Над окошком вывески балка выше; у её ножек коры нет — там торцы.
      const lifted = sign && row < 0 && x > l - 34 && x < r + 14;
      if (lifted && (x < l || x > r - 24)) continue;
      const y = lifted ? row - TITLE_RISE : row;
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
    firs.push({
      d: dash(cx - 2, base - h * 0.5, -2, 5) + dash(cx + 2, base - h * 0.24, 2, 6),
      fill: 'none',
      ink: 2.2,
    });
  }
  // Вывеска: балка таблички упирается в две ножки, сверху на них лежит своё бревно.
  const top = -TITLE_RISE;
  if (sign) hatch += dash(l - 4, top + 14, 1, 11) + dash(r + 2, top + 18, -1, 12);
  const beam = sign
    ? [
        log(-ext, -12, l - 2, 6),
        log(r + 2, -12, W + ext, 6),
        log(l - 12, top, l + 6, 6),
        log(r - 6, top, r + 12, 6),
        sill(l + 6, r - 6, 6),
        log(l - ext, top - 12, r + ext, top + 6),
        cut(l - ext, top - 3),
        cut(r + ext, top - 3),
      ]
    : [log(-ext, -12, W + ext, 6)];
  return {
    shapes: [
      log(-12, 0, 6, H + 4),
      log(W - 6, 0, W + 12, H + 4),
      ...beam,
      log(-ext, H - 6, W + ext, H + 12),
      cut(-ext, -3),
      cut(W + ext, -3),
      cut(-ext, H + 3),
    ],
    hatch,
    shine,
    front: firs,
  };
}

function valleyFrame(rnd: Rnd, W: number, H: number, sign: number): FrameArt {
  const [l, r] = signSides(W, sign);
  const outer: Pt[] = [];
  let hatch = '';
  // Верх — гряда пиков, к краям выше; у вывески своя гряда.
  const ridge = (x0: number, x1: number, y: number) => {
    for (let x = x0; x < x1;) {
      const w = x1 - x < 40 ? x1 - x : 16 + rnd() * 24;
      const edge = Math.abs(x + w / 2 - (x0 + x1) / 2) / ((x1 - x0) / 2);
      const h = Math.min(FRAME_TOP - 6, 3 + rnd() ** 2 * 12 + edge * edge * 9);
      outer.push([x, y - 6], [x + w * (0.35 + rnd() * 0.3), y - 6 - h]);
      hatch += dash(x + w * 0.5, y - h - 1, 2, h * 0.7) + dash(x + w * 0.62, y - h * 0.4, 1.5, 6);
      x += w;
    }
    outer.push([x1, y - 5]);
  };
  if (sign) {
    ridge(-9, l - 9, 0);
    ridge(l - 9, r + 9, -TITLE_RISE);
    ridge(r + 9, W + 8, 0);
    hatch += dash(l - 7, -14, 8, 3) + dash(r + 6, -18, -8, 3);
  } else ridge(-9, W + 8, 0);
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
        d: wobble(outer, rnd, 0.6, 80) + wobble(opening(W, H, sign), rnd, 1.8, 26),
        fill: PALETTE.valley.fill,
        ink: 4,
      },
      ...(sign ? [sill(l + 8, r - 8, 8)] : []),
    ],
    hatch,
    shine:
      (sign
        ? dash(0, 0, Math.min(70, l - 24), 1) + dash(l + 12, -TITLE_RISE, sign * 0.35, 1)
        : dash(12, 0, 70, 1) + dash(W * 0.42, 1, 46, 0)) + dash(1, 30, 0, 60),
  };
}

/** `sign` — ширина вывески с названием; 0 — рамка без неё. */
const DRAW: Record<RegionId, (rnd: Rnd, w: number, h: number, sign: number) => FrameArt> = {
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

const SOCKETS = mapLocations((id, region) =>
  [1, 2].map((slot) => drawSocket(seeded(`${id}${slot}`), region)),
);

function Frame({ art, region, x, y }: { art: FrameArt; region: RegionId; x: number; y: number }) {
  const draw = (s: Shape, i: number) => (
    <path key={i} d={s.d} fill={s.fill} fillRule="evenodd" stroke={INK} strokeWidth={s.ink ?? 0} />
  );
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" strokeLinejoin="round">
      {art.shapes.map(draw)}
      <path
        d={art.shine}
        fill="none"
        stroke={PALETTE[region].light}
        strokeWidth={3}
        strokeLinecap="round"
      />
      <path d={art.hatch} fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
      {art.front?.map(draw)}
    </g>
  );
}

const signWidth = (title: string) => Math.round(title.length * TITLE_SIZE * 0.64 + 50);

/** Окошко вывески до нижнего края балки; (x, y) и w — верхний край и ширина самой таблички. */
export function signBox(title: string, x: number, y: number, w: number) {
  const width = signWidth(title);
  return { x: x + (w - width) / 2, y: y - TITLE_RISE, width, height: TITLE_RISE + 8 };
}

/** Контур таблички вместе с вывеской: фон у них один (автор 01.01). */
export function panelPath(title: string, x: number, y: number, w: number, h: number): string {
  const s = signBox(title, x, y, w);
  return `M${p(x, y)}H${s.x}V${s.y}h${s.width}V${y}H${x + w}v${h}H${x}Z`;
}

/** Рамка карточки; (x, y) — её левый верхний угол. */
export function CardFrame({
  id,
  x,
  y,
  title,
}: {
  id: LocationId;
  x: number;
  y: number;
  title?: string | undefined;
}) {
  return (
    <TrackFrame
      region={LOCATIONS[id].region}
      seed={id}
      x={x}
      y={y}
      w={CARD.width}
      h={CARD.height}
      title={title}
    />
  );
}

/** Рамка таблички из материала региона; с `title` — ещё и вывеска с названием, по ширине слова. */
export function TrackFrame({
  region,
  seed = `track-${region}`,
  x,
  y,
  w,
  h,
  title = '',
}: {
  region: RegionId;
  seed?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string | undefined;
}) {
  const sign = title ? signWidth(title) : 0;
  const art = useMemo(() => DRAW[region](seeded(seed), w, h, sign), [region, seed, w, h, sign]);
  return (
    <g pointerEvents="none">
      <Frame art={art} region={region} x={x} y={y} />
      {title && (
        <text
          x={x + w / 2}
          y={y - 1}
          textAnchor="middle"
          className={styles.signTitle}
          fontSize={TITLE_SIZE}
        >
          {title}
        </text>
      )}
    </g>
  );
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
