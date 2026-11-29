import type { BuildingId, ProfessionId, RegionId } from './types';

/**
 * Квесты компромата (эксперимент автора 29.11, переключатель `kompromatQuests`).
 * Каждая единица компромата — карта с квестом из трёх уровней. Карту можно потратить как компромат,
 * оставить как квест или в конце партии вложить в чужой квест как улучшение.
 *
 * Пул — черновые моки автора (docs/kompromat/quests.txt): тексты, условия и награды будут меняться.
 * Квест — только данные: текст и условие каждого уровня; проверяет условия @vampire/core.
 */

export type QuestCardId = string;
export type QuestTier = 1 | 2 | 3;

/** Какие здания считаются: тип, «обычные» (Склеп, Аббатство, Лавка), монументы или любые. */
export type QuestBuildingFilter = BuildingId | 'regular' | 'monument' | 'any';

/** Число регионов: конкретное или «во всех». */
export type QuestRegionCount = number | 'all';

export interface QuestRange {
  min?: number;
  max?: number;
}

/** Условие уровня квеста. Проверяется в конце партии по итоговому состоянию. */
export type QuestCondition =
  /**
   * Свои здания по фильтру, не меньше `min`:
   * total — всего; inRegion — в регионе `region`; oneRegion — хотя бы в одном регионе;
   * eachRegion — в каждом регионе; regionsWithAny — регионов, где есть хоть одно такое здание.
   */
  | {
      kind: 'buildings';
      of: QuestBuildingFilter;
      min: number;
      per: 'total' | 'inRegion' | 'oneRegion' | 'eachRegion' | 'regionsWithAny';
      region?: RegionId;
    }
  /** Обычные здания: не меньше `distinct` разных типов и/или не меньше `eachMin` каждого типа. */
  | { kind: 'buildingTypes'; distinct?: number; eachMin?: number }
  /** Монументы: хотя бы один; `both` — и Шпиль, и Обелиск; `sameRegion` — оба в одном регионе. */
  | { kind: 'monuments'; both: boolean; sameRegion: boolean }
  /** Своих зданий по фильтру, соседствующих с одной локацией (в регионе `region`), не меньше `min`. */
  | { kind: 'adjacentToLocation'; of: QuestBuildingFilter; min: number; region?: RegionId }
  /** Своих зданий на двойных участках не меньше `min`; `oneRegion` — все в одном регионе. */
  | { kind: 'doublePlots'; min: number; oneRegion: boolean }
  /**
   * Влияние в диапазоне (`min: 'max'` — максимум трека) хотя бы в `count` регионах
   * (среди `regions`, по умолчанию — во всех трёх).
   */
  | {
      kind: 'influence';
      min?: number | 'max';
      max?: number;
      count: QuestRegionCount;
      regions?: readonly RegionId[];
    }
  /**
   * Сравнение с соперниками по влиянию хотя бы в `count` регионах (или в `region`): `above` —
   * больше (или не меньше, если `strict: false`), `below` — меньше; `vs` — чем хотя бы один
   * соперник или чем каждый; `value` — и при этом ровно такое влияние.
   */
  | {
      kind: 'influenceRank';
      dir: 'above' | 'below';
      vs: 'some' | 'all';
      strict: boolean;
      count: QuestRegionCount;
      region?: RegionId;
      value?: number;
    }
  /** В одном регионе (из `highRegions`) влияние ≥ `high`, в другом ≤ `low`. */
  | { kind: 'influencePair'; high: number; low: number; highRegions?: readonly RegionId[] }
  /** Одинаковое влияние в `count` регионах, не меньше `min`; `exact` — ровно это значение. */
  | { kind: 'equalInfluence'; count: number; min: number; exact?: number }
  /** Остатки ресурсов в диапазонах (все условия сразу); компромат = карты на руке. */
  | {
      kind: 'resources';
      gold?: QuestRange;
      blood?: QuestRange;
      ore?: QuestRange;
      compromat?: QuestRange;
    }
  /** Престиж на треке не меньше `min`. */
  | { kind: 'prestige'; min: number }
  /** Жетонов первенства (первым дошёл до максимума трека) не меньше `min`; `region` — именно этот. */
  | { kind: 'firstTokens'; min: number; region?: RegionId }
  /** Постоянных ПО Шпиля не меньше `min`. */
  | { kind: 'spireVp'; min: number }
  /** Регионов с постоянной силой отметки −3 не меньше `min`. */
  | { kind: 'undergroundStrength'; min: number }
  /** Взятые бонусы позиций треков: в `regions` регионах хотя бы по одному; `allIn` — все бонусы региона. */
  | { kind: 'trackBoosts'; regions?: number; allIn?: RegionId }
  /** Сумма влияния по трём регионам не меньше `min`. */
  | { kind: 'influenceSum'; min: number }
  /** Локаций, у которых есть и твоё здание, и здание соперника, не меньше `min`. */
  | { kind: 'rivalNeighbours'; min: number }
  /** Золото + кровь + руда вместе не меньше `min` (компромат не считается). */
  | { kind: 'resourceSum'; min: number }
  /** Ресурса больше, чем хотя бы у одного соперника / чем у каждого / чем у всех вместе. */
  | {
      kind: 'resourceRank';
      res: 'gold' | 'blood' | 'ore';
      vs: 'some' | 'all' | 'sum';
      strict: boolean;
    }
  /** Рабочих с улучшением (персонаж + профессия) не меньше `min`. */
  | { kind: 'upgraded'; min: number }
  /**
   * Профессии рабочих: `profession` — не меньше `min` таких; `sameMin` — не меньше рабочих одной
   * профессии; `distinct` — не меньше разных профессий.
   */
  | {
      kind: 'professions';
      profession?: ProfessionId;
      min?: number;
      sameMin?: number;
      distinct?: number;
    }
  /**
   * Содержание персонажей рабочих: `value` — не меньше `min` персонажей с таким содержанием;
   * `distinct` — не меньше разных значений; `exactSet` — набор значений ровно такой.
   */
  | {
      kind: 'upkeep';
      value?: number;
      min?: number;
      distinct?: number;
      exactSet?: readonly number[];
    };

