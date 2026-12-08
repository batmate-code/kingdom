import {
  CHARACTER_ORDER,
  CHARACTERS_DISABLED,
  DRAFT_BY_PLAYERS,
  GAME,
  type CharacterId,
} from '@vampire/data';

/**
 * Спорные и изменяемые правила. Значение по умолчанию — правило игры (ответ автора или текущее
 * решение по открытому вопросу из docs/open-questions.md). Другие значения — для экспериментов
 * с балансом в симуляторе.
 */
export interface RuleToggles {
  /** OQ-1 (закрыт, автор: да): можно занять локацию и не делать платный обмен. */
  locationActionOptional: boolean;
  /** OQ-2 (закрыт, автор: да): можно вытеснить своего рабочего. */
  allowDisplaceOwnWorker: boolean;
  /** OQ-5 (закрыт, автор: да): в Ратуше можно платить руду за влияние на полном треке. */
  cityHallAllowsFullTrack: boolean;
  /** OQ-6 (закрыт, автор: да): в Подполье можно оплатить копию, которую потом нечем выполнить. */
  copyAllowsUselessTarget: boolean;
  /** OQ-15 (закрыт, автор: нет): Палач может вытеснить рабочего и из второго слота. */
  executionerTargetsSecondSlot: boolean;
  /**
   * OQ-16: Палач срабатывает и когда попадает в первый слот вытеснением из второго (выбивает двоих).
   * Было «нет»; автор изменил правило 23.11 — да.
   */
  executionerOnDisplacement: boolean;
  /** OQ-23 (закрыт, автор: да): жетон боя кладут, даже если в регионе нет соперников. */
  combatTokensWithoutOpponents: boolean;
  /** OQ-24 (закрыт, автор: нет): владелец жетона Комиссариата участвует в бою без своих рабочих в регионе. */
  commissariatWithoutWorkers: boolean;
  /** OQ-25 (закрыт, автор: да): Склеп даёт силу и за своего рабочего во втором слоте соседней локации. */
  cryptCountsSecondSlot: boolean;
  /** OQ-29 (закрыт, автор: нет): право стройки Канцелярии можно купить, когда строить не на что. */
  buildRightWithoutOptions: boolean;
  /**
   * Порядок эффектов при размещении: 'fixed' — персонаж → локация → профессия (OQ-21, автор);
   * 'free' — игрок сам выбирает, какой эффект разыграть следующим (эксперимент для баланса).
   */
  effectOrder: 'fixed' | 'free';
  /** Первый игрок 1-го раунда случайный (иначе — Игрок 1, ответ автора 22.11). Для симулятора. */
  randomFirstPlayer: boolean;
  /**
   * Доплата за двойной участок Леса и Долины: 'ore' — правило автора по умолчанию (+1 руда,
   * PLOT_SURCHARGE_VARIANTS); 'base' — прежнее (+2 золота, как на картоне PLOTS).
   * Участки Города бесплатны в обоих вариантах (автор 23.11).
   */
  plotSurcharge: 'base' | 'ore';
  /**
   * Месса, обмен крови на золото: 'weak' — прежний эксперимент автора (22.11, хуже на
   * MASS_WEAK_BLOOD_TO_GOLD_PENALTY (1 → 2 и 1 → 1), золото → кровь как было; 'base' — прежнее (1 → 3 и 1 → 2).
   */
  massBloodToGold: 'base' | 'weak';
  /** Цена Цитадели: 'cheap' — правило автора по умолчанию (22.11, CITADEL_COST_CHEAP); 'base' — прежнее (7 золота, 3 руды). */
  citadelCost: 'base' | 'cheap';
  /**
   * Чем платят вход в Город: 'mixed' — база кровью, подорожания золотом (правило автора по умолчанию,
   * прогоны docs/stats/2026-11-22-mixed); 'blood' — целиком кровью; 'gold' — целиком золотом (прежние).
   */
  cityEntryResource: 'gold' | 'blood' | 'mixed';
  /** Бонусы за позиции треков влияния (TRACK_BOOSTS): правило автора с 23.11; false — прежнее. */
  trackBoosts: boolean;
  /**
   * Жетоны профессий локаций раскладываются один раз в начале партии (правило автора с 23.11);
   * false — заново каждый раунд (прежнее).
   */
  professionTokensOnce: boolean;
  /**
   * Автор 24.11: жетоны профессий локаций раздаются заново, когда жетоны боя возвращаются в руку
   * (в начале следующего раунда); false — только как велит professionTokensOnce.
   */
  professionTokensReroll: boolean;
  /** Автор 30.11: на локации пара профессий (10 пар); false — одна профессия, как до 30.11. */
  professionPairs: boolean;
  /** Автор 24.11: первый круг драфта начинает последний игрок ('last'); 'first' — прежнее. */
  draftStart: 'first' | 'last';
  /**
   * Размер драфта: 'fixed' — 5 персонажей и 5 профессий, по одной каждой (правила);
   * 'players' — эксперимент автора 23.11: игроков + 1 персонажей и столько же случайных профессий.
   */
  draftSize: 'fixed' | 'players';
  /**
   * Набор жетонов боя: 'base' — 10 жетонов (Приманок 5), возврат после 3-го раунда (правила);
   * 'six' — эксперимент автора 23.11: по одному каждого вида, возврат каждые 2 раунда.
   */
  combatTokenSet: 'base' | 'six';
  /** Временно убрать из колоды персонажей CHARACTERS_DISABLED (автор 23.11: Манипулятор, Меценат). */
  disabledCharacters: boolean;
  /**
   * Эксперимент автора 23.11 «обратные треки, Шпиль и Обелиск» (ответы пп. 27–33): 'reverse' —
   * влияние до −4 с наградами отметок, Шпиль вместо Цитадели (ПО за победы), Обелиск;
   * 'classic' — прежние треки и Цитадель с региональными эффектами. Автор 24.11: по умолчанию 'reverse'.
   */
  influenceModel: 'classic' | 'reverse';
  /**
   * Автор 29.11: Палач срабатывает при размещении в любой слот, и во втором без вытеснения;
   * false — только при размещении в первый слот (или переходе туда вытеснением, OQ-16).
   */
  executionerAnySlot: boolean;
  /**
   * v2 (автор 8.12, пп. 85–94): 'ruler' — Правитель и закрытые карты битвы в Лесу и Долине,
   * без жетонов боя и без спуска по треку (влияние от 0, Обелиска нет); 'tokens' — бой v1.0.
   */
  conflictModel: 'tokens' | 'ruler';
  /**
   * v2, этап 2 — разведка (диздок §5, тест А): 'shared' — один личный трек на Лес и Долину
   * (вариант Б); 'perRegion' — отдельный трек каждого региона (вариант А); 'off' — без разведки.
   * OQ-57: по умолчанию 'shared' до плейтеста. Работает только при conflictModel = 'ruler'.
   */
  reconTracks: 'off' | 'perRegion' | 'shared';
  /**
   * v2, этап 4: королевский указ на раунд (п. 103). Только при conflictModel = 'ruler'. Удорожания
   * входа в Город при 5 влияния при Правителе нет (п. 104), так что без указов вход не дорожает.
   */
  royalDecree: boolean;
  /**
   * v2, этап 4: фигурка Правителя в случайном регионе на раунд, штраф по указу и +ПО за 1-е место
   * там (пп. 105–106). Без указа штрафа нет, остаётся только награда. OQ-64.
   */
  rulerPresence: boolean;
}

