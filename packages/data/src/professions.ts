import { DISPLACEMENT } from './game';
import type { ProfessionDef, ProfessionId } from './types';

/** Сила рабочего без профессии. */
export const BASE_WORKER_STRENGTH = 1;

/** Сила в бою Стража и Шпиона (тексты профессий берут числа отсюда же). */
const GUARD_STRENGTH = 2;
const SPY_STRENGTH = 2;

export const PROFESSIONS: Readonly<Record<ProfessionId, ProfessionDef>> = {
  guard: {
    id: 'guard',
    name: 'Страж',
    text: `Нельзя вытеснить. В бою сила ${GUARD_STRENGTH}.`,
    color: 'green',
    // Автор 23.11: Страж +1 к силе в бою (было 1).
    combatStrength: GUARD_STRENGTH,
    immuneToDisplacement: true,
    freeCityEntry: false,
  },
  executioner: {
    id: 'executioner',
    name: 'Палач',
    text: `При размещении в любой слот может вытеснить чужого рабочего (из первого или второго слота) другой локации того же региона (вытесняя сам из второго слота — выбивает двоих). Владелец вытесненного получает ${DISPLACEMENT.executionerCompensation} компромат${DISPLACEMENT.executionerReward > 0 ? `, сам Палач — ${DISPLACEMENT.executionerReward} компромат` : ''}.`,
    color: 'red',
    combatStrength: 1,
    immuneToDisplacement: false,
    freeCityEntry: false,
  },
  architect: {
    id: 'architect',
    name: 'Архитектор',
    text: 'При размещении может построить здание на свободном участке у своей локации, оплатив полную цену.',
    color: 'blue',
    combatStrength: 1,
    immuneToDisplacement: false,
    freeCityEntry: false,
  },
  aristocrat: {
    id: 'aristocrat',
    name: 'Аристократ',
    text: 'Не платит за вход в Город.',
    color: 'yellow',
    combatStrength: 1,
    immuneToDisplacement: false,
    freeCityEntry: true,
  },
  spy: {
    id: 'spy',
    name: 'Шпион',
    text: `Сила ${SPY_STRENGTH} вместо ${BASE_WORKER_STRENGTH}. Перед боями может перейти в другой слот своего или другого региона без действия.`,
    color: 'purple',
    combatStrength: SPY_STRENGTH,
    immuneToDisplacement: false,
    freeCityEntry: false,
  },
};

export const PROFESSION_ORDER: readonly ProfessionId[] = [
  'guard',
  'executioner',
  'architect',
  'aristocrat',
  'spy',
];

/**
 * Пары профессий локаций (автор 30.11): каждая профессия с каждой — 10 пар, по паре на локацию.
 * Вытеснять во второй слот может рабочий с любой из двух профессий пары.
 */
export const LOCATION_PROFESSION_PAIRS: readonly (readonly [ProfessionId, ProfessionId])[] =
  PROFESSION_ORDER.flatMap((a, i) => PROFESSION_ORDER.slice(i + 1).map((b) => [a, b] as const));

/** Жетоны профессий локаций (до 30.11, professionPairs=false): по 2 каждой, по одному на локацию. */
export const LOCATION_PROFESSION_TOKENS: readonly ProfessionId[] = PROFESSION_ORDER.flatMap((p) => [
  p,
  p,
]);
