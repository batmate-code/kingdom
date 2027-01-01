import { priceText, type FactionState } from '@vampire/core';
import {
  BUILDINGS,
  FACTIONS,
  GRID_SIZE,
  PARTS,
  type BuildingId,
  type PartId,
  type Resources,
} from '@vampire/data';
import { BuildingBadge } from './BuildingBadge';
import styles from './FactionPanel.module.css';
import { RichText } from './Icon';
import { PartIcon } from './PartIcon';

/** Вариант `factions` (п. 137): сетка деталей, созвездия и апгрейды фракции. */

const PART_ORDER: readonly PartId[] = ['roof', 'body', 'base'];

const PART_CLASS: Record<PartId, string | undefined> = {
  roof: styles.partRoof,
  body: styles.partBody,
  base: styles.partBase,
};

/** Деталь цветной плиткой, как в сетке. */
export function PartTile({ part }: { part: PartId }) {
  return (
    <span className={`${styles.cell} ${styles.small} ${PART_CLASS[part]}`} title={PARTS[part].name}>
      <PartIcon part={part} size={16} />
    </span>
  );
}

/** Деталь на выбранном участке: цена, что из неё достроится и можно ли её положить. */
export interface PartOffer {
  cost: Partial<Resources>;
  building: BuildingId | null;
  open: boolean;
}

