import { GAME, PRESTIGE_TRACK } from '@vampire/data';
import { expect, it } from 'vitest';
import { PRESTIGE_BOX, prestigeSpots } from './geometry';

it('фишки на треке престижа не перекрываются и не выходят за деление', () => {
  const half = PRESTIGE_BOX.w / (PRESTIGE_TRACK.max + 1) / 2;
  for (let count = 1; count <= GAME.maxPlayers; count++) {
    const spots = prestigeSpots(count);
    expect(spots).toHaveLength(count);
    spots.forEach((a, i) => {
      expect(Math.abs(a.dx) + a.r).toBeLessThan(half);
      expect(Math.abs(a.dy) + a.r).toBeLessThan(PRESTIGE_BOX.h / 2);
      for (const b of spots.slice(i + 1))
        expect(Math.hypot(a.dx - b.dx, a.dy - b.dy)).toBeGreaterThanOrEqual(a.r + b.r);
    });
  }
});
