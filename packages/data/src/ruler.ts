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
  /** Награды по местам: [1-е, 2-е, 3-е] (как в «Дюне», п. 99). Место Правителя никому не достаётся. */
  places: readonly BattleReward[][];
}

const FIRST: BattleReward[] = [{ kind: 'combatChoice' }];
const res = (resources: Partial<Resources>): BattleReward[] => [{ kind: 'resources', resources }];

/** OQ-53: состав колоды и награды за места — черновик. 3-е место — п. 99. */
export const BATTLE_CARDS: Readonly<Record<BattleCardId, BattleCardDef>> = {
  slaughter: {
    id: 'slaughter',
    name: 'Резня',
    criterion: { kind: 'maxStrength' },
    places: [FIRST, res({ blood: 2 }), res({ gold: 1 })],
  },
  siege: {
    id: 'siege',
    name: 'Осада',
    criterion: { kind: 'maxStrength' },
    places: [FIRST, res({ gold: 2 }), res({ blood: 1 })],
  },
  shadow: {
    id: 'shadow',
    name: 'Тень',
    criterion: { kind: 'minStrength' },
    places: [FIRST, res({ compromat: 1 }), res({ gold: 1 })],
  },
  ambush: {
    id: 'ambush',
    name: 'Засада',
    criterion: { kind: 'minStrength' },
    places: [FIRST, res({ ore: 1 }), res({ blood: 1 })],
  },
  balance: {
    id: 'balance',
    name: 'Равновесие',
    criterion: { kind: 'closest', target: 4 },
    places: [FIRST, res({ gold: 2 }), res({ blood: 1 })],
  },
  hunt: {
    id: 'hunt',
    name: 'Охота',
    criterion: { kind: 'closest', target: 6 },
    places: [FIRST, res({ blood: 2 }), res({ gold: 1 })],
  },
  pack: {
    id: 'pack',
    name: 'Стая',
    criterion: { kind: 'maxWorkers' },
    places: [FIRST, res({ ore: 1 }), res({ gold: 1 })],
  },
  retinue: {
    id: 'retinue',
    name: 'Свита',
    criterion: { kind: 'maxWorkers' },
    places: [FIRST, res({ compromat: 1 }), res({ blood: 1 })],
  },
};

export const BATTLE_CARD_ORDER = Object.keys(BATTLE_CARDS) as BattleCardId[];

/**
 * v2, этап 2: разведка (диздок §5). Открытая карта разведки региона говорит, что продвигает
 * личный трек в этом раунде; на пороге игрок вправе в свой ход тайно посмотреть карту битвы.
 */
export const RECON = {
  /** Порог трека (диздок: «предварительный порог = 3»); он же ёмкость — лишнее сгорает (OQ-55). */
  threshold: 3,
  /** «Засада в тылу»: номер слота, занятие которого срабатывает (OQ-56). */
  secondSlot: 2,
  /** «Облава»: сколько своих рабочих в регионе нужно для срабатывания (OQ-56). */
  secondWorkerCount: 2,
} as const;

/**
 * Триггер карты разведки — только реальные события движка (диздок §5):
 * place — выставить рабочего в регион; displace — вытеснить в регионе; build — построить в регионе;
 * secondSlot — занять второй слот; secondWorker — выставить второго (и далее) своего рабочего в регион.
 * Последние два — кандидаты диздока, не утверждены (OQ-56).
 */
export type ReconTrigger = 'place' | 'displace' | 'build' | 'secondSlot' | 'secondWorker';

export type ReconCardId = ReconTrigger;

export interface ReconCardDef {
  id: ReconCardId;
  name: string;
  trigger: ReconTrigger;
  /** На сколько продвигается трек за срабатывание. */
  gain: number;
}

/** OQ-56: колода разведки — по карте на триггер, общая для Леса и Долины. */
export const RECON_CARDS: Readonly<Record<ReconCardId, ReconCardDef>> = {
  place: { id: 'place', name: 'Следы', trigger: 'place', gain: 1 },
  displace: { id: 'displace', name: 'Допрос', trigger: 'displace', gain: 2 },
  build: { id: 'build', name: 'Чертежи', trigger: 'build', gain: 2 },
  secondSlot: { id: 'secondSlot', name: 'Засада в тылу', trigger: 'secondSlot', gain: 1 },
  secondWorker: { id: 'secondWorker', name: 'Облава', trigger: 'secondWorker', gain: 1 },
};

export const RECON_CARD_ORDER = Object.keys(RECON_CARDS) as ReconCardId[];

/**
 * v2, этап 3: Город — конфликт двух сторон (диздок §6, пп. 88, 89, 98–101). Каждый рабочий в Городе
 * на одной из сторон; побеждает сторона с большей суммой, её участники делят места по личному вкладу.
 */
