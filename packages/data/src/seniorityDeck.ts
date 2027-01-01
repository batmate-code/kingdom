import type { CharacterDef, SeniorityCharacterId } from './types';

/**
 * Колода со стажем (автор 31.12, п. 139): 30 карт, переключатель `seniorityDeck`, только вместе с
 * вариантом `factions` (стаж и стройка из деталей). У карт свои id, чтобы прежняя колода не менялась;
 * «2» в id — карта с именем из прежней колоды, но другими числами.
 *
 * keep — столько стажа лежит на карте (эффект добавляется, стаж не тратится);
 * burn — столько стажа сбрасывают ради разового эффекта (добавляется к основному).
 */
export const SENIORITY_PARAMS = {
  lamplighter: { burn: 2 },
  hypocrite2: { burn: 3 },
  bloodsucker2: { blood: 1, more: 1, keep: [3] },
  guardsman: { powerTokens: 1, more: 1, keep: [3] },
  treasurer2: { gold: 1, more: 1, keep: [3] },
  confessor: { perHospitalWorker: 1, burn: 2, more: 1 },
  veteran: { gain: 1, gold: 1, burn: 3, other: 1 },
  gatekeeper: { burn: 2 },
  moneylender: { gold: 1, ore: 1, more: 1, keep: [2] },
  pickpocket2: { goldPerOpponent: 1, burn: 2, more: 1 },
  oreMiner2: { ore: 1, burn: 3, more: 1 },
  troublemaker2: { powerTokens: 1, burn: 2, more: 1 },
  barber: { bloodPerHospitalWorker: 2, burn: 3, more: 2 },
  mason2: { goldPerBuilding: 1, max: 3, keep: [2], keepMax: 5, burn: 4, more: 2, moreMax: 6 },
  mentor: { gain: 1, more: 1, keep: [3] },
  contractor2: { burn: 3 },
  oreBaron2: { ore: 2, burn: 4, vp: 2 },
  shapeshifter2: {},
  bonesetter: { burn: 2 },
  extortionist: { orePerWorker: 1, max: 3, burn: 3, more: 2 },
  chronicler2: { prestige: 1, more: 1, keep: [2, 4] },
  armsmith: { powerTokens: 1, tokens: 1, burn: 2, more: 1 },
  saboteur2: { powerTokens: 1, goldPerToken: 1, burn: 3 },
  stargazer: { gold: 1, burn: 3, parts: 2 },
  armorer2: { burn: 3 },
  slanderer: { prestige: 2, burn: 3, more: 1 },
  messenger: { ore: 1, workers: 1, burn: 4, more: 1 },
  gravedigger2: { orePerWorker: 2, powerTokensPerWorker: 2, burn: 2, more: 1 },
  officer2: { powerTokensPerWorker: 1, burn: 3, more: 2 },
  renegade2: { ore: 1, powerTokens: 1, burn: 3 },
} as const;

const P = SENIORITY_PARAMS;

