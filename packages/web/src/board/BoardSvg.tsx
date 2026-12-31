import { tokenName } from '../CombatModal';
import {
  fortifyEffect,
  plotSurcharge,
  presenceText,
  presenceWinVp,
  type Action,
  type Observation,
  type Worker,
  rulerFightsIn,
  battleRewardTexts,
  prosperityLevel,
} from '@vampire/core';
import {
  BUILDINGS,
  CHARACTERS,
  DECREES,
  FORTIFY,
  PROFESSIONS,
  LOCATIONS,
  LOCATION_ORDER,
  PLOT_SURCHARGE_CHOICES,
  PLOTS,
  PRESTIGE_TRACK,
  PROSPERITY,
  REGION_ORDER,
  type LocationId,
  type RegionId,
  type Resources,
  PARTS,
} from '@vampire/data';
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { PLAYER_COLORS } from '../players';
import { slotLines } from '../slotLines';
import { profColor, profStyle } from '../colors';
import { EntryPrice } from '../EntryPrice';
import { Icon, RichText } from '../Icon';
import { hiddenMark, locName, playerName, regionName } from '../labels';
import { useHoveredWorker } from '../hover';
import { PartIcon } from '../PartIcon';
import { forgetWorkers, markSeeded, useTokenMotion } from './tokenMotion';
import { useBoardZoom } from './zoom';
import styles from './BoardSvg.module.css';

/** Треки влияния крупнее остального поля (автор 24.11). */
const TRACK_SCALE = 1.13;
/** Трек влияния: правый край колонки чисел и начало значков отметок (автор 24.11: отступ). */
const TRACK_NUM_RIGHT = 44;
const TRACK_MARKS_X = 53;
/** Строка силы в бою под треком влияния региона. */
const STATUS_H = 76;
/** Высота флажка «Правитель здесь» у колонки трека. */
const RULER_FLAG_H = 56;
import boardUrl from '../assets/board/board.webp';
import glassUrl from '../assets/board/board-glass.webp';
import { CardFrame, FRAME_TOP, PushArrow, Socket, TrackFrame } from './cardFrame';
import { INK, PALETTE } from './ink';
import {
  CARD,
  CITY_DY,
  CITY_ENTRY_BOX,
  HEX_R,
  linkEnd,
  LOCATION_CENTERS,
  PLOT_CENTERS,
  PRESTIGE_BOX,
  REGION_SHAPES,
  STAR_R,
  STARS,
  SX,
  TRACK_BOXES,
  VIEW,
  hexPoints,
  points,
} from './geometry';
import { BuildingArt, PlotGround } from './plotArt';
import { PrestigePennant, PrestigeScroll } from './prestigeScroll';
import { RulerFills, RulerPlate, RulerSeat, TrackCoin } from './rulerSeat';

const GOLD = '#c9a24a';
const REGION_FILL: Record<RegionId | 'hospital', [string, string]> = {
  city: ['#3c3748', '#221f2b'],
  forest: ['#2b4030', '#141f17'],
  valley: ['#55242a', '#260f13'],
  hospital: ['#4a4540', '#2a2623'],
};

/** Треки влияния — в цвет своего региона, чуть ярче заливки региона. */
const TRACK_FILL: Record<RegionId, [string, string]> = {
  city: ['#56506a', '#2c2836'],
  forest: ['#3d6446', '#1a2b1f'],
  valley: ['#7a3038', '#33151a'],
};

/**
 * Цели хода на поле (блок Ж): гнёзда слотов (`локация:слот`) и участки (id участка) с допустимыми ходами. Клик отдаёт ходы цели наружу: один — сделать сразу,
 * несколько — выбрать в строке решения.
 */
export interface BoardTargets {
  slots: Record<string, Action[]>;
  plots: Record<string, Action[]>;
  /** Подсказка при наведении: что даст ход (предпросмотр). */
  hint(actions: Action[]): string;
  onPick(actions: Action[]): void;
}

/** Последний ход соперника на поле — обводка цветом игрока. */
export interface BoardLastMove {
  player: number;
  slots: string[];
  plots: string[];
}

/** Сила игроков в регионе перед боем (Ж6). */
export type BoardStrengths = Partial<Record<RegionId, { player: number; strength: number }[]>>;

interface BoardCtx {
  targets?: BoardTargets | undefined;
  lastMove?: BoardLastMove | null | undefined;
  strengths?: BoardStrengths | undefined;
  /** Рабочий, за которым сейчас решение (Шпион перед боем), — подсвечен на поле. */
  activeWorker?: string | null;
}

const Ctx = createContext<BoardCtx>({});

/** Подсветка цели: пульсирующее кольцо, клик — ход, наведение — подсказка. */
function TargetMark({ shape, actions }: { shape: ReactNode; actions: Action[] }) {
  const { targets } = useContext(Ctx);
  if (!targets) return null;
  return (
    <g
      className={styles.target}
      onClick={(e) => {
        e.stopPropagation();
        targets.onPick(actions);
      }}
    >
      <title>{targets.hint(actions)}</title>
      {shape}
    </g>
  );
}

/** HTML внутри SVG: масштабируется вместе с полем. */
export function Html({
  x,
  y,
  w,
  h,
  className,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <foreignObject x={x} y={y} width={w} height={h}>
      <div className={className}>{children}</div>
    </foreignObject>
  );
}

/**
 * Фишка рабочего (решение автора Г2): заливка цветом игрока, внутри порядковый номер,
 * снаружи рамка цвета профессии и тень — чтобы отделяться от кольца слота той же профессии.
 */
