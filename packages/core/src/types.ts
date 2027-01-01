import type {
  BuildingId,
  DecreeId,
  FactionId,
  PartId,
  UpgradeId,
  CharacterId,
  CombatTokenId,
  LocationId,
  ProfessionId,
  RegionId,
  Resources,
  SlotIndex,
} from '@vampire/data';
import type { GameConfig } from './config';

/** Номер игрока по часовой стрелке: 0..playerCount-1. */
export type PlayerId = number;

export type Position =
  | { kind: 'reserve' }
  | { kind: 'slot'; location: LocationId; slot: SlotIndex }
  | { kind: 'hospital' }
  /** У звезды региона региона (перемещённые Шпион и Отступление): в бою считаются, в локации не стоят. */
  | { kind: 'starSpot'; region: RegionId };

export interface Worker {
  id: string;
  owner: PlayerId;
  profession: ProfessionId | null;
  character: CharacterId | null;
  position: Position;
  /** Наёмник: жетоны силы на карте (копятся между раундами; уходят вместе с персонажем). */
  garrison?: number;
  /** Ратуша-2 (п. 136): рабочий может перейти в другую локацию, когда все спасуют. */
  transfer?: true;
  /** Стаж персонажа (вариант `factions`, OQ-84): жетоны на карте. */
  seniority?: number;
}

/** Фракция игрока и его сетка деталей (вариант `factions`, п. 137). */
export interface FactionState {
  id: FactionId;
  /** Сетка GRID_SIZE × GRID_SIZE построчно; null — деталь взята. */
  grid: (PartId | null)[];
  /** Открытые апгрейды и клетки созвездий, которыми они открыты. */
  upgrades: { id: UpgradeId; cells: number[] }[];
  /** Жетон «раз в раунд» уже использован в этом раунде. */
  tokenUsed: boolean;
  /** Деталей сгорело (участок достроил соперник). */
  burned: number;
}

/** Перестановка детали на сетке: из клетки `from` в пустую клетку `to`. */
export interface PartMove {
  from: number;
  to: number;
}

/** Недостройка: деталь игрока на участке, где здания ещё нет. */
export interface Site {
  plot: string;
  region: RegionId;
  owner: PlayerId;
  part: PartId;
  /**
   * «Залог» (п. 148): жетон боя под деталью (Манёвр — как retreat). В наблюдении соперника — null.
   * До достройки жетон числится в руке, иначе рука выдала бы его; свободная рука — freeHand.
   */
  pledge?: CombatTokenId | null;
}

/** Замена руды золотом в оплате: true — одна единица, число — больше. */
export type AlchemyUse = true | number;

/** Какую деталь и куда положить; building — если это достройка. */
export interface PartChoice {
  part: PartId;
  region: RegionId;
  plot: string;
  building?: BuildingId;
  alchemy?: AlchemyUse;
  fortify?: CombatTokenId;
}

export interface PlayerState {
  resources: Resources;
  /** Спасовал в текущем размещении (окончательно до боя). */
  passed: boolean;
  /** Трек престижа (0..40). */
  prestige: number;
  /** Взятое на драфте этого раунда (до шага улучшения). */
  draftPick: { character: CharacterId | null; profession: ProfessionId | null };
  /**
   * Жетоны боя в руке и в сбросе. Открыто: рука выводится из сброса. Положенный в закрытую жетон
   * остаётся в руке до вскрытия, иначе рука выдала бы его.
   */
  combatTokens: {
    hand: Record<CombatTokenId, number>;
    discard: Record<CombatTokenId, number>;
    /** Т1: жетоны, вложенные в здания (из игры вышли). */
    invested?: Partial<Record<CombatTokenId, number>>;
  };
  /** ПО за 1-е место в регионе присутствия Правителя (п. 106). */
  presenceVp: number;
  /** ПО за 1-е место в бою по уровню Процветания и из Подполья-2 (п. 126). */
  bonusVp: number;
  /** Вариант `factions` (п. 137). */
  faction?: FactionState;
}

/** Постройка на участке региона. */
export interface Building {
  type: BuildingId;
  owner: PlayerId;
  region: RegionId;
  plot: string;
  /** Т1: вложенный жетон боя — эффект здания ×FORTIFY.multiplier. */
  fortified?: CombatTokenId;
}

/** Ресурсы на карте персонажа рабочего: Рудный барон — руда региона. */
export interface CardStash {
  workerId: string;
  owner: PlayerId;
  character: 'oreBaron' | 'oreBaron2';
  amount: number;
  region: RegionId;
}