/** Награда за уровень: престиж и/или постоянные ПО. */
export interface QuestReward {
  prestige?: number;
  vp?: number;
}

export interface QuestTierDef {
  text: string;
  condition: QuestCondition;
  /** Своя награда этого уровня; без неё — QUEST_DEFAULT_REWARDS. */
  reward?: QuestReward;
}

/**
 * Группа квеста по логике условий (автор 29.11): пока только цвет карты в интерфейсе,
 * механики у групп нет.
 */
export type QuestGroup = 'buildings' | 'influence' | 'resources' | 'retinue';

export const QUEST_GROUP_NAMES: Readonly<Record<QuestGroup, string>> = {
  buildings: 'Строительство',
  influence: 'Влияние',
  resources: 'Ресурсы',
  retinue: 'Свита',
};

export interface QuestCardDef {
  id: QuestCardId;
  group: QuestGroup;
  tiers: readonly [QuestTierDef, QuestTierDef, QuestTierDef];
}

/**
 * Автор 29.11: награды по умолчанию и нижняя планка наград — I 3 престижа, II 1 ПО, III 2 ПО
 * (награда должна перекрывать компромат, который уровень съедает).
 */
export const QUEST_DEFAULT_REWARDS: Readonly<Record<QuestTier, QuestReward>> = {
  1: { prestige: 3 }, // автор 29.11: нижняя планка — уровень I от 3 престижа
  2: { vp: 1 },
  3: { vp: 2 },
};

/** Автор 29.11: на старте каждому игроку — столько случайных карт компромата. */
export const QUEST_START_CARDS = 1;

/**
 * Автор 29.11: сколько карт компромата (всего) вложить в квест для уровня II и III: II — 1,
 * III — 2. Уровень I — сама карта, без компромата. Засчитывается только высший уровень.
 */
export const QUEST_UPGRADE_COST: Readonly<Record<2 | 3, number>> = { 2: 1, 3: 2 };

const b = (
  of: QuestBuildingFilter,
  min: number,
  per: 'total' | 'inRegion' | 'oneRegion' | 'eachRegion' | 'regionsWithAny' = 'total',
  region?: RegionId,
): QuestCondition => ({ kind: 'buildings', of, min, per, ...(region ? { region } : {}) });

const pr = (prestige: number): QuestReward => ({ prestige });
const vp = (n: number): QuestReward => ({ vp: n });