export interface GameConfig {
  playerCount: number;
  rounds: number;
  /** Проверять инварианты после каждого действия (режим разработки). */
  checkInvariants: boolean;
  rules: RuleToggles;
  /**
   * Колода персонажей для прогонов баланса (автор 23.11): только эти персонажи, продублированные
   * до полного размера колоды (см. characterDeck). null — все персонажи (правила).
   */
  characterPool: CharacterId[] | null;
  /** Имена игроков (автор 30.11): задаются перед партией; пустое — «Игрок N». */
  playerNames: string[];
}

export interface GameConfigInput {
  playerCount?: number;
  rounds?: number;
  checkInvariants?: boolean;
  rules?: Partial<RuleToggles>;
  characterPool?: readonly CharacterId[] | null;
  playerNames?: readonly string[];
}

/** Допустимые значения строковых переключателей (для проверки ввода в симуляторе и интерфейсе). */
export const RULE_CHOICES: Partial<Record<keyof RuleToggles, readonly string[]>> = {
  effectOrder: ['fixed', 'free'],
  plotSurcharge: ['base', 'ore'],
  massBloodToGold: ['base', 'weak'],
  citadelCost: ['base', 'cheap'],
  cityEntryResource: ['gold', 'blood', 'mixed'],
  draftSize: ['fixed', 'players'],
  draftStart: ['first', 'last'],
  combatTokenSet: ['base', 'six'],
  influenceModel: ['classic', 'reverse'],
  conflictModel: ['tokens', 'ruler'],
  reconTracks: ['off', 'perRegion', 'shared'],
};

export const DEFAULT_RULES: RuleToggles = {
  locationActionOptional: true,
  allowDisplaceOwnWorker: true,
  cityHallAllowsFullTrack: true,
  copyAllowsUselessTarget: true,
  // Автор 23.11: Палач выбивает и из второго слота.
  executionerTargetsSecondSlot: true,
  executionerOnDisplacement: true,
  combatTokensWithoutOpponents: true,
  // Автор 23.11: жетон Комиссариата сам считается присутствием в регионе (раньше OQ-24: нет).
  commissariatWithoutWorkers: true,
  cryptCountsSecondSlot: true,
  buildRightWithoutOptions: false,
  effectOrder: 'fixed',
  randomFirstPlayer: false,
  plotSurcharge: 'ore',
  // Автор 23.11: Месса симметрична (2 → 5 и 1 → 1), ослабление крови → золота не нужно.
  massBloodToGold: 'base',
  citadelCost: 'cheap',
  cityEntryResource: 'mixed',
  trackBoosts: true,
  professionTokensOnce: true,
  professionTokensReroll: true,
  professionPairs: true,
  draftStart: 'last',
  draftSize: 'fixed',
  // Автор 23.11: 6 жетонов (по одному каждого вида), возврат каждые 2 раунда — по умолчанию.
  combatTokenSet: 'six',
  disabledCharacters: true,
  influenceModel: 'reverse', // автор 24.11: обратные треки — режим по умолчанию
  executionerAnySlot: true,
  conflictModel: 'ruler', // ветка v2
  reconTracks: 'shared', // OQ-57
  royalDecree: true, // OQ-63
  rulerPresence: true, // OQ-64
};