/** Что строится: тип, регион и участок. */
export interface BuildChoice {
  building: BuildingId;
  region: RegionId;
  plot: string;
  /** Сколько руды цены заменено золотом: true — одна (Алхимик), число — больше (Ростовщик). */
  alchemy?: AlchemyUse;
  /** Т1: вложить в здание этот жетон боя из руки (Манёвр — как retreat). */
  fortify?: CombatTokenId;
  /** Доплата участка, выбранная игроком (участки из PLOT_SURCHARGE_CHOICES). */
  surcharge?: Partial<Resources>;
}

/** Откуда право стройки: Канцелярия (любой регион), награда за бой (этот регион), Архитектор. */
export type BuildSource =
  | { kind: 'chancery' }
  /** Ренегат: право стройки в регионе его локации. */
  | { kind: 'renegade'; region: RegionId }
  | { kind: 'architect'; workerId: string }
  /** Подрядчик: право стройки в регионе его локации. */
  | { kind: 'contractor'; region: RegionId }
  /** Награда за 1-е место в бою (вариант `factions`): в регионе боя. */
  | { kind: 'battle'; region: RegionId }
  /** Подрядчик колоды со стажем: достроить свою недостройку в любом регионе. */
  | { kind: 'finish' }
  /** Он же, сбросив стаж: ещё одна деталь, можно на новый участок. */
  | { kind: 'extraPart' }
  /** Звездочёт: до `left` деталей подряд в любых регионах (п. 140). */
  | { kind: 'stargazer'; left: number };

/** Жетон боя, положенный игроком в закрытую. Игрок без жетонов в руке ничего не кладёт. */
export interface CombatPlay {
  player: PlayerId;
  token: CombatTokenId;
  /** Торговцы откупились от Щита: Манёвр не пойман. */
  bribed?: true;
  /** «Знамя»: сила вытянутых жетонов Правителя. */
  banner?: number;
}

/** Текущий бой: кто какой жетон положил. До вскрытия жетоны соперников скрыты. */
export interface CombatState {
  region: RegionId;
  plays: CombatPlay[];
  revealed: boolean;
  /** Сила участников до вскрытия жетонов. */
  before: { player: PlayerId; strength: number }[];
  /** «Свои люди» (п. 150): кто уступил Правителю; null — Власть решила драться, нет — не спрашивали. */
  aside?: PlayerId | null;
}

export interface LocationState {
  /** Жетон профессии локации на этот раунд (открытый). */
  /** Профессии второго слота (автор 30.11: пара; до того — одна). */
  professionTokens: ProfessionId[];
  /** Второй слот закрыт замком после вытеснения. */
  slot2Locked: boolean;
}

export interface PowerToken {
  owner: PlayerId;
  region: RegionId;
  count: number;
}

export type Phase = 'draft' | 'upgrade' | 'placement' | 'combat' | 'upkeep' | 'gameOver';

/** Где выполняется действие слота: настоящее размещение или копирование (Подполье). */
export interface LocationActionContext {
  workerId: string;
  location: LocationId;
  slot: SlotIndex;
  /** Копирование не считается посещением локации. */
  copy: boolean;
}

