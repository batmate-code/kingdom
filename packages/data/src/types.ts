export type RegionId = 'forest' | 'valley' | 'city';

export type LocationId =
  | 'mine'
  | 'witchCircle'
  | 'lair'
  | 'mass'
  | 'market'
  | 'tavern'
  | 'chancery'
  | 'underground'
  | 'commissariat'
  | 'cityHall';

export type ProfessionId = 'guard' | 'executioner' | 'architect' | 'aristocrat' | 'spy';

/** Руда на компонентах называется «серебро». */
export type ResourceId = 'gold' | 'blood' | 'ore' | 'compromat';

export type Resources = Record<ResourceId, number>;

export type BuildingId = 'crypt' | 'abbey' | 'shop';

export type CombatTokenId =
  | 'decoy'
  | 'thrust'
  | 'plus2'
  | 'shield'
  | 'retreat'
  | 'reinforce'
  /** «Знамя» (п. 137) — третий режим Манёвра Власти; отдельного жетона в руке нет. */
  | 'banner';

export type SlotIndex = 1 | 2;

/** Обмен Канцелярии: cost → gain. */
export interface ChanceryExchange {
  cost: Partial<Resources>;
  gain: Partial<Resources>;
  /** Вместо ресурсов — право стройки (п. 131), не больше одного за действие (OQ-83). */
  build?: true;
}

/**
 * Действие слота локации. `kind` — id обработчика в core, остальные поля — его параметры.
 * Новая цифра в правилах меняется здесь, без правки движка.
 */
export type SlotAction =
  /** Получить фиксированные ресурсы. */
  | { kind: 'gain'; gain: Partial<Resources> }
  /** Логово, второй слот: забрать всю накопленную руду. */
  /** Логово, второй слот: забрать копилку руды и до maxExchanges раз bloodPerOre крови → 1 руда. */
  | { kind: 'lairStash'; bloodPerOre: number; maxExchanges: number }
  /** Месса: одно направление до maxTimes раз, unit золота → rate крови или unit крови → rate золота. */
  /** Месса: unit золота (крови) → rate крови (золота), до maxTimes раз. */
  | { kind: 'mass'; unit: number; rate: number; maxTimes: number }
  /** Месса, второй слот (автор 24.11): count жетонов силы в любой регион. */
  | { kind: 'powerToken'; count: number; cost: Partial<Resources> }
  /** Рынок: один обмен — buyCost золота/крови → ore руды или ore руды → sellGain золота/крови. */
  /** Рынок: buyCost золота/крови в любом соотношении → ore руды; sellGain — продажа руды (null — нет). */
  | { kind: 'market'; ore: number; buyCost: number; sellGain: number | null }
  /** Канцелярия, первый слот (п. 126): до maxActions обменов из exchanges (повторяются). */
  | { kind: 'chancery'; maxActions: number; exchanges: readonly ChanceryExchange[] }
  /** Канцелярия, второй слот: cost → право стройки. */
  | { kind: 'chanceryBuild'; cost: Partial<Resources> }
  /** Подполье: goldCost золота → действие другой локации (кроме Подполья) из регионов scope. */
  | { kind: 'copy'; goldCost: number; scope: readonly RegionId[] }
  /** Комиссариат, первый слот: взять жетон Комиссариата и выбрать регион. */
  | { kind: 'commissariatToken' }
  /** Комиссариат, второй слот: cost → вернуть своего рабочего из госпиталя в запас. */
  /** Вернуть всех своих рабочих из госпиталя, bloodPerWorker крови за каждого (п. 121). */
  /** Таверна, первый слот: заменить пару «персонаж + профессия» на оставшуюся после драфта. */
  | { kind: 'tavernSwap' }
  /** Подполье-2 (п. 126): cost → vp ПО. */
  | { kind: 'buyVp'; cost: Partial<Resources>; vp: number }
  /**
   * Ратуша-2 (п. 136): после того как все спасовали, рабочий отсюда может перейти в другую локацию
   * и сделать действие слота. При размещении действия нет.
   */
  | { kind: 'transfer' }
  /** Ратуша-1 (п. 136): вернуть в руку до max своих сброшенных жетонов боя. */
  | { kind: 'recallTokens'; max: number };

export interface RegionDef {
  id: RegionId;
  name: string;
}