/**
 * Награды уровней I / II / III каждого квеста (автор 29.11, по замеру сложности —
 * docs/kompromat/rewards-proposal.md). Квест без строки получает QUEST_DEFAULT_REWARDS.
 */
const QUEST_REWARDS: Readonly<
  Record<QuestCardId, readonly [QuestReward, QuestReward, QuestReward]>
> = {
  q01: [pr(3), vp(2), vp(3)],
  q02: [vp(1), vp(2), vp(3)],
  q03: [pr(3), vp(1), vp(2)],
  q04: [pr(3), vp(1), vp(2)],
  q05: [pr(3), vp(1), vp(2)],
  q06: [pr(3), vp(1), vp(2)],
  q07: [pr(3), vp(3), vp(4)],
  q08: [pr(3), vp(1), vp(2)],
  q09: [pr(3), vp(1), vp(2)],
  q10: [pr(3), vp(1), vp(2)],
  q11: [pr(3), vp(1), vp(3)],
  q12: [pr(3), vp(1), vp(2)],
  q13: [vp(1), vp(2), vp(3)],
  q14: [pr(3), vp(1), vp(2)],
  q15: [vp(1), vp(2), vp(3)],
  q16: [pr(3), vp(2), vp(3)],
  q17: [pr(3), vp(2), vp(3)],
  q18: [pr(3), vp(1), vp(2)],
  q19: [vp(1), vp(2), vp(3)],
  q20: [vp(1), vp(2), vp(3)],
  q21: [pr(3), vp(1), vp(2)],
  q22: [vp(1), vp(2), vp(3)],
  q23: [pr(3), vp(1), vp(2)],
  q24: [pr(3), vp(1), vp(2)],
  q25: [pr(3), vp(1), vp(2)],
  q26: [vp(1), vp(2), vp(3)],
  q27: [pr(3), vp(1), vp(2)],
  q28: [vp(1), vp(2), vp(3)],
  q29: [pr(3), vp(1), vp(2)],
  q30: [pr(3), vp(1), vp(2)],
  q31: [pr(3), vp(1), vp(2)],
  q32: [pr(3), vp(1), vp(3)],
  q33: [pr(3), vp(1), vp(3)],
  q34: [pr(3), vp(2), vp(3)],
  q35: [pr(3), vp(1), vp(2)],
};

const card = (
  id: QuestCardId,
  group: QuestGroup,
  t1: [string, QuestCondition],
  t2: [string, QuestCondition],
  t3: [string, QuestCondition],
): QuestCardDef => {
  const r = QUEST_REWARDS[id];
  const tier = (t: [string, QuestCondition], i: 0 | 1 | 2): QuestTierDef => ({
    text: t[0],
    condition: t[1],
    ...(r ? { reward: r[i] } : {}),
  });
  return { id, group, tiers: [tier(t1, 0), tier(t2, 1), tier(t3, 2)] };
};

const RANK = (
  dir: 'above' | 'below',
  vs: 'some' | 'all',
  strict: boolean,
  count: QuestRegionCount,
  extra: { region?: RegionId; value?: number } = {},
): QuestCondition => ({ kind: 'influenceRank', dir, vs, strict, count, ...extra });