/** Чей сейчас выбор и какой. getLegalActions перечисляет варианты для него. */
export type Decision =
  | { kind: 'placement'; player: PlayerId }
  | { kind: 'locationAction'; player: PlayerId; context: LocationActionContext }
  /** Драфт: круг 1 — персонаж или профессия, круг 2 — недостающее. */
  | { kind: 'draftPick'; player: PlayerId; circle: 1 | 2 }
  /** Улучшение: назначить взятую пару на рабочего или сбросить её за отступные. */
  | { kind: 'upgrade'; player: PlayerId }
  /** Конец раунда: оплатить содержание персонажа рабочего или сбросить пару за отступные. */
  | { kind: 'upkeep'; player: PlayerId; workerId: string }
  /** Палач в первом слоте: вытеснить чужого рабочего из другой локации региона (или нет). */
  | { kind: 'executioner'; player: PlayerId; workerId: string }
  /** Перед боями: Шпион может перейти в другой регион (к звезде региона) или остаться. */
  | { kind: 'spyMove'; player: PlayerId; workerId: string }
  /** Ратуша-2 (п. 136): рабочий переходит в другую локацию или остаётся. */
  | { kind: 'transfer'; player: PlayerId; workerId: string }
  /** Перед боем региона: положить в закрытую жетон боя. */
  | { kind: 'combatToken'; player: PlayerId; region: RegionId }
  /** Эффект персонажа с выбором (обязателен, если есть хоть один вариант). */
  | { kind: 'character'; player: PlayerId; workerId: string }
  /** Свободный порядок: какой эффект размещения разыграть следующим. */
  | { kind: 'effectOrder'; player: PlayerId; workerId: string }
  /** Построить здание (или отказаться) по праву стройки. */
  | { kind: 'build'; player: PlayerId; source: BuildSource }
  /** Отступление: выбрать регион, где боя ещё не было. */
  | { kind: 'retreat'; player: PlayerId; region: RegionId }
  /** Наёмник: перед боем региона выложить жетоны силы с карты (или придержать). */
  | { kind: 'garrison'; player: PlayerId; region: RegionId }
  /** Арсенал (И1): конец раунда — выкупить жетоны боя из сброса. */
  | { kind: 'rearm'; player: PlayerId }
  /** Стройка из деталей: из какой клетки сетки взять деталь. */
  | { kind: 'takePart'; player: PlayerId; part: PartId }
  /** Звездочёт: какую деталь сетки и в какую пустую клетку передвинуть. */
  | { kind: 'movePart'; player: PlayerId }
  /** «Залог» (п. 148): положить ли жетон боя под только что начатую недостройку. */
  | { kind: 'pledge'; player: PlayerId; plot: string }
  /** Пустые клетки складываются в несколько созвездий: какой апгрейд открыть. */
  | { kind: 'constellation'; player: PlayerId }
  /** Награда за 1-е место уровня 2: ПО или право стройки. */
  | { kind: 'battleReward'; player: PlayerId; region: RegionId; vp: number }
  /** Торговцы, «Подмена»: заменить вскрытую Пустышку жетоном из сброса. */
  | { kind: 'swapToken'; player: PlayerId; region: RegionId }
  /** Власть, «Свои люди» (п. 150): уступить Правителю в этом бою или драться. */
  | { kind: 'ownPeople'; player: PlayerId; region: RegionId }
  /** Торговцы: откупиться от Щита, поймавшего Манёвр. */
  | { kind: 'bribe'; player: PlayerId; region: RegionId }
  /** Сбросить ли стаж: Фонарщик после просмотра, Рудный барон при победе (п. 139). */
  | BurnDecision;

export interface BurnDecision {
  kind: 'burnSeniority';
  player: PlayerId;
  workerId: string;
  effect: 'lamplighter' | 'oreBaron2';
  region: RegionId;
}

/** Эффект размещения: персонаж, действие локации, профессия. */
export type EffectStep = 'character' | 'location' | 'profession';

/** Шаги партии, которые выполняются автоматически, пока не потребуется чьё-то решение. */
export type Task =
  | { t: 'startRound' }
  | { t: 'placementTurn'; first: boolean }
  | { t: 'askLocationAction'; player: PlayerId; context: LocationActionContext }
  /** Перед боями: Шпионы по очереди с первого игрока. */
  | { t: 'spyMoves' }
  | { t: 'askSpyMove'; player: PlayerId; workerId: string }
  /** После размещения, до Шпионов: переходы из Ратуши-2 (п. 136). */
  | { t: 'transfers' }
  | { t: 'askTransfer'; player: PlayerId; workerId: string }
  /** Бой региона: розыгрыш жетонов → вскрытие → Отступления → итог. */
  | { t: 'combat'; region: RegionId }
  | { t: 'askCombatToken'; player: PlayerId; region: RegionId }
  | { t: 'revealCombat'; region: RegionId }
  | { t: 'askRetreat'; player: PlayerId; region: RegionId }
  | { t: 'askGarrison'; player: PlayerId; region: RegionId }
  | { t: 'combatOutcome'; region: RegionId }
  /** Награда за 2-е место в бою (п. 119). */
  | { t: 'combatAftermath'; region: RegionId }
  /** Конец партии. */
  | { t: 'endGame' }
  | { t: 'askBuild'; player: PlayerId; source: BuildSource }
  /** Эффект персонажа размещённого рабочего (до действия локации). */
  | { t: 'characterEffect'; player: PlayerId; workerId: string }
  /** Эффект профессии размещённого рабочего (после действия локации). */
  | { t: 'professionEffect'; player: PlayerId; workerId: string; directSlot1: boolean }
  /**
   * Свободный порядок эффектов: какие ещё не разыграны. `character` — персонаж на момент
   * размещения (новый персонаж из Таверны в этом размещении не срабатывает).
   */
  | {
      t: 'chooseEffect';
      player: PlayerId;
      workerId: string;
      remaining: EffectStep[];
      context: LocationActionContext;
      directSlot1: boolean;
      character: CharacterId | null;
      /** «Стаж в бой»: после эффекта карты стаж уходит в силу этого региона. */
      toPower?: RegionId;
    }
  /** «Стаж в бой» (п. 147): оставшийся стаж — в жетоны силы. */
  | { t: 'seniorityPower'; workerId: string; region: RegionId }
  | { t: 'askDraft'; player: PlayerId; circle: 1 | 2 }
  | { t: 'askUpgrade'; player: PlayerId }
  | { t: 'askExecutioner'; player: PlayerId; workerId: string }
  /** Конец раунда, часть 1: содержание (пока рабочие ещё на поле и в госпитале). */
  | { t: 'startUpkeep' }
  | { t: 'askUpkeep'; player: PlayerId; workerId: string }
  | { t: 'askRearm'; player: PlayerId }
  /** Вариант `factions` (п. 137). */
  | { t: 'checkConstellations'; player: PlayerId }
  | { t: 'askPledge'; player: PlayerId; plot: string }
  | { t: 'askBattleReward'; player: PlayerId; region: RegionId; vp: number }
  | { t: 'askOwnPeople'; player: PlayerId; region: RegionId }
  | { t: 'askSwapToken'; player: PlayerId; region: RegionId }
  | { t: 'askBribe'; player: PlayerId; region: RegionId }
  | { t: 'askBurn'; decision: BurnDecision }
  | { t: 'askMovePart'; player: PlayerId }
  /** Манёвры после вскрытия: пойманные уходят, Подкрепления приходят, «Знамя» тянет жетон. */
  | { t: 'combatManeuvers'; region: RegionId }
  /** Конец раунда, часть 2: возврат рабочих, замки, Логово, первый игрок. */
  | { t: 'finishRound' };

