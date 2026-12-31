import { describe, expect, it } from 'vitest';
import {
  BUILDINGS,
  CHARACTERS,
  CHARACTER_ORDER,
  COMBAT_TOKENS,
  LOCATIONS,
  LOCATION_ORDER,
  LOCATION_PROFESSION_TOKENS,
  PLOTS,
  REGION_ORDER,
  UPKEEP_TIERS,
} from './index';

describe('данные правил согласованы', () => {
  it('10 локаций: Лес 3, Долина 3, Город 4', () => {
    expect(LOCATION_ORDER).toHaveLength(10);
    expect(new Set(LOCATION_ORDER).size).toBe(10);
    const byRegion = REGION_ORDER.map(
      (r) => LOCATION_ORDER.filter((l) => LOCATIONS[l].region === r).length,
    );
    expect(byRegion).toEqual([3, 3, 4]);
  });

  it('бои идут в порядке Лес → Долина → Город', () => {
    expect(REGION_ORDER).toEqual(['forest', 'valley', 'city']);
  });

  it('жетонов профессий локаций 10, по 2 каждой профессии', () => {
    expect(LOCATION_PROFESSION_TOKENS).toHaveLength(LOCATION_ORDER.length);
    for (const p of new Set(LOCATION_PROFESSION_TOKENS)) {
      expect(LOCATION_PROFESSION_TOKENS.filter((t) => t === p)).toHaveLength(2);
    }
  });

  it('участков по 6 на регион (автор 23.11), соседние локации — из того же региона', () => {
    for (const r of REGION_ORDER) {
      const plots = PLOTS.filter((p) => p.region === r);
      expect(plots).toHaveLength(6);
      for (const plot of plots) {
        for (const loc of plot.adjacent) expect(LOCATIONS[loc].region).toBe(r);
        // Доплата только у двойных участков Леса и Долины; в Городе участки бесплатны.
        const paid = plot.adjacent.length === 2 && r !== 'city';
        expect(Object.keys(plot.surcharge).length > 0).toBe(paid);
      }
    }
  });

  it('в колоде 34 персонажа (автор 24.11: новые карты и пересмотр содержания): 0/1/2/3 — 6/12/10/6', () => {
    const all = CHARACTER_ORDER.map((id) => CHARACTERS[id]);
    expect(all).toHaveLength(34);
    const counts = [0, 1, 2, 3].map((u) => all.filter((c) => c.upkeep === u).length);
    expect(counts).toEqual([6, 12, 10, 6]);
    for (const c of all) expect(UPKEEP_TIERS.some((t) => t.upkeep === c.upkeep)).toBe(true);
  });

  it('набор жетонов боя — Пустышка и 4 жетона, Манёвр на два варианта (автор 11.12, п. 116)', () => {
    // «Знамя» (п. 137) — режим Манёвра, в наборе его нет.
    const tokens = Object.values(COMBAT_TOKENS).filter((t) => t.count > 0);
    const shared = tokens.filter((t) => t.sharesWith).length;
    expect(tokens.length - shared / 2).toBe(5);
    expect(COMBAT_TOKENS.retreat.sharesWith).toBe('reinforce');
    expect(COMBAT_TOKENS.reinforce.sharesWith).toBe('retreat');
  });

  it('цены зданий по ответам автора', () => {
    expect(BUILDINGS.shop.cost).toEqual({ gold: 3, ore: 1 });
    expect(BUILDINGS.crypt.prestige).toEqual([1, 3, 5]);
  });
});
