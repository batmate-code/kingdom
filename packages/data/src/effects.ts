/**
 * Числа эффектов персонажей, Алхимика и вместимости слотов. Движок берёт их только отсюда:
 * правка цифры в правилах — правка одного места.
 */
export const CHARACTER_PARAMS = {
  /** Падальщик: кровь за каждого рабочего в госпитале. */
  scavenger: { goldPerHospitalWorker: 1, bloodPerHospitalWorker: 1 },
  /** Доносчик: золото за каждого соперника с рабочим в регионе. */
  snitch: { goldPerRival: 2 }, // OQ-66
  /** Кровосос. */
  bloodsucker: { blood: 1 },
  /** Мародёр: золото за каждого вытесненного чужого рабочего. */
  marauder: { goldPerDisplaced: 3 }, // автор 24.11: было 2
  /** Летописец. */
  chronicler: { prestige: 3 }, // автор 24.11: было 2
  /** Баламут: жетоны силы в текущий регион. */
  troublemaker: { powerTokens: 1 },
  /** Кладовщик. */
  storekeeper: { gold: 2 }, // автор 24.11 (модель): 2 золота
  /** Казначей: кровь из банка. */
  treasurer: { blood: 2 }, // OQ-66
  /** Оборотень: жетоны силы, если у соперника сила больше на strengthGap и более. */
  werewolf: { strengthGap: 1, powerTokens: 2 }, // автор 24.11: отставание 1+
  /** Информатор: золото себе. */
  informant: { gold: 2 }, // OQ-66
  /** Манипулятор: −influenceLoss здесь, +influenceGain в другом регионе. */
  manipulator: { influenceLoss: 1, influenceGain: 1 }, // автор 24.11: только перенос
  /** Каменщик: золото за каждое своё здание региона, не больше maxGold. */
  mason: { goldPerBuilding: 2, maxGold: 4 }, // автор 24.11: было 1 и 3
  /** Карманник: золото у каждого соперника с рабочими в регионе. */
  pickpocket: { goldPerOpponent: 1 },
  /** Ренегат: −influenceLoss → ore руды или право стройки. */
  renegade: { influenceLoss: 1, ore: 3 }, // автор 24.11: 3 руды, без права стройки
  /** Офицер. */
  officer: { powerTokens: 2 },
  /** Дипломат. */
  diplomat: { influence: 1 }, // автор 24.11: только если в регионе есть рабочий соперника
  /** Рудокоп. */
  oreMiner: { ore: 1 },
  /** Шантажист: goldCost золота → забрать influence влияния у соперника. */
  blackmailer: { goldCost: 4, influence: 1 }, // OQ-66
  /** Диверсант: золото за каждый снятый чужой жетон силы. */
  saboteur: { goldPerToken: 2 }, // автор 24.11: было 1
  /** Меценат: baseInfluence + perBuilding за каждое своё здание региона, не больше maxInfluence. */
  patron: { influence: 1, minBuildings: 2 }, // автор 24.11: +1, если 2+ своих здания в регионе
  /** Рудный барон: руда из банка на карту. */
  oreBaron: { ore: 2 }, // автор 24.11: без условия победы в бою
  /** Могильщик: руда за каждого отправленного в госпиталь. */
  gravedigger: { orePerWorker: 1 },
  /**
   * Наёмник (автор 24.11): powerTokens жетонов силы на карту за срабатывание, на карте не больше
   * maxTokens; копятся между раундами, выкладываются перед боем региона с твоим рабочим.
   */
  mercenary: { powerTokens: 1, maxTokens: 3 }, // автор 24.11: до 3, только в бой своего региона
  /** Латник (автор 24.11): действие локации выполняется дважды. */
  armorer: { locationActions: 2 },
} as const;

/** Алхимик: раз за действие oreReplaced руды цены заменяется goldInstead золота. */
export const ALCHEMY = { oreReplaced: 1, goldInstead: 1 } as const;

/** Вместимость слотов: второй рабочий в первом слоте — только через Лазутчика. */
export const SLOT_CAPACITY = { first: 1, second: 1, firstWithInfiltrator: 2 } as const;

/** Числа локаций (OQ-65). */
export const LOCATION_PARAMS = {
  /** Рынок, 2-й слот: компромат (п. 126). */
  marketCompromat: 2,
  /** Канцелярия, 1-й слот (п. 126): до 2 обменов, повторять можно. */
  chanceryActions: 2,
  chanceryExchanges: [
    { cost: { compromat: 1 }, gain: { gold: 3 } },
    { cost: { compromat: 1 }, gain: { blood: 3 } },
    // п. 129: обмена 2 компромата → 3 руды больше нет (руда копилась без дела).
    { cost: { compromat: 2 }, gain: {}, build: true }, // п. 131; п. 134: 2 компромата
  ],
  /** Канцелярия, 2-й слот: цена права стройки (п. 126). */
  chanceryBuildCost: { compromat: 2 }, // п. 134: было 1
  /** Подполье, 2-й слот: компромат → ПО, единственная «лавка очков» (п. 126). */
  undergroundVp: { cost: { compromat: 5 }, vp: 1 },
  /** Комиссариат, 2-й слот: руда → ПО (п. 132; было — возврат из госпиталя). */
  commissariatVp: { cost: { ore: 4 }, vp: 1 },
  /** Ратуша, 1-й слот: сколько сброшенных жетонов боя можно вернуть в руку (пп. 126, 136). */
  recallTokens: 2,
} as const;
