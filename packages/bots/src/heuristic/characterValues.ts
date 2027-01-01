import type { CharacterId, SeniorityCharacterId } from '@vampire/data';
import type { EffectPrice } from './weights';

/**
 * Ценность одного срабатывания эффекта персонажа в ПО — по свойствам эффекта, а не по
 * статистике побед. Курсы (модель локаций 24.11): золото и кровь ≈ 0,12 ПО, руда ≈ 0,36, престиж ≈ 0,22,
 * влияние ≈ 0,9 (автор: 7,5 золота), жетон силы ≈ 0,15 (прибавка к шансу выиграть бой). Условные эффекты —
 * с поправкой на то, как часто условие выполняется. Отнимать содержание здесь не нужно:
 * оценка считает его отдельно (кровь за раунд).
 */
export const CHARACTER_EFFECT_VP: Readonly<Record<CharacterId, number>> = {
  // Содержание 0
  scavenger: 0.24, // +1 золото и +1 кровь за рабочего в госпитале (~1)
  snitch: 0.3, // +2 золота за каждого соперника в регионе (~1,2)
  bloodsucker: 0.12, // +1 кровь
  marauder: 0.11, // +3 золота за вытеснение чужого
  chronicler: 0.66, // +3 престижа
  // Содержание 1
  troublemaker: 0.15, // 1 жетон силы
  alchemist: 0.12, // 1 руда цены → 1 золото, ситуативно
  storekeeper: 0.24, // +2 золота
  treasurer: 0.24, // +2 крови
  werewolf: 0.18, // 2 жетона силы, если отстаёшь на 1+
  informant: 0.24, // +2 золота
  manipulator: 0.2, // −1 здесь, +1 там: перенос к порогам
  mason: 0.25, // +2 золота за своё здание региона, до 4
  pickpocket: 0.25, // по 1 золоту у соперников в регионе (и им минус)
  renegade: 0.2, // −1 влияние (0,9 ПО) → 3 руды (1,08 ПО); можно и ниже 0
  // Содержание 2
  officer: 0.3, // 2 жетона силы
  madman: 0.1, // чужое действие первого слота вместо своего
  infiltrator: 0.15, // доступ к занятому первому слоту
  diplomat: 0.45, // +1 влияние (0,9 ПО), если в регионе есть соперник (~половина)
  oreMiner: 0.36, // +1 руда
  intriguer: 0.1, // блок локации
  nightHunter: 0.1, // закрытый второй слот
  hypocrite: 0.1, // смена профессии
  blackmailer: 0.9, // 4 золота → забрать 1 влияние у соперника (0,9 ПО себе и минус ему)
  // Содержание 3
  commissar: 0.3, // лишнее размещение из госпиталя
  saboteur: 0.25, // снять чужие жетоны силы, 2 золота за каждый
  patron: 0.45, // +1 влияние (0,9 ПО), если 2+ своих здания в регионе (~половина)
  oreBaron: 0.5, // 2 руды, если остался в регионе (~70 %)
  gravedigger: 0.2, // руда за своих рабочих, ушедших в госпиталь
  tactician: 0.3, // вернуть рабочего и выставить снова
  // Новые карты (24.11)
  armorer: 0.4, // действие локации ещё раз (~3 золота)
  mercenary: 0.15, // 1 жетон силы на карту (до 3), только в бой региона с Наёмником
  shapeshifter: 0.35, // лучший эффект персонажа соперника
  contractor: 0.4, // право стройки в регионе
  // Колода со стажем (п. 139): срабатывание без стажа, стаж — SENIORITY_TOKEN_VP
  lamplighter: 0.08, // знать силу Правителя
  hypocrite2: 0.1,
  bloodsucker2: 0.12, // +1 кровь
  guardsman: 0.07, // жетон силы, если Правитель здесь (~половина)
  treasurer2: 0.12, // +1 золото
  confessor: 0.15, // компромат за госпиталь (~1,2)
  veteran: 0.22, // +1 золото и стаж себе
  gatekeeper: 0.1, // блок локации
  moneylender: 0.27, // +1 золото, 1 руда цены → 1 золото
  pickpocket2: 0.18, // по 1 золоту у соперников региона
  oreMiner2: 0.36, // +1 руда
  troublemaker2: 0.15, // жетон силы
  barber: 0.25, // 2 крови за рабочего в госпитале
  mason2: 0.15, // +1 золото за своё здание региона
  mentor: 0.17, // стаж другим своим картам (~1,7)
  contractor2: 0.4, // достройка недостройки
  oreBaron2: 0.35, // 2 руды при победе (~половина)
  shapeshifter2: 0.3,
  bonesetter: 0.3, // лишнее размещение из госпиталя
  extortionist: 0.6, // руда за чужих рабочих региона (~1,7)
  chronicler2: 0.22, // +1 престиж
  armsmith: 0.27, // жетон силы; жетон боя из сброса (в половине раундов сброс пуст)
  saboteur2: 0.35, // жетон силы; чужие жетоны силы снять, по 1 золоту
  stargazer: 0.32, // +1 золото, подвинуть деталь под созвездие
  armorer2: 0.4, // действие локации ещё раз
  slanderer: 0.55, // 2 престижа себе и −2 сопернику
  messenger: 0.3, // вернуть рабочего и выставить снова
  gravedigger2: 0.5, // 2 руды и 2 жетона силы за своего рабочего, ушедшего в госпиталь
  officer2: 0.25, // жетон силы за каждого своего (~1,7)
  renegade2: 0.5, // руда и жетон силы
};

