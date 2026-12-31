import type { LocationDef, LocationId, PlotDef, RegionDef, RegionId, Resources } from './types';
import { LOCATION_PARAMS } from './effects';

/** Регионы в порядке боёв: Лес → Долина → Город. */
export const REGIONS: readonly RegionDef[] = [
  { id: 'forest', name: 'Лес' },
  { id: 'valley', name: 'Долина' },
  { id: 'city', name: 'Город' },
];

export const REGION_ORDER: readonly RegionId[] = REGIONS.map((r) => r.id);

export const LOCATIONS: Readonly<Record<LocationId, LocationDef>> = {
  mine: {
    id: 'mine',
    name: 'Рудник',
    region: 'forest',
    slots: [
      { kind: 'gain', gain: { gold: 3 } },
      { kind: 'gain', gain: { gold: 2 } }, // п. 131: снова 2 золота (п. 121 — была 1 руда)
    ],
  },
  witchCircle: {
    id: 'witchCircle',
    name: 'Ведьмин круг',
    region: 'forest',
    slots: [
      { kind: 'gain', gain: { blood: 3 } },
      { kind: 'gain', gain: { blood: 2 } },
    ],
  },
  lair: {
    id: 'lair',
    name: 'Логово',
    region: 'forest',
    slots: [
      { kind: 'gain', gain: { ore: 1 } },
      // Ответ автора (22.11): 4 крови → 1 руда + копилка (OQ-46: обмен один раз).
      { kind: 'lairStash', bloodPerOre: 3, maxExchanges: 1 }, // автор 24.11: 3 крови (было 4)
    ],
  },
  mass: {
    id: 'mass',
    name: 'Месса',
    region: 'valley',
    slots: [
      // Автор 23.11: один обмен 2 → 5 и один обмен 1 → 2, в любую сторону (золото ↔ кровь).
      { kind: 'mass', unit: 2, rate: 5, maxTimes: 1 }, // п. 121: 2 → 5 (24.11 было 6)
      // Автор 24.11: второй слот — 1 руда → 2 жетона силы в любой регион (было 1 жетон бесплатно).
      { kind: 'powerToken', count: 2, cost: { ore: 1 } },
    ],
  },
  market: {
    id: 'market',
    name: 'Рынок',
    region: 'valley',
    slots: [
      // Автор 23.11: 2 руды за 2 (или 3) золота/крови в любом соотношении, продажи руды нет.
      { kind: 'market', ore: 2, buyCost: 2, sellGain: null },
      { kind: 'gain', gain: { compromat: LOCATION_PARAMS.marketCompromat } }, // п. 122
    ],
  },
  tavern: {
    id: 'tavern',
    name: 'Таверна',
    region: 'valley',
    slots: [{ kind: 'tavernSwap' }, { kind: 'gain', gain: { gold: 1, blood: 1 } }],
  },
  chancery: {
    id: 'chancery',
    name: 'Канцелярия',
    region: 'city',
    slots: [
      // П. 126: до 2 обменов (повторять можно); 2-й слот — право стройки за компромат.
      {
        kind: 'chancery',
        maxActions: LOCATION_PARAMS.chanceryActions,
        exchanges: LOCATION_PARAMS.chanceryExchanges,
      },
      { kind: 'chanceryBuild', cost: LOCATION_PARAMS.chanceryBuildCost },
    ],
  },
  underground: {
    id: 'underground',
    name: 'Подполье',
    region: 'city',
    slots: [
      // Автор 23.11: копирование бесплатно (было 1 золото).
      // Автор 24.11: первый слот копирует только Лес и Долину; второй — компромат → ПО (п. 126).
      { kind: 'copy', goldCost: 0, scope: ['forest', 'valley'] },
      { kind: 'buyVp', ...LOCATION_PARAMS.undergroundVp },
    ],
  },
  commissariat: {
    id: 'commissariat',
    name: 'Комиссариат',
    region: 'city',
    slots: [
      { kind: 'commissariatToken' },
      { kind: 'buyVp', ...LOCATION_PARAMS.commissariatVp }, // п. 132 (было — возврат из госпиталя, п. 121)
    ],
  },
  cityHall: {
    id: 'cityHall',
    name: 'Ратуша',
    region: 'city',
    slots: [
      // П. 136: возврат сброшенных жетонов боя; переход после пасов.
      { kind: 'recallTokens', max: LOCATION_PARAMS.recallTokens },
      { kind: 'transfer' },
    ],
  },
};

/** Порядок локаций для раздачи жетонов профессий и перечисления действий. */
export const LOCATION_ORDER: readonly LocationId[] = [
  'mine',
  'witchCircle',
  'lair',
  'mass',
  'market',
  'tavern',
  'chancery',
  'underground',
  'commissariat',
  'cityHall',
];

