import type { RegionId, Resources } from './types';

/**
 * v2: Правитель и карты битвы (диздок «Правитель» v0.1, ответы автора 8.12, пп. 85–94).
 * Все числа здесь черновые (п. 94): их подбирают прогонами ботов, автор утверждает.
 */

/** Регионы, где конфликт решает закрытая карта битвы и участвует Правитель. */
export const BATTLE_CARD_REGIONS: readonly RegionId[] = ['forest', 'valley'];

/**
 * Подобрано прогоном ботов 8.12 (24 партии, heuristic, 3 игрока): Правитель на первом месте в ~30 %
 * конфликтов, побеждает в ~12 % партий. С силой 2–5, двумя рабочими и порогом 15 — во всех партиях.
 */
export const RULER = {
  /** OQ-50: сила Правителя — случайный жетон из мешка, разный для каждого региона раунда. */
  strengthBag: [1, 2, 2, 3, 3, 4] as readonly number[],
  /** OQ-51: сколько рабочих у Правителя для критерия «больше рабочих» и тай-брейков. */
  workers: 1,
  /** Очки Правителя в конце каждого раунда (п. 91). */
  vpPerRound: 1,
  /** Очки Правителя за первое место в конфликте (п. 91). */
  vpPerWin: 2,
  /** Порог: дошёл — партия кончается, все игроки проиграли (п. 90). */
  vpTarget: 18,
} as const;

/** Критерий победы закрытой карты битвы. */
export type BattleCriterion =
  | { kind: 'maxStrength' }
  | { kind: 'minStrength' }
  | { kind: 'closest'; target: number }
  | { kind: 'maxWorkers' };

/**
 * Награда за место. `combatChoice` — прежняя награда победителю боя: +1 влияние и на выбор ещё
 * +1 влияние или право стройки (владелец Шпиля может взять ПО).
 */
export type BattleReward =
  { kind: 'combatChoice' } | { kind: 'resources'; resources: Partial<Resources> };

export type BattleCardId =
  'slaughter' | 'siege' | 'shadow' | 'ambush' | 'balance' | 'hunt' | 'pack' | 'retinue';

export interface BattleCardDef {
  id: BattleCardId;
  name: string;
  criterion: BattleCriterion;
  /** Награды по местам: [1-е, 2-е]. Место Правителя никому не достаётся. */
  places: readonly BattleReward[][];
}

const FIRST: BattleReward[] = [{ kind: 'combatChoice' }];
const second = (resources: Partial<Resources>): BattleReward[] => [
  { kind: 'resources', resources },
];

/** OQ-53: состав колоды и награды за места — черновик. */
export const BATTLE_CARDS: Readonly<Record<BattleCardId, BattleCardDef>> = {
  slaughter: {
    id: 'slaughter',
    name: 'Резня',
    criterion: { kind: 'maxStrength' },
    places: [FIRST, second({ blood: 2 })],
  },
  siege: {
    id: 'siege',
    name: 'Осада',
    criterion: { kind: 'maxStrength' },
    places: [FIRST, second({ gold: 2 })],
  },
  shadow: {
    id: 'shadow',
    name: 'Тень',
    criterion: { kind: 'minStrength' },
    places: [FIRST, second({ compromat: 1 })],
  },
  ambush: {
    id: 'ambush',
    name: 'Засада',
    criterion: { kind: 'minStrength' },
    places: [FIRST, second({ ore: 1 })],
  },
  balance: {
    id: 'balance',
    name: 'Равновесие',
    criterion: { kind: 'closest', target: 4 },
    places: [FIRST, second({ gold: 2 })],
  },
  hunt: {
    id: 'hunt',
    name: 'Охота',
    criterion: { kind: 'closest', target: 6 },
    places: [FIRST, second({ blood: 2 })],
  },
  pack: {
    id: 'pack',
    name: 'Стая',
    criterion: { kind: 'maxWorkers' },
    places: [FIRST, second({ ore: 1 })],
  },
  retinue: {
    id: 'retinue',
    name: 'Свита',
    criterion: { kind: 'maxWorkers' },
    places: [FIRST, second({ compromat: 1 })],
  },
};

export const BATTLE_CARD_ORDER = Object.keys(BATTLE_CARDS) as BattleCardId[];
