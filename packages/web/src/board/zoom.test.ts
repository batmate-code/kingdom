import { describe, expect, it } from 'vitest';
import { LOCATION_ORDER } from '@vampire/data';
import { CARD, LOCATION_CENTERS, VIEW } from './geometry';
import { MAX_ZOOM, NO_ZOOM, clampZoom, cssBetween, panBy, screenOf, zoomAt, zoomTo } from './zoom';

describe('Зум поля', () => {
  // Экран телефона стоя: поле вписано по ширине, сверху и снизу — пустые полосы.
  const scr = screenOf(390, 600);

  it('приближение держит точку под пальцем на месте', () => {
    const p = { x: 1500, y: 900 };
    const z = zoomAt(NO_ZOOM, 2, p.x, p.y, scr);
    expect(z.k).toBe(2);
    expect(z.k * p.x + z.x).toBeCloseTo(p.x);
  });

  it('не дальше всего поля и не ближе MAX_ZOOM', () => {
    expect(zoomAt(NO_ZOOM, 0.5, 100, 100, scr)).toEqual(NO_ZOOM);
    expect(zoomAt(NO_ZOOM, 100, 100, 100, scr).k).toBe(MAX_ZOOM);
  });

  it('урок приближает локацию: она целиком на экране и читается', () => {
    for (const id of LOCATION_ORDER) {
      const [cx, cy] = LOCATION_CENTERS[id];
      const x = cx - CARD.width / 2;
      const y = cy - CARD.height / 2;
      const z = zoomTo({ x, y, ...CARD }, scr);
      expect(z.k * CARD.width * scr.s).toBeGreaterThan(0.4 * 390);
      expect(z.k * x + z.x).toBeGreaterThanOrEqual(scr.x0);
      expect(z.k * (x + CARD.width) + z.x).toBeLessThanOrEqual(scr.x1);
      expect(z.k * y + z.y).toBeGreaterThanOrEqual(scr.y0);
      expect(z.k * (y + CARD.height) + z.y).toBeLessThanOrEqual(scr.y1);
    }
  });

  it('сдвиг не уводит край поля внутрь экрана', () => {
    const z = panBy(zoomAt(NO_ZOOM, 3, 0, 0, scr), 10_000, 10_000, scr);
    expect(z.x).toBeLessThanOrEqual(scr.x0);
    expect(z.x + z.k * VIEW.width).toBeGreaterThanOrEqual(scr.x1);
  });

  it('поле уже экрана — по центру видимой области', () => {
    const z = clampZoom({ k: 1.2, x: 999, y: 0 }, scr);
    // По высоте приближенное поле всё ещё ниже экрана — стоит по центру.
    expect(z.y + (z.k * VIEW.height) / 2).toBeCloseTo((scr.y0 + scr.y1) / 2);
  });

  it('картинка во время жеста стоит там же, где потом нарисуется поле', () => {
    const from = zoomAt(NO_ZOOM, 2, 1200, 800, scr);
    const to = panBy(zoomAt(from, 1.5, 900, 700, scr), 40, -25, scr);
    const m = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(cssBetween(from, to, scr));
    const [bx, by, r] = (m?.slice(1) ?? []).map(Number) as [number, number, number];
    // Точка поля q: на экране (от угла поля) s·(k·q + t − x0).
    const screen = (z: typeof from, q: number, t: 'x' | 'y') =>
      scr.s * (z.k * q + z[t] - (t === 'x' ? scr.x0 : scr.y0));
    for (const q of [0, 500, 2900]) {
      expect(r * screen(from, q, 'x') + bx).toBeCloseTo(screen(to, q, 'x'));
      expect(r * screen(from, q, 'y') + by).toBeCloseTo(screen(to, q, 'y'));
    }
  });
});
