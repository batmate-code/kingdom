import type { Resources } from './types';

/**
 * v3: Правитель и королевские указы (ответ автора 9.12, п. 112; пп. 90–91, 103–106 v2).
 * Без боевых механик v2 — карт битвы, разведки, сторон Города. Числа черновые, OQ-67.
 */
export const RULER = {
  /**
   * OQ-67: сила Правителя — случайный жетон из мешка, свой на каждый регион раунда (и Город).
   * 11.12, п. 116: под набор Z8 модель даёт ему ~19 % боёв (было 1, 2, 2, 3, 3, 4; затем 3, 3, 4, 4, 5, 5).
   */
  strengthBag: [2, 3, 3, 4, 4, 5] as readonly number[],
  /** Рабочие Правителя в бою (для подсчёта участников; ничью решает сила до жетонов, п. 115). */
  workers: 1,
  /** Очки Правителя в конце каждого раунда (п. 91). */
  vpPerRound: 1,
  /** Очки Правителя за первое место в бою региона (п. 91). */
  vpPerWin: 2,
  /** Порог: дошёл — партия кончается, все игроки проиграли (п. 90). */
  vpTarget: 16, // OQ-68: было 18, автор 9.12 — Правитель ослаб с новой колодой
} as const;

/** Королевский указ и присутствие Правителя (пп. 103–106). */
export type DecreeId =
  | 'cityToll'
  | 'buildTax'
  | 'curfew'
  | 'mobilization'
  | 'confiscation'
  | 'royalFavor'
  | 'poorMines'
  | 'unrest'
  | 'witchHunt'
  | 'suspicion';

/** Штраф в регионе присутствия Правителя (п. 105: свой у каждого указа). */
export type PresencePenalty =
  /** Пошлина за каждого рабочего, выставленного в регион. */
  | { kind: 'toll'; resources: Partial<Resources> }
  /** Сила Правителя в регионе выше (отрицательное — ниже, но не меньше DECREE_EFFECT.minRulerStrength). */
  | { kind: 'rulerStrength'; amount: number }
  /** Игрок на 1-м месте в регионе получает за него `vp` ПО вместо PRESENCE.winVp. */
  | { kind: 'favorVp'; vp: number }
  /** Пошлина за каждого рабочего, но только с игрока-цели указа (лидера). */
  | { kind: 'leaderToll'; resources: Partial<Resources> };

export interface DecreeDef {
  id: DecreeId;
  name: string;
  presence: PresencePenalty;
}

/** OQ-68: колода из 10 указов, штраф присутствия у каждого 1–2 золота за раунд (docs/decree-ideas). */
export const DECREES: Readonly<Record<DecreeId, DecreeDef>> = {
  cityToll: {
    id: 'cityToll',
    name: 'Пошлина Города',
    presence: { kind: 'toll', resources: { gold: 1 } }, // OQ-68
  },
  buildTax: {
    id: 'buildTax',
    name: 'Налог на стройку',
    presence: { kind: 'toll', resources: { blood: 1 } }, // OQ-68
  },
  // OQ-67: штраф «разведка не копится» невозможен — сила Правителя +1 в регионе присутствия.
  curfew: {
    id: 'curfew',
    name: 'Комендантский час',
    presence: { kind: 'rulerStrength', amount: 1 }, // OQ-68
  },
  mobilization: {
    id: 'mobilization',
    name: 'Мобилизация',
    presence: { kind: 'toll', resources: { gold: 1 } }, // OQ-68: было сила +2
  },
  confiscation: {
    id: 'confiscation',
    name: 'Конфискация',
    presence: { kind: 'toll', resources: { gold: 1 } }, // OQ-68
  },
  royalFavor: {
    id: 'royalFavor',
    name: 'Королевская милость',
    presence: { kind: 'favorVp', vp: 2 }, // OQ-68
  },
  poorMines: {
    id: 'poorMines',
    name: 'Скудные копи',
    presence: { kind: 'toll', resources: { blood: 1 } }, // OQ-68
  },
  unrest: {
    id: 'unrest',
    name: 'Смута',
    presence: { kind: 'rulerStrength', amount: -1 }, // OQ-68
  },
  witchHunt: {
    id: 'witchHunt',
    name: 'Охота на ведьм',
    presence: { kind: 'toll', resources: { blood: 1 } }, // OQ-68
  },
  suspicion: {
    id: 'suspicion',
    name: 'Подозрение',
    presence: { kind: 'leaderToll', resources: { gold: 2 } }, // OQ-68
  },
};

export const DECREE_ORDER = Object.keys(DECREES) as DecreeId[];

/** Числа указов (OQ-63, OQ-67, OQ-68). */
export const DECREE_EFFECT = {
  /** «Пошлина Города»: вход в Город дороже (при Правителе заменяет удорожание от 5 влияния, п. 104). */
  cityTollExtra: 1,
  /** «Налог на стройку»: все здания дороже золотом. */
  buildTaxGold: 1,
  /** «Налог на стройку»: право стройки из награды за бой стоит ещё столько золота. */
  buildTaxRewardGold: 1, // OQ-68
  /** «Мобилизация»: сила Правителя во всех трёх регионах (OQ-67: и в Городе). */
  mobilizationStrength: 1,
  /** «Конфискация»: сколько руды отдаёт лидер по руде. */
  confiscationOre: 1, // OQ-68
  /** «Конфискация»: лидер по руде есть, только если у него руды не меньше. */
  confiscationMinOre: 2, // OQ-68
  /** «Королевская милость»: золото отстающему по ПО. */
  royalFavorGold: 2, // OQ-68
  /** «Скудные копи»: Рудник и Ведьмин круг дают на столько меньше (в каждом слоте). */
  poorMinesLess: 1, // OQ-68
  /** «Подозрение»: лидер платит ещё столько золота за вход в Город и за здания. */
  suspicionGold: 1, // OQ-68
  /** «Подозрение»: лидер по ПО есть, только если у него ПО больше. */
  suspicionMinVp: 0, // OQ-68
  /** «Смута»: сила Правителя в регионе присутствия не опускается ниже. */
  minRulerStrength: 1, // OQ-68
} as const;

/** Присутствие Правителя (OQ-64). */
export const PRESENCE = {
  /** ПО игроку на 1-м месте в регионе присутствия (п. 106). */
  winVp: 1,
} as const;