export function Token({ w, cx, cy, r = 30 }: { w: Worker; cx: number; cy: number; r?: number }) {
  const num = Number(w.id.split('w')[1] ?? 0) + 1;
  // Наведение на карту рабочего на планшете подсвечивает его фишку на поле.
  // Решение сейчас за этим рабочим (Шпион перед боем) — тоже подсветка (автор 24.11).
  const { activeWorker } = useContext(Ctx);
  const hovered = useHoveredWorker((s) => s.id === w.id) || activeWorker === w.id;
  // Движение фишки с прежнего места (из запаса, между слотами, в госпиталь).
  const ref = useRef<SVGGElement>(null);
  useTokenMotion(ref, w);
  return (
    <g ref={ref} filter="url(#tokenShadow)">
      {hovered && (
        <circle
          cx={cx}
          cy={cy}
          r={r + 14}
          fill="none"
          stroke="#ffe9a8"
          strokeWidth={6}
          className={styles.tokenHover}
        />
      )}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={PLAYER_COLORS[w.owner]}
        stroke={w.profession ? profColor(w.profession) : '#2a2228'}
        strokeWidth={6}
      />
      <circle cx={cx} cy={cy} r={r + 3.5} fill="none" stroke="#0d090c" strokeWidth={1.5} />
      <text
        x={cx}
        y={cy + r * 0.36}
        className={styles.tokenNum}
        textAnchor="middle"
        fontSize={r * 1.05}
      >
        {num}
      </text>
    </g>
  );
}

/** Маркер игрока на треке: кружок цвета игрока с номером игрока (Д1). */
function PlayerMarker({
  player,
  cx,
  cy,
  r = 13,
}: {
  player: number;
  cx: number;
  cy: number;
  r?: number;
}) {
  return (
    <g filter="url(#tokenShadow)">
      <circle cx={cx} cy={cy} r={r} fill={PLAYER_COLORS[player]} stroke="#0d090c" strokeWidth={2} />
      <text
        x={cx}
        y={cy + r * 0.38}
        textAnchor="middle"
        className={styles.tokenNum}
        fontSize={r * 1.1}
      >
        {player + 1}
      </text>
    </g>
  );
}

function LocationCard({
  id,
  obs,
  glass = false,
  onHover,
}: {
  id: LocationId;
  obs: Observation;
  /** Матовое стекло: сквозь фон карточки виден размытый арт поля. */
  glass?: boolean;
  onHover?: (h: Hovered | null) => void;
}) {
  const [cx, cy] = LOCATION_CENTERS[id];
  const x = cx - CARD.width / 2;
  const y = cy - CARD.height / 2;
  const loc = obs.locations[id];
  const tokens = loc.professionTokens;
  const blocked = obs.blocks.some((b) => b.location === id);
  const def = LOCATIONS[id];
  // Центры гнёзд слотов внутри карточки (совпадают с вёрсткой .slot в CSS).
  const sockets: [[number, number], [number, number]] = [
    [x + 60, y + 107],
    [x + 60, y + 222],
  ];
  return (
    <g
      onMouseEnter={() => onHover?.({ kind: 'location', id })}
      onMouseLeave={() => onHover?.(null)}
    >
      {id === 'tavern' && (
        // Пул Таверны (оставшиеся после драфта карты) — подсказкой при наведении.
        <title>
          {`Пул Таверны:
Персонажи: ${obs.offer.characters.map((c) => CHARACTERS[c].name).join(', ') || '—'}
Профессии: ${obs.offer.professions.map((p) => PROFESSIONS[p].name).join(', ') || '—'}`}
        </title>
      )}
      <rect
        x={x}
        y={y}
        width={CARD.width}
        height={CARD.height}
        rx={14}
        fill="url(#cardFill)"
        fillOpacity={glass ? 0.6 : 1}
        filter="url(#cardShadow)"
      />
      <CardFrame id={id} x={x} y={y} />
      <Html x={x} y={y} w={CARD.width} h={CARD.height} className={styles.card}>
        <div className={styles.cardTitle}>
          {locName(id)}
          {blocked && <span className={styles.lock}>🔒</span>}
        </div>
        {def.slots.map((action, i) => (
          <div key={i} className={styles.slot}>
            <div className={styles.socketSpace} />
            <div className={styles.slotText}>
              {slotLines(action, obs).map((line, j) => (
                <div key={j}>
                  <RichText text={line} />
                </div>
              ))}
              {action.kind === 'lairStash' && (
                <div className={styles.stashLine}>
                  копилка: <RichText text={`${obs.lair.stash} руд`} />
                </div>
              )}
            </div>
          </div>
        ))}
      </Html>
      {/* Гнёзда слотов: второй — с цветом жетона профессии. */}
      {sockets.map(([sx, sy], i) => (
        <g key={i}>
          {/* Пара профессий (автор 30.11): кольцо из двух половин — по цвету каждой. */}
          {i === 1 && tokens.length > 0 && (
            <title>{`Вытеснять во второй слот: ${tokens.map((p) => PROFESSIONS[p].name).join(' или ')}`}</title>
          )}
          <Socket
            id={id}
            slot={i === 0 ? 0 : 1}
            cx={sx}
            cy={sy}
            colors={i === 1 ? tokens.map(profColor) : []}
          />
          {i === 1 && loc.slot2Locked && (
            <text x={sx} y={sy + 10} textAnchor="middle" className={styles.lockGlyph}>
              ✕
            </text>
          )}
        </g>
      ))}
      <PushArrow id={id} from={sockets[1]} to={sockets[0]} />
      {obs.workers
        .filter((w) => w.position.kind === 'slot' && w.position.location === id)
        .map((w, i) => {
          const slot = w.position.kind === 'slot' ? w.position.slot : 1;
          const [sx, sy] = sockets[slot - 1]!;
          return <Token key={w.id} w={w} cx={sx + i * 6} cy={sy} />;
        })}
      <SocketMarks id={id} sockets={sockets} />
    </g>
  );
}

