import type { LocationId, RegionId } from '@vampire/data';

/**
 * Геометрия поля по картону автора (docs/images/board.jpg, 2000 × 1670), в единицах viewBox.
 * Только интерфейс: числа правил берутся из @vampire/data.
 *
 * Поле растянуто по горизонтали в SX раз (решение автора А1, 22.11: пропорции под экран ≈1,45:1).
 * Координаты ниже записаны в исходной сетке картона и проходят через sx(); размеры карточек,
 * участков и шрифтов не растягиваются — между элементами просто становится больше места.
 */
export const SX = 1.45;

export type Pt = readonly [number, number];

/**
 * Город выше на CITY_DY (решение автора 22.11: четырём локациям было тесно): контур Города
 * растягивается по вертикали, всё ниже Города (Лес, Долина, Госпиталь, река, треки, престиж)
 * сдвигается вниз на CITY_DY. Координаты в таблицах — по-прежнему в сетке картона.
 */
export const CITY_DY = 110;
const CITY_K = (905 + CITY_DY) / 905;

/** Точка ниже Города: сдвиг вниз. */
export function dn([x, y]: Pt): Pt {
  return [x, y + CITY_DY];
}

/** Точка из сетки картона → координаты поля. */
export function sx([x, y]: Pt): Pt {
  return [x * SX, y];
}

/** Применить f к каждому значению таблицы, сохранив ключи. */
function mapValues<K extends string, V, W>(table: Record<K, V>, f: (v: V) => W): Record<K, W> {
  const out = {} as Record<K, W>;
  for (const k of Object.keys(table) as K[]) out[k] = f(table[k]);
  return out;
}

const mapPts = <K extends string>(t: Record<K, readonly Pt[]>) => mapValues(t, (v) => v.map(sx));
const mapPt = <K extends string>(t: Record<K, Pt>) => mapValues(t, sx);

/** Трек престижа внизу (решение автора А3: выше прежнего). */
export const PRESTIGE_BOX = { x: 70 * SX, y: 1612 + CITY_DY, w: 1902 * SX, h: 100 } as const;

/** Фишки в делении трека престижа, от его середины: одна — крупная, больше — по две в ряд, без нахлёста. */
export function prestigeSpots(count: number): { dx: number; dy: number; r: number }[] {
  if (count === 1) return [{ dx: 0, dy: 15, r: 14 }];
  const r = 10;
  const step = 22;
  const rows = Math.ceil(count / 2);
  return Array.from({ length: count }, (_, k) => {
    const row = Math.floor(k / 2);
    const inRow = Math.min(2, count - row * 2);
    return {
      dx: ((k % 2) - (inRow - 1) / 2) * step,
      dy: 16 + (row - (rows - 1) / 2) * step,
      r,
    };
  });
}

export const VIEW = { width: 2000 * SX, height: PRESTIGE_BOX.y + PRESTIGE_BOX.h + 10 } as const;

/** Контуры регионов — неровные, как на картоне. */
const SHAPES_RAW: Record<RegionId | 'hospital', readonly Pt[]> = {
  city: [
    [243, 45],
    [430, 8],
    [1410, 2],
    [1745, 40],
    [1745, 330],
    [1675, 590],
    [1405, 592],
    [1340, 650],
    [1070, 905],
    [915, 905],
    [620, 590],
    [400, 560],
    [325, 500],
  ],
  // Верхний край Леса — ниже реки и стены Города (раньше заходил на Город после сглаживания).
  forest: [
    [300, 640],
    [420, 612],
    [640, 655],
    [945, 990],
    // Край у Госпиталя — зеркало края Долины относительно x = 1000 (без перекоса).
    [940, 1240],
    [860, 1420],
    [790, 1590],
    [120, 1585],
    [60, 1265],
    [100, 1000],
    [165, 760],
    [235, 700],
  ],
  valley: [
    [1350, 648],
    [1535, 632],
    [1820, 720],
    [1900, 1000],
    [1940, 1280],
    [1830, 1440],
    [1840, 1520],
    [1660, 1590],
    [1210, 1590],
    [1140, 1420],
    [1060, 1240],
    [1050, 975],
  ],
  hospital: [
    [920, 1228],
    [1100, 1240],
    [1140, 1460],
    [1210, 1585],
    [795, 1580],
    [880, 1455],
  ],
};

export const REGION_SHAPES: Record<RegionId | 'hospital', readonly Pt[]> = mapPts({
  city: SHAPES_RAW.city.map(([x, y]): Pt => [x, y * CITY_K]),
  forest: SHAPES_RAW.forest.map(dn),
  valley: SHAPES_RAW.valley.map(dn),
  hospital: SHAPES_RAW.hospital.map(dn),
});