export type CitySide = 'gold' | 'blue';

export const CITY_SIDES: readonly CitySide[] = ['gold', 'blue'];

export const CITY_SIDE_NAMES: Readonly<Record<CitySide, string>> = {
  gold: 'Жёлтые',
  blue: 'Синие',
};

export const CITY_CONFLICT = {
  /** OQ-58: жетоны Правителя — по одному на сторону в закрытую; диапазон известен (0–3). */
  rulerTokenBag: [0, 1, 1, 2, 2, 3] as readonly number[],
  /** OQ-59: сколько карт компромата игрок может тайно поставить за сторону (п. 98). */
  intrigueMax: 2,
  /** Сила стороны за карту компромата (п. 88: в общую силу, не в личный вклад). */
  intrigueStrength: 1,
} as const;

export type CityCardId = 'tribute' | 'favor' | 'council' | 'tithe' | 'feast' | 'purge';

export interface CityCardDef {
  id: CityCardId;
  name: string;
  /** Награды за места победившей стороны: [1-е, 2-е, 3-е] (п. 99). */
  places: readonly BattleReward[][];
}

/** OQ-60: открытые карты наград Города — одна колода на всю партию (п. 100), числа черновые. */
export const CITY_CARDS: Readonly<Record<CityCardId, CityCardDef>> = {
  tribute: { id: 'tribute', name: 'Дань', places: [FIRST, res({ gold: 3 }), res({ gold: 1 })] },
  favor: { id: 'favor', name: 'Милость', places: [FIRST, res({ compromat: 1 }), res({ gold: 1 })] },
  council: { id: 'council', name: 'Совет', places: [FIRST, res({ ore: 1 }), res({ blood: 1 })] },
  tithe: { id: 'tithe', name: 'Десятина', places: [FIRST, res({ blood: 3 }), res({ blood: 1 })] },
  feast: {
    id: 'feast',
    name: 'Пир',
    places: [FIRST, res({ gold: 2, blood: 1 }), res({ gold: 1 })],
  },
  purge: { id: 'purge', name: 'Чистка', places: [FIRST, res({ compromat: 1 }), res({ blood: 1 })] },
};

export const CITY_CARD_ORDER = Object.keys(CITY_CARDS) as CityCardId[];

/**
 * v2, этап 4: королевский указ и присутствие Правителя (диздок §8–9, пп. 103–106). В начале раунда
 * открывается карта указа: правило на весь раунд и штраф там, где стоит фигурка Правителя.
 */
export type DecreeId = 'cityToll' | 'buildTax' | 'curfew' | 'mobilization';

/** Штраф в регионе присутствия Правителя (п. 105: свой у каждого указа). */
export type PresencePenalty =
  /** Пошлина за каждого рабочего, выставленного в регион. */
  | { kind: 'toll'; resources: Partial<Resources> }
  /** Разведка в регионе не копится. */
  | { kind: 'noRecon' }
  /** Сила Правителя в регионе выше (только Лес и Долина). */
  | { kind: 'rulerStrength'; amount: number };

export interface DecreeDef {
  id: DecreeId;
  name: string;
  presence: PresencePenalty;
}

/** OQ-63: колода указов и штрафы присутствия — черновик, по ответу автора 8.12. */
export const DECREES: Readonly<Record<DecreeId, DecreeDef>> = {
  cityToll: {
    id: 'cityToll',
    name: 'Пошлина Города',
    presence: { kind: 'toll', resources: { gold: 1 } },
  },
  buildTax: {
    id: 'buildTax',
    name: 'Налог на стройку',
    presence: { kind: 'toll', resources: { blood: 1 } },
  },
  curfew: { id: 'curfew', name: 'Комендантский час', presence: { kind: 'noRecon' } },
  mobilization: {
    id: 'mobilization',
    name: 'Мобилизация',
    presence: { kind: 'rulerStrength', amount: 2 },
  },
};

export const DECREE_ORDER = Object.keys(DECREES) as DecreeId[];

/** Числа указов (OQ-63). */
export const DECREE_EFFECT = {
  /** «Пошлина Города»: вход в Город дороже (заменяет удорожание при 5 влияния, п. 104). */
  cityTollExtra: 1,
  /** «Налог на стройку»: все здания дороже золотом. */
  buildTaxGold: 1,
  /** «Мобилизация»: сила Правителя в Лесу и Долине. */
  mobilizationStrength: 1,
} as const;

/** Присутствие Правителя (OQ-64). */
export const PRESENCE = {
  /** ПО игроку на 1-м месте в регионе присутствия (п. 106). */
  winVp: 1,
} as const;