/** Последний ход соперника и цели хода на гнёздах карточки. */
function SocketMarks({ id, sockets }: { id: LocationId; sockets: [number, number][] }) {
  const { targets, lastMove } = useContext(Ctx);
  return (
    <>
      {sockets.map(([sx, sy], i) => {
        const key = `${id}:${i + 1}`;
        const last = lastMove?.slots.includes(key);
        const actions = targets?.slots[key];
        return (
          <g key={key}>
            {last && lastMove && (
              <circle
                cx={sx}
                cy={sy}
                r={50}
                fill="none"
                stroke={PLAYER_COLORS[lastMove.player]}
                strokeWidth={5}
                strokeDasharray="10 7"
                className={styles.lastMove}
              />
            )}
            {actions && actions.length > 0 && (
              <TargetMark
                actions={actions}
                shape={
                  <circle
                    cx={sx}
                    cy={sy}
                    r={49}
                    className={styles.targetRing}
                    fill="rgba(255,233,168,0.14)"
                  />
                }
              />
            )}
          </g>
        );
      })}
    </>
  );
}

/**
 * Сила игроков перед боем, жетоны силы и жетон Комиссариата — строкой внизу колонки трека
 * влияния региона (автор 24.11: над звездой плашка налезала на локации).
 */
function RegionStatus({
  region,
  obs,
  x,
  y,
  w,
}: {
  region: RegionId;
  obs: Observation;
  x: number;
  y: number;
  w: number;
}) {
  const { strengths } = useContext(Ctx);
  const rows = strengths?.[region] ?? [];
  const power = obs.powerTokens.filter((t) => t.region === region && t.count > 0);
  const commissar = obs.commissariat?.region === region ? obs.commissariat.owner : null;
  // Сила Правителя — в шестиугольнике региона (RulerHex).
  if (rows.length === 0 && power.length === 0 && commissar === null) return null;
  return (
    <Html x={x} y={y} w={w} h={STATUS_H} className={styles.statusWrap}>
      <div className={styles.status}>
        {rows.map((r) => (
          <span
            key={`s${r.player}`}
            className={styles.statusPill}
            style={{ background: PLAYER_COLORS[r.player] }}
            title={`Сила Игрока ${r.player + 1} в регионе`}
          >
            ⚔ {r.strength}
          </span>
        ))}
        {power.map((t) => (
          <span
            key={`p${t.owner}`}
            className={styles.statusPill}
            style={{ borderColor: PLAYER_COLORS[t.owner] }}
            title={`Жетоны силы Игрока ${t.owner + 1}`}
          >
            +{t.count}
          </span>
        ))}
        {commissar !== null && (
          <span
            className={styles.statusPill}
            style={{ borderColor: PLAYER_COLORS[commissar] }}
            title={`Жетон Комиссариата у Игрока ${commissar + 1}: госпиталь бьётся здесь`}
          >
            Комис.
          </span>
        )}
      </div>
    </Html>
  );
}

/** Последний ход соперника и цель хода на участке. */
function PlotMarks({ id, c, r }: { id: string; c: readonly [number, number]; r: number }) {
  const { targets, lastMove } = useContext(Ctx);
  const actions = targets?.plots[id];
  return (
    <>
      {lastMove?.plots.includes(id) && (
        <polygon
          points={hexPoints(c, r + 12)}
          fill="none"
          stroke={PLAYER_COLORS[lastMove.player]}
          strokeWidth={5}
          strokeDasharray="10 7"
          className={styles.lastMove}
        />
      )}
      {actions && actions.length > 0 && (
        <TargetMark
          actions={actions}
          shape={
            <polygon
              points={hexPoints(c, r + 10)}
              className={styles.targetRing}
              fill="rgba(255,233,168,0.14)"
            />
          }
        />
      )}
    </>
  );
}

/** Силуэты зданий для построенных участков (В3). */
export function BuildingGlyph({
  type,
  cx,
  cy,
  ink = '#1b1418',
  detail: light = 'rgba(255,255,255,.55)',
}: {
  type: string;
  cx: number;
  cy: number;
  /** Цвет силуэта и деталей (на планшете — светлый силуэт, автор 24.11). */
  ink?: string;
  detail?: string;
}) {
  if (type === 'crypt')
    return (
      <g transform={`translate(${cx} ${cy})`} fill={ink}>
        <path d="M -14 16 L -14 -6 A 14 14 0 0 1 14 -6 L 14 16 Z" />
        <path
          d="M -2 -14 L 2 -14 L 2 -9 L 7 -9 L 7 -5 L 2 -5 L 2 8 L -2 8 L -2 -5 L -7 -5 L -7 -9 L -2 -9 Z"
          fill={light}
        />
      </g>
    );
  if (type === 'abbey')
    return (
      <g transform={`translate(${cx} ${cy})`} fill={ink}>
        <path d="M -20 16 L -20 -2 L -8 -12 L -8 -22 L 0 -30 L 8 -22 L 8 -12 L 20 -2 L 20 16 Z" />
        <rect x={-4} y={4} width={8} height={12} rx={4} fill={light} />
      </g>
    );
  return (
    <g transform={`translate(${cx} ${cy})`} fill={ink}>
      <path d="M -22 -6 L -16 -20 L 16 -20 L 22 -6 Z" />
      <rect x={-18} y={-6} width={36} height={22} />
      <circle cx={0} cy={5} r={6} fill={light} />
    </g>
  );
}

