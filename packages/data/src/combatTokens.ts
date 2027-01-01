import type { BuildingId, CombatTokenDef, CombatTokenId, RegionId } from './types';

/**
 * Процветание региона (п. 126): общий трек, только растёт. Поднимают стройка и вытеснение в регионе
 * (OQ-77: на сколько делений) и приход Правителя из другого региона (пп. 165–166). Уровень 1, 2, 3 начинается с отметки levels[0], [1], [2] (OQ-78).
 */
export const PROSPERITY = {
  perBuilding: 1,
  perDisplacement: 1,
  perRuler: 2,
  levels: [0, 5, 10], // пп. 127, 135 (в п. 134 пробовали 0, 6, 12)
} as const;

/** Награда за место в бою (п. 133): ПО и ресурс региона (BATTLE_REWARD.resource). */
export interface BattleReward {
  vp: number;
  amount: number;
}

/**
 * Автор 14.12, п. 133: награды за бой по уровню Процветания региона (индекс — уровень − 1) — лесенка:
 * ПО и ресурсы растут с уровнем, 2-е место слабее. Ресурс — по региону боя. Ничья за 1-е место — всем 2-е.
 * Было: п. 128 (ПО и «стройка или ресурсы»), п. 129 (без стройки), п. 130 (1-е место 1/2/3 ПО).
 */
export const BATTLE_REWARD: {
  readonly resource: Readonly<Record<RegionId, 'blood' | 'gold' | 'compromat'>>;
  readonly first: readonly BattleReward[];
  readonly second: readonly BattleReward[];
} = {
  resource: { forest: 'blood', valley: 'gold', city: 'compromat' },
  first: [
    { vp: 0, amount: 2 },
    { vp: 1, amount: 3 },
    { vp: 2, amount: 3 } /* п. 134: было 4 */,
  ],
  second: [
    { vp: 0, amount: 1 },
    { vp: 0, amount: 2 },
    { vp: 0, amount: 3 },
  ],
};

/** Сила жетонов (тексты берут числа отсюда же). */
const THRUST_STRENGTH = 3;
const PLUS2_STRENGTH = 2;
/** Щит: столько, если погасил Натиск или поймал Манёвр соперника (п. 116). */
const SHIELD_STRENGTH = 1;

/** Сыгранные жетоны (кроме Пустышки) возвращаются в руку в конце каждого такого раунда. */
export const COMBAT_TOKENS_REFRESH_EVERY = 2;

/**
 * Автор 11.12, п. 116 (набор Z8): четыре жетона и Пустышка. Натиск бьёт Выпад, Выпад бьёт Щит,
 * Щит гасит Натиск; Выпад гаснет от чужого Выпада; Щит ловит Манёвр. Манёвр — один жетон,
 * вариант (Отступление или Подкрепление) выбирается при выкладке.
 */
export const COMBAT_TOKENS: Readonly<Record<CombatTokenId, CombatTokenDef>> = {
  decoy: {
    id: 'decoy',
    name: 'Пустышка',
    count: 1,
    strength: 0,
    text: 'Ничего не делает. Возвращается в руку сразу после боя',
  },
  thrust: {
    id: 'thrust',
    name: 'Натиск',
    count: 1,
    strength: THRUST_STRENGTH,
    text: `+${THRUST_STRENGTH} к силе. Гаснет, если соперник выложил Щит`,
  },
  plus2: {
    id: 'plus2',
    name: 'Выпад',
    count: 1,
    strength: PLUS2_STRENGTH,
    text: `+${PLUS2_STRENGTH} к силе. Гаснет, если соперник тоже выложил Выпад`,
  },
  shield: {
    id: 'shield',
    name: 'Щит',
    count: 1,
    strength: SHIELD_STRENGTH,
    text: `Гасит Натиск и ловит Манёвр соперников. +${SHIELD_STRENGTH} к силе, если что-то сломал`,
  },
  retreat: {
    id: 'retreat',
    name: 'Манёвр: Отступление',
    count: 1,
    strength: 0,
    sharesWith: 'reinforce',
    text: 'Выход из боя: рабочие региона уходят в регион, где боя ещё не было. Не в Городе. Щит ловит: рабочие уходят с поля до конца раунда',
  },
  reinforce: {
    id: 'reinforce',
    name: 'Манёвр: Подкрепление',
    count: 1,
    strength: 0,
    sharesWith: 'retreat',
    text: 'Все свои рабочие из других регионов приходят в этот бой. Щит ловит: они уходят с поля до конца раунда',
  },
  // Режим Манёвра Власти (п. 137): своего жетона в наборе нет (count 0), тратится Манёвр.
  banner: {
    id: 'banner',
    name: 'Манёвр: Знамя',
    count: 0,
    strength: 0,
    sharesWith: 'retreat',
    text: 'Вытянуть два жетона из мешка Правителя и получить их силу. Щит ловит: рабочие региона уходят с поля до конца раунда',
  },
};

/**
 * Порядок перечисления жетонов в действиях. Пустышка первой: «первый допустимый вариант»
 * (простые боты, тесты) ничего не меняет в бою.
 */
export const COMBAT_TOKEN_ORDER: readonly CombatTokenId[] = [
  'decoy',
  'thrust',
  'plus2',
  'shield',
  'retreat',
  'reinforce',
  'banner',
];

/**
 * Эксперимент «Арсенал» (12.12): перезарядка жетонов за золото в конце раунда (И1).
 * byDiscard — цена выкупа одного жетона по числу жетонов в сбросе: 1 → 4, 2 → 3, 3 → 2, 4 → 1 (п. 134)
 * (индекс — размер сброса − 1); flat — постоянная цена по виду жетона.
 */
export const REARM = {
  byDiscard: [4, 3, 2, 1] as readonly number[],
  flat: { decoy: 0, thrust: 2, plus2: 1, shield: 1, retreat: 1, reinforce: 1, banner: 1 },
  /** tokenGrant = 'half': после какого раунда весь сброс бесплатно возвращается в руку. */
  grantAfterRound: 3,
} as const;

/** «Знамя» Власти: столько жетонов тянут из мешка Правителя, их сила складывается (п. 147). */
export const BANNER_TOKENS = 2;

/** Укрепление (Т1): жетон боя, вложенный в здание, умножает эффект здания. */
export const FORTIFY = {
  multiplier: 2,
  /** Итерация 2 (12.12): какой жетон можно вложить в здание при fortifyTokens = 'match'. */
  match: { crypt: 'thrust', abbey: 'shield', shop: 'plus2' },
} as const satisfies { multiplier: number; match: Record<BuildingId, CombatTokenId> };

/** Физические жетоны набора без Пустышки; Манёвр записан как Отступление (второй вариант — общий). */
export const PHYSICAL_TOKENS: readonly CombatTokenId[] = ['thrust', 'plus2', 'shield', 'retreat'];

/** Урезанные стартовые руки (переключатель startTokens); Пустышка в руке всегда. */
export const START_HANDS = {
  three: ['plus2', 'shield', 'retreat'],
  two: ['plus2', 'shield'],
} as const satisfies Record<string, readonly CombatTokenId[]>;
