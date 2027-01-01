import { LOCATIONS, PLOTS, PROSPERITY, REGION_ORDER, type LocationId } from '@vampire/data';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FRAME_VARS, PLAYER_FRAMES } from '../panelFrame';
import { PLAYER_COLORS } from '../players';
import { CardFrame, Socket, TrackFrame } from './cardFrame';
import { PlotGround } from './plotArt';
import { PrestigePennant, PrestigeScroll } from './prestigeScroll';
import { RulerPlate, RulerSeat } from './rulerSeat';
import { SCROLL_LIFT, TrackSources } from './trackSources';

describe('Рисунки поля', () => {
  it('каждый участок рисуется без битых координат', () => {
    const html = renderToStaticMarkup(
      <svg>
        {PLOTS.map((plot) => (
          <PlotGround key={plot.id} id={plot.id} region={plot.region} cx={0} cy={0} owner="#0ff" />
        ))}
      </svg>,
    );
    expect(html.match(/#0ff/g)).toHaveLength(PLOTS.length);
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('у каждой локации рамка и гнёзда рисуются без битых координат', () => {
    for (const id of Object.keys(LOCATIONS) as LocationId[]) {
      const html = renderToStaticMarkup(
        <svg>
          <CardFrame id={id} x={0} y={0} />
          <CardFrame id={id} x={0} y={0} title="Вывеска" />
          <Socket id={id} slot={0} cx={0} cy={0} colors={[]} />
          <Socket id={id} slot={1} cx={0} cy={0} colors={['#f00', '#0f0']} />
        </svg>,
      );
      expect(html).toContain('#f00');
      expect(html.match(/Вывеска<\/text>/g)).toHaveLength(1);
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('место Правителя с короной и без неё рисуется по-разному и без битых координат', () => {
    const [plain, crowned] = [false, true].map((e) =>
      renderToStaticMarkup(<RulerSeat x={0} y={0} crowned={e} />),
    );
    expect(plain).not.toMatch(/NaN|undefined/);
    expect(crowned).not.toMatch(/NaN|undefined/);
    expect(plain).not.toBe(crowned);
  });

  it('на треке показано, что его поднимает: здание и вытеснение', () => {
    const draw = (open: boolean) =>
      renderToStaticMarkup(
        <svg>
          <TrackSources x={0} y={0} open={open} onToggle={() => undefined} />
        </svg>,
      );
    const html = draw(true);
    expect(html).toContain('translateY(0px)');
    expect(draw(false)).toContain(`translateY(-${SCROLL_LIFT}px)`);
    expect(html).toContain('здание</text>');
    expect(html).toContain('вытеснение</text>');
    expect(html).toContain('Правитель</text>'); // п. 165
    expect(html).toContain(`+${PROSPERITY.perBuilding} за каждое достроенное здание`);
    expect(html).toContain(`+${PROSPERITY.perDisplacement} за каждое вытеснение`);
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('рамки треков и табличка Правителя рисуются без битых координат', () => {
    const html = renderToStaticMarkup(
      <svg>
        {REGION_ORDER.map((r) => (
          <TrackFrame key={r} region={r} x={0} y={0} w={200} h={512} />
        ))}
        <RulerPlate x={0} y={0} w={200} h={56} />
      </svg>,
    );
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('рамки панели игроков: у каждого цвета своя, без битых координат', () => {
    // Игроки, Правитель, окна трёх регионов и общая рамка окна.
    const frames = [...PLAYER_FRAMES, ...Object.values(FRAME_VARS)];
    expect(new Set(frames).size).toBe(PLAYER_COLORS.length + 5);
    expect(frames.join('')).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('свиток престижа и вымпелы отметок рисуются без битых координат', () => {
    const html = renderToStaticMarkup(
      <svg>
        <PrestigeScroll />
        <PrestigePennant x={0} w={46} />
      </svg>,
    );
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });
});