function Plot({
  id,
  obs,
  named = false,
  onHover,
}: {
  id: string;
  obs: Observation;
  /** Подписать готовое здание. */
  named?: boolean;
  onHover?: (h: Hovered | null) => void;
}) {
  const c = PLOT_CENTERS[id];
  const plot = PLOTS.find((p) => p.id === id);
  if (!c || !plot) return null;
  const built = obs.buildings.find((b) => b.plot === id);
  const sites = obs.sites.filter((s) => s.plot === id);
  // Доплата — значок ресурса с минусом (автор 30.11: «−» показывает доп. цену; «+1» читалось как награда, В2).
  // Доплата на выбор (2 золота/крови в любом соотношении) — «2» и оба значка.
  const surcharge: [keyof Resources, number | null][] = PLOT_SURCHARGE_CHOICES[id]
    ? [
        ['gold', null],
        ['blood', null],
      ]
    : (Object.entries(plotSurcharge(obs, id)) as [keyof Resources, number][]);
  // Участок под «Залогом» закрыт для остальных — их доплата уже ни к чему.
  const showSurcharge = surcharge.length > 0 && !sites.some((s) => s.pledge !== undefined);
  // Чем меньше на участке, тем крупнее детали: одна занимает почти весь шестиугольник.
  const siteSize = (showSurcharge ? [40, 30, 26] : [58, 39, 30])[sites.length - 1] ?? 26;
  const siteY = c[1] + (showSurcharge ? 4 + siteSize / 2 : 0);
  const choiceTotal = PLOT_SURCHARGE_CHOICES[id]?.[0]
    ? Object.values(PLOT_SURCHARGE_CHOICES[id][0]).reduce((a, b) => a + (b ?? 0), 0)
    : null;
  return (
    <g onMouseEnter={() => onHover?.({ kind: 'plot', id })} onMouseLeave={() => onHover?.(null)}>
      <PlotGround
        id={id}
        region={plot.region}
        cx={c[0]}
        cy={c[1]}
        owner={built && PLAYER_COLORS[built.owner]}
      />
      {built ? (
        <>
          <title>{`${BUILDINGS[built.type].name}, ${playerName(built.owner)}`}</title>
          <BuildingArt type={built.type} cx={c[0]} cy={c[1] + 2} />
          {built.fortified && (
            // «Арсенал» (Т1): укреплённое здание — жетон в углу шестиугольника, эффект ×2.
            <g>
              <title>{`Укреплено жетоном: ${fortifyEffect(built.type)}`}</title>
              <circle
                cx={c[0] + 26}
                cy={c[1] - 30}
                r={11}
                fill="#1d1722"
                stroke={GOLD}
                strokeWidth={2}
              />
              <text
                x={c[0] + 26}
                y={c[1] - 26}
                textAnchor="middle"
                fontSize={12}
                fontWeight={700}
                fill={GOLD}
              >
                ×{FORTIFY.multiplier}
              </text>
            </g>
          )}
          {/* Название — только в лупе: на поле рисунок узнаётся, а подпись всё равно не прочесть. */}
          {named && (
            <Html x={c[0] - 56} y={c[1] + 32} w={112} h={18} className={styles.hexText}>
              <span className={styles.builtName}>{BUILDINGS[built.type].name}</span>
            </Html>
          )}
        </>
      ) : (
        showSurcharge && (
          <Html
            x={c[0] - (choiceTotal !== null ? 70 : 40)}
            y={c[1] - (sites.length > 0 ? 46 : 24)}
            w={choiceTotal !== null ? 140 : 80}
            h={48}
            className={styles.hexText}
          >
            {choiceTotal !== null && <span className={styles.minus}>−{choiceTotal}</span>}
            {surcharge.map(([k, v], n) => (
              <Fragment key={k}>
                {choiceTotal !== null && n > 0 && <span className={styles.slash}>/</span>}
                <span
                  key={k}
                  className={styles.surcharge}
                  title={
                    choiceTotal !== null
                      ? `Доплата за двойной участок: ${choiceTotal} золота/крови в любом соотношении`
                      : 'Доплата за двойной участок'
                  }
                >
                  {choiceTotal === null && <span className={styles.minus}>−</span>}
                  {v !== null && v > 1 && v}
                  <Icon name={k} size={34} />
                </span>
              </Fragment>
            ))}
          </Html>
        )
      )}
      {/* Недостройки (п. 137): деталь цветом хозяина, по одной на игрока. */}
      {sites.map((s, i) => {
        const x = c[0] + (i - (sites.length - 1) / 2) * (siteSize + 3);
        const y = siteY;
        const icon = siteSize * 0.72;
        const badge = Math.max(10, siteSize * 0.22);
        return (
          <g key={s.owner}>
            <title>{`Недостройка: ${PARTS[s.part].name}, ${playerName(s.owner)}${s.pledge === undefined ? '' : `. Залог${s.pledge ? ` — ${tokenName(s.pledge)}` : ''}: соперники здесь не строят`}`}</title>
            <rect
              x={x - siteSize / 2}
              y={y - siteSize / 2}
              width={siteSize}
              height={siteSize}
              rx={siteSize / 6}
              fill={PLAYER_COLORS[s.owner]}
              stroke="#140f12"
              strokeWidth={2}
            />
            <PartIcon part={s.part} size={icon} x={x - icon / 2} y={y - icon / 2} color="#140f12" />
            {s.pledge !== undefined && (
              // «Залог» (п. 148): под деталью закрытый жетон боя.
              <g>
                <circle
                  cx={x + siteSize / 2 - 2}
                  cy={y - siteSize / 2 + 2}
                  r={badge}
                  fill="#1d1722"
                  stroke={GOLD}
                  strokeWidth={2}
                />
                <text
                  x={x + siteSize / 2 - 2}
                  y={y - siteSize / 2 + 2 + badge * 0.4}
                  textAnchor="middle"
                  fontSize={badge * 1.1}
                >
                  🔒
                </text>
              </g>
            )}
          </g>
        );
      })}
      <PlotMarks id={id} c={c} r={HEX_R} />
    </g>
  );
}

/** Звезда региона: пустое место, куда встают рабочие после Шпиона и Отступления. */
function Star({ region, obs }: { region: RegionId; obs: Observation }) {
  const c = STARS[region];
  const visitors = obs.workers.filter(
    (w) => w.position.kind === 'starSpot' && w.position.region === region,
  );
  const r = STAR_R;
  return (
    <g>
      <RulerSeat x={c[0]} y={c[1]} crowned={!!obs.ruler && rulerFightsIn(obs, region)} />
      {visitors.map((w, i) => (
        <Token key={w.id} w={w} cx={c[0] - 40 + i * 40} cy={c[1] + r + 24} r={24} />
      ))}
    </g>
  );
}

