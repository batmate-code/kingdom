import { PLOTS, type RegionId } from '@vampire/data';
import { HEX_R, type Pt } from './geometry';
import { dash, INK, p, PALETTE, seeded, wobble, type Rnd } from './ink';

/** Участки под здания в манере арта поля (автор 31.12). */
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
  /** Штрихи на обкладке; дно ямы чистое (автор 01.01). */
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