export const SENIORITY_CHARACTERS: Readonly<Record<SeniorityCharacterId, CharacterDef>> = {
  // Содержание 0
  lamplighter: {
    id: 'lamplighter',
    name: 'Фонарщик',
    art: 'storekeeper',
    upkeep: 0,
    text: 'Подсмотреть закрытый жетон Правителя',
    seniority: [
      { kind: 'burn', count: P.lamplighter.burn, text: 'сбросить этот жетон после просмотра' },
    ],
  },
  bloodsucker2: {
    id: 'bloodsucker2',
    name: 'Кровосос',
    art: 'bloodsucker',
    upkeep: 0,
    text: `+${P.bloodsucker2.blood} кровь`,
    seniority: P.bloodsucker2.keep.map((count) => ({
      kind: 'keep',
      count,
      text: `ещё +${P.bloodsucker2.more} кровь`,
    })),
  },
  guardsman: {
    id: 'guardsman',
    name: 'Гвардеец',
    art: 'intriguer',
    upkeep: 0,
    text: `+${P.guardsman.powerTokens} жетон силы в свой регион, если в нём стоит Правитель`,
    seniority: P.guardsman.keep.map((count) => ({
      kind: 'keep',
      count,
      text: `ещё +${P.guardsman.more} жетон силы`,
    })),
  },
  treasurer2: {
    id: 'treasurer2',
    name: 'Казначей',
    art: 'treasurer',
    upkeep: 0,
    text: `+${P.treasurer2.gold} золото`,
    seniority: P.treasurer2.keep.map((count) => ({
      kind: 'keep',
      count,
      text: `ещё +${P.treasurer2.more} золото`,
    })),
  },
  confessor: {
    id: 'confessor',
    name: 'Исповедник',
    art: 'scavenger',
    upkeep: 0,
    text: `+${P.confessor.perHospitalWorker} компромат за каждого рабочего в госпитале`,
    seniority: [
      { kind: 'burn', count: P.confessor.burn, text: `ещё +${P.confessor.more} компромат` },
    ],
  },
  gatekeeper: {
    id: 'gatekeeper',
    name: 'Привратник',
    art: 'commissar',
    upkeep: 0,
    text: 'Заблокировать другую локацию до своего следующего хода',
    seniority: [{ kind: 'burn', count: P.gatekeeper.burn, text: 'заблокировать ещё одну' }],
  },

  // Содержание 1
  veteran: {
    id: 'veteran',
    name: 'Служака',
    art: 'tactician',
    upkeep: 1,
    text: `+${P.veteran.gold} золото и +${P.veteran.gain} стаж на эту карту`,
    seniority: [
      {
        kind: 'burn',
        count: P.veteran.burn,
        text: `+${P.veteran.other} стаж на каждую другую свою карту`,
      },
    ],
  },
  moneylender: {
    id: 'moneylender',
    name: 'Ростовщик',
    art: 'patron',
    upkeep: 1,
    text: `+${P.moneylender.gold} золото. При выполнении действия можно заменить оплату ${P.moneylender.ore} руды на ${P.moneylender.ore} золото`,
    seniority: P.moneylender.keep.map((count) => ({
      kind: 'keep',
      count,
      text: `заменить ещё ${P.moneylender.more} руду`,
    })),
  },
  pickpocket2: {
    id: 'pickpocket2',
    name: 'Карманник',
    art: 'pickpocket',
    upkeep: 1,
    text: `Забрать ${P.pickpocket2.goldPerOpponent} золото у каждого игрока, чьи рабочие в этом регионе`,
    seniority: [
      {
        kind: 'burn',
        count: P.pickpocket2.burn,
        text: `забрать ещё по ${P.pickpocket2.more} золоту`,
      },
    ],
  },
  oreMiner2: {
    id: 'oreMiner2',
    name: 'Рудокоп',
    art: 'oreMiner',
    upkeep: 1,
    text: `+${P.oreMiner2.ore} руда`,
    seniority: [{ kind: 'burn', count: P.oreMiner2.burn, text: `ещё +${P.oreMiner2.more} руда` }],
  },
  troublemaker2: {
    id: 'troublemaker2',
    name: 'Баламут',
    art: 'troublemaker',
    upkeep: 1,
    text: `+${P.troublemaker2.powerTokens} жетон силы в свой регион`,
    seniority: [
      {
        kind: 'burn',
        count: P.troublemaker2.burn,
        text: `ещё +${P.troublemaker2.more} жетон силы`,
      },
    ],
  },
  barber: {
    id: 'barber',
    name: 'Цирюльник',
    art: 'alchemist',
    upkeep: 1,
    text: `+${P.barber.bloodPerHospitalWorker} крови за каждого рабочего в госпитале`,
    seniority: [
      { kind: 'burn', count: P.barber.burn, text: `ещё +${P.barber.more} крови за каждого` },
    ],
  },
  mason2: {
    id: 'mason2',
    name: 'Каменщик',
    art: 'mason',
    upkeep: 1,
    text: `+${P.mason2.goldPerBuilding} золото за каждое своё здание в этом регионе, максимум ${P.mason2.max}`,
    seniority: [
      { kind: 'keep', count: P.mason2.keep[0], text: `максимум ${P.mason2.keepMax}` },
      {
        kind: 'burn',
        count: P.mason2.burn,
        text: `ещё +${P.mason2.more} золота за каждое здание, максимум ${P.mason2.moreMax}`,
      },
    ],
  },
  mentor: {
    id: 'mentor',
    name: 'Наставник',
    art: 'informant',
    upkeep: 1,
    text: `+${P.mentor.gain} стаж на каждую другую свою карту`,
    seniority: P.mentor.keep.map((count) => ({
      kind: 'keep',
      count,
      text: `ещё +${P.mentor.more} стаж на одну из них`,
    })),
  },
  hypocrite2: {
    id: 'hypocrite2',
    name: 'Лицемер',
    art: 'hypocrite',
    upkeep: 1,
    text: 'Поменять профессию этого рабочего после выставления',
    seniority: [
      { kind: 'burn', count: P.hypocrite2.burn, text: 'поменять профессию до выставления' },
    ],
  },

  // Содержание 2
  contractor2: {
    id: 'contractor2',
    name: 'Подрядчик',
    art: 'contractor',
    upkeep: 2,
    text: 'Достроить начатую стройку',
    seniority: [
      {
        kind: 'burn',
        count: P.contractor2.burn,
        text: 'положить ещё одну деталь, можно на новый участок',
      },
    ],
  },
  oreBaron2: {
    id: 'oreBaron2',
    name: 'Рудный барон',
    art: 'oreBaron',
    upkeep: 2,
    text: `Положить ${P.oreBaron2.ore} руды на карту. Победа в этом регионе — забрать их`,
    seniority: [
      {
        kind: 'burn',
        count: P.oreBaron2.burn,
        text: `при победе взять ${P.oreBaron2.vp} ПО вместо ${P.oreBaron2.ore} руды`,
      },
    ],
  },
  bonesetter: {
    id: 'bonesetter',
    name: 'Костоправ',
    art: 'marauder',
    upkeep: 2,
    text: 'Вернуть своего рабочего из госпиталя и сразу разместить',
    seniority: [
      {
        kind: 'burn',
        count: P.bonesetter.burn,
        text: 'он может вытеснить без совпадения профессии',
      },
    ],
  },
  extortionist: {
    id: 'extortionist',
    name: 'Вымогатель',
    art: 'blackmailer',
    upkeep: 2,
    text: `+${P.extortionist.orePerWorker} руда за каждого чужого рабочего в этом регионе, максимум ${P.extortionist.max}`,
    seniority: [
      { kind: 'burn', count: P.extortionist.burn, text: `ещё +${P.extortionist.more} руды` },
    ],
  },
  chronicler2: {
    id: 'chronicler2',
    name: 'Летописец',
    art: 'chronicler',
    upkeep: 2,
    text: `+${P.chronicler2.prestige} престиж`,
    seniority: P.chronicler2.keep.map((count) => ({
      kind: 'keep',
      count,
      text: `ещё +${P.chronicler2.more} престиж`,
    })),
  },
  armsmith: {
    id: 'armsmith',
    name: 'Оружейник',
    art: 'mercenary',
    upkeep: 2,
    text: `+${P.armsmith.powerTokens} жетон силы в свой регион. Вернуть в руку свой жетон боя из сброса`,
    seniority: [{ kind: 'burn', count: P.armsmith.burn, text: 'вернуть ещё один' }],
  },
  saboteur2: {
    id: 'saboteur2',
    name: 'Диверсант',
    art: 'saboteur',
    upkeep: 2,
    text: `+${P.saboteur2.powerTokens} жетон силы в свой регион, затем убрать отсюда все чужие, +${P.saboteur2.goldPerToken} золото за каждый`,
    seniority: [
      {
        kind: 'burn',
        count: P.saboteur2.burn,
        text: 'положить свой жетон силы за каждый убранный',
      },
    ],
  },

  stargazer: {
    id: 'stargazer',
    name: 'Звездочёт',
    upkeep: 2,
    text: `+${P.stargazer.gold} золото. Можно передвинуть одну деталь на своей сетке в пустую клетку`,
    seniority: [
      {
        kind: 'burn',
        count: P.stargazer.burn,
        text: `положить до ${P.stargazer.parts} деталей подряд в любых регионах`,
      },
    ],
  },
  slanderer: {
    id: 'slanderer',
    name: 'Клеветник',
    art: 'manipulator',
    upkeep: 2,
    text: `Забрать ${P.slanderer.prestige} престижа у соперника в этом регионе`,
    seniority: [
      {
        kind: 'burn',
        count: P.slanderer.burn,
        text: `забрать ещё ${P.slanderer.more}, у него же или у другого`,
      },
    ],
  },

  // Содержание 3
  shapeshifter2: {
    id: 'shapeshifter2',
    name: 'Перевёртыш',
    art: 'shapeshifter',
    upkeep: 3,
    text: 'Выполнить эффект персонажа чужого рабочего. Можно применить и его эффект стажа, считая и тратя стаж этой карты',
    seniority: [],
  },
  armorer2: {
    id: 'armorer2',
    name: 'Латник',
    art: 'armorer',
    upkeep: 3,
    text: 'Действие локации выполняется дважды',
    seniority: [
      {
        kind: 'burn',
        count: P.armorer2.burn,
        text: 'и ещё действие другого слота этой локации',
      },
    ],
  },
  messenger: {
    id: 'messenger',
    name: 'Гонец',
    art: 'madman',
    upkeep: 3,
    text: `Вернуть другого своего рабочего с поля за ${P.messenger.ore} руду`,
    seniority: [{ kind: 'burn', count: P.messenger.burn, text: 'вернуть ещё одного без доплаты' }],
  },
  gravedigger2: {
    id: 'gravedigger2',
    name: 'Могильщик',
    art: 'gravedigger',
    upkeep: 3,
    text: `Отправить любое число других своих рабочих из этого региона в госпиталь, +${P.gravedigger2.orePerWorker} руды и +${P.gravedigger2.powerTokensPerWorker} жетона силы в этот регион за каждого`,
    seniority: [
      {
        kind: 'burn',
        count: P.gravedigger2.burn,
        text: `ещё +${P.gravedigger2.more} руда за каждого`,
      },
    ],
  },
  officer2: {
    id: 'officer2',
    name: 'Офицер',
    art: 'officer',
    upkeep: 3,
    text: `+${P.officer2.powerTokensPerWorker} жетон силы за каждого своего рабочего в этом регионе, считая этого`,
    seniority: [
      { kind: 'burn', count: P.officer2.burn, text: `ещё +${P.officer2.more} жетона силы` },
    ],
  },
  renegade2: {
    id: 'renegade2',
    name: 'Ренегат',
    art: 'renegade',
    upkeep: 3,
    text: `+${P.renegade2.ore} руда и +${P.renegade2.powerTokens} жетон силы в свой регион`,
    seniority: [
      {
        kind: 'burn',
        count: P.renegade2.burn,
        text: 'отправить в госпиталь всех остальных рабочих региона, и своих, кроме Стражей',
      },
    ],
  },
};

/** Порядок колоды со стажем до перемешивания. */
export const SENIORITY_ORDER = Object.keys(SENIORITY_CHARACTERS) as SeniorityCharacterId[];
