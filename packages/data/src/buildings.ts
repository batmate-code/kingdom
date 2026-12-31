import type { BuildingDef, BuildingId } from './types';

export const BUILDINGS: Readonly<Record<BuildingId, BuildingDef>> = {
  crypt: {
    id: 'crypt',
    name: 'Склеп',
    cost: { gold: 2 },
    prestige: [1, 3, 5],
  } /* п. 134: было 1/3/8 */,
  abbey: { id: 'abbey', name: 'Аббатство', cost: { gold: 4 }, prestige: [4, 4, 4] },
  shop: { id: 'shop', name: 'Торговая лавка', cost: { gold: 3, ore: 1 }, prestige: [5, 2, 5] },
};

/** Порядок перечисления типов зданий в действиях. */
export const BUILDING_ORDER: readonly BuildingId[] = ['crypt', 'abbey', 'shop'];

/** Не больше стольких зданий каждого типа у одного игрока. */
export const MAX_BUILDINGS_PER_TYPE = 3;

/** Автор 23.11: сила жетона Комиссариата за каждого рабочего в госпитале (любого игрока). */
export const COMMISSARIAT_STRENGTH_PER_WORKER = 2; // п. 121 (было 1; автор 24.11 снижал с 2)

export const BUILDING_EFFECTS = {
  /** Склеп: +1 к силе за каждый свой Склеп рядом с локацией, где стоит твой рабочий. */
  cryptStrength: 1,
  /** Аббатство: кровь владельцу за каждое вытеснение из соседней локации. */
  abbeyBloodPerDisplacement: 2,
  /** Лавка: золото владельцу, когда чужой рабочий приходит в соседнюю локацию. */
  shopGoldPerVisit: 1,
} as const;