/** Доля «любых N золота/крови». */
export interface GoldBlood {
  gold: number;
  blood: number;
}

/** Одна конверсия Канцелярии: золото → кровь или руда (OQ-65). */
/** Обмен Канцелярии: индекс в `gains` слота. */
/** Обмен Канцелярии: индекс в exchanges слота. */
export type ChanceryConversion = { exchange: number };

/** Выбор игрока при выполнении действия слота. */
export type LocationChoice =
  | { kind: 'skip' }
  | { kind: 'gain' }
  | { kind: 'lairStash'; exchanges: number }
  | { kind: 'mass'; from: 'gold' | 'blood'; times: number }
  | { kind: 'powerToken'; region: RegionId; alchemy?: AlchemyUse }
  | { kind: 'marketBuy'; pay: GoldBlood }
  | { kind: 'marketSell'; receive: GoldBlood; alchemy?: AlchemyUse }
  /** Канцелярия, 1-й слот: обмены компромата. */
  | { kind: 'chancery'; conversions: ChanceryConversion[] }
  | { kind: 'copy'; location: LocationId; slot: SlotIndex }
  | { kind: 'commissariat'; region: RegionId }
  /** Канцелярия, 2-й слот: заплатить за право стройки. */
  | { kind: 'buildRight'; alchemy?: AlchemyUse }
  /** Подполье-2: купить ПО (п. 126). */
  | { kind: 'buyVp'; alchemy?: AlchemyUse }
  /** Ратуша-1: вернуть в руку сброшенные жетоны боя (п. 126). */
  | { kind: 'recallTokens'; tokens: CombatTokenId[] }
  | {
      kind: 'tavernSwap';
      character: CharacterId;
      profession: ProfessionId;
      alchemy?: AlchemyUse;
    };

/** Выбор в эффекте персонажа. */
export type CharacterChoice =
  | { kind: 'manipulator'; to: RegionId }
  | { kind: 'renegade'; gain: 'ore' | 'build' }
  /** Наёмник (автор 24.11): сразу выложить жетоны с карты в текущий регион или копить дальше. */
  | { kind: 'mercenary'; deploy: boolean }
  | { kind: 'blackmailer'; target: PlayerId }
  /** profession null — не менять (автор 7.12: эффект Лицемера можно пропустить). */
  | { kind: 'hypocrite'; workerId: string; profession: ProfessionId | null }
  | { kind: 'intriguer'; location: LocationId }
  /** null — не использовать эффект (ответ автора 23.11). */
  | { kind: 'madman'; location: LocationId | null }
  | {
      kind: 'commissar';
      workerId: string;
      location: LocationId;
      slot: SlotIndex;
      displace: boolean;
    }
  | { kind: 'gravedigger'; workerIds: string[] }
  | { kind: 'tactician'; workerId: string }
  /** Колода со стажем (п. 139): burn — сколько стажа сбросить (0 — только основной эффект). */
  | {
      kind: 'seniority';
      burn: number;
      region?: RegionId;
      locations?: LocationId[];
      workerIds?: string[];
      players?: PlayerId[];
      tokens?: CombatTokenId[];
      place?: { workerId: string; location: LocationId; slot: SlotIndex; displace: boolean };
    }
  /** Перевёртыш: эффект персонажа соперника (и выбор внутри него, если нужен). */
  | { kind: 'shapeshifter'; character: CharacterId; inner?: CharacterChoice };