/** Пул квестов: 44 (моки автора и новые 29.11; q11, q13, q16, q21, q34 убраны как дубли и мёртвые). */
export const QUEST_CARDS: readonly QuestCardDef[] = [
  // Строительство
  card(
    'q01',
    'buildings',
    ['Построй 3 Склепа.', b('crypt', 3)],
    ['Все 3 Склепа находятся в Городе.', b('crypt', 3, 'inRegion', 'city')],
    [
      'Все 3 Склепа соседствуют с одной городской локацией.',
      { kind: 'adjacentToLocation', of: 'crypt', min: 3, region: 'city' },
    ],
  ),
  card(
    'q02',
    'buildings',
    ['Построй 2 Торговые лавки.', b('shop', 2)],
    ['Построй 3 Торговые лавки.', b('shop', 3)],
    ['Размести все 3 лавки в разных регионах.', b('shop', 3, 'regionsWithAny')],
  ),
  card(
    'q03',
    'buildings',
    ['Построй 2 Аббатства.', b('abbey', 2)],
    ['Построй 3 Аббатства.', b('abbey', 3)],
    ['Все 3 Аббатства находятся в одном регионе.', b('abbey', 3, 'oneRegion')],
  ),
  card(
    'q04',
    'buildings',
    ['Построй хотя бы по одному зданию в двух регионах.', b('any', 2, 'regionsWithAny')],
    ['Построй хотя бы по одному зданию во всех трёх регионах.', b('any', 3, 'regionsWithAny')],
    ['Имей минимум по 2 здания в каждом регионе.', b('any', 2, 'eachRegion')],
  ),
  card(
    'q05',
    'buildings',
    ['Построй 2 обычных здания в Городе.', b('regular', 2, 'inRegion', 'city')],
    ['Построй 3 обычных здания в Городе.', b('regular', 3, 'inRegion', 'city')],
    [
      'Займи своими обычными зданиями 4 из 6 городских участков.',
      b('regular', 4, 'inRegion', 'city'),
    ],
  ),
  card(
    'q06',
    'buildings',
    ['Имей 2 разных типа обычных зданий.', { kind: 'buildingTypes', distinct: 2 }],
    ['Имей все 3 типа обычных зданий.', { kind: 'buildingTypes', distinct: 3 }],
    ['Имей по 2 здания каждого типа.', { kind: 'buildingTypes', eachMin: 2 }],
  ),
  card(
    'q07',
    'buildings',
    ['Построй Шпиль или Обелиск.', { kind: 'monuments', both: false, sameRegion: false }],
    ['Построй Шпиль и Обелиск.', { kind: 'monuments', both: true, sameRegion: false }],
    [
      'Оба монумента находятся в одном регионе.',
      { kind: 'monuments', both: true, sameRegion: true },
    ],
  ),
  card(
    'q08',
    'buildings',
    [
      'Имей 2 своих здания, соседствующих с одной локацией.',
      { kind: 'adjacentToLocation', of: 'any', min: 2 },
    ],
    ['Имей 3 таких здания.', { kind: 'adjacentToLocation', of: 'any', min: 3 }],
    [
      'Имей 3 таких здания в Городе.',
      { kind: 'adjacentToLocation', of: 'any', min: 3, region: 'city' },
    ],
  ),
  card(
    'q09',
    'buildings',
    ['Имей 3 обычных здания в одном регионе.', b('regular', 3, 'oneRegion')],
    ['Имей 4 обычных здания в одном регионе.', b('regular', 4, 'oneRegion')],
    ['Имей 5 обычных зданий в одном регионе.', b('regular', 5, 'oneRegion')],
  ),
  card(
    'q10',
    'buildings',
    [
      'Имей хотя бы одно здание на двойном участке.',
      { kind: 'doublePlots', min: 1, oneRegion: false },
    ],
    ['Имей 2 здания на двойных участках.', { kind: 'doublePlots', min: 2, oneRegion: false }],
    [
      'Имей 3 здания на двойных участках одного региона.',
      { kind: 'doublePlots', min: 3, oneRegion: true },
    ],
  ),
  card(
    'q11',
    'buildings',
    ['Имей 5 обычных зданий.', b('regular', 5)],
    ['Имей 7 обычных зданий.', b('regular', 7)],
    ['Имей 9 обычных зданий.', b('regular', 9)],
  ),
  // Влияние
  card(
    'q12',
    'influence',
    ['Имей положительное влияние в двух регионах.', { kind: 'influence', min: 1, count: 2 }],
    ['Имей положительное влияние во всех трёх.', { kind: 'influence', min: 1, count: 'all' }],
    ['Имей минимум +3 влияния во всех трёх.', { kind: 'influence', min: 3, count: 'all' }],
  ),
  card(
    'q13',
    'influence',
    ['Имей отрицательное влияние в одном регионе.', { kind: 'influence', max: -1, count: 1 }],
    ['Имей влияние −3 или ниже в одном регионе.', { kind: 'influence', max: -3, count: 1 }],
    ['Имей влияние −4 в одном регионе.', { kind: 'influence', max: -4, count: 1 }],
  ),
  card(
    'q14',
    'influence',
    [
      'Опережай хотя бы одного соперника по влиянию в Городе.',
      RANK('above', 'some', true, 1, { region: 'city' }),
    ],
    [
      'Опережай всех соперников по влиянию в Городе.',
      RANK('above', 'all', true, 1, { region: 'city' }),
    ],
    [
      'Имей единоличное лидерство в Городе при влиянии +8.',
      RANK('above', 'all', true, 1, { region: 'city', value: 8 }),
    ],
  ),
  card(
    'q15',
    'influence',
    [
      'Имей влияние выше 0 в одном регионе и ниже 0 в другом.',
      { kind: 'influencePair', high: 1, low: -1 },
    ],
    [
      'Имей не менее +4 в одном и не более −2 в другом.',
      { kind: 'influencePair', high: 4, low: -2 },
    ],
    [
      'Имей +6 в Лесу или Долине и −4 в другом регионе.',
      { kind: 'influencePair', high: 6, low: -4, highRegions: ['forest', 'valley'] },
    ],
  ),
  card(
    'q16',
    'influence',
    [
      'Имей равное влияние 0 или выше в двух регионах.',
      { kind: 'equalInfluence', count: 2, min: 0 },
    ],
    ['Имей равное влияние выше 0 во всех трёх.', { kind: 'equalInfluence', count: 3, min: 1 }],
    ['Имей ровно +5 влияния во всех трёх.', { kind: 'equalInfluence', count: 3, min: 5, exact: 5 }],
  ),
  card(
    'q17',
    'influence',
    ['В одном регионе имей влияние не меньше каждого соперника.', RANK('above', 'all', false, 1)],
    ['Имей единоличное лидерство по влиянию в двух регионах.', RANK('above', 'all', true, 2)],
    ['Имей единоличное лидерство во всех трёх.', RANK('above', 'all', true, 'all')],
  ),
  card(
    'q18',
    'influence',
    [
      'Имей влияние не ниже +3 в Лесу и Долине.',
      { kind: 'influence', min: 3, count: 'all', regions: ['forest', 'valley'] },
    ],
    [
      'Имей влияние не ниже +5 в Лесу и Долине.',
      { kind: 'influence', min: 5, count: 'all', regions: ['forest', 'valley'] },
    ],
    [
      'Имей максимальное влияние +6 в обоих регионах.',
      { kind: 'influence', min: 'max', count: 'all', regions: ['forest', 'valley'] },
    ],
  ),
  // Остатки ресурсов
  card(
    'q19',
    'resources',
    ['Сохрани 5 золота.', { kind: 'resources', gold: { min: 5 } }],
    ['Сохрани 10 золота.', { kind: 'resources', gold: { min: 10 } }],
    ['Сохрани 15 золота.', { kind: 'resources', gold: { min: 15 } }],
  ),
  card(
    'q20',
    'resources',
    ['Сохрани 5 крови.', { kind: 'resources', blood: { min: 5 } }],
    ['Сохрани 10 крови.', { kind: 'resources', blood: { min: 10 } }],
    ['Сохрани 15 крови.', { kind: 'resources', blood: { min: 15 } }],
  ),
  card(
    'q21',
    'resources',
    ['Сохрани 2 руды.', { kind: 'resources', ore: { min: 2 } }],
    ['Сохрани 4 руды.', { kind: 'resources', ore: { min: 4 } }],
    ['Сохрани 6 руды.', { kind: 'resources', ore: { min: 6 } }],
  ),
  card(
    'q22',
    'resources',
    [
      'Имей минимум по 2 золота, крови и руды.',
      { kind: 'resources', gold: { min: 2 }, blood: { min: 2 }, ore: { min: 2 } },
    ],
    [
      'Имей минимум по 4 каждого ресурса.',
      { kind: 'resources', gold: { min: 4 }, blood: { min: 4 }, ore: { min: 4 } },
    ],
    [
      'Имей минимум по 6 каждого ресурса.',
      { kind: 'resources', gold: { min: 6 }, blood: { min: 6 }, ore: { min: 6 } },
    ],
  ),
  card(
    'q23',
    'resources',
    [
      'Имей больше золота, чем хотя бы один соперник.',
      { kind: 'resourceRank', res: 'gold', vs: 'some', strict: true },
    ],
    [
      'Имей больше золота, чем каждый соперник.',
      { kind: 'resourceRank', res: 'gold', vs: 'all', strict: true },
    ],
    [
      'Имей больше золота, чем все соперники вместе.',
      { kind: 'resourceRank', res: 'gold', vs: 'sum', strict: true },
    ],
  ),
  card(
    'q24',
    'resources',
    [
      'Имей больше крови, чем хотя бы один соперник.',
      { kind: 'resourceRank', res: 'blood', vs: 'some', strict: true },
    ],
    [
      'Имей больше крови, чем каждый соперник.',
      { kind: 'resourceRank', res: 'blood', vs: 'all', strict: true },
    ],
    [
      'Имей больше крови, чем все соперники вместе.',
      { kind: 'resourceRank', res: 'blood', vs: 'sum', strict: true },
    ],
  ),
  card(
    'q25',
    'resources',
    [
      'Имей не меньше руды, чем хотя бы один соперник.',
      { kind: 'resourceRank', res: 'ore', vs: 'some', strict: false },
    ],
    [
      'Имей строго больше руды, чем каждый соперник.',
      { kind: 'resourceRank', res: 'ore', vs: 'all', strict: true },
    ],
    [
      'Имей больше руды, чем все соперники вместе.',
      { kind: 'resourceRank', res: 'ore', vs: 'sum', strict: true },
    ],
  ),
  card(
    'q26',
    'resources',
    [
      'Имей не больше 3 золота и минимум 5 крови.',
      { kind: 'resources', gold: { max: 3 }, blood: { min: 5 } },
    ],
    [
      'Не имей золота и сохрани минимум 8 крови.',
      { kind: 'resources', gold: { max: 0 }, blood: { min: 8 } },
    ],
    [
      'Не имей золота и сохрани минимум 12 крови.',
      { kind: 'resources', gold: { max: 0 }, blood: { min: 12 } },
    ],
  ),
  card(
    'q27',
    'resources',
    ['Закончи игру без золота.', { kind: 'resources', gold: { max: 0 } }],
    ['Закончи без золота и руды.', { kind: 'resources', gold: { max: 0 }, ore: { max: 0 } }],
    [
      'Закончи без золота, руды и крови.',
      { kind: 'resources', gold: { max: 0 }, ore: { max: 0 }, blood: { max: 0 } },
    ],
  ),
  card(
    'q28',
    'resources',
    ['Имей минимум 12 ресурсов суммарно.', { kind: 'resourceSum', min: 12 }],
    ['Имей минимум 20 ресурсов суммарно.', { kind: 'resourceSum', min: 20 }],
    ['Имей минимум 30 ресурсов суммарно.', { kind: 'resourceSum', min: 30 }],
  ),
  // Персонажи и профессии
  card(
    'q29',
    'retinue',
    ['Имей 2 улучшенных рабочих.', { kind: 'upgraded', min: 2 }],
    ['Имей 3 улучшенных рабочих.', { kind: 'upgraded', min: 3 }],
    ['Все 3 рабочих имеют разные профессии.', { kind: 'professions', distinct: 3 }],
  ),
  card(
    'q30',
    'retinue',
    ['Имей персонажа с содержанием 3 крови.', { kind: 'upkeep', value: 3, min: 1 }],
    ['Имей двух персонажей с содержанием 3.', { kind: 'upkeep', value: 3, min: 2 }],
    ['Имей трёх персонажей с содержанием 3.', { kind: 'upkeep', value: 3, min: 3 }],
  ),
  card(
    'q31',
    'retinue',
    ['Имей персонажа с нулевым содержанием.', { kind: 'upkeep', value: 0, min: 1 }],
    ['Имей двух персонажей с нулевым содержанием.', { kind: 'upkeep', value: 0, min: 2 }],
    ['Все три персонажа имеют нулевое содержание.', { kind: 'upkeep', value: 0, min: 3 }],
  ),
  card(
    'q32',
    'retinue',
    ['Имей рабочего профессии Шпион.', { kind: 'professions', profession: 'spy', min: 1 }],
    ['Имей двух Шпионов.', { kind: 'professions', profession: 'spy', min: 2 }],
    ['Имей трёх Шпионов.', { kind: 'professions', profession: 'spy', min: 3 }],
  ),
  card(
    'q33',
    'retinue',
    ['Имей одного Палача.', { kind: 'professions', profession: 'executioner', min: 1 }],
    ['Имей двух Палачей.', { kind: 'professions', profession: 'executioner', min: 2 }],
    ['Имей трёх Палачей.', { kind: 'professions', profession: 'executioner', min: 3 }],
  ),
  card(
    'q34',
    'retinue',
    ['Имей одного Стража.', { kind: 'professions', profession: 'guard', min: 1 }],
    ['Имей двух Стражей.', { kind: 'professions', profession: 'guard', min: 2 }],
    ['Имей трёх Стражей.', { kind: 'professions', profession: 'guard', min: 3 }],
  ),
  card(
    'q35',
    'retinue',
    ['Имей персонажей с двумя разными содержаниями.', { kind: 'upkeep', distinct: 2 }],
    ['Имей персонажей с тремя разными содержаниями.', { kind: 'upkeep', distinct: 3 }],
    ['Их стоимости содержания ровно 0, 1 и 3 крови.', { kind: 'upkeep', exactSet: [0, 1, 3] }],
  ),
  // Новые квесты автора 29.11 (пласты, не покрытые пулом; награды — по замеру сложности).
  card(
    'q36',
    'buildings',
    ['Набери 20 престижа.', { kind: 'prestige', min: 20 }],
    ['Набери 33 престижа.', { kind: 'prestige', min: 33 }],
    ['Набери 48 престижа.', { kind: 'prestige', min: 48 }],
  ),
  card(
    'q37',
    'influence',
    ['Получи жетон первенства.', { kind: 'firstTokens', min: 1 }],
    ['Получи 2 жетона первенства.', { kind: 'firstTokens', min: 2 }],
    ['Получи жетон первенства Города.', { kind: 'firstTokens', min: 1, region: 'city' }],
  ),
  card(
    'q38',
    'buildings',
    ['Получи 1 ПО Шпиля.', { kind: 'spireVp', min: 1 }],
    ['Получи 2 ПО Шпиля.', { kind: 'spireVp', min: 2 }],
    ['Получи 3 ПО Шпиля.', { kind: 'spireVp', min: 3 }],
  ),
  card(
    'q39',
    'influence',
    ['Получи постоянную силу отметки −3.', { kind: 'undergroundStrength', min: 1 }],
    ['Получи силу отметки −3 в двух регионах.', { kind: 'undergroundStrength', min: 2 }],
    ['Построй Обелиск.', b('obelisk', 1)],
  ),
  card(
    'q40',
    'influence',
    ['Возьми бонусы позиций на треках двух регионов.', { kind: 'trackBoosts', regions: 2 }],
    ['Возьми бонусы позиций на всех трёх треках.', { kind: 'trackBoosts', regions: 3 }],
    ['Возьми все бонусы позиций трека Города.', { kind: 'trackBoosts', allIn: 'city' }],
  ),
  card(
    'q41',
    'resources',
    ['Закончи игру с 3 картами компромата.', { kind: 'resources', compromat: { min: 3 } }],
    ['Закончи игру с 5 картами компромата.', { kind: 'resources', compromat: { min: 5 } }],
    ['Закончи игру с 7 картами компромата.', { kind: 'resources', compromat: { min: 7 } }],
  ),
  card(
    'q42',
    'retinue',
    ['Имей Аристократа.', { kind: 'professions', profession: 'aristocrat', min: 1 }],
    ['Имей двух Аристократов.', { kind: 'professions', profession: 'aristocrat', min: 2 }],
    ['Имей трёх Аристократов.', { kind: 'professions', profession: 'aristocrat', min: 3 }],
  ),
  card(
    'q43',
    'influence',
    ['Имей сумму влияния 8 по трём регионам.', { kind: 'influenceSum', min: 8 }],
    ['Имей сумму влияния 12 по трём регионам.', { kind: 'influenceSum', min: 12 }],
    ['Имей сумму влияния 16 по трём регионам.', { kind: 'influenceSum', min: 16 }],
  ),
  card(
    'q44',
    'buildings',
    ['Имей здание у локации, где есть здание соперника.', { kind: 'rivalNeighbours', min: 1 }],
    ['Имей такие здания у двух локаций.', { kind: 'rivalNeighbours', min: 2 }],
    ['Имей такие здания у трёх локаций.', { kind: 'rivalNeighbours', min: 3 }],
  ),
];
