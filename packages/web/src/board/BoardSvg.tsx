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
  type BuildingId,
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
import { locName, playerName, regionName, rulerPower, rulerTokens } from '../labels';
import { useHoveredWorker } from '../hover';
import { PartIcon } from '../PartIcon';
import { forgetWorkers, markSeeded, useTokenMotion } from './tokenMotion';
import { useBoardZoom } from './zoom';
import styles from './BoardSvg.module.css';

/** Треки влияния крупнее остального поля (автор 24.11). */
const TRACK_SCALE = 1.15;
/** Трек региона: отступ под рамку, ряд уровня с табличкой номера, клетки до следующего уровня. */
const TRACK_TOP = 6;
const TRACK_LEVEL_H = 54;
const TRACK_TAB_W = 50;
const TRACK_CELL_H = 46;
/** Строка силы в бою под треком региона. */
const STATUS_H = 64;
/** Высота флажка «Правитель здесь» у колонки трека. */
const RULER_FLAG_H = 56;
import boardUrl from '../assets/board/board.webp';
import glassUrl from '../assets/board/board-glass.webp';
import {
  CardFrame,
  panelPath,
  PushArrow,
  signBox,
  Socket,
  TITLE_TOP,
  TrackFrame,
} from './cardFrame';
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
  prestigeSpots,
  REGION_AREAS,
  REGION_SHAPES,
  STAR_R,
  STARS,
  SX,
  TRACK_BOXES,
  VIEW,
  hexPoints,
  points,
} from './geometry';
import type { Spot, StepOption } from '../choiceSteps';
import { PlotGround } from './plotArt';
import { PrestigePennant, PrestigeScroll } from './prestigeScroll';
import { RulerFills, RulerPlate, RulerSeat, TrackCoin } from './rulerSeat';
import { SCROLL_H, SCROLL_LIFT, TrackSources, useScroll } from './trackSources';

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
 * Цели хода на поле (блок Ж): гнёзда слотов (`локация:слот`) и участки (id участка) с допустимыми
 * ходами: один — сделать сразу, несколько — выбрать в окошке рядом. `spots` — варианты вложенного
 * выбора, у которых есть своё место: регион, локация, слот, рабочий (автор 01.01).
 */
export interface BoardTargets {
  slots: Record<string, Action[]>;
  plots: Record<string, Action[]>;
  spots: Partial<Record<Spot, StepOption>>;
  /** Места, выбранные на прошлых шагах. */
  picked: readonly Spot[];
  /** Подсказка при наведении: что даст ход (предпросмотр). */
  hint(actions: Action[]): string;
  onPick(actions: Action[]): void;
  onStep(option: StepOption): void;
}

/** Последний ход соперника на поле — обводка цветом игрока. */
export interface BoardLastMove {
  player: number;
  slots: string[];
  plots: string[];
}

/**
 * Сила игроков в регионе перед боем (Ж6): вся и по источникам — рабочие, Склепы, жетон
 * Комиссариата; остальное — жетоны силы.
 */
export interface BoardStrength {
  player: number;
  strength: number;
  workers: number;
  crypts: number;
  commissariat: number;
}
export type BoardStrengths = Partial<Record<RegionId, BoardStrength[]>>;

interface BoardCtx {
  targets?: BoardTargets | undefined;
  lastMove?: BoardLastMove | null | undefined;
  strengths?: BoardStrengths | undefined;
  /** Рабочий, за которым сейчас решение (Шпион перед боем), — подсвечен на поле. */
  activeWorker?: string | null;
  /** Урок просит раскрыть свиток этого региона. */
  openScroll?: RegionId | undefined;
}

const Ctx = createContext<BoardCtx>({});

/** Ход вытесняет того, кто здесь стоит. */
const isPush = (actions: readonly Action[]) =>
  actions.every(
    (a) =>
      (a.type === 'place' && a.displace) ||
      (a.type === 'executioner' && a.target !== null) ||
      (a.type === 'transfer' && a.to?.displace),
  );

