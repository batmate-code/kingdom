import type { Resources } from './types';

/**
 * v3: Правитель и королевские указы (ответ автора 9.12, п. 112; пп. 90–91, 103–106 v2).
 * Без боевых механик v2 — карт битвы, разведки, сторон Города. Числа черновые, OQ-67.
 */
export const RULER = {
  /**
   * Мешок жетонов силы Правителя (автор 12.12, п. 118): 12 жетонов — 9 единиц и 3 двойки, в среднем
   * 2,5 силы на регион. Каждый раунд мешок полный; на каждый регион — жетон в открытую и жетон в
   * закрытую (вскрывается в бою). Сильные жетоны добавляют указы (DecreeDef.bagExtra).
   * Было (п. 117): 7×1, 9×2, 3×3; (п. 116): один открытый жетон из 2, 3, 3, 4, 4, 5.
   */
  strengthBag: [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2] as readonly number[],
  /** Закрытых жетонов силы на регион (п. 117); открытый — всегда один. */
  hiddenPerRegion: 1,
  /** Рабочие Правителя в бою (для подсчёта участников; ничью решает сила до жетонов, п. 115). */
  workers: 1,
  /** Очки Правителя в конце каждого раунда (п. 91). */
  vpPerRound: 1,
  /** Очки Правителя за первое место в бою региона (п. 91). */
  vpPerWin: 2,
  /** Порог: дошёл — партия кончается, все игроки проиграли (п. 90). */
  vpTarget: 12, // п. 124: Правитель бьётся только в регионе фигурки (п. 123); было 16 (OQ-68)
} as const;

/** Королевский указ и присутствие Правителя (пп. 103–106; колода — автор 12.12, п. 120). */
export type DecreeId =
  | 'cityToll'
  | 'buildTax'
  | 'garrison'
  | 'truce'
  | 'openGates'
  | 'disarm'
  | 'poorMines'
  | 'militia'
  | 'veterans';

/** Штраф (или особое правило) в регионе присутствия Правителя (п. 105: свой у каждого указа). */
export type PresencePenalty =
  /** Пошлина за каждого рабочего, выставленного в регион. */
  | { kind: 'toll'; resources: Partial<Resources> }
  /** Сила Правителя в регионе выше. */
  | { kind: 'rulerStrength'; amount: number }
  /** Игрок на 1-м месте в регионе получает `vp` ПО (без указа с этим штрафом — PRESENCE.winVp). */
  | { kind: 'favorVp'; vp: number }
  /** Все игроки сильнее Правителя получают награду за 1-е место (п. 120, «Усиление гарнизонов»). */
  | { kind: 'beatRuler' }
  /** Награды за 2-е место нет. */
  | { kind: 'noSecond' }
  /** Штрафа нет. */
  | { kind: 'none' };

export interface DecreeDef {
  id: DecreeId;
  name: string;
  presence: PresencePenalty;
  /** Копий в колоде указов (п. 120). */
  copies: number;
  /** Жетоны, которые указ добавляет в мешок силы Правителя на свой раунд (п. 118). */
  bagExtra?: readonly number[];
}

/**
 * Колода указов (автор 12.12, п. 120): 17 карт, тянутся без возврата, по одной на раунд.
 * Названия и штрафы, помеченные OQ-73, придуманы по просьбе автора.
 */
export const DECREES: Readonly<Record<DecreeId, DecreeDef>> = {
  cityToll: {
    id: 'cityToll',
    name: 'Городская пошлина',
    presence: { kind: 'none' },
    copies: 3,
  },
  buildTax: {
    id: 'buildTax',
    name: 'Налог на стройку',
    presence: { kind: 'toll', resources: { blood: 1 } },
    copies: 2,
  },
  garrison: {
    id: 'garrison',
    name: 'Усиление гарнизонов',
    presence: { kind: 'beatRuler' },
    copies: 1,
  },
  truce: {
    id: 'truce',
    name: 'Перемирие', // OQ-73
    presence: { kind: 'toll', resources: { gold: 1 } }, // OQ-73
    copies: 1,
  },
  openGates: {
    id: 'openGates',
    name: 'Открытые ворота', // OQ-73
    presence: { kind: 'noSecond' }, // OQ-73
    copies: 2,
  },
  disarm: {
    id: 'disarm',
    name: 'Разоружение', // OQ-73
    presence: { kind: 'toll', resources: { blood: 1 } }, // OQ-73
    copies: 1,
  },
  poorMines: {
    id: 'poorMines',
    name: 'Скудные копи', // OQ-73: эффект взят из прежней колоды
    presence: { kind: 'favorVp', vp: 1 },
    copies: 3,
  },
  militia: {
    id: 'militia',
    name: 'Ополчение',
    presence: { kind: 'rulerStrength', amount: 1 },
    copies: 2,
    bagExtra: [2, 2, 2, 2], // OQ-71
  },
  veterans: {
    id: 'veterans',
    name: 'Ветераны',
    presence: { kind: 'rulerStrength', amount: 1 },
    copies: 2,
    bagExtra: [4, 4], // OQ-71
  },
};

export const DECREE_ORDER = Object.keys(DECREES) as DecreeId[];

/** Числа указов (п. 120). */
export const DECREE_EFFECT = {
  /** «Городская пошлина»: вход в Город дороже до конца партии — за каждую открытую копию. */
  cityTollExtra: 1,
  /** «Налог на стройку»: все здания дороже золотом. */
  buildTaxGold: 1,
  /** «Усиление гарнизонов»: столько ещё закрытых жетонов силы Правителя в каждом регионе. */
  garrisonHidden: 1,
  /** «Разоружение»: сила Стражей и Шпионов в бою. */
  disarmedStrength: 0,
  /** «Скудные копи»: Рудник и Ведьмин круг дают на столько меньше (в каждом слоте). */
  poorMinesLess: 1, // OQ-68
} as const;

/** Присутствие Правителя (OQ-64). */
export const PRESENCE = {
  /** ПО игроку на 1-м месте в регионе присутствия без «Скудных копей» (п. 120: только у них). */
  winVp: 0,
} as const;