export type DraftPick =
  { kind: 'character'; character: CharacterId } | { kind: 'profession'; profession: ProfessionId };

export type UpgradeChoice = { kind: 'assign'; workerId: string } | { kind: 'discard' };

/** Куда переходит рабочий из Ратуши-2 (п. 136). */
export interface TransferTarget {
  location: LocationId;
  slot: SlotIndex;
  displace: boolean;
}

export type Action =
  | {
      type: 'place';
      workerId: string;
      location: LocationId;
      slot: SlotIndex;
      displace: boolean;
      /** Вместе с жетоном фракции «раз в раунд» (п. 137). */
      token?: true;
      /** Лицемер колоды со стажем: сбросить стаж и сменить профессию до выставления. */
      profession?: ProfessionId;
    }
  | { type: 'pass' }
  | { type: 'locationAction'; choice: LocationChoice }
  /** Ресурсы на выбор за 2-е место в бою Леса (п. 119). */
  | { type: 'build'; choice: BuildChoice | null }
  | { type: 'character'; choice: CharacterChoice }
  | { type: 'effectOrder'; effect: EffectStep }
  | { type: 'draftPick'; pick: DraftPick }
  | { type: 'upgrade'; choice: UpgradeChoice }
  | { type: 'upkeep'; choice: 'pay' | 'discard' }
  | { type: 'executioner'; target: string | null }
  /** Шпион перед боем: в свободный слот `slot` локации `location` региона `region` (автор 23.11) или остаться. */
  | { type: 'spyMove'; region: RegionId | null; location?: LocationId; slot?: SlotIndex }
  /** Ратуша-2: перейти (и сделать действие слота) или остаться (null). */
  | { type: 'transfer'; to: TransferTarget | null }
  | { type: 'combatToken'; token: CombatTokenId }
  | { type: 'retreat'; to: RegionId }
  /** Наёмник: выложить жетоны с карты в бой региона. */
  | { type: 'garrison'; deploy: boolean }
  /** Арсенал: выкупить эти жетоны из сброса (Манёвр — как retreat); пусто — ничего. */
  | { type: 'rearm'; tokens: CombatTokenId[] }
  /** Положить деталь на участок (отказ от стройки — build с choice null). */
  | { type: 'part'; choice: PartChoice }
  | { type: 'takePart'; cell: number }
  | { type: 'movePart'; move: PartMove | null }
  | { type: 'pledge'; token: CombatTokenId | null }
  | { type: 'constellation'; upgrade: UpgradeId; cells: number[] }
  | { type: 'battleReward'; take: 'vp' | 'build' }
  | { type: 'swapToken'; token: CombatTokenId | null }
  | { type: 'ownPeople'; aside: boolean }
  | { type: 'bribe'; pay: boolean }
  | { type: 'burnSeniority'; burn: boolean };

/** Причина изменения ресурсов (для журнала и статистики). */
export type ResourceReason =
  | 'location'
  | 'lairStash'
  | 'lairExchange'
  | 'mass'
  | 'market'
  | 'chancery'
  | 'copy'
  | 'buyVp'
  | 'recallTokens'
  | 'cityEntry'
  | 'displaced'
  | 'executioner'
  | 'severance'
  | 'upkeep'
  | 'build'
  | 'abbey'
  | 'shop'
  | 'character'
  | 'snitch'
  | 'oreBaron'
  | 'presenceToll'
  | 'decree'
  | 'rearm'
  | 'combatReward'
  | 'deal'
  | 'bribe'
  | 'swapToken'
  | 'sale'
  | 'treasury';

/** Откуда прямые ПО. */
export type VpReason = 'battle' | 'underground' | 'commissariat' | 'oreBaron';

/** Откуда престиж: постройка или сохранённый персонаж в конце игры. */
export type PrestigeReason =
  | 'building'
  | 'character'
  | 'effect'
  /** Знать (п. 137): «Родословная», победа с Пустышкой, оплата престижем. */
  | 'lineage'
  | 'treasury'
  | 'errand'
  | 'decoy'
  | 'status'
  /** Клеветник: забран у соперника. */
  | 'slander';

export interface CombatStrength {
  player: PlayerId;
  strength: number;
  workers: number;
}