/** Подсветка цели: пульсирующее кольцо, клик — ход, наведение — подсказка. */
function TargetMark({ shape, actions }: { shape: ReactNode; actions: Action[] }) {
  const { targets } = useContext(Ctx);
  if (!targets) return null;
  return (
    <g
      className={`${styles.target} ${isPush(actions) ? styles.push : ''}`}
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

/** Место шага: подсвечено, пока его можно выбрать; выбранное раньше — белым. */
function SpotMark({ spot, shape }: { spot: Spot; shape: (className: string) => ReactNode }) {
  const { targets } = useContext(Ctx);
  const option = targets?.spots[spot];
  const picked = targets?.picked.includes(spot);
  if (!targets || (!option && !picked)) return null;
  return (
    <g
      className={option ? styles.target : undefined}
      onClick={
        option &&
        ((e) => {
          e.stopPropagation();
          targets.onStep(option);
        })
      }
    >
      <title>{option?.action ? targets.hint([option.action]) : option?.label}</title>
      {shape(`${styles.targetRing} ${picked ? styles.picked : ''}`)}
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
      <SpotMark
        spot={`worker:${w.id}`}
        shape={(cls) => <circle cx={cx} cy={cy} r={r + 12} className={cls} fill="transparent" />}
      />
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

/** Название локации на вывеске; замок — слоты закрыты. */
const locTitle = (id: LocationId, obs: Observation) =>
  locName(id) + (obs.blocks.some((b) => b.location === id) ? ' 🔒' : '');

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
  const title = locTitle(id, obs);
  const panel = panelPath(title, x, y, CARD.width, CARD.height);
  const def = LOCATIONS[id];
  // Центры гнёзд слотов внутри карточки (совпадают с вёрсткой .slot в CSS).
  const sockets: [[number, number], [number, number]] = [
    [x + 60, y + 66],
    [x + 60, y + 174],
  ];
  return (
    <g
      data-tour={id}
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
      <path
        d={panel}
        fill="url(#cardFill)"
        fillOpacity={glass ? 0.6 : 1}
        filter="url(#cardShadow)"
      />
      <CardFrame id={id} x={x} y={y} title={title} />
      <Html x={x} y={y} w={CARD.width} h={CARD.height} className={styles.card}>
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
        <g key={i} data-tour={`${id}:${i + 1}`}>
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
      {/* Увеличенная карточка при наведении (без onHover) — только для чтения. */}
      {onHover && (
        <SpotMark
          spot={`location:${id}`}
          shape={(cls) => <path d={panel} className={`${cls} ${styles.wholeCard}`} />}
        />
      )}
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
                  <>
                    <circle
                      cx={sx}
                      cy={sy}
                      r={49}
                      className={styles.targetRing}
                      fill="rgba(255,233,168,0.14)"
                    />
                    {/* Тот же знак, что в свитке региона: стоящий здесь уйдёт в госпиталь. */}
                    {isPush(actions) && (
                      <g transform={`translate(${sx + 34} ${sy - 34})`}>
                        <circle r={19} fill="#c22f3b" stroke="#fff3df" strokeWidth={3.5} />
                        <path d="M0 -10V10M-10 0H10" stroke="#fff3df" strokeWidth={6.5} />
                      </g>
                    )}
                  </>
                }
              />
            )}
            <SpotMark
              spot={`slot:${id}:${i + 1}`}
              shape={(cls) => (
                <circle cx={sx} cy={sy} r={49} className={cls} fill="rgba(255,233,168,0.14)" />
              )}
            />
          </g>
        );
      })}
    </>
  );
}

