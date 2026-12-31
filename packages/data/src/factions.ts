import type { BattleReward } from './combatTokens';
import type { BuildingId, ResourceId, Resources } from './types';

/**
 * Вариант «Фракции и стройка из деталей» (автор 26–27.12, п. 137), переключатель `factions`.
 * Числа, которых автор не назвал, — в FACTION_DEFAULTS: их меняют в настройках партии.
 */

export type PartId = 'roof' | 'body' | 'base';
export type FactionId = 'nobility' | 'merchants' | 'power';
export type UpgradeId =
  | 'fastSeniority'
  | 'lineage'
  | 'status'
  | 'sale'
  | 'gold'
  | 'swap'
  | 'ownPeople'
  | 'treasury'
  | 'veto';

export const PART_ORDER: readonly PartId[] = ['roof', 'body', 'base'];

/** Цены деталей — автор 31.12, п. 157. */
export const PARTS: Readonly<Record<PartId, { name: string; cost: Partial<Resources> }>> = {
  roof: { name: 'Крыша', cost: { gold: 1, compromat: 1 } },
  body: { name: 'Корпус', cost: { gold: 3 } },
  base: { name: 'Фундамент', cost: { ore: 1 } },
};

/** Здание — пара разных деталей. */
export const BUILDING_PARTS: Readonly<Record<BuildingId, readonly [PartId, PartId]>> = {
  crypt: ['roof', 'base'],
  shop: ['base', 'body'],
  abbey: ['roof', 'body'],
};

/** Престиж за любое здание. */
export const PARTS_BUILDING_PRESTIGE = 4;

/** Сторона личной сетки деталей. */
export const GRID_SIZE = 4;

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  text: string;
  /**
   * Созвездие: строки сверху вниз, O — пустая клетка. Сдвигать можно, поворачивать нельзя. Все — в
   * квадрате 3 × 3 (п. 160) и подобраны тройками: после двух открытых третьему почти всегда есть место.
   */
  constellation: readonly string[];
}

export interface FactionDef {
  id: FactionId;
  name: string;
  /** Детали в сетке: 6/6/4. */
  parts: Readonly<Record<PartId, number>>;
  upgrades: readonly UpgradeDef[];
  /** Жетон раз в раунд при выставлении рабочего. */
  token: { name: string; text: string };
  /** Улучшенный боевой жетон вместо стартового. */
  combatToken: string;
}

export const FACTION_ORDER: readonly FactionId[] = ['nobility', 'merchants', 'power'];

/** «Статус обязывает»: столько недостающей крови в одной оплате покрывает 1 престиж (п. 147). */
export const BLOOD_PER_PRESTIGE = 3;

/** «Высочайшее поручение»: престиж к награде за 1-е место там, куда Власть привела Правителя (пп. 145–146). */
export const ERRAND_PRESTIGE = 3;

export const FACTIONS: Readonly<Record<FactionId, FactionDef>> = {
  nobility: {
    id: 'nobility',
    name: 'Знать',
    parts: { roof: 6, body: 6, base: 4 },
    upgrades: [
      {
        id: 'lineage',
        name: 'Родословная',
        text: 'в конце раунда, до нового стажа: +1 престиж за каждого персонажа со стажем',
        constellation: ['XOX', 'XXO', 'OXO'],
      },
      {
        id: 'status',
        name: 'Статус обязывает',
        text: `можно платить престижем вместо крови: 1 престиж за каждые ${BLOOD_PER_PRESTIGE} недостающие крови`,
        constellation: ['OXO', 'XXX', 'XOX'],
      },
      {
        id: 'fastSeniority',
        name: 'Быстрый стаж',
        text: 'стаж персонажей копится быстрее',
        constellation: ['XOX', 'XXX', 'OXO'],
      },
    ],
    token: {
      name: 'Стаж в бой',
      text: 'после эффекта карты оставшийся стаж выставляемого персонажа превращается в жетоны силы в этом регионе',
    },
    combatToken: 'Пустышка: победа в бою с ней даёт престиж',
  },
  merchants: {
    id: 'merchants',
    name: 'Торговцы',
    parts: { roof: 4, body: 6, base: 6 },
    upgrades: [
      {
        id: 'gold',
        name: 'Золото',
        text: 'можно платить золотом вместо крови 1 к 1 и вместо руды 2 к 1',
        constellation: ['OXX', 'XXO', 'OOX'],
      },
      {
        id: 'swap',
        name: 'Подмена',
        text: 'после вскрытия выкупить жетон из сброса и заменить им свою Пустышку',
        constellation: ['XXO', 'OXX', 'XXO'],
      },
      {
        id: 'sale',
        name: 'Продажа',
        text: 'при сбросе персонажа — ресурс за каждый его жетон стажа',
        constellation: ['OXX', 'XXO', 'OXX'],
      },
    ],
    token: {
      name: 'Сделка',
      text: 'встать в занятый чужой слот и сделать его действие, заплатив владельцу золото',
    },
    combatToken: 'Манёвр: если его поймал Щит, можно откупиться золотом',
  },
  power: {
    id: 'power',
    name: 'Власть',
    parts: { roof: 6, body: 4, base: 6 },
    upgrades: [
      {
        id: 'veto',
        name: 'Право вето',
        text: 'при ничьей в бою место выше — у Власти',
        constellation: ['OXX', 'XXX', 'OXO'],
      },
      {
        id: 'treasury',
        name: 'Казна',
        text: 'пошлины указов и плата за вход в Город соперников идут Власти, за каждую плату +1 престиж',
        constellation: ['XXO', 'OXO', 'XOX'],
      },
      {
        id: 'ownPeople',
        name: 'Свои люди',
        text: 'перед боем с Правителем можно ему уступить: победил он — вам награда за 1-е место, не победил — ничего',
        constellation: ['OXO', 'XXX', 'XOX'],
      },
    ],
    token: {
      name: 'Высочайшее поручение',
      text: `перенести фигурку Правителя в регион, куда выставлен рабочий; награда за 1-е место там — ещё +${ERRAND_PRESTIGE} престижа`,
    },
    combatToken: 'Манёвр: третий режим «Знамя» — сила двух жетонов из мешка Правителя',
  },
};