/** Центры карточек локаций. */
export const LOCATION_CENTERS: Record<LocationId, Pt> = mapPt({
  // Город (автор 31.12): ряд с небольшим зигзагом, чтобы все четыре локации стояли внутри стен.
  // Все 6 участков Города — между парами локаций, связи не пересекаются.
  underground: [338, 359],
  commissariat: [1610, 359],
  chancery: [766, 409],
  cityHall: [1193, 504],
  mine: dn([520, 874]),
  lair: dn([740, 1214]),
  witchCircle: dn([296, 1394]),
  market: dn([1467, 884]),
  tavern: dn([1617, 1210]),
  mass: dn([1310, 1379]),
});

/** Карточка локации (крупнее для читаемости на ноутбуке, 22.11). */
export const CARD = { width: 400, height: 236 } as const; // ниже на строку названия: оно на вывеске (01.01)

/**
 * Центры гексов участков (id из PLOTS). Подобраны так, чтобы от каждой карточки локации был зазор
 * не меньше 50 — пунктир связи виден (22.11).
 */
export const PLOT_CENTERS: Record<string, Pt> = mapPt({
  'city-underground-commissariat': [1004, 129],
  'city-underground-chancery': [552, 360],
  'city-chancery-commissariat': [1226, 268],
  'city-underground-cityHall': [752, 620],
  'city-commissariat-cityHall': [1407, 440],
  'city-chancery-cityHall': [979, 425],
  'forest-mine': dn([293, 775]),
  'forest-mine-lair': dn([757, 940]),
  'forest-mine-witchCircle': dn([290, 1060]),
  'forest-witchCircle': dn([528, 1490]),
  'forest-lair': dn([760, 1450]),
  'forest-lair-witchCircle': dn([514, 1225]),
  'valley-market': dn([1231, 915]),
  'valley-market-tavern': dn([1703, 940]),
  'valley-mass': dn([1139, 1097]),
  'valley-mass-tavern': dn([1553, 1430]),
  'valley-mass-market': dn([1268, 1112]),
  'valley-tavern': dn([1715, 1470]),
});

/** Длинные связи Города идут в угол карточки: в середину они прошли бы под соседней. */
const LINK_CORNERS: Record<string, Partial<Record<LocationId, Pt>>> = {
  'city-underground-commissariat': { underground: [1, -1], commissariat: [-1, -1] },
  'city-chancery-commissariat': { chancery: [1, -1] },
  'city-underground-cityHall': { underground: [1, 1] },
};

/** Где дорожка от участка приходит к локации: в середину карточки или в её угол. */
export function linkEnd(plot: string, location: LocationId): Pt {
  const [x, y] = LOCATION_CENTERS[location];
  const [dx, dy] = LINK_CORNERS[plot]?.[location] ?? [0, 0];
  return [x + dx * (CARD.width / 2 - 14), y + dy * (CARD.height / 2 - 14)];
}

export const HEX_R = 58;

/** Радиус шестиугольника звезды региона. */
export const STAR_R = 76;

/** Звёзды регионов — в середине пространства между локациями своего региона. */
export const STARS: Record<RegionId, Pt> = mapPt({
  // Гербом на стене, прямо над воротами и плашкой входа.
  city: [988, 700],
  forest: dn([441, 1105]),
  valley: dn([1394, 1118]),
});

/** Регионы на арте поля: по ним кликают, когда выбирают регион целиком. */
export const REGION_AREAS: Record<RegionId, readonly Pt[]> = {
  city: REGION_SHAPES.city,
  forest: REGION_SHAPES.forest,
  valley: REGION_SHAPES.valley,
};

/** Треки регионов: левый верхний угол и ширина колонки. */
export const TRACK_BOXES: Record<RegionId, { x: number; y: number; w: number }> = {
  // Обе правые колонки — одна под другой; верх ниже кнопки панели игроков.
  city: { x: 2589, y: 154, w: 250 },
  // Снизу — место под развёрнутый свиток и табличку Правителя.
  forest: { x: 20, y: 574 + CITY_DY, w: 250 },
  valley: { x: 2589, y: 790 + CITY_DY, w: 250 },
};

/** Плашка «вход в Город» (с подписью «Вход»), под нарисованными воротами. */
export const CITY_ENTRY_BOX = { x: 988 * SX - 125, y: 884, w: 250, h: 76 } as const;

export function points(shape: readonly Pt[]): string {
  return shape.map(([x, y]) => `${x},${y}`).join(' ');
}

/** Вершины шестиугольника с острыми боками (как на картоне). */
export function hexPoints([cx, cy]: Pt, r: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

/** Пятиконечная звезда. */
export function starPoints([cx, cy]: Pt, r: number): string {
  return Array.from({ length: 10 }, (_, i) => {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (Math.PI / 5) * i;
    return `${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}