/**
 * Правитель в шестиугольнике региона (бывшее место Цитадели, автор 12.12): сила в бою региона —
 * открытая часть и «+?», пока закрытый жетон не вскрыт; в регионе присутствия — фигурка ♜.
 */
function RulerHex({ region, obs }: { region: RegionId; obs: Observation }) {
  const ruler = obs.ruler;
  if (!ruler || !rulerFightsIn(obs, region)) return null;
  const c = STARS[region];
  const r = STAR_R;
  const here = ruler.presence === region;
  const mark = hiddenMark(ruler.hidden?.[region]);
  const penalty = here && ruler.decree ? DECREES[ruler.decree].presence : null;
  const title = [
    `Сила Правителя в бою региона: ${ruler.strength[region]}${mark ? ` и закрытый жетон (${mark === '+?' ? 'вскроется в бою' : `вы его подсмотрели: ${mark}`})` : ''}`,
    here
      ? `Правитель здесь${penalty ? ` — ${presenceText(penalty)}` : ''}${presenceWinVp(penalty) > 0 ? `; 1-е место +${presenceWinVp(penalty)} ПО` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join('; ');
  return (
    <Html x={c[0] - r} y={c[1] - r} w={r * 2} h={r * 2} className={styles.statusWrap}>
      <div className={`${styles.rulerHex} ${here ? styles.rulerHexHere : ''}`} title={title}>
        {here && <span className={styles.rulerHexRook}>♜</span>}
        <span className={styles.rulerHexPower}>
          {ruler.strength[region]}
          {mark && <small>{mark}</small>}
        </span>
      </div>
    </Html>
  );
}

/** Высота колонки в прежних клетках трека влияния: деления Процветания сжимаются в неё. */
const TRACK_ROWS: Record<RegionId, number> = { forest: 7, valley: 7, city: 9 };

/** Награда на треке — числа и значки без слов (автор 31.12): «1 ПО или право стройки» → «1 ПО/стройка». */
const rewardIcons = (text: string) =>
  text.replace(/ или /g, '/').replace(/право стройки/g, 'стройка');

/** Трек Процветания региона (п. 126): общий, только растёт; отметки уровней и ПО за 1-е место. */
function ProsperityTrack({ region, obs }: { region: RegionId; obs: Observation }) {
  const box = TRACK_BOXES[region];
  // Рисуем до последнего порога уровня; выше трек растёт, метка встаёт наверх с числом.
  const top = PROSPERITY.levels[PROSPERITY.levels.length - 1] ?? 0;
  const levels = PROSPERITY.levels as readonly number[];
  const rows = box.cell * TRACK_ROWS[region];
  const cell = rows / (top + 1);
  const values = Array.from({ length: top + 1 }, (_, i) => top - i);
  const rowY = (v: number) => box.y + 44 + (top - v) * cell;
  const bottom = box.y + 44 + rows;
  const at = Math.min(obs.prosperity[region], top);
  /** Метка Процветания: на правом крае рамки, напротив своего деления. */
  const coin = [box.x + box.w - 4, rowY(at) + cell / 2] as const;
  const value = obs.prosperity[region];
  const color = PALETTE[region];
  const h = rows + 44 + STATUS_H;
  // Табличка Правителя — над колонкой (в Городе — под ней, там сверху край поля).
  const plateY = region === 'city' ? box.y + h + 14 : box.y - RULER_FLAG_H - FRAME_TOP;
  // Автор 24.11: треки крупнее (TRACK_SCALE) — масштаб от левого верхнего угла колонки.
  return (
    <g
      transform={`translate(${box.x} ${box.y}) scale(${TRACK_SCALE}) translate(${-box.x} ${-box.y})`}
    >
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={h}
        fill={`url(#track-${region})`}
        filter="url(#cardShadow)"
      />
      {/* Пройденная часть трека залита цветом региона. */}
      <rect
        x={box.x}
        y={rowY(at)}
        width={box.w}
        height={bottom - rowY(at)}
        fill={color.fill}
        fillOpacity={0.3}
      />
      <text x={box.x + box.w / 2} y={box.y + 32} textAnchor="middle" className={styles.trackTitle}>
        {regionName(region)}
      </text>
      {values.map((v) => {
        const y = rowY(v);
        const level = levels.indexOf(v);
        const marks: ReactNode[] = [];
        if (level >= 0) {
          const r = battleRewardTexts(region, level + 1, obs.config.rules);
          marks.push(
            <span
              key="lvl"
              className={styles.boost}
              title={`Уровень ${level + 1}. Награда за бой: 1-е место — ${r.first}; 2-е место — ${r.second}`}
            >
              <RichText text={rewardIcons(r.first)} />
            </span>,
          );
        }
        return (
          <g key={v}>
            {level >= 0 && (
              <rect x={box.x} y={y} width={box.w} height={cell} fill={INK} fillOpacity={0.45} />
            )}
            <line
              x1={box.x + 8}
              x2={box.x + box.w - 8}
              y1={y}
              y2={y}
              stroke={INK}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            {/* Число — в своей колонке (выравнено вправо), значки отметки — после отступа. */}
            <text
              x={box.x + TRACK_NUM_RIGHT}
              y={y + cell / 2 + 9}
              textAnchor="end"
              className={`${styles.trackNum} ${level >= 0 ? styles.trackLevel : ''}`}
            >
              {v}
            </text>
            <Html
              x={box.x + TRACK_MARKS_X}
              y={y + 2}
              w={box.w - TRACK_MARKS_X - 8}
              h={cell - 4}
              className={styles.marks}
            >
              {marks}
            </Html>
          </g>
        );
      })}
      {/* Строка силы в бою: тёмный блок, отделённый от трека линией (автор 24.11). */}
      <rect x={box.x} y={bottom} width={box.w} height={STATUS_H} fill={INK} fillOpacity={0.8} />
      <line
        x1={box.x}
        x2={box.x + box.w}
        y1={bottom}
        y2={bottom}
        stroke={color.fill}
        strokeWidth={5}
      />
      <TrackFrame region={region} x={box.x} y={box.y} w={box.w} h={h} />
      <g filter="url(#tokenShadow)">
        <title>{`Процветание ${regionName(region)}: ${value}, уровень ${prosperityLevel(obs, region)}`}</title>
        <TrackCoin x={coin[0]} y={coin[1]} />
        {value > top && (
          <text x={coin[0]} y={coin[1] + 5} textAnchor="middle" fontSize={14} fill={INK}>
            {value}
          </text>
        )}
      </g>
      <RegionStatus region={region} obs={obs} x={box.x + 4} y={bottom} w={box.w - 8} />
      {obs.ruler?.presence === region && (
        <>
          <RulerPlate x={box.x} y={plateY} w={box.w} h={RULER_FLAG_H} />
          <Html x={box.x} y={plateY} w={box.w} h={RULER_FLAG_H} className={styles.statusWrap}>
            <div
              className={styles.rulerFlag}
              title={`Правитель стоит здесь в этом раунде${obs.ruler.decree ? `: ${presenceText(DECREES[obs.ruler.decree].presence)}` : ''}; 1-е место +${presenceWinVp(obs.ruler.decree ? DECREES[obs.ruler.decree].presence : null)} ПО`}
            >
              ♜ Правитель
            </div>
          </Html>
        </>
      )}
    </g>
  );
}

function PrestigeTrack({ obs }: { obs: Observation }) {
  const n = PRESTIGE_TRACK.max + 1;
  const cell = PRESTIGE_BOX.w / n;
  return (
    <g>
      <PrestigeScroll />
      <Html x={PRESTIGE_BOX.x - 60} y={PRESTIGE_BOX.y + 24} w={52} h={52} className={styles.marks}>
        <Icon name="prestige" size={37} />
      </Html>
      {Array.from({ length: n }, (_, v) => {
        const x = PRESTIGE_BOX.x + v * cell;
        const mark = (PRESTIGE_TRACK.vpMarks as readonly number[]).includes(v);
        const here = obs.players.flatMap((p, pi) =>
          Math.min(p.prestige, PRESTIGE_TRACK.max) === v ? [pi] : [],
        );
        return (
          <g key={v}>
            <line
              x1={x}
              x2={x}
              y1={PRESTIGE_BOX.y + 18}
              y2={PRESTIGE_BOX.y + PRESTIGE_BOX.h - 18}
              stroke={INK}
              strokeOpacity={0.35}
              strokeWidth={2}
            />
            {mark && <PrestigePennant x={x} w={cell} />}
            <text
              x={x + cell / 2}
              y={PRESTIGE_BOX.y + 37}
              textAnchor="middle"
              className={mark ? styles.prestigeMark : styles.prestigeNum}
            >
              {v}
            </text>
            {mark && here.length === 0 && (
              <Html x={x} y={PRESTIGE_BOX.y + 46} w={cell} h={32} className={styles.marks}>
                <Icon name="vp" size={24} />
              </Html>
            )}
            {here.map((pi, k) => (
              <PlayerMarker
                key={pi}
                player={pi}
                cx={x + cell / 2 + (k - (here.length - 1) / 2) * 21}
                cy={PRESTIGE_BOX.y + 65}
                r={14}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/** Что под курсором: карточка локации или участок под здание. */
type Hovered = { kind: 'location'; id: LocationId } | { kind: 'plot'; id: string };

/** Лупа: карточка локации (×1,7) или участок (×2,4) под курсором крупнее, не выходя за край поля. */
const MAGNIFY = { location: 1.7, plot: 2.4 } as const;

function Magnified({ hovered, obs }: { hovered: Hovered; obs: Observation }) {
  const k = MAGNIFY[hovered.kind];
  const center =
    hovered.kind === 'location' ? LOCATION_CENTERS[hovered.id] : PLOT_CENTERS[hovered.id];
  if (!center) return null;
  const [cx, cy] = center;
  const ownW = hovered.kind === 'location' ? CARD.width / 2 : HEX_R;
  const halfW = (hovered.kind === 'location' ? CARD.width / 2 : HEX_R) * k + 12;
  const halfH = (hovered.kind === 'location' ? CARD.height / 2 + FRAME_TOP : HEX_R) * k + 12;
  // Таверна: под увеличенной карточкой — пул (автор 30.11), его высота тоже должна поместиться.
  const pool = hovered.kind === 'location' && hovered.id === 'tavern';
  const below = pool ? (TAVERN_POOL_H + 10) * k : 0;
  // Сбоку от объекта: справа, если помещается, иначе слева — не закрывает гнёзда под курсором.
  const right = cx + ownW + 16 + halfW;
  const x = right + halfW <= VIEW.width ? right : cx - ownW - 16 - halfW;
  const y = Math.min(Math.max(cy, halfH), VIEW.height - halfH - below);
  return (
    <g
      data-no-motion
      pointerEvents="none"
      transform={`translate(${x} ${y}) scale(${k}) translate(${-cx} ${-cy})`}
      filter="url(#cardShadow)"
    >
      {hovered.kind === 'location' ? (
        <LocationCard id={hovered.id} obs={obs} />
      ) : (
        <Plot id={hovered.id} obs={obs} named />
      )}
      {pool && <TavernPool obs={obs} x={cx - CARD.width / 2} y={cy + CARD.height / 2 + 10} />}
    </g>
  );
}

/** Высота блока пула Таверны под увеличенной карточкой. */
const TAVERN_POOL_H = 165;

/** Пул Таверны: персонажи и профессии, оставшиеся после драфта, — их и меняют в Таверне. */
function TavernPool({ obs, x, y }: { obs: Observation; x: number; y: number }) {
  return (
    <>
      <rect x={x} y={y} width={CARD.width} height={TAVERN_POOL_H} fill="url(#cardFill)" />
      <TrackFrame region={LOCATIONS.tavern.region} x={x} y={y} w={CARD.width} h={TAVERN_POOL_H} />
      <Html x={x} y={y} w={CARD.width} h={TAVERN_POOL_H} className={styles.pool}>
        <b>Пул Таверны</b>
        <div>
          {obs.offer.characters.map((c) => CHARACTERS[c].name).join(', ') || 'персонажей нет'}
        </div>
        <div className={styles.poolProfs}>
          {obs.offer.professions.length
            ? obs.offer.professions.map((p) => (
                <span key={p} style={profStyle(p)}>
                  {PROFESSIONS[p].name}
                </span>
              ))
            : 'профессий нет'}
        </div>
      </Html>
    </>
  );
}

/** С этого приближения лупа карточки при наведении не нужна. */
const ZOOM_NO_MAGNIFIER = 1.5;

/**
 * Поле целиком: один SVG, масштабируется под контейнер.
 * landscape — рисованный пейзаж автора под схемой; без него — плоские регионы.
 */
export function BoardSvg({
  obs,
  landscape = false,
  targets,
  lastMove,
  strengths,
}: {
  obs: Observation;
  landscape?: boolean;
  targets?: BoardTargets | undefined;
  lastMove?: BoardLastMove | null | undefined;
  strengths?: BoardStrengths | undefined;
}) {
  const hospital = obs.workers.filter((w) => w.position.kind === 'hospital');
  // Фишки в запасе с поля пропадают: следующее появление — выход из запаса (правый край поля).
  forgetWorkers(obs.workers.filter((w) => w.position.kind === 'reserve').map((w) => w.id));
  useEffect(() => markSeeded(), []);
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const { zoom, handlers, controls } = useBoardZoom(svgRef);
  // На пейзаже — на острове под нарисованной часовней.
  const hc = landscape ? ([1443, 1605] as const) : ([995 * SX, 1470 + CITY_DY] as const);
  return (
    <Ctx.Provider
      value={{
        targets,
        lastMove,
        strengths,
        // Решение за этим рабочим: Шпион перед боем, Палач при размещении.
        activeWorker:
          obs.pending?.kind === 'spyMove' ||
          obs.pending?.kind === 'executioner' ||
          obs.pending?.kind === 'transfer'
            ? obs.pending.workerId
            : null,
      }}
    >
      <svg
        ref={svgRef}
        data-board
        className={styles.svg}
        viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
        preserveAspectRatio="xMidYMid meet"
        {...handlers}
      >
        <defs>
          <clipPath id="glassCards">
            {LOCATION_ORDER.map((l) => (
              <rect
                key={l}
                x={LOCATION_CENTERS[l][0] - CARD.width / 2}
                y={LOCATION_CENTERS[l][1] - CARD.height / 2}
                width={CARD.width}
                height={CARD.height}
                rx={14}
              />
            ))}
          </clipPath>
          {/* Фактура ткани: мелкое зерно + крупные пятна. */}
          <filter id="cloth" x="0" y="0" width="100%" height="100%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.9"
              numOctaves="2"
              seed="3"
              result="fine"
            />
            <feColorMatrix in="fine" type="saturate" values="0" result="fineG" />
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.012"
              numOctaves="3"
              seed="8"
              result="big"
            />
            <feColorMatrix in="big" type="saturate" values="0" result="bigG" />
            <feBlend in="fineG" in2="bigG" mode="multiply" result="noise" />
            <feComposite in="noise" in2="SourceGraphic" operator="in" result="clipped" />
            <feBlend in="SourceGraphic" in2="clipped" mode="multiply" result="tex" />
            <feComposite in="tex" in2="SourceGraphic" operator="in" />
          </filter>
          <filter id="regionEdge" x="-5%" y="-5%" width="110%" height="110%">
            <feDropShadow dx="0" dy="8" stdDeviation="14" floodColor="#000" floodOpacity="0.75" />
          </filter>
          <filter id="cardShadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#000" floodOpacity="0.7" />
          </filter>
          <filter id="tokenShadow" x="-50%" y="-50%" width="200%" height="200%">
            <feDropShadow dx="0" dy="5" stdDeviation="5" floodColor="#000" floodOpacity="0.95" />
          </filter>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="10" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="vignette" cx="50%" cy="45%" r="75%">
            <stop offset="55%" stopColor="#000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000" stopOpacity="0.75" />
          </radialGradient>
          {(Object.keys(REGION_FILL) as (keyof typeof REGION_FILL)[]).map((r) => (
            <radialGradient key={r} id={`fill-${r}`} cx="45%" cy="40%" r="75%">
              <stop offset="0%" stopColor={REGION_FILL[r][0]} />
              <stop offset="100%" stopColor={REGION_FILL[r][1]} />
            </radialGradient>
          ))}
          <linearGradient id="cardFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2a2228" />
            <stop offset="100%" stopColor="#17121a" />
          </linearGradient>
          {(['city', 'forest', 'valley'] as const).map((r) => (
            <linearGradient key={r} id={`track-${r}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={TRACK_FILL[r][0]} />
              <stop offset="100%" stopColor={TRACK_FILL[r][1]} />
            </linearGradient>
          ))}
          <RulerFills />
          <linearGradient id="goldFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f4dc93" />
            <stop offset="55%" stopColor="#c9a24a" />
            <stop offset="100%" stopColor="#7d5f22" />
          </linearGradient>
          <radialGradient id="socket" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#5a4b52" />
            <stop offset="60%" stopColor="#3a2f36" />
            <stop offset="100%" stopColor="#1c151c" />
          </radialGradient>
          {/* Всё поле — строго в границах viewBox: река и тени не торчат в поля экрана. */}
          <clipPath id="board-clip">
            <rect width={VIEW.width} height={VIEW.height} />
          </clipPath>
        </defs>

        <g transform={`translate(${zoom.x} ${zoom.y}) scale(${zoom.k})`}>
          <g clipPath="url(#board-clip)">
            <rect width={VIEW.width} height={VIEW.height} fill="#0c090e" />
            {landscape ? (
              // Картинка кончается под треком престижа.
              <image
                href={boardUrl}
                width={VIEW.width}
                height={PRESTIGE_BOX.y + 10}
                preserveAspectRatio="none"
              />
            ) : (
              (['city', 'forest', 'valley', 'hospital'] as const).map((r) => (
                <g key={r} filter="url(#regionEdge)">
                  <polygon
                    points={points(REGION_SHAPES[r])}
                    fill={`url(#fill-${r})`}
                    filter="url(#cloth)"
                  />
                  <polygon
                    points={points(REGION_SHAPES[r])}
                    fill="none"
                    stroke={GOLD}
                    strokeOpacity={0.55}
                    strokeWidth={3}
                  />
                </g>
              ))
            )}

            {/* Дорожки от локаций к участкам. */}
            {PLOTS.map((p) =>
              p.adjacent.map((l) => {
                const a = PLOT_CENTERS[p.id];
                if (!a) return null;
                const d = `M${a.join(' ')}L${linkEnd(p.id, l).join(' ')}`;
                return (
                  <g key={`${p.id}-${l}`} fill="none" strokeLinecap="round">
                    {landscape && (
                      <path d={d} stroke="#0b0809" strokeOpacity={0.7} strokeWidth={12} />
                    )}
                    <path
                      d={d}
                      stroke={GOLD}
                      strokeOpacity={landscape ? 0.85 : 0.4}
                      strokeWidth={landscape ? 4 : 3}
                      strokeDasharray="2 10"
                    />
                  </g>
                );
              }),
            )}

            {REGION_ORDER.map((r) => (
              <Star key={r} region={r} obs={obs} />
            ))}
            {PLOTS.map((p) => (
              <Plot key={p.id} id={p.id} obs={obs} onHover={setHovered} />
            ))}
            {landscape && (
              // Заранее размытая копия арта под карточками: фильтр на лету тормозил бы приближение.
              <image
                href={glassUrl}
                width={VIEW.width}
                height={PRESTIGE_BOX.y + 10}
                preserveAspectRatio="none"
                clipPath="url(#glassCards)"
              />
            )}
            {LOCATION_ORDER.map((l) => (
              <LocationCard key={l} id={l} obs={obs} glass={landscape} onHover={setHovered} />
            ))}
            {REGION_ORDER.map((r) => (
              <RulerHex key={`ruler-${r}`} region={r} obs={obs} />
            ))}
            {REGION_ORDER.map((r) => (
              <ProsperityTrack key={r} region={r} obs={obs} />
            ))}

            {/* Вход в Город. */}
            <rect
              x={CITY_ENTRY_BOX.x}
              y={CITY_ENTRY_BOX.y}
              width={CITY_ENTRY_BOX.w}
              height={CITY_ENTRY_BOX.h}
              fill="url(#cardFill)"
              filter="url(#cardShadow)"
            />
            <TrackFrame region="city" {...CITY_ENTRY_BOX} />
            <Html
              x={CITY_ENTRY_BOX.x}
              y={CITY_ENTRY_BOX.y}
              w={CITY_ENTRY_BOX.w}
              h={CITY_ENTRY_BOX.h}
              className={styles.entry}
            >
              <span className={styles.entryLabel}>Вход</span>
              <Icon name="cityEntry" size={42} /> <EntryPrice view={obs} size={30} />
            </Html>

            {/* Госпиталь. */}
            {landscape && (
              <>
                <rect
                  x={hc[0] - 140}
                  y={hc[1] - 146}
                  width={280}
                  height={98}
                  fill="url(#cardFill)"
                  filter="url(#cardShadow)"
                />
                <TrackFrame region="city" x={hc[0] - 140} y={hc[1] - 146} w={280} h={98} />
              </>
            )}
            <text
              x={hc[0]}
              y={landscape ? hc[1] - 100 : 1330 + CITY_DY}
              textAnchor="middle"
              className={styles.regionLabel}
            >
              Госпиталь
            </text>
            <Html
              x={hc[0] - 135}
              y={landscape ? hc[1] - 94 : 1345 + CITY_DY}
              w={270}
              h={36}
              className={styles.stash}
            >
              <RichText text="содержание −1 кр" />
            </Html>
            {hospital.map((w, i) => (
              <Token
                key={w.id}
                w={w}
                // Рядами по пять: ниже острова уже трек престижа.
                cx={hc[0] + ((i % 5) - (Math.min(hospital.length, 5) - 1) / 2) * 60}
                cy={hc[1] + Math.floor(i / 5) * 50}
              />
            ))}

            <PrestigeTrack obs={obs} />
            {/* Приближенное поле читается и так — лупа карточки только мешает. */}
            {hovered && zoom.k < ZOOM_NO_MAGNIFIER && <Magnified hovered={hovered} obs={obs} />}
            <rect
              width={VIEW.width}
              height={VIEW.height}
              fill="url(#vignette)"
              pointerEvents="none"
            />
          </g>
        </g>
      </svg>
      <div className={styles.zoomControls}>
        <button type="button" onClick={controls.zoomIn} title="Приблизить (или щипок, колёсико)">
          +
        </button>
        <button type="button" onClick={controls.zoomOut} title="Отдалить" disabled={zoom.k === 1}>
          −
        </button>
        <button type="button" onClick={controls.reset} title="Всё поле" disabled={zoom.k === 1}>
          ⤢
        </button>
      </div>
    </Ctx.Provider>
  );
}