export interface LocationDef {
  id: LocationId;
  name: string;
  region: RegionId;
  /** Действия первого и второго слота. */
  slots: readonly [SlotAction, SlotAction];
}

export interface ProfessionDef {
  id: ProfessionId;
  name: string;
  color: string;
  /** Сила рабочего в бою. */
  combatStrength: number;
  /** Рабочего нельзя вытеснить. */
  immuneToDisplacement: boolean;
  /** Не платит за вход в Город. */
  freeCityEntry: boolean;
  /** Эффект профессии для подсказок интерфейса (по таблице профессий в rules.md). */
  text: string;
}

export interface BuildingDef {
  id: BuildingId;
  name: string;
  cost: Partial<Resources>;
  /** Престиж за 1-е, 2-е, 3-е здание этого типа у игрока. */
  prestige: readonly number[];
}

export interface PlotDef {
  id: string;
  region: RegionId;
  /** Соседние локации: одна для одиночного участка, две для двойного. */
  adjacent: readonly LocationId[];
  /** Доплата за строительство на двойном участке. */
  surcharge: Partial<Resources>;
}

export interface CombatTokenDef {
  id: CombatTokenId;
  name: string;
  /** Сколько таких жетонов в наборе игрока. */
  count: number;
  /** Прибавка к силе (у Щита — только если он что-то сломал). */
  strength: number;
  /** Один физический жетон на два варианта (Манёвр): сыгран один — в сброс уходят оба. */
  sharesWith?: CombatTokenId;
  /** Эффект жетона для интерфейса (правила, таблица жетонов боя). */
  text: string;
}

/** Прежняя колода; те же id — у артов. */
export type ClassicCharacterId =
  | 'scavenger'
  | 'snitch'
  | 'bloodsucker'
  | 'marauder'
  | 'troublemaker'
  | 'alchemist'
  | 'storekeeper'
  | 'treasurer'
  | 'werewolf'
  | 'informant'
  | 'manipulator'
  | 'officer'
  | 'madman'
  | 'infiltrator'
  | 'diplomat'
  | 'oreMiner'
  | 'intriguer'
  | 'nightHunter'
  | 'hypocrite'
  | 'commissar'
  | 'saboteur'
  | 'patron'
  | 'oreBaron'
  | 'gravedigger'
  | 'tactician'
  | 'chronicler'
  | 'mason'
  | 'pickpocket'
  | 'renegade'
  | 'blackmailer'
  | 'mercenary'
  | 'armorer'
  | 'shapeshifter'
  | 'contractor';

/** Колода со стажем (п. 139). */
export type SeniorityCharacterId =
  | 'lamplighter'
  | 'hypocrite2'
  | 'bloodsucker2'
  | 'guardsman'
  | 'treasurer2'
  | 'confessor'
  | 'veteran'
  | 'gatekeeper'
  | 'moneylender'
  | 'pickpocket2'
  | 'oreMiner2'
  | 'troublemaker2'
  | 'barber'
  | 'mason2'
  | 'mentor'
  | 'contractor2'
  | 'oreBaron2'
  | 'shapeshifter2'
  | 'bonesetter'
  | 'extortionist'
  | 'chronicler2'
  | 'armsmith'
  | 'stargazer'
  | 'saboteur2'
  | 'armorer2'
  | 'slanderer'
  | 'messenger'
  | 'gravedigger2'
  | 'officer2'
  | 'renegade2';

export type CharacterId = ClassicCharacterId | SeniorityCharacterId;

/** Эффект стажа: keep — стаж лежит на карте, burn — сбрасывается ради разового эффекта. */
export interface SeniorityLine {
  kind: 'keep' | 'burn';
  count: number;
  text: string;
}

export interface CharacterDef {
  id: CharacterId;
  name: string;
  /** Содержание в крови за раунд. */
  upkeep: number;
  /** Текст эффекта с карты (для интерфейса). */
  text: string;
  /** Чей арт на карте, если не свой. */
  art?: ClassicCharacterId;
  /** Эффекты стажа (колода со стажем). */
  seniority?: readonly SeniorityLine[];
}

export interface UpkeepTier {
  upkeep: number;
  /** Отступные при сбросе персонажа. */
  severance: Partial<Resources>;
  /** Престиж в конце игры за сохранённого персонажа. */
  endPrestige: number;
}
