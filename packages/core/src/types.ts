import type {
  BattleCardId,
  CityCardId,
  CitySide,
  DecreeId,
  ReconCardId,
  BuildingId,
  CharacterId,
  CombatTokenId,
  LocationId,
  ProfessionId,
  QuestCardId,
  QuestReward,
  QuestTier,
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
  /** У места Цитадели региона (перемещённые Шпион и Отступление): в бою считаются, в локации не стоят. */
  | { kind: 'citadelSpot'; region: RegionId };

export interface Worker {
  id: string;
  owner: PlayerId;
  profession: ProfessionId | null;
  character: CharacterId | null;
  position: Position;
  /** Наёмник: жетоны силы на карте (копятся между раундами; уходят вместе с персонажем). */
  garrison?: number;
  /** v2: сторона рабочего в Городе (п. 89); вне Города стороны нет. */
  side?: CitySide;
}

export interface PlayerState {
  resources: Resources;
  influence: Record<RegionId, number>;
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
  combatTokens: { hand: Record<CombatTokenId, number>; discard: Record<CombatTokenId, number> };
  /**
   * Полученные бонусы позиций треков (переключатель trackBoosts) и награды отметок отрицательного
   * трека (influenceModel=reverse): ключи «регион-позиция», например `forest-2`, `forest--3`.
   */
  trackBoostsTaken: string[];
  /** Постоянные ПО (Шпиль, influenceModel=reverse). */
  bonusVp: number;
  /** Постоянная сила в боях региона — награда отметки −3 (influenceModel=reverse). */
  undergroundStrength: Record<RegionId, number>;
  /** ПО за квесты компромата (kompromatQuests). */
  questVp: number;
}

/** Квест в конце партии: карта-квест и вложенные в неё карты-улучшения. */
export interface QuestScore {
  quest: QuestCardId;
  upgrades: QuestCardId[];
}

/**
 * Квесты компромата (kompromatQuests): колода и руки карт. Рука игрока скрыта от соперников,
 * они видят только размер руки (= компромат). Раскладка в конце партии открыта.
 */
export interface QuestState {
  /** Колода. Порядок скрыт. */
  deck: QuestCardId[];
  /** Сброшенные в счёт потраченного компромата (лицом вниз). Скрыты. */
  discard: QuestCardId[];
  /** Руки игроков. */
  hands: QuestCardId[][];
  /** Сколько карт игрок ещё должен сбросить за потраченный компромат. */
  owed: number[];
  /** Раскладка в конце партии. */
  scored: QuestScore[][];
  /** Игрок закончил раскладку. */
  done: boolean[];
}

/** Постройка. Цитадель стоит на звезде региона (plot = null), остальные — на участке. */
export interface Building {
  type: BuildingId;
  owner: PlayerId;
  region: RegionId;
  plot: string | null;
}

/** Ресурсы на карте персонажа рабочего: Доносчик — компромат, Рудный барон — руда региона. */
export interface CardStash {
  workerId: string;
  owner: PlayerId;
  character: 'oreBaron';
  amount: number;
  region: RegionId;
}

/** Что строится: тип, регион и участок (Цитадель — на звезде региона, plot = null). */
export interface BuildChoice {
  building: BuildingId;
  region: RegionId;
  plot: string | null;
  /** Алхимик: 1 руда цены заменена на 1 золото. */
  alchemy?: true;
  /** Доплата участка, выбранная игроком (участки из PLOT_SURCHARGE_CHOICES). */
  surcharge?: Partial<Resources>;
}

/** Откуда право стройки: Канцелярия (любой регион), награда за бой (этот регион), Архитектор. */
export type BuildSource =
  | { kind: 'chancery' }
  | { kind: 'reward'; region: RegionId }
  /** Ренегат: право стройки в регионе его локации. */
  | { kind: 'renegade'; region: RegionId }
  | { kind: 'architect'; workerId: string }
  /** Отметка −2 отрицательного трека (influenceModel=reverse): стройка в этом регионе. */
  | { kind: 'underground'; region: RegionId }
  /** Отметка −4 (influenceModel=reverse): право построить Обелиск в этом регионе. */
  | { kind: 'obelisk'; region: RegionId }
  /** Подрядчик: право стройки в регионе его локации. */
  | { kind: 'contractor'; region: RegionId };

/** Жетон боя, положенный игроком в закрытую. Игрок без жетонов в руке ничего не кладёт. */
export interface CombatPlay {
  player: PlayerId;
  token: CombatTokenId;
  /** Приманка (influenceModel=reverse): сколько влияния игрок теряет при вскрытии. */
  influenceLoss?: number;
}

/** Текущий бой: кто какой жетон положил. До вскрытия жетоны соперников скрыты. */
export interface CombatState {
  region: RegionId;
  plays: CombatPlay[];
  revealed: boolean;
  /** v2, Город: тайные ставки компромата за стороны (п. 98), видны после вскрытия. */
  intrigues?: CityIntrigue[];
}

export interface CityIntrigue {
  player: PlayerId;
  side: CitySide;
  count: number;
}

/** Итог Города по стороне: сила рабочих и личных бонусов, компромат, жетон Правителя. */
export interface CitySideTotal {
  side: CitySide;
  strength: number;
  intrigue: number;
  ruler: number;
  total: number;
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
  | { kind: 'combatReward'; player: PlayerId; region: RegionId }
  /** v2: рабочий оказался в Городе — владелец выбирает его сторону (п. 89). */
  | { kind: 'citySide'; player: PlayerId; workerId: string }
  /** v2: тайная ставка компромата за сторону перед вскрытием Города (п. 98). */
  | { kind: 'cityIntrigue'; player: PlayerId }
  /** Драфт: круг 1 — персонаж или профессия, круг 2 — недостающее. */
  | { kind: 'draftPick'; player: PlayerId; circle: 1 | 2 }
  /** Улучшение: назначить взятую пару на рабочего или сбросить её за отступные. */
  | { kind: 'upgrade'; player: PlayerId }
  /** Конец раунда: оплатить содержание персонажа рабочего или сбросить пару за отступные. */
  | { kind: 'upkeep'; player: PlayerId; workerId: string }
  /** Палач в первом слоте: вытеснить чужого рабочего из другой локации региона (или нет). */
  | { kind: 'executioner'; player: PlayerId; workerId: string }
  /** Перед боями: Шпион может перейти в другой регион (к месту Цитадели) или остаться. */
  | { kind: 'spyMove'; player: PlayerId; workerId: string }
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
  /** Квесты компромата: какую карту сбросить за потраченный компромат. */
  | { kind: 'questDiscard'; player: PlayerId }
  /** Квесты компромата, конец партии: разложить карты в квесты и улучшения. */
  | { kind: 'questScoring'; player: PlayerId };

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
  /** Бой региона: розыгрыш жетонов → вскрытие → Отступления → итог. */
  | { t: 'combat'; region: RegionId }
  | { t: 'askCombatToken'; player: PlayerId; region: RegionId }
  | { t: 'askCityIntrigue'; player: PlayerId }
  | { t: 'revealCombat'; region: RegionId }
  | { t: 'askRetreat'; player: PlayerId; region: RegionId }
  | { t: 'askGarrison'; player: PlayerId; region: RegionId }
  | { t: 'combatOutcome'; region: RegionId }
  | { t: 'combatAftermath'; region: RegionId }
  | { t: 'askQuestDiscard'; player: PlayerId }
  | { t: 'askQuestScoring'; player: PlayerId }
  /** Конец партии после раскладки квестов. */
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
    }
  | { t: 'askDraft'; player: PlayerId; circle: 1 | 2 }
  | { t: 'askUpgrade'; player: PlayerId }
  | { t: 'askExecutioner'; player: PlayerId; workerId: string }
  /** Конец раунда, часть 1: содержание (пока рабочие ещё на поле и в госпитале). */
  | { t: 'startUpkeep' }
  | { t: 'askUpkeep'; player: PlayerId; workerId: string }
  /** Конец раунда, часть 2: возврат рабочих, замки, Логово, первый игрок. */
  | { t: 'finishRound' };

/** Доля «любых N золота/крови». */
export interface GoldBlood {
  gold: number;
  blood: number;
}

/** Одна конверсия Канцелярии: 1 компромат → золото/кровь или руда. */
export type ChanceryConversion = { to: 'goldBlood'; gold: number; blood: number } | { to: 'ore' };

/** Выбор игрока при выполнении действия слота. */
export type LocationChoice =
  | { kind: 'skip' }
  | { kind: 'gain' }
  | { kind: 'lairStash'; exchanges: number }
  | { kind: 'mass'; from: 'gold' | 'blood'; times: number }
  | { kind: 'powerToken'; region: RegionId }
  | { kind: 'marketBuy'; pay: GoldBlood }
  | { kind: 'marketSell'; receive: GoldBlood; alchemy?: true }
  /** Канцелярия: обмены компромата и, если buildRight, затем право стройки. */
  | { kind: 'chancery'; conversions: ChanceryConversion[]; buildRight?: true }
  /** Ратуша; `split` — второе влияние обмена на 2 в другой регион (автор 24.11). */
  | { kind: 'cityHall'; offer: number; region: RegionId; split?: RegionId; alchemy?: true }
  | { kind: 'copy'; location: LocationId; slot: SlotIndex }
  | { kind: 'revive'; workerId: string; alchemy?: true }
  | { kind: 'commissariat'; region: RegionId }
  /** Канцелярия: заплатить компромат за право стройки. */
  | { kind: 'buildRight' }
  | { kind: 'tavernSwap'; character: CharacterId; profession: ProfessionId };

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
  /** Перевёртыш: эффект персонажа соперника (и выбор внутри него, если нужен). */
  | { kind: 'shapeshifter'; character: CharacterId; inner?: CharacterChoice };

export type DraftPick =
  { kind: 'character'; character: CharacterId } | { kind: 'profession'; profession: ProfessionId };

export type UpgradeChoice = { kind: 'assign'; workerId: string } | { kind: 'discard' };

export type Action =
  | { type: 'place'; workerId: string; location: LocationId; slot: SlotIndex; displace: boolean }
  | { type: 'pass' }
  /** v2, разведка: потратить трек и тайно посмотреть карту битвы региона (не тратит ход). */
  | { type: 'peek'; region: RegionId }
  | { type: 'citySide'; side: CitySide }
  | { type: 'cityIntrigue'; side: CitySide; count: number }
  | { type: 'locationAction'; choice: LocationChoice }
  /** Награда за бой; 'vp' — постоянное ПО вместо награды (Шпиль, influenceModel=reverse). */
  | { type: 'combatReward'; choice: 'influence' | 'build' | 'vp' }
  | { type: 'build'; choice: BuildChoice | null }
  | { type: 'character'; choice: CharacterChoice }
  | { type: 'effectOrder'; effect: EffectStep }
  | { type: 'draftPick'; pick: DraftPick }
  | { type: 'upgrade'; choice: UpgradeChoice }
  | { type: 'upkeep'; choice: 'pay' | 'discard' }
  | { type: 'executioner'; target: string | null }
  /** Шпион перед боем: в свободный слот `slot` локации `location` региона `region` (автор 23.11) или остаться. */
  | { type: 'spyMove'; region: RegionId | null; location?: LocationId; slot?: SlotIndex }
  | { type: 'combatToken'; token: CombatTokenId; influenceLoss?: number }
  | { type: 'retreat'; to: RegionId }
  /** Наёмник: выложить жетоны с карты в бой региона. */
  | { type: 'garrison'; deploy: boolean }
  | { type: 'questDiscard'; card: QuestCardId }
  /** Раскладка квестов: карта — квест, карта — улучшение квеста с номером `quest`, или готово. */
  | { type: 'questScoring'; op: 'quest'; card: QuestCardId }
  | { type: 'questScoring'; op: 'upgrade'; quest: number; card: QuestCardId }
  /** Убрать выложенный квест: его карта и карты оплаты возвращаются в руку (автор 30.11). */
  | { type: 'questScoring'; op: 'remove'; quest: number }
  | { type: 'questScoring'; op: 'done' };

/** Причина изменения ресурсов (для журнала и статистики). */
export type ResourceReason =
  | 'location'
  /** v2: награда за место на карте битвы. */
  | 'battle'
  /** v2: ставка компромата за сторону Города. */
  | 'intrigue'
  /** v2: пошлина за рабочего в регионе присутствия Правителя. */
  | 'presenceToll'
  /** Квесты компромата: стартовые карты. */
  | 'questStart'
  | 'lairStash'
  | 'lairExchange'
  | 'mass'
  | 'market'
  | 'chancery'
  | 'copy'
  | 'revive'
  | 'cityHall'
  | 'cityEntry'
  | 'displaced'
  | 'executioner'
  | 'severance'
  | 'upkeep'
  | 'build'
  | 'abbey'
  | 'shop'
  | 'cityCitadel'
  | 'character'
  | 'snitch'
  | 'oreBaron'
  | 'trackBoost'
  | 'underground'
  | 'obelisk';

/** Откуда изменение влияния (для журнала и статистики). */
export type InfluenceReason =
  | 'combat'
  | 'combatBonus'
  | 'domination'
  | 'cityHall'
  | 'diplomat'
  | 'manipulator'
  | 'renegade'
  | 'blackmailer'
  | 'patron'
  | 'decoy'
  | 'retreat'
  | 'obelisk';

/** Откуда престиж: постройка или сохранённый персонаж в конце игры. */
export type PrestigeReason = 'building' | 'character' | 'effect' | 'quest';

export interface CombatStrength {
  player: PlayerId;
  strength: number;
  workers: number;
}

/** Место в конфликте с картой битвы: игрок, Правитель или пусто (ничья аннулирует место). */
export type BattlePlace = PlayerId | 'ruler' | null;

/**
 * v2 (conflictModel = 'ruler'): Правитель. Сила по регионам открыта с начала раунда, карты битвы
 * закрыты до разрешения (`revealed`).
 */
export interface RulerState {
  vp: number;
  /** Правитель дошёл до порога: партия окончена, все игроки проиграли. */
  won: boolean;
  strength: Partial<Record<RegionId, number>>;
  battle: Partial<Record<RegionId, BattleCardId>>;
  revealed: RegionId[];
  /** Этап 2: открытые карты разведки раунда (что продвигает трек в регионе). */
  reconCards: Partial<Record<RegionId, ReconCardId>>;
  /** Личные треки разведки по игрокам: по региону или общий ('shared'), см. reconTracks.
   * Открыты всем, как фишки на поле (OQ-55); скрыта только подсмотренная карта. */
  recon: Partial<Record<ReconKey, number>>[];
  /** Кто в этом раунде посмотрел карту битвы какого региона (факт открыт, карта — только ему). */
  peeks: { player: PlayerId; region: RegionId }[];
  /** Этап 3: открытая карта наград Города на раунд (п. 99). */
  cityCard?: CityCardId;
  /** Этап 3: жетоны Правителя на стороны Города — в закрытую до вскрытия (OQ-58). */
  cityTokens: Partial<Record<CitySide, number>>;
  /** Этап 4: открытый королевский указ раунда (п. 103). */
  decree?: DecreeId;
  /** Этап 4: регион, где на раунд стоит фигурка Правителя (п. 105). */
  presence?: RegionId;
}

/** Ключ трека разведки: регион (вариант А) или общий трек (вариант Б). */
export type ReconKey = RegionId | 'shared';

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
  | { type: 'trackBoost'; player: PlayerId; region: RegionId; at: number }
  /** Награда отметки отрицательного трека (influenceModel=reverse). */
  | { type: 'undergroundMark'; player: PlayerId; region: RegionId; at: number }
  /** Наёмник: жетоны силы с карты выложены в бой региона. */
  | { type: 'garrisonDeployed'; player: PlayerId; region: RegionId; count: number }
  /** Шпиль: победитель взял постоянное ПО вместо награды. */
  | { type: 'spireVp'; player: PlayerId; region: RegionId; vp: number }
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
  | {
      type: 'influenceChanged';
      player: PlayerId;
      region: RegionId;
      from: number;
      to: number;
      reason: InfluenceReason;
    }
  | { type: 'cityEntryRaised'; region: RegionId; cost: number }
  | { type: 'workerRevived'; player: PlayerId; workerId: string }
  | {
      type: 'workerMoved';
      player: PlayerId;
      workerId: string;
      to: RegionId;
      /** spy — перемещение Шпиона перед боями; retreat — Отступление. */
      method: 'spy' | 'retreat';
    }
  | ({ type: 'buildingBuilt'; player: PlayerId } & BuildChoice)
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
    }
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
  | { type: 'questCardsDrawn'; player: PlayerId; cards: QuestCardId[] }
  | { type: 'questCardDiscarded'; player: PlayerId; card: QuestCardId }
  | {
      type: 'questScored';
      player: PlayerId;
      quest: QuestCardId;
      level: QuestTier;
      tier: QuestTier | 0;
      reward: QuestReward;
    }
  | {
      type: 'battleResolved';
      region: RegionId;
      card: BattleCardId;
      rulerStrength: number;
      rulerWorkers: number;
      strengths: CombatStrength[];
      places: BattlePlace[];
    }
  | { type: 'rulerVp'; vp: number; total: number; reason: 'round' | 'battle' }
  | { type: 'citySideChosen'; player: PlayerId; workerId: string; side: CitySide }
  | { type: 'decreeRevealed'; decree: DecreeId | null; presence: RegionId | null }
  | { type: 'presenceVp'; player: PlayerId; region: RegionId; vp: number }
  /** Ставка сделана; сколько и за кого — видно только после вскрытия. */
  | { type: 'cityIntriguePlayed'; player: PlayerId }
  | {
      type: 'cityResolved';
      card: CityCardId;
      sides: CitySideTotal[];
      intrigues: CityIntrigue[];
      /** Победившая сторона; равенство сумм — победа Правителя (п. 101). */
      winner: CitySide | 'ruler';
      /** Личный вклад участников победившей стороны, места по порядку (null — ничья мест). */
      contributions: CombatStrength[];
      places: (PlayerId | null)[];
    }
  | { type: 'reconGained'; player: PlayerId; region: RegionId; gain: number; total: number }
  | { type: 'battlePeeked'; player: PlayerId; region: RegionId }
  | { type: 'rulerWon'; vp: number }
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
  /** Регионы, в которых уже сработал рубеж подорожания входа в Город. */
  cityEntryRaisedRegions: RegionId[];
  /** Кто первым достиг максимума трека (жетон первенства). */
  firstToMax: Partial<Record<RegionId, PlayerId>>;
  powerTokens: PowerToken[];
  /** Жетон Комиссариата на этот раунд: у кого и для боя какого региона. */
  commissariat: { owner: PlayerId; region: RegionId } | null;
  /** Постройки (строительство — этап 4). */
  buildings: Building[];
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
  /** Квесты компромата (kompromatQuests); null — выключены. */
  quests: QuestState | null;
  /** v2: Правитель (conflictModel = 'ruler'); null — прежний бой жетонами. */
  ruler: RulerState | null;
  /** Состояние генератора случайных чисел. Скрыто от игроков. */
  rng: number;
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
  cityEntryRaisedRegions: RegionId[];
  firstToMax: GameState['firstToMax'];
  powerTokens: PowerToken[];
  commissariat: GameState['commissariat'];
  buildings: Building[];
  /** Идущий бой: до вскрытия видны только свои жетоны, чужие — как null. */
  combat: {
    region: RegionId;
    revealed: boolean;
    plays: { player: PlayerId; token: CombatTokenId | null; influenceLoss?: number }[];
    intrigues?: CityIntrigue[];
  } | null;
  combatWinners: GameState['combatWinners'];
  cardStash: CardStash[];
  blocks: GameState['blocks'];
  alchemy: PlayerId | null;
  placementCurrent: PlayerId;
  /** Сколько карт осталось в колоде (порядок скрыт). */
  deckSize: number;
  discard: CharacterId[];
  offer: GameState['offer'];
  professionPool: ProfessionId[];
  /** Очередь предстоящих шагов (без скрытых данных). */
  tasks: Task[];
  pending: Decision | null;
  /** Квесты компромата: своя рука, размеры чужих рук, открытая раскладка. */
  quests: {
    hand: QuestCardId[];
    handSizes: number[];
    owed: number[];
    deckSize: number;
    discardSize: number;
    scored: QuestScore[][];
    done: boolean[];
  } | null;
  /** Правитель: карты битвы видны только вскрытые. */
  ruler: RulerState | null;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}