/** «Золото»: сколько золота стоит единица ресурса (компромат заменить нельзя). */
export const GOLD_INSTEAD = { blood: 1, ore: 2 } as const;

/** «Родословная»: престиж за персонажа со стажем. */
export const LINEAGE_PRESTIGE = 1;

/** «Казна»: престиж за каждую плату соперника (п. 138). */
export const TREASURY_PRESTIGE = 1;

/** «Сделка»: столько рабочих помещается в слот, куда встали Сделкой. */
export const DEAL_SLOT_CAPACITY = 2;

export interface PartsBattleReward extends BattleReward {
  /** Право стройки: всегда или на выбор вместо `vp`. */
  build?: 'always' | 'insteadOfVp';
}

/** Награды за бой варианта по уровню Процветания; ресурс региона — BATTLE_REWARD.resource. */
export const PARTS_BATTLE_REWARD: {
  readonly first: readonly PartsBattleReward[];
  readonly second: readonly PartsBattleReward[];
} = {
  first: [
    { vp: 0, amount: 2, build: 'always' },
    { vp: 1, amount: 3, build: 'insteadOfVp' },
    { vp: 2, amount: 3, build: 'always' },
  ],
  second: [
    { vp: 0, amount: 1 },
    { vp: 0, amount: 2 },
    { vp: 0, amount: 3 },
  ],
};

/** Не решённые автором числа варианта (OQ-84…OQ-88): настройки партии. */
export interface FactionSettings {
  /** Жетонов стажа за раунд у сохранённого персонажа. */
  seniorityPerRound: number;
  /** То же со «Быстрым стажем». */
  seniorityFast: number;
  /** Предел стажа на персонаже. */
  seniorityMax: number;
  /** Сколько стажа снимает вытеснение. */
  seniorityLoss: number;
  /** Знать: престиж за победу с Пустышкой. */
  decoyPrestige: number;
  /** Торговцы: золото владельцу Щита за пойманный Манёвр. */
  bribeGold: number;
  /** Торговцы, «Сделка»: золото владельцу слота. */
  dealGold: number;
  /** Торговцы, «Продажа»: сколько ресурса за жетон стажа и какого. */
  saleAmount: number;
  saleResource: ResourceId;
  /** Торговцы, «Подмена»: золото за жетон из сброса. */
  swapGold: number;
}

export const FACTION_DEFAULTS: FactionSettings = {
  seniorityPerRound: 1, // OQ-84
  seniorityFast: 2, // OQ-84
  seniorityMax: 4, // автор 31.12, п. 139
  seniorityLoss: 0, // автор 31.12, п. 141
  decoyPrestige: 1, // автор 31.12, п. 144
  bribeGold: 2, // OQ-85
  dealGold: 2, // OQ-85
  saleAmount: 1, // OQ-85
  saleResource: 'ore', // OQ-85
  swapGold: 2, // автор 31.12, п. 149
};

export const FACTION_SETTING_LABELS: Readonly<Record<keyof FactionSettings, string>> = {
  seniorityPerRound: 'Стаж за раунд',
  seniorityFast: 'Стаж за раунд с «Быстрым стажем»',
  seniorityMax: 'Предел стажа на персонаже',
  seniorityLoss: 'Стаж, теряемый при вытеснении',
  decoyPrestige: 'Знать: престиж за победу с Пустышкой',
  bribeGold: 'Торговцы: золото за откуп Манёвра',
  dealGold: 'Торговцы: золото за «Сделку»',
  saleAmount: '«Продажа»: ресурсов за жетон стажа',
  saleResource: '«Продажа»: какой ресурс',
  swapGold: 'Торговцы: золото за «Подмену»',
};