/**
 * Что карта колоды со стажем даёт в среднем за одно срабатывание (без стажа) — замер на 300 партиях
 * (31.12, docs/balance/resource-value.md). `vp` — то, что не
 * сводится к ресурсам, сразу в ПО. Отнятое у соперника считается с надбавкой в половину.
 */
export const SENIORITY_GAIN: Readonly<Record<SeniorityCharacterId, Partial<EffectPrice>>> = {
  lamplighter: { vp: 0.05 }, // знать силу Правителя
  bloodsucker2: { blood: 1 },
  guardsman: { power: 0.7 }, // Правитель в регионе — не всегда, но можно подстроиться
  treasurer2: { gold: 1 },
  confessor: { compromat: 0.9 },
  gatekeeper: { vp: 0.08 }, // блок локации
  veteran: { gold: 1, vp: 0.03 }, // + стаж себе
  moneylender: { gold: 1, vp: 0.02 }, // + замена руды золотом
  pickpocket2: { gold: 2 }, // ~1,4 у соперников
  oreMiner2: { ore: 1 },
  troublemaker2: { power: 1 },
  barber: { blood: 1.5 },
  mason2: { gold: 1 },
  hypocrite2: { vp: 0.1 }, // смена профессии
  mentor: { vp: 0.08 }, // стаж другим
  contractor2: { vp: 0.3 }, // деталь без права стройки
  oreBaron2: { ore: 0.6, vp: 0.05 }, // при победе
  shapeshifter2: { vp: 0.18 }, // лучший эффект на поле
  bonesetter: { vp: 0.2 }, // лишнее размещение
  extortionist: { ore: 1.3 },
  chronicler2: { prestige: 1 },
  armsmith: { power: 1, vp: 0.08 }, // + жетон боя
  saboteur2: { power: 1.2, gold: 0.2 },
  stargazer: { gold: 1, vp: 0.08 }, // + деталь под созвездие
  slanderer: { prestige: 2.7 }, // ~1,8 у соперника
  armorer2: { vp: 0.2 }, // действие локации ещё раз
  // Лишнее размещение за 1 руду (п. 168); по 504 партиям 01.01 карта давала ~0,4 ПО за раз, а не 0,2.
  messenger: { vp: 0.34, ore: -1 },
  gravedigger2: { ore: 1.2, power: 1.2 },
  officer2: { power: 1.4 },
  renegade2: { ore: 1, power: 1 },
};

/** Ценность одного срабатывания в ПО: по ценам, а вне колоды со стажем — по таблице. */
export function effectVp(id: CharacterId, price: EffectPrice | null): number {
  if (!price || !(id in SENIORITY_GAIN)) return CHARACTER_EFFECT_VP[id];
  const gain = SENIORITY_GAIN[id as SeniorityCharacterId];
  return (Object.keys(gain) as (keyof EffectPrice)[]).reduce(
    (sum, k) => sum + (gain[k] ?? 0) * price[k],
    0,
  );
}

/**
 * Цена одного жетона стажа на карте в ПО. keep — за каждый оставшийся раунд (эффект сильнее, пока
 * стаж лежит); burn — разовая выгода сброса, делённая на его цену. Без неё бот сбрасывал бы стаж
 * даром или не копил вовсе.
 */
export const SENIORITY_TOKEN_VP: Readonly<
  Record<SeniorityCharacterId, { keep?: number; burn?: number }>
> = {
  lamplighter: { burn: 0.12 },
  hypocrite2: { burn: 0.055 },
  bloodsucker2: { keep: 0.04 },
  guardsman: { keep: 0.03 },
  treasurer2: { keep: 0.04 },
  confessor: { burn: 0.06 },
  veteran: { burn: 0.07 },
  gatekeeper: { burn: 0.04 },
  moneylender: { keep: 0.075 },
  pickpocket2: { burn: 0.07 },
  oreMiner2: { burn: 0.1 },
  troublemaker2: { burn: 0.07 },
  barber: { burn: 0.08 },
  mason2: { burn: 0.1 },
  mentor: { keep: 0.03 },
  contractor2: { burn: 0.15 },
  oreBaron2: { burn: 0.13 },
  shapeshifter2: { burn: 0.08 },
  bonesetter: { burn: 0.05 },
  extortionist: { burn: 0.2 },
  chronicler2: { keep: 0.11 },
  armsmith: { burn: 0.07 },
  saboteur2: { burn: 0.08 },
  stargazer: { burn: 0.17 }, // до 2 деталей (п. 147); на 3 было 0.25
  armorer2: { burn: 0.07 }, // третье действие, ~0,2 за 3 стажа (п. 167)
  slanderer: { burn: 0.08 },
  messenger: { burn: 0.06 },
  gravedigger2: { burn: 0.08 },
  officer2: { burn: 0.08 },
  renegade2: { burn: 0.1 },
};
