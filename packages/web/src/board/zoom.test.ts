import { describe, expect, it } from 'vitest';
import { VIEW } from './geometry';
import { MAX_ZOOM, NO_ZOOM, clampZoom, panBy, screenOf, zoomAt } from './zoom';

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
});