/** Цены деталей в рамке под сеткой: ячейка на деталь, плитка и под ней цена. */
function PartPrices({ offers }: { offers?: Record<PartId, PartOffer> | undefined }) {
  return (
    <div className={styles.prices}>
      {PART_ORDER.map((part) => (
        <div key={part} className={offers && !offers[part].open ? styles.shut : ''}>
          <PartTile part={part} />
          <span>
            {priceText(offers ? offers[part].cost : PARTS[part].cost)
              .split(' + ')
              .map((r) => (
                <RichText key={r} text={r} />
              ))}
          </span>
          {offers?.[part].building && (
            <span title={`Достроится: ${BUILDINGS[offers[part].building].name}`}>
              → <BuildingBadge type={offers[part].building} size={30} />
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

type Star = readonly [x: number, y: number];

/** Линии созвездия: каждая следующая звезда — ближайшая к уже соединённым, без лишних линий. */
export function starLines(stars: readonly Star[]): (readonly [Star, Star])[] {
  const [first, ...rest] = stars;
  if (!first) return [];
  const joined = [first];
  const lines: (readonly [Star, Star])[] = [];
  while (rest.length > 0) {
    const [from, to] = joined
      .flatMap((a) => rest.map((b) => [a, b] as const))
      .reduce((best, line) => (length(line) < length(best) ? line : best));
    lines.push([from, to]);
    joined.push(to);
    rest.splice(rest.indexOf(to), 1);
  }
  return lines;
}
const length = ([a, b]: readonly [Star, Star]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Звезда с восемью лучами: длинные через один. */
const STAR = `M${Array.from({ length: 16 }, (_, i) => {
  const r = i % 2 ? 0.13 : i % 4 ? 0.21 : 0.37;
  const a = (Math.PI / 8) * i;
  return `${(r * Math.sin(a)).toFixed(3)} ${(-r * Math.cos(a)).toFixed(3)}`;
}).join('L')}Z`;

/** Цвет созвездия — по месту апгрейда в списке фракции: одинаковый на сетке и в списке. */
const SKY_COLORS = ['#ffd976', '#a5e3ff', '#ffb3a6'] as const;

interface Figure {
  cells: readonly number[];
  /** Место апгрейда в списке фракции. */
  index: number;
}

/** Собранные созвездия поверх сетки `size`×`size`: клетка — единица длины; `bold` — для мелкого рисунка. */
function Sky({
  size,
  figures,
  bold,
}: {
  size: number;
  figures: readonly Figure[];
  bold?: boolean;
}) {
  const k = bold ? 1.7 : 1;
  return (
    <svg className={styles.sky} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      {figures.map(({ cells, index }) => {
        const color = SKY_COLORS[index % SKY_COLORS.length];
        const stars = cells.map((c): Star => [(c % size) + 0.5, Math.floor(c / size) + 0.5]);
        const d = starLines(stars)
          .map(([a, b]) => `M${a.join(' ')}L${b.join(' ')}`)
          .join('');
        return (
          <g key={index} strokeLinejoin="round" strokeLinecap="round">
            <path d={d} fill="none" stroke="#15100f" strokeWidth={0.14 * k} />
            <path d={d} fill="none" stroke={color} strokeWidth={0.06 * k} />
            {stars.map(([x, y]) => (
              <path
                key={`${x} ${y}`}
                transform={`translate(${x} ${y}) scale(${bold ? 1.3 : 1})`}
                d={STAR}
                fill={color}
                stroke="#15100f"
                strokeWidth={0.045}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** Сетка 4×4: пустые клетки — точки, клетки открытых апгрейдов — созвездия на ночном небе. */
export function PartsGrid({
  faction,
  cells,
  held,
  offers,
  onPick,
}: {
  faction: FactionState;
  /** Клетки, доступные для клика. */
  cells?: ReadonlySet<number>;
  /** Деталь, которую сейчас передвигают. */
  held?: number | null;
  /** Цены на выбранном участке вместо обычных. */
  offers?: Record<PartId, PartOffer> | undefined;
  onPick?: (cell: number) => void;
}) {
  const closed = new Set(faction.upgrades.flatMap((u) => u.cells));
  const figures = faction.upgrades.map((u) => ({
    cells: u.cells,
    index: FACTIONS[faction.id].upgrades.findIndex((x) => x.id === u.id),
  }));
  return (
    <div className={onPick ? styles.bigBox : styles.box} data-tour={onPick ? undefined : 'parts'}>
      <div
        className={`${styles.grid} ${onPick ? styles.big : ''}`}
        style={{ gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)` }}
      >
        {faction.grid.map((part, i) => {
          const cls = `${styles.cell} ${part ? PART_CLASS[part] : styles.empty} ${closed.has(i) ? styles.closed : ''} ${held === i ? styles.held : ''}`;
          const label = part ? PARTS[part].name : closed.has(i) ? 'клетка созвездия' : 'пусто';
          const place = `ряд ${Math.floor(i / GRID_SIZE) + 1}, место ${(i % GRID_SIZE) + 1}`;
          if (onPick && cells?.has(i)) {
            return (
              <button
                key={i}
                type="button"
                className={`${cls} ${styles.pick}`}
                aria-label={`${part ? 'Взять' : 'Поставить'}: ${label}, ${place}`}
                onClick={() => onPick(i)}
              >
                {part && <PartIcon part={part} size={36} />}
              </button>
            );
          }
          return (
            <span key={i} className={cls} title={`${label}, ${place}`}>
              {part ? <PartIcon part={part} size={onPick ? 36 : 18} /> : closed.has(i) ? '' : '·'}
            </span>
          );
        })}
        <Sky size={GRID_SIZE} figures={figures} />
      </div>
      <PartPrices offers={offers} />
    </div>
  );
}

/** Узор апгрейда: клетками, а у открытого — собранным созвездием. */
function Constellation({
  rows,
  index,
  open,
}: {
  rows: readonly string[];
  index: number;
  open: boolean;
}) {
  const cells = [...rows.join('')];
  return (
    <span
      className={`${styles.stars} ${open ? styles.starsOpen : ''}`}
      style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }}
      aria-hidden
    >
      {cells.map((ch, i) => (
        <i key={i} className={ch === 'O' ? styles.star : ''} />
      ))}
      {open && (
        <Sky
          size={rows.length}
          figures={[{ cells: cells.flatMap((ch, i) => (ch === 'O' ? i : [])), index }]}
          bold
        />
      )}
    </span>
  );
}

/** Апгрейды фракции: созвездие, название, эффект; открытые — ярко. */
export function UpgradeList({ faction }: { faction: FactionState }) {
  return (
    <ul className={styles.upgrades} data-tour="upgrades">
      {FACTIONS[faction.id].upgrades.map((u, index) => {
        const open = faction.upgrades.some((x) => x.id === u.id);
        return (
          <li key={u.id} className={open ? styles.open : ''}>
            <Constellation rows={u.constellation} index={index} open={open} />
            <span>
              <b>
                {u.name}
                {open && ' ✓'}
              </b>
              <span className={styles.effect}>{u.text}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Блок фракции в карточке игрока. */
export function FactionPanel({ faction }: { faction: FactionState }) {
  const def = FACTIONS[faction.id];
  return (
    <div className={styles.panel} data-tour="grid">
      <div className={styles.body}>
        <PartsGrid faction={faction} />
        <UpgradeList faction={faction} />
        <div className={styles.note}>
          <span
            className={faction.tokenUsed ? styles.used : styles.ready}
            title={`Раз в раунд при выставлении рабочего: ${def.token.text}`}
          >
            «{def.token.name}» {faction.tokenUsed ? '— использован' : '— готов'}
          </span>
          <span>{def.combatToken}</span>
        </div>
      </div>
    </div>
  );
}