/**
 * Состав колоды персонажей: все по одному (правила) или урезанный список прогона, повторённый
 * по кругу до размера полной колоды (автор 23.11: «продублируй»).
 */
export function characterDeck(config: Pick<GameConfig, 'characterPool' | 'rules'>): CharacterId[] {
  // Временно убранные автором персонажи (CHARACTERS_DISABLED) не попадают в колоду.
  const base =
    config.characterPool && config.characterPool.length > 0
      ? config.characterPool
      : CHARACTER_ORDER;
  const pool = config.rules.disabledCharacters
    ? base.filter((id) => !CHARACTERS_DISABLED.includes(id))
    : base;
  if (pool.length === 0) throw new Error('В колоде персонажей не осталось карт');
  // Повторяем карты по кругу до размера полной колоды: на все раунды драфта хватит.
  return CHARACTER_ORDER.map((_, i) => pool[i % pool.length] as CharacterId);
}

export function resolveConfig(input: GameConfigInput = {}): GameConfig {
  const playerCount = input.playerCount ?? 3;
  if (
    !Number.isInteger(playerCount) ||
    playerCount < GAME.minPlayers ||
    playerCount > GAME.maxPlayers
  ) {
    throw new Error(`Число игроков должно быть от ${GAME.minPlayers} до ${GAME.maxPlayers}`);
  }
  return {
    playerCount,
    rounds: input.rounds ?? GAME.rounds,
    checkInvariants: input.checkInvariants ?? true,
    rules: { ...DEFAULT_RULES, ...input.rules },
    characterPool: input.characterPool ? [...input.characterPool] : null,
    playerNames: (input.playerNames ?? []).map((n) => n.trim()).slice(0, playerCount),
  };
}

/** Вариант правила для экрана настройки: значение переключателя и подпись чекбокса. */
export interface RuleOption {
  value: string | boolean;
  label: string;
}

/**
 * Какие варианты правил экран настройки предлагает чекбоксами (отличные от DEFAULT_RULES).
 * Таблица исчерпывающая: новый переключатель не скомпилируется, пока не решено, показывать ли его
 * (пустой список — решённое правило, только для симулятора `--rule`).
 */
export const RULE_OPTIONS: Readonly<Record<keyof RuleToggles, readonly RuleOption[]>> = {
  locationActionOptional: [],
  allowDisplaceOwnWorker: [],
  cityHallAllowsFullTrack: [],
  copyAllowsUselessTarget: [],
  executionerTargetsSecondSlot: [],
  executionerOnDisplacement: [],
  combatTokensWithoutOpponents: [],
  commissariatWithoutWorkers: [],
  cryptCountsSecondSlot: [],
  buildRightWithoutOptions: [],
  effectOrder: [],
  randomFirstPlayer: [],
  plotSurcharge: [{ value: 'base', label: 'Двойные участки по картону: Лес и Долина — 2 золота' }],
  massBloodToGold: [],
  citadelCost: [],
  cityEntryResource: [],
  trackBoosts: [],
  professionTokensOnce: [],
  professionTokensReroll: [],
  professionPairs: [{ value: false, label: 'Одна профессия на локацию (без пар)' }],
  draftStart: [],
  draftSize: [
    {
      value: 'players',
      label: `Драфт: игроков + ${DRAFT_BY_PLAYERS.extra} персонажей и случайных профессий`,
    },
  ],
  combatTokenSet: [
    {
      value: 'base',
      label: 'Жетоны боя: прежний набор (10, Приманок 5), возврат после 3-го раунда',
    },
  ],
  disabledCharacters: [{ value: false, label: 'Все персонажи (с Манипулятором и Меценатом)' }],
  influenceModel: [
    {
      value: 'classic',
      label: 'Классические треки и Цитадель (без обратных треков, Шпиля и Обелиска)',
    },
  ],
  executionerAnySlot: [],
  conflictModel: [{ value: 'tokens', label: 'Бой жетонами, как в v1.0 (без Правителя)' }],
  reconTracks: [
    { value: 'perRegion', label: 'Разведка: отдельный трек для Леса и Долины' },
    { value: 'off', label: 'Без разведки' },
  ],
  royalDecree: [{ value: false, label: 'Без королевских указов' }],
  rulerPresence: [{ value: false, label: 'Без присутствия Правителя' }],
};
