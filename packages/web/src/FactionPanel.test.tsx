import { FACTION_ORDER, FACTIONS } from '@vampire/data';
import { describe, expect, it } from 'vitest';
import { starLines } from './FactionPanel';

describe('Созвездие открытого апгрейда', () => {
  it('у каждого апгрейда линии соединяют все звёзды без лишних', () => {
    for (const { constellation, name } of FACTION_ORDER.flatMap((f) => FACTIONS[f].upgrades)) {
      const stars = constellation.flatMap((row, y) =>
        [...row].flatMap((ch, x) => (ch === 'O' ? [[x, y] as const] : [])),
      );
      const lines = starLines(stars);
      expect(lines, name).toHaveLength(stars.length - 1);
      expect(new Set(lines.flat()).size, name).toBe(stars.length);
    }
  });

  it('соединяет ближайшие звёзды: «Казна» — одной ломаной, без длинной линии через узор', () => {
    const lines = starLines([
      [2, 0],
      [0, 1],
      [2, 1],
      [1, 2],
    ]);
    expect(lines.map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1])).every((d) => d < 1.5)).toBe(
      true,
    );
  });
});
