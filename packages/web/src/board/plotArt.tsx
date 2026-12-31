import { PLOTS, type BuildingId, type RegionId } from '@vampire/data';
import { HEX_R, type Pt } from './geometry';
import { dash, INK, p, PALETTE, seeded, wobble, type Rnd } from './ink';

/** Участки под здания и сами здания в манере арта поля (автор 31.12). */
const OUTER = HEX_R + 2;
const INNER = HEX_R - 8;

const hex = (r: number): Pt[] =>
  Array.from({ length: 6 }, (_, i): Pt => {
    const a = (Math.PI / 3) * i;
    return [r * Math.cos(a), r * Math.sin(a)];
  });

interface PlotArt {
  /** Обкладка участка: куски рисуются по порядку. */
  rim: string[];
  /** Внутренний край ямы. */
  pit: string;
  hatch: string;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function drawPlot(rnd: Rnd, region: RegionId): PlotArt {
  const out = hex(OUTER);
  const mid = hex((OUTER + INNER) / 2);
  const inn = hex(INNER);
  let hatch = '';
  let rim: string[];
  if (region === 'forest') {
    // Шесть брёвен внахлёст.
    rim = mid.map((a, i) => {
      const b = mid[(i + 1) % 6]!;
      const [dx, dy] = [(b[0] - a[0]) / 55, (b[1] - a[1]) / 55];
      const [nx, ny] = [-dy * 5.5, dx * 5.5];
      const [x0, y0, x1, y1] = [a[0] - dx * 6, a[1] - dy * 6, b[0] + dx * 6, b[1] + dy * 6];
      for (const t of [0.2, 0.55]) {
        const [x, y] = lerp(a, b, t + rnd() * 0.12);
        hatch += dash(x + nx * (rnd() - 0.5), y + ny * (rnd() - 0.5), dx * 9, dy * 9);
      }
      return wobble(
        [
          [x0 + nx, y0 + ny],
          [x1 + nx, y1 + ny],
          [x1 - nx, y1 - ny],
          [x0 - nx, y0 - ny],
        ],
        rnd,
        0.8,
        30,
      );
    });
  } else if (region === 'valley') {
    // Рваный край скалы.
    const pts = out.flatMap((a, i): Pt[] => {
      const b = out[(i + 1) % 6]!;
      return [0, 0.3 + rnd() * 0.1, 0.62 + rnd() * 0.12].map((t): Pt => {
        const [x, y] = lerp(a, b, t);
        const k = 0.97 + rnd() * 0.11;
        hatch += dash(x * 0.95, y * 0.95, -x * 0.06, -y * 0.06 + 2);
        return [x * k, y * k];
      });
    });
    rim = [wobble(pts, rnd, 0.6, 40)];
  } else {
    // Каменная кладка: швы поперёк обкладки.
    rim = [wobble(out, rnd, 0.9, 18)];
    out.forEach((a, i) => {
      for (const t of [0.02, 0.36, 0.68]) {
        const k = t + rnd() * 0.08;
        const from = lerp(inn[i]!, inn[(i + 1) % 6]!, k);
        const to = lerp(a, out[(i + 1) % 6]!, k);
        hatch += `M${p(...from)}L${p(...to)}`;
      }
    });
  }
  // Пара камешков на дне.
  for (let i = 0; i < 3; i++) hatch += dash(-26 + rnd() * 52, 22 + rnd() * 12, 4 + rnd() * 3, 1);
  return { rim, pit: wobble(inn, rnd, 0.9, 20), hatch };
}

const ART = new Map(PLOTS.map((plot) => [plot.id, drawPlot(seeded(plot.id), plot.region)]));

/** Участок: обкладка материалом региона и дно — яма или, под зданием, цвет хозяина. */
export function PlotGround({
  id,
  region,
  cx,
  cy,
  owner,
}: {
  id: string;
  region: RegionId;
  cx: number;
  cy: number;
  owner?: string | undefined;
}) {
  const art = ART.get(id);
  if (!art) return null;
  return (
    <g transform={`translate(${cx} ${cy})`} strokeLinejoin="round" stroke={INK}>
      <g filter="url(#cardShadow)">
        {art.rim.map((d, i) => (
          <path key={i} d={d} fill={PALETTE[region].fill} strokeWidth={4} />
        ))}
      </g>
      <path d={art.pit} fill={owner ?? 'url(#socket)'} strokeWidth={3.5} />
      <path d={art.hatch} fill="none" strokeWidth={2} strokeLinecap="round" />
    </g>
  );
}

const STONE = '#efe3cd';

/** Готовое здание тушью; (cx, cy) — центр участка. */
export function BuildingArt({ type, cx, cy }: { type: BuildingId; cx: number; cy: number }) {
  return (
    <g
      transform={`translate(${cx} ${cy})`}
      stroke={INK}
      strokeWidth={3}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {DRAWINGS[type]}
    </g>
  );
}

const DRAWINGS: Record<BuildingId, React.ReactNode> = {
  // Склеп: каменная усыпальница с крестом.
  crypt: (
    <>
      <path d="M-2 -38h4v5h5v4h-5v8h-4v-8h-5v-4h5z" fill={STONE} strokeWidth={2.5} />
      <path d="M-22 -5L-21 25L22 26L21 -5Z" fill="#a79bb0" />
      <path d="M-28 -4L-1 -23L28 -5Z" fill="#71657f" />
      <path d="M-29 25L29 24L31 33L-31 33Z" fill="#c9bccb" />
      <path d="M-8 25V8A8 9 0 0 1 8 8V25Z" fill="#2a2029" />
      <path
        d="M-16 0V20M-13 1V14M15 0V21M12 5V14M-8 -9L-1 -14M4 -13L9 -9M0 6V20"
        fill="none"
        strokeWidth={1.8}
      />
    </>
  ),
  // Аббатство: белёная церковь с бирюзовой крышей, как часовня на арте.
  abbey: (
    <>
      <path d="M-4 3L33 4L33 30L-4 30Z" fill={STONE} />
      <path d="M-7 5L1 -12L29 -11L37 6Z" fill="#5d9c8d" />
      <path d="M-26 -9L-5 -9L-4 31L-26 31Z" fill={STONE} />
      <path d="M-30 -8L-16 -36L-2 -8Z" fill="#5d9c8d" />
      <path d="M-16 -36V-42M-19 -40H-13" fill="none" strokeWidth={2.5} />
      <path d="M-21 31V20A5 6 0 0 1 -11 20V31Z" fill="#7c4a3c" />
      <circle cx={-16} cy={2} r={4} fill="#2a2029" strokeWidth={2} />
      <path
        d="M5 24V16A3 4 0 0 1 11 16V24ZM19 24V16A3 4 0 0 1 25 16V24Z"
        fill="#2a2029"
        strokeWidth={2}
      />
      <path
        d="M7 -6L4 2M15 -6L14 2M23 -6L25 2M-18 -22L-21 -13M-13 -22L-11 -13"
        fill="none"
        strokeWidth={1.8}
      />
    </>
  ),
  // Торговая лавка: дом под красной крышей с полосатым навесом.
  shop: (
    <>
      <path d="M13 -33L21 -33L21 -18L13 -20Z" fill="#8f83a3" />
      <path d="M-27 -6L27 -6L26 31L-26 31Z" fill="#a195b5" />
      <path d="M-34 -4L-22 -28L23 -27L34 -5Z" fill="#d2573f" />
      <path d="M-30 4L30 4L34 14L-34 14Z" fill={STONE} />
      <path
        d="M-20 4H-10L-11 14H-23ZM0 4H10L12 14H0ZM20 4H30L34 14H23Z"
        fill="#e0a13c"
        strokeWidth={2}
      />
      <path d="M-20 18H4V26H-20Z" fill="#f0c45c" strokeWidth={2.5} />
      <path d="M10 31V18H20V31Z" fill="#6b4334" strokeWidth={2.5} />
      <path
        d="M-18 -21L-22 -11M-9 -22L-11 -10M1 -22V-10M11 -22L13 -10M-12 18V26M-4 18V26"
        fill="none"
        strokeWidth={1.8}
      />
    </>
  ),
};