export type GameEvent =
  | { type: 'roundStarted'; round: number; firstPlayer: PlayerId }
  | { type: 'professionTokensDealt'; tokens: Record<LocationId, ProfessionId[]> }
  | {
      type: 'workerPlaced';
      player: PlayerId;
      workerId: string;
      location: LocationId;
      slot: SlotIndex;
    }
  | { type: 'cityEntryPaid'; player: PlayerId; price: Partial<Resources> }
  /** Наёмник: жетоны силы с карты выложены в бой региона. */
  | { type: 'garrisonDeployed'; player: PlayerId; region: RegionId; count: number }
  | {
      type: 'workerDisplaced';
      by: PlayerId;
      workerId: string;
      owner: PlayerId;
      location: LocationId;
      /** slot2 — обычное вытеснение из второго слота; executioner — Палач. */
      method: 'slot2' | 'executioner';
    }
  | { type: 'passed'; player: PlayerId }
  | {
      type: 'locationActionResolved';
      player: PlayerId;
      location: LocationId;
      slot: SlotIndex;
      copy: boolean;
      choice: LocationChoice;
    }
  | {
      type: 'resourcesChanged';
      player: PlayerId;
      delta: Partial<Resources>;
      reason: ResourceReason;
    }
  /** Процветание региона выросло (п. 126). */
  | {
      type: 'prosperityRaised';
      region: RegionId;
      from: number;
      to: number;
      reason: 'build' | 'displacement' | 'ruler';
    }
  /** Прямые ПО (п. 126): награда за 1-е место по Процветанию или покупка в Подполье. */
  | {
      type: 'vpGained';
      player: PlayerId;
      vp: number;
      reason: VpReason;
    }
  | {
      type: 'tokensRecalled';
      player: PlayerId;
      tokens: CombatTokenId[];
    }
  | {
      type: 'workerMoved';
      player: PlayerId;
      workerId: string;
      to: RegionId;
      /** spy — перемещение Шпиона перед боями; retreat — Отступление; reinforce — Подкрепление. */
      method: 'spy' | 'retreat' | 'reinforce' | 'transfer';
    }
  | {
      /** Щит `player` поймал Манёвр `target` (п. 116). */
      type: 'ambushCaught';
      player: PlayerId;
      target: PlayerId;
      region: RegionId;
      token: CombatTokenId;
    }
  | ({ type: 'buildingBuilt'; player: PlayerId; source: BuildSource['kind'] } & BuildChoice)
  /** Право стройки сгорело: нет свободного участка, денег или здания в пределах лимита. */
  | {
      type: 'buildSkipped';
      player: PlayerId;
      source: BuildSource['kind'];
      /** Чего не хватило (вариант `factions`): участка или ресурсов и деталей. */
      reason?: 'plots' | 'resources';
    }
  /** От права стройки отказались. */
  | { type: 'buildDeclined'; player: PlayerId; source: BuildSource['kind'] }
  /** Деталь легла на участок (вариант `factions`). */
  | {
      type: 'partPlaced';
      player: PlayerId;
      source: BuildSource['kind'];
      part: PartId;
      region: RegionId;
      plot: string;
    }
  /** Деталь соперника сгорела: участок достроил другой. */
  | { type: 'partBurned'; player: PlayerId; part: PartId; plot: string }
  | ({ type: 'partMoved'; player: PlayerId; part: PartId } & PartMove)
  /** Какой жетон заложен, событие не говорит: он закрыт до достройки. */
  | { type: 'pledged'; player: PlayerId; plot: string }
  | { type: 'pledgeSpent'; player: PlayerId; token: CombatTokenId; plot: string }
  | { type: 'upgradeOpened'; player: PlayerId; upgrade: UpgradeId; cells: number[] }
  | { type: 'factionTokenUsed'; player: PlayerId; faction: FactionId; region: RegionId }
  | { type: 'tokenSwapped'; player: PlayerId; region: RegionId; token: CombatTokenId; cost: number }
  | { type: 'shieldBribed'; player: PlayerId; target: PlayerId; region: RegionId; gold: number }
  | { type: 'ownPeopleChosen'; player: PlayerId; region: RegionId; aside: boolean }
  | { type: 'bannerDrawn'; player: PlayerId; region: RegionId; strength: number }
  /** Стаж на карте вырос или сброшен эффектом (п. 139). */
  | { type: 'seniorityChanged'; player: PlayerId; workerId: string; delta: number }
  /** Фонарщик: игрок посмотрел закрытый жетон Правителя (что на нём — видит только он) / сбросил его. */
  | { type: 'rulerTokenPeeked'; player: PlayerId; region: RegionId }
  | { type: 'rulerTokenDropped'; player: PlayerId; region: RegionId }
  /** Эксперимент «Арсенал»: жетоны выкуплены из сброса за `cost` золота. */
  | { type: 'tokensRearmed'; player: PlayerId; tokens: CombatTokenId[]; cost: number }
  | {
      type: 'prestigeChanged';
      player: PlayerId;
      from: number;
      to: number;
      reason: PrestigeReason;
    }
  | { type: 'characterTriggered'; player: PlayerId; workerId: string; character: CharacterId }
  | { type: 'characterChoice'; player: PlayerId; workerId: string; choice: CharacterChoice }
  | { type: 'locationBlocked'; player: PlayerId; location: LocationId }
  | { type: 'locationUnblocked'; location: LocationId }
  | { type: 'professionChanged'; player: PlayerId; workerId: string; profession: ProfessionId }
  | { type: 'workerReturned'; player: PlayerId; workerId: string; to: 'reserve' | 'hospital' }
  | { type: 'commissariatTaken'; player: PlayerId; region: RegionId }
  | { type: 'combatTokenPlayed'; player: PlayerId; region: RegionId }
  | { type: 'combatTokensRevealed'; region: RegionId; plays: CombatPlay[] }
  | { type: 'combatTokensRefreshed' }
  | {
      type: 'combatResolved';
      region: RegionId;
      strengths: CombatStrength[];
      winner: PlayerId | null;
      /** 2-е место (п. 119): при ничьей за 1-е — все сильнейшие. */
      second?: PlayerId[];
      /** Уровень Процветания региона в момент боя — по нему награды (п. 128). */
      level?: number;
      /**
       * Правитель-участник (OQ-67): сила, рабочие и занял ли он 1-е место; null — Правителя нет.
       * Разбор силы (п. 117): token — открытый жетон, figure — фигурка, open — открытая часть с
       * прибавками фигурки и указа, hidden — вскрытый закрытый жетон.
       */
      ruler: {
        strength: number;
        workers: number;
        wins: boolean;
        token?: number;
        /** +RULER.presenceStrength, если в регионе стоит фигурка Правителя. */
        figure?: number;
        open?: number;
        hidden?: number;
      } | null;
      /** Сила участников до вскрытия жетонов (для статистики «слабый побеждает»). */
      before?: { player: PlayerId; strength: number }[];
    }
  | { type: 'rulerVp'; vp: number; total: number; reason: 'round' | 'battle' }
  | {
      type: 'decreeRevealed';
      decree: DecreeId | null;
      presence: RegionId | null;
      strength: Record<RegionId, number>;
    }
  | { type: 'presenceVp'; player: PlayerId; region: RegionId; vp: number }
  | { type: 'rulerWon'; vp: number }
  | {
      type: 'draftOffered';
      characters: CharacterId[];
      professions: ProfessionId[];
    }
  | { type: 'draftPicked'; player: PlayerId; pick: DraftPick }
  | {
      type: 'workerUpgraded';
      player: PlayerId;
      workerId: string;
      character: CharacterId;
      profession: ProfessionId;
    }
  | {
      type: 'pairDiscarded';
      player: PlayerId;
      character: CharacterId;
      profession: ProfessionId;
      reason: 'draft' | 'replaced' | 'upkeep';
    }
  | { type: 'upkeepPaid'; player: PlayerId; workerId: string; blood: number }
  | {
      type: 'tavernSwapped';
      player: PlayerId;
      workerId: string;
      character: CharacterId;
      profession: ProfessionId;
    }
  | { type: 'roundEnded'; round: number }
  | { type: 'gameOver' };

