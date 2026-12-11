import type { BuildingId, CombatTokenDef, CombatTokenId } from './types';

/** Награда победителю боя: базовое влияние и дополнительное влияние, если не выбрана стройка. */
export const COMBAT_REWARD = { influence: 1, bonusInfluence: 1 } as const;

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
];

/**
 * Эксперимент «Арсенал» (12.12): перезарядка жетонов за золото в конце раунда (И1).
 * byDiscard — цена выкупа одного жетона по числу жетонов в сбросе: 1 → 3, 2 → 2, 3 → 1, 4 → 0
 * (индекс — размер сброса − 1); flat — постоянная цена по виду жетона.
 */
export const REARM = {
  byDiscard: [3, 2, 1, 0] as readonly number[],
  flat: { decoy: 0, thrust: 2, plus2: 1, shield: 1, retreat: 1, reinforce: 1 },
  /** tokenGrant = 'half': после какого раунда весь сброс бесплатно возвращается в руку. */
  grantAfterRound: 3,
} as const;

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
