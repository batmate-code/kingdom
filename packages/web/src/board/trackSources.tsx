import { PROSPERITY, type RegionId } from '@vampire/data';
import { useEffect, useState, type ReactNode } from 'react';
import { BuildingGlyph } from './BoardSvg';
import styles from './BoardSvg.module.css';
import { box, dash, INK, p, seeded, wobble } from './ink';
import { PAPER } from './prestigeScroll';

/** Размер свитка под треком региона: лист и валик внизу. */
const W = 244;
export const SCROLL_H = 204;
const H = SCROLL_H;
const ROLL = 22;
/** На столько поднимается валик, когда свиток свёрнут: лист уезжает за колонку трека. */
export const SCROLL_LIFT = H - ROLL - 8;

const rnd = seeded('sources');
const SHEET = wobble(
  [
    [4, 0],
    [W - 8, 0],
    [W - 2, H * 0.5],
    [W - 8, H - ROLL / 2],
    [8, H - ROLL / 2],
    [0, H * 0.5],
  ],
  rnd,
  1.4,
  26,
);
const ROD = wobble(box(-4, H - ROLL, W + 4, H), rnd, 1.1, 24);
const WEAR = Array.from({ length: 12 }, (_, i) => {
  const left = i % 2 === 0;
  return dash(left ? 5 : W - 7, 24 + i * 12 + rnd() * 6, (left ? 1 : -1) * (5 + rnd() * 7), 1);
}).join('');

const ROW = 54;

/**
 * Что поднимает трек региона, свитком под ним: здание, вытеснение (п. 126), приход Правителя (п. 165);
 * (x, y) — левый верх. Клик по валику сворачивает и разворачивает свиток.
 */
export function TrackSources({
  x,
  y,
  open,
  onToggle,
}: {
  x: number;
  y: number;
  open: boolean;
  onToggle: () => void;
}) {
  const rows: readonly [number, string, ReactNode][] = [
    [
      PROSPERITY.perBuilding,
      'здание',
      <g key="b" transform="translate(0 1) scale(.95)">
        <BuildingGlyph type="shop" ink={INK} />
      </g>,
    ],
    [
      PROSPERITY.perDisplacement,
      'вытеснение',
      // Рабочий занял гнездо, прежний уходит в госпиталь.
      <g key="d">
        <circle cx={-20} r={12} fill={PAPER.light} stroke={INK} strokeWidth={3} />
        <circle cx={-20} r={7} fill={INK} />
        <path
          d="M -5 0 H 5 M 0 -5 L 6 0 L 0 5"
          fill="none"
          stroke={INK}
          strokeWidth={3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={21} r={12} fill="#a92f3b" stroke={INK} strokeWidth={3} />
        <path d="M 21 -6.5 V 6.5 M 14.5 0 H 27.5" stroke={PAPER.light} strokeWidth={4.5} />
      </g>,
    ],
    [
      PROSPERITY.perRuler,
      'Правитель',
      <g key="r">
        <circle r={19} fill="#74162a" stroke={INK} strokeWidth={3} />
        <circle r={15.5} fill="none" stroke="#e3b95a" strokeWidth={2} />
        <text y={9} textAnchor="middle" fontSize={25} fill="#ffe9a8">
          ♜
        </text>
      </g>,
    ],
  ];
  return (
    <g transform={`translate(${x} ${y})`} stroke="none">
      <g
        className={styles.scroll}
        style={{ transform: `translateY(${open ? 0 : -SCROLL_LIFT}px)` }}
      >
        <g>
          <title>{`Что поднимает трек: +${PROSPERITY.perBuilding} за каждое достроенное здание в регионе, +${PROSPERITY.perDisplacement} за каждое вытеснение в регионе, +${PROSPERITY.perRuler}, когда в регион приходит Правитель из другого региона. Чьё здание и чей рабочий — неважно, трек общий`}</title>
          <path
            d={SHEET}
            fill={PAPER.fill}
            stroke={INK}
            strokeWidth={4.5}
            strokeLinejoin="round"
            filter="url(#cardShadow)"
          />
          <path d={WEAR} stroke={INK} strokeWidth={2} strokeLinecap="round" />
          {rows.map(([plus, word, icon], i) => (
            <g key={word} transform={`translate(0 ${14 + ROW * (i + 0.5)})`}>
              {i > 0 && (
                <path
                  d={`M${p(20, -ROW / 2)}L${p(W - 22, -ROW / 2 + 1)}`}
                  stroke={PAPER.dark}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
              )}
              <text x={11} y={10} className={styles.sourceNum}>
                +{plus}
              </text>
              <g transform="translate(88 0)">{icon}</g>
              <text x={128} y={6} className={styles.sourceWord}>
                {word}
              </text>
            </g>
          ))}
        </g>
        <g
          className={styles.scrollRod}
          role="button"
          tabIndex={0}
          aria-expanded={open}
          aria-label={open ? 'Свернуть свиток' : 'Развернуть свиток'}
          onClick={onToggle}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            onToggle();
          }}
        >
          <title>{open ? 'Свернуть свиток' : 'Что поднимает трек — развернуть свиток'}</title>
          {/* По тонкому валику трудно попасть — зона клика выше и ниже него. */}
          <rect x={-6} y={H - ROLL - 8} width={W + 12} height={ROLL + 18} fill="transparent" />
          <path d={ROD} fill={PAPER.dark} stroke={INK} strokeWidth={4.5} strokeLinejoin="round" />
          <path
            d={dash(4, H - ROLL + 7, W - 8, 0)}
            stroke={PAPER.light}
            strokeWidth={4}
            strokeLinecap="round"
          />
          <path
            d={dash(10, H - 6, W * 0.55, 0) + dash(W * 0.72, H - 6, 30, 0)}
            stroke={INK}
            strokeWidth={2}
          />
        </g>
      </g>
    </g>
  );
}

const OPEN_KEY = 'vampire-open-scrolls';

/**
 * Свитки сначала свёрнуты (автор 01.01); какие развёрнуты — помнит браузер. `shown` — урок говорит
 * о свитке: он раскрывается сам, а потом возвращается, как был.
 */
export function useScroll(region: RegionId, shown: boolean): readonly [boolean, () => void] {
  const [open, setOpen] = useState(() => openScrolls().includes(region));
  useEffect(() => {
    if (!shown) return;
    setOpen(true);
    return () => setOpen(openScrolls().includes(region));
  }, [shown, region]);
  const toggle = () => {
    const rest = openScrolls().filter((r) => r !== region);
    try {
      localStorage.setItem(OPEN_KEY, [...rest, ...(open ? [] : [region])].join(' '));
    } catch {
      // Хранилище закрыто — свиток просто не запомнится.
    }
    setOpen(!open);
  };
  return [open, toggle];
}

function openScrolls(): string[] {
  try {
    return (localStorage.getItem(OPEN_KEY) ?? '').split(' ').filter(Boolean);
  } catch {
    return [];
  }
}