export interface GameState {
  config: GameConfig;
  round: number;
  firstPlayer: PlayerId;
  phase: Phase;
  players: PlayerState[];
  workers: Worker[];
  locations: Record<LocationId, LocationState>;
  /** Копилка Логова и занят ли в этом раунде его второй слот (тогда копилка не растёт). */
  lair: { stash: number; slot2Taken: boolean };
  /** Процветание регионов (п. 126): общий трек, только растёт. */
  prosperity: Record<RegionId, number>;
  powerTokens: PowerToken[];
  /** Жетон Комиссариата на этот раунд: у кого и для боя какого региона. */
  commissariat: { owner: PlayerId; region: RegionId } | null;
  /** Постройки (строительство — этап 4). */
  buildings: Building[];
  /** Недостройки (вариант `factions`). */
  sites: Site[];
  /** Идущий бой (между розыгрышем жетонов и итогом). */
  combat: CombatState | null;
  /** Победители боёв этого раунда (для Рудного барона). */
  combatWinners: Partial<Record<RegionId, PlayerId | null>>;
  /** Ресурсы «на карте» персонажа (Доносчик, Рудный барон) до конца раунда. */
  cardStash: CardStash[];
  /** Локации, закрытые Интриганом до начала следующего хода владельца. */
  blocks: { location: LocationId; owner: PlayerId }[];
  /** Алхимик активен в текущем размещении этого игрока. */
  alchemy: PlayerId | null;
  /** Ростовщик: сколько руды ещё можно заменить (нет поля — действует Алхимик, одна замена). */
  alchemyOre?: number;
  /** Чей ход размещения сейчас (или был последним). */
  placementCurrent: PlayerId;
  /** Колода персонажей. Порядок скрыт от игроков. */
  deck: CharacterId[];
  /** Сброшенные персонажи (из игры не возвращаются: 30 карт = 6 раундов × 5). */
  discard: CharacterId[];
  /** Выложенное на драфт; после драфта — пары, оставшиеся для Таверны. Открыто. */
  offer: { characters: CharacterId[]; professions: ProfessionId[] };
  /**
   * Пул профессий для драфта draftSize = 'players' (в правилах по умолчанию пуст): жетоны, из
   * которых тянутся профессии драфта. Состав открыт (его можно сосчитать), порядок не важен.
   */
  professionPool: ProfessionId[];
  tasks: Task[];
  pending: Decision | null;
  /** Правитель (переключатель ruler); null — без него. Всё открыто. */
  ruler: RulerState | null;
  /** Состояние генератора случайных чисел. Скрыто от игроков. */
  rng: number;
}