/**
 * Сила рабочих (⚔) и отдельно бонусы к ней (+): жетоны силы, Склепы, жетон Комиссариата
 * (автор 01.01: раньше ⚔ был суммой, и жетоны читались дважды) — строкой внизу колонки трека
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
      <div className={styles.status} data-tour={`strength:${region}`}>
        {rows.map((r) => (
          <span
            key={`s${r.player}`}
            className={styles.statusPill}
            style={{ background: PLAYER_COLORS[r.player] }}
            title={`Сила рабочих Игрока ${r.player + 1} в регионе. Вместе с бонусами — ${r.strength}`}
          >
            ⚔ {r.workers}
          </span>
        ))}
        {power.map((t) => (
          <span
            key={`p${t.owner}`}
            className={styles.statusPill}
            style={{ borderColor: PLAYER_COLORS[t.owner] }}
            title={`Жетоны силы Игрока ${t.owner + 1}: +${t.count} к силе его рабочих`}
          >
            +{t.count}
          </span>
        ))}
        {rows
          .filter((r) => r.crypts > 0)
          .map((r) => (
            <span
              key={`c${r.player}`}
              className={styles.statusPill}
              style={{ borderColor: PLAYER_COLORS[r.player] }}
              title={`Склепы Игрока ${r.player + 1}: +${r.crypts} за рабочих рядом`}
            >
              +{r.crypts}
              <svg viewBox="-16 -22 32 40" aria-hidden>
                <BuildingGlyph type="crypt" />
              </svg>
            </span>
          ))}
        {commissar !== null && (
          <span
            className={styles.statusPill}
            style={{ borderColor: PLAYER_COLORS[commissar] }}
            title={`Жетон Комиссариата у Игрока ${commissar + 1}: сила за его рабочих в госпитале`}
          >
            +{rows.find((r) => r.player === commissar)?.commissariat ?? 0}
            <b className={styles.hospitalMark}>✚</b>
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

/** Силуэты зданий (В3): крест, дверь и окно — прорези, сквозь них виден фон (автор 01.01). */
const BUILDING_SHAPE: Record<BuildingId, string> = {
  crypt: 'M-14 16V-6A14 14 0 0 1 14 -6V16Z M-2 -14H2V-9H7V-5H2V8H-2V-5H-7V-9H-2Z',
  abbey: 'M-20 16V-2L-8 -12V-22L0 -30L8 -22V-12L20 -2V16Z M-4 16V8A4 4 0 0 1 4 8V16Z',
  shop: 'M-22 -6L-16 -20H16L22 -6H18V16H-18V-6Z M-6 5A6 6 0 1 0 6 5A6 6 0 1 0 -6 5Z',
};