/** Вход в Город: цена (п. 126 — треков влияния и подорожаний по ним больше нет). */
export const CITY_ENTRY = { base: 1 } as const;

/** Вход в Город (cityEntryResource=mixed): база платится кровью, надбавка указа — золотом. */
export const CITY_ENTRY_MIXED = { base: 'blood', raise: 'gold' } as const;

/** Престиж: трек до max, по 1 ПО на каждой отметке. */
// Автор 24.11: трек до 58 (максимум за партию).
export const PRESTIGE_TRACK = {
  max: 58,
  vpMarks: [3, 6, 10, 15, 20, 26, 33, 40, 48, 53, 58],
} as const;

const forestSurcharge = { gold: 2 };
const valleySurcharge = { gold: 2 };

/**
 * Доплата за двойной участок по региону вместо картонной (PLOTS) — правило автора по умолчанию
 * (переключатель plotSurcharge=ore; 'base' возвращает доплату из PLOTS).
 */
export const PLOT_SURCHARGE_VARIANTS = {
  // Город: двойные участки бесплатны (автор 23.11), у них нет доплаты и на картоне.
  ore: { forest: { ore: 1 }, valley: { ore: 1 }, city: {} },
} as const satisfies Record<string, Record<RegionId, Partial<Resources>>>;

/**
 * Правило автора (22.11, massBloodToGold=weak, по умолчанию): обмен крови на золото в Мессе на столько
 * золота хуже за единицу (1 → 2 в первом слоте, 1 → 1 во втором); золото → кровь без изменений.
 */
export const MASS_WEAK_BLOOD_TO_GOLD_PENALTY = 1;

/**
 * Доплата за участок на выбор игрока вместо доплаты по plotSurcharge (id участка → варианты).
 * Сейчас пусто: выбор у Таверны–Рынка отменён автором 23.11 (п. 22), доплата там — руда.
 */
export const PLOT_SURCHARGE_CHOICES: Readonly<Record<string, readonly Partial<Resources>[]>> = {};

/**
 * Участки под здания: по 6 на регион (автор 23.11).
 * В Городе все участки двойные и бесплатные; в Лесу и Долине доплата двойных — по plotSurcharge.
 */
export const PLOTS: readonly PlotDef[] = [
  { id: 'forest-mine', region: 'forest', adjacent: ['mine'], surcharge: {} },
  { id: 'forest-witchCircle', region: 'forest', adjacent: ['witchCircle'], surcharge: {} },
  { id: 'forest-lair', region: 'forest', adjacent: ['lair'], surcharge: {} },
  {
    id: 'forest-mine-lair',
    region: 'forest',
    adjacent: ['mine', 'lair'],
    surcharge: forestSurcharge,
  },
  {
    id: 'forest-mine-witchCircle',
    region: 'forest',
    adjacent: ['mine', 'witchCircle'],
    surcharge: forestSurcharge,
  },
  {
    id: 'forest-lair-witchCircle',
    region: 'forest',
    adjacent: ['lair', 'witchCircle'],
    surcharge: forestSurcharge,
  },
  { id: 'valley-market', region: 'valley', adjacent: ['market'], surcharge: {} },
  { id: 'valley-mass', region: 'valley', adjacent: ['mass'], surcharge: {} },
  { id: 'valley-tavern', region: 'valley', adjacent: ['tavern'], surcharge: {} },
  {
    id: 'valley-market-tavern',
    region: 'valley',
    adjacent: ['market', 'tavern'],
    surcharge: valleySurcharge,
  },
  {
    id: 'valley-mass-tavern',
    region: 'valley',
    adjacent: ['mass', 'tavern'],
    surcharge: valleySurcharge,
  },
  {
    id: 'valley-mass-market',
    region: 'valley',
    adjacent: ['mass', 'market'],
    surcharge: valleySurcharge,
  },
  {
    id: 'city-underground-chancery',
    region: 'city',
    adjacent: ['underground', 'chancery'],
    surcharge: {},
  },
  {
    id: 'city-underground-commissariat',
    region: 'city',
    adjacent: ['underground', 'commissariat'],
    surcharge: {},
  },
  {
    id: 'city-underground-cityHall',
    region: 'city',
    adjacent: ['underground', 'cityHall'],
    surcharge: {},
  },
  {
    id: 'city-chancery-commissariat',
    region: 'city',
    adjacent: ['chancery', 'commissariat'],
    surcharge: {},
  },
  {
    id: 'city-chancery-cityHall',
    region: 'city',
    adjacent: ['chancery', 'cityHall'],
    surcharge: {},
  },
  {
    id: 'city-commissariat-cityHall',
    region: 'city',
    adjacent: ['commissariat', 'cityHall'],
    surcharge: {},
  },
];