/** Правитель (ответ автора 9.12, п. 112; OQ-67). Сила по регионам открыта с начала раунда. */
export interface RulerState {
  vp: number;
  /** Правитель дошёл до порога: партия окончена, все игроки проиграли. */
  won: boolean;
  /** Открытая сила в бою региона: открытый жетон и прибавки (указ, фигурка). */
  strength: Record<RegionId, number>;
  /**
   * Закрытые жетоны силы регионов до их боя (п. 117): сумма; в наблюдении — null (неизвестно).
   * Вскрытый в бою жетон прибавляется к strength и отсюда убирается.
   */
  hidden?: Partial<Record<RegionId, number | null>>;
  /** Кто подсмотрел закрытые жетоны региона (Фонарщик, п. 139): им они видны. */
  peeked?: Partial<Record<RegionId, PlayerId[]>>;
  /** Жетоны силы, уже открытые в этом раунде (для determinize: что осталось в мешке). */
  drawn?: number[];
  /** Остаток мешка силы после раздачи раунда (для «Знамени», п. 137). Скрыт: выдал бы закрытые жетоны. */
  bag?: number[];
  /** Открытый жетон силы каждого региона без прибавок (для разбора силы в итогах боя). */
  token?: Partial<Record<RegionId, number>>;
  /** Открытый королевский указ раунда (п. 103). */
  decree?: DecreeId;
  /** Регион, где на раунд стоит фигурка Правителя (п. 105). */
  presence?: RegionId;
  /** Колода указов без вытянутых (п. 120); в наблюдении порядок скрыт. */
  decreeDeck?: DecreeId[];
  /** Сколько раз открыта «Городская пошлина»: вход в Город дороже до конца партии. */
  cityToll?: number;
}

/** Что видит игрок: всё открытое, без скрытой информации. */
export interface Observation {
  viewer: PlayerId;
  config: GameState['config'];
  round: number;
  firstPlayer: PlayerId;
  phase: Phase;
  players: PlayerState[];
  workers: Worker[];
  locations: GameState['locations'];
  lair: GameState['lair'];
  prosperity: GameState['prosperity'];
  powerTokens: PowerToken[];
  commissariat: GameState['commissariat'];
  buildings: Building[];
  /** Недостройки (вариант `factions`). */
  sites: Site[];
  /** Идущий бой: до вскрытия видны только свои жетоны, чужие — как null. */
  combat: {
    region: RegionId;
    revealed: boolean;
    plays: (Omit<CombatPlay, 'token'> & { token: CombatTokenId | null })[];
    before: CombatState['before'];
    aside?: PlayerId | null;
  } | null;
  combatWinners: GameState['combatWinners'];
  cardStash: CardStash[];
  blocks: GameState['blocks'];
  alchemy: PlayerId | null;
  alchemyOre?: number;
  placementCurrent: PlayerId;
  /** Сколько карт осталось в колоде (порядок скрыт). */
  deckSize: number;
  discard: CharacterId[];
  offer: GameState['offer'];
  professionPool: ProfessionId[];
  /** Очередь предстоящих шагов (без скрытых данных). */
  tasks: Task[];
  pending: Decision | null;
  ruler: RulerState | null;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}