export function BuildingGlyph({
  type,
  ink = '#1b1418',
}: {
  type: BuildingId;
  /** Цвет силуэта (на планшете — светлый, автор 24.11). */
  ink?: string;
}) {
  return <path d={BUILDING_SHAPE[type]} fill={ink} fillRule="evenodd" />;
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
    <g
      data-tour={`plot:${id}`}
      onMouseEnter={() => onHover?.({ kind: 'plot', id })}
      onMouseLeave={() => onHover?.(null)}
    >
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
          <g transform={`translate(${c[0]} ${c[1] + 5}) scale(1.3)`}>
            <BuildingGlyph type={built.type} />
          </g>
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
 * «от–до», пока закрытые жетоны не вскрыты (автор 01.01); в регионе присутствия — фигурка ♜.
 */
function RulerHex({ region, obs }: { region: RegionId; obs: Observation }) {
  const ruler = obs.ruler;
  if (!ruler || !rulerFightsIn(obs, region)) return null;
  const c = STARS[region];
  const r = STAR_R;
  const here = ruler.presence === region;
  const power = rulerPower(obs, region);
  const penalty = here && ruler.decree ? DECREES[ruler.decree].presence : null;
  const title = [
    `Сила Правителя в бою региона: ${power}${ruler.hidden?.[region] === null ? ` (открыто ${ruler.strength[region]}, остальное — закрытые жетоны из мешка, вскроются в бою)` : ''}`,
    here
      ? `Правитель здесь${penalty ? ` — ${presenceText(penalty)}` : ''}${presenceWinVp(penalty) > 0 ? `; 1-е место +${presenceWinVp(penalty)} ПО` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join('; ');
  return (
    <Html x={c[0] - r} y={c[1] - r} w={r * 2} h={r * 2} className={styles.statusWrap}>
      <div
        data-tour={here ? 'ruler' : undefined}
        className={`${styles.rulerHex} ${here ? styles.rulerHexHere : ''}`}
        title={title}
      >
        {here && <span className={styles.rulerHexRook}>♜</span>}
        <span className={styles.rulerHexPower}>{power}</span>
      </div>
    </Html>
  );
}

/** Награда на треке — числа и значки без слов (автор 31.12): «1 ПО или право стройки» → «1 ПО/стройка». */
const rewardIcons = (text: string) =>
  text.replace(/ или /g, '/').replace(/право стройки/g, 'стройка');

/**
 * Трек Процветания региона (п. 126) по наброску автора 01.01: уровни с наградой за 1-е место, под
 * ними — клетки до следующего уровня, ниже — свиток, чем трек поднять.
 */
function ProsperityTrack({ region, obs }: { region: RegionId; obs: Observation }) {
  const box = TRACK_BOXES[region];
  const [open, toggle] = useScroll(region, useContext(Ctx).openScroll === region);
  const value = obs.prosperity[region];
  const level = prosperityLevel(obs, region);
  const from = PROSPERITY.levels[level - 1] ?? 0;
  const next = PROSPERITY.levels[level];
  const color = PALETTE[region];
  const cellsY = box.y + TRACK_TOP + PROSPERITY.levels.length * TRACK_LEVEL_H;
  const bottom = cellsY + TRACK_CELL_H;
  const h = bottom + STATUS_H - box.y;
  const scrollY = box.y + h + 8;
  // Табличка Правителя — под свитком: он её толкает вниз, когда разворачивается (автор 01.01).
  const plateY = scrollY + SCROLL_H + 12;
  const cell = box.w / ((next ?? from + 1) - from);
  const ink = { stroke: INK, strokeWidth: 3, strokeLinejoin: 'round' } as const;
  // Автор 24.11: треки крупнее (TRACK_SCALE) — масштаб от левого верхнего угла колонки.
  return (
    <g
      data-tour={`track:${region}`}
      transform={`translate(${box.x} ${box.y}) scale(${TRACK_SCALE}) translate(${-box.x} ${-box.y})`}
    >
      <TrackSources x={box.x + 3} y={scrollY} open={open} onToggle={toggle} />
      <path
        d={panelPath(regionName(region), box.x, box.y, box.w, h)}
        fill={`url(#track-${region})`}
        filter="url(#cardShadow)"
      />
      {/* Фон названия — того же тона, что строки уровней. */}
      <rect {...signBox(regionName(region), box.x, box.y, box.w)} fill={INK} fillOpacity={0.34} />
      {/* Уровни сверху вниз, как на наброске; нынешний — золотой. */}
      {PROSPERITY.levels
        .map((_, i) => i + 1)
        .reverse()
        .map((n, row) => {
          const y = box.y + TRACK_TOP + row * TRACK_LEVEL_H;
          const now = n === level;
          const r = battleRewardTexts(region, n, obs.config.rules);
          return (
            <g key={n} opacity={now ? 1 : 0.75}>
              <rect
                x={box.x}
                y={y}
                width={box.w}
                height={TRACK_LEVEL_H}
                fill={now ? color.fill : INK}
                fillOpacity={now ? 0.55 : 0.45}
                {...ink}
              />
              <rect
                x={box.x + 3}
                y={y + 3}
                width={TRACK_TAB_W}
                height={TRACK_LEVEL_H - 6}
                rx={10}
                fill={now ? '#f0cf7c' : '#3b3036'}
                {...ink}
              />
              <text
                x={box.x + 3 + TRACK_TAB_W / 2}
                y={y + TRACK_LEVEL_H / 2 + 11}
                textAnchor="middle"
                className={styles.trackNum}
                style={{ fill: now ? INK : '#efe4d2' }}
              >
                {n}
              </text>
              <Html
                x={box.x + TRACK_TAB_W + 10}
                y={y}
                w={box.w - TRACK_TAB_W - 12}
                h={TRACK_LEVEL_H}
                className={styles.marks}
              >
                <span
                  className={styles.boost}
                  title={`Уровень ${n}. Награда за бой: 1-е место — ${r.first}; 2-е место — ${r.second}`}
                >
                  <RichText text={rewardIcons(r.first)} />
                </span>
              </Html>
            </g>
          );
        })}
      {/* Клетки до следующего уровня: дошли до конца — монета уходит на новый ряд. */}
      <g>
        <title>
          {next === undefined
            ? `Процветание ${regionName(region)}: ${value}, высший уровень`
            : `Процветание ${regionName(region)}: ${value}, уровень ${level}. До следующего — ещё ${next - value}`}
        </title>
        {next === undefined ? (
          <>
            <rect
              x={box.x}
              y={cellsY}
              width={box.w}
              height={TRACK_CELL_H}
              fill="#f0cf7c"
              {...ink}
            />
            <text
              x={box.x + box.w / 2}
              y={cellsY + TRACK_CELL_H / 2 + 8}
              textAnchor="middle"
              className={styles.trackTitle}
              style={{ fill: INK }}
            >
              максимум
            </text>
          </>
        ) : (
          <>
            {Array.from({ length: next - from }, (_, i) => (
              <rect
                key={i}
                x={box.x + i * cell}
                y={cellsY}
                width={cell}
                height={TRACK_CELL_H}
                fill={i <= value - from ? color.fill : INK}
                fillOpacity={i <= value - from ? 0.75 : 0.55}
                {...ink}
              />
            ))}
            <TrackCoin x={box.x + (value - from + 0.5) * cell} y={cellsY + TRACK_CELL_H / 2} />
          </>
        )}
      </g>
      {/* Строка силы в бою: тёмный блок под клетками (автор 24.11). */}
      <rect x={box.x} y={bottom} width={box.w} height={STATUS_H} fill={INK} fillOpacity={0.8} />
      <TrackFrame region={region} x={box.x} y={box.y} w={box.w} h={h} title={regionName(region)} />
      <RegionStatus region={region} obs={obs} x={box.x + 4} y={bottom} w={box.w - 8} />
      {obs.ruler?.presence === region && (
        <g
          className={styles.scroll}
          style={{ transform: `translateY(${open ? 0 : -SCROLL_LIFT}px)` }}
        >
          <RulerPlate x={box.x} y={plateY} w={box.w} h={RULER_FLAG_H} />
          <Html x={box.x} y={plateY} w={box.w} h={RULER_FLAG_H} className={styles.statusWrap}>
            <div
              className={styles.rulerFlag}
              data-tour="ruler-plate"
              title={`Правитель стоит здесь в этом раунде. Жетоны силы в бою: ${rulerTokens(
                obs,
                region,
              )
                .map((t) => (t.kind === 'bonus' ? `${t.text} от указа` : t.text))
                .join(
                  ', ',
                )}. Знак «?» вскроется в бою${obs.ruler.decree ? `: ${presenceText(DECREES[obs.ruler.decree].presence)}` : ''}; 1-е место +${presenceWinVp(obs.ruler.decree ? DECREES[obs.ruler.decree].presence : null)} ПО`}
            >
              ♜
              {rulerTokens(obs, region).map((t, i) => (
                <span key={i} className={styles[`ruler_${t.kind}`]}>
                  {t.text}
                </span>
              ))}
            </div>
          </Html>
        </g>
      )}
    </g>
  );
}

function PrestigeTrack({ obs }: { obs: Observation }) {
  const n = PRESTIGE_TRACK.max + 1;
  const cell = PRESTIGE_BOX.w / n;
  return (
    <g data-tour="prestige">
      <PrestigeScroll />
      <Html
        x={PRESTIGE_BOX.x - 60}
        y={PRESTIGE_BOX.y + 24}
        w={52}
        h={52}
        className={`${styles.marks} ${styles.centered}`}
      >
        <Icon name="prestige" size={37} />
      </Html>
      {Array.from({ length: n }, (_, v) => {
        const x = PRESTIGE_BOX.x + v * cell;
        const mark = (PRESTIGE_TRACK.vpMarks as readonly number[]).includes(v);
        const here = obs.players.flatMap((p, pi) =>
          Math.min(p.prestige, PRESTIGE_TRACK.max) === v ? [pi] : [],
        );
        const spots = prestigeSpots(here.length);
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
              <Html
                x={x}
                y={PRESTIGE_BOX.y + 46}
                w={cell}
                h={32}
                className={`${styles.marks} ${styles.centered}`}
              >
                <Icon name="vp" size={24} />
              </Html>
            )}
            {here.map((pi, k) => {
              const { dx, dy, r } = spots[k]!;
              return (
                <PlayerMarker
                  key={pi}
                  player={pi}
                  cx={x + cell / 2 + dx}
                  cy={PRESTIGE_BOX.y + PRESTIGE_BOX.h / 2 + dy}
                  r={r}
                />
              );
            })}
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
  const halfH = (hovered.kind === 'location' ? CARD.height / 2 + TITLE_TOP : HEX_R) * k + 12;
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
  openScroll,
  focus,
}: {
  obs: Observation;
  landscape?: boolean;
  targets?: BoardTargets | undefined;
  lastMove?: BoardLastMove | null | undefined;
  strengths?: BoardStrengths | undefined;
  openScroll?: RegionId | undefined;
  /** Метка `data-tour`, к которой приблизить поле: на телефоне урок говорит о мелких местах. */
  focus?: string | undefined;
}) {
  const hospital = obs.workers.filter((w) => w.position.kind === 'hospital');
  // Фишки в запасе с поля пропадают: следующее появление — выход из запаса (правый край поля).
  forgetWorkers(obs.workers.filter((w) => w.position.kind === 'reserve').map((w) => w.id));
  useEffect(() => markSeeded(), []);
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const { zoom, handlers, controls, focusOn } = useBoardZoom(svgRef);
  useEffect(() => {
    const el = focus && svgRef.current?.querySelector(`[data-tour="${focus}"]`);
    // Гнездо — вместе со всей его локацией.
    focusOn(el ? (el.parentElement?.closest('[data-tour]') ?? el) : null);
    // Только когда сменилась реплика: дальше ученик двигает поле сам.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  // На пейзаже — на острове под нарисованной часовней.
  const hc = landscape ? ([1443, 1605] as const) : ([995 * SX, 1470 + CITY_DY] as const);
  return (
    <Ctx.Provider
      value={{
        targets,
        lastMove,
        strengths,
        openScroll,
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
              <path
                key={l}
                d={panelPath(
                  locTitle(l, obs),
                  LOCATION_CENTERS[l][0] - CARD.width / 2,
                  LOCATION_CENTERS[l][1] - CARD.height / 2,
                  CARD.width,
                  CARD.height,
                )}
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
            <g data-tour="entry">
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
            </g>

            {/* Госпиталь. */}
            <g data-tour="hospital">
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
            </g>

            <PrestigeTrack obs={obs} />
            {REGION_ORDER.map((r) => (
              <SpotMark
                key={`spot-${r}`}
                spot={`region:${r}`}
                shape={(cls) => (
                  <polygon
                    points={points(REGION_AREAS[r])}
                    className={`${cls} ${styles.wholeRegion}`}
                  />
                )}
              />
            ))}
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
        {zoom.k > 1 && (
          <>
            <button type="button" onClick={controls.zoomOut} title="Отдалить">
              −
            </button>
            <button type="button" onClick={controls.reset} title="Всё поле">
              ⤢
            </button>
          </>
        )}
      </div>
    </Ctx.Provider>
  );
}
