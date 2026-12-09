import type { Resources } from './types';

/** Параметры партии. По решению автора они одинаковы для 2–4 игроков. */
export const GAME = {
  minPlayers: 2,
  maxPlayers: 4,
  rounds: 6,
  workersPerPlayer: 3,
  // Автор 24.11: +1 кровь на старте всем (переключатель blood2 убран).
  startResources: { gold: 2, blood: 1, ore: 0 } satisfies Resources,
  /** Драфт: столько персонажей и профессий выкладывается в раунде. */
  draftCharacters: 5,
  draftProfessions: 5,
} as const;

/**
 * Эксперимент автора (23.11), переключатель draftSize = 'players': персонажей и профессий на
 * драфте — число игроков + extra. Профессии тянутся случайно из пула: copiesPerProfession жетонов
 * каждой профессии (5 × 6 = 30); сброшенная пара и невзятые после раунда профессии возвращаются в пул.
 */
export const DRAFT_BY_PLAYERS = { extra: 1, copiesPerProfession: 6 } as const;

export const DISPLACEMENT = {
  /** Золото владельцу вытесненного рабочего (OQ-65). */
  compensation: 2,
  /** Золото владельцу рабочего, вытесненного Палачом (OQ-65). */
  executionerCompensation: 2,
  /** Золото самому Палачу за каждое вытеснение (OQ-65). */
  executionerReward: 2,
} as const;

export const HOSPITAL = {
  /** Скидка на содержание персонажа, если рабочий был в госпитале. */
  upkeepDiscount: 1,
} as const;

/** Конец раунда: столько руды добавляется в копилку Логова, если второй слот Логова никто не занял. */
export const LAIR_STASH_PER_ROUND = 1;
