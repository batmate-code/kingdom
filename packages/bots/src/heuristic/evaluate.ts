import {
  atBuildingLimit,
  battlePlaces,
  cityContributions,
  cityEntryPrice,
  combatStrengths,
  getScores,
  questCard,
  questConditionMet,
  questReward,
  questTierReached,
  monumentSlots,
  monumentsAt,
  type GameState,
  type PlayerId,
  type Phase,
} from '@vampire/core';
import {
  BATTLE_CARD_ORDER,
  BATTLE_CARDS,
  BUILDINGS,
  BUILDING_ORDER,
  CITY_CARDS,
  CITY_CONFLICT,
  CITY_SIDES,
  CHARACTERS,
  MONUMENTS,
  PRESENCE,
  PRESTIGE_TRACK,
  REGION_ORDER,
  REVERSE_TRACK,
  RULER,
  TRACKS,
  UPKEEP_TIERS,
  type CharacterId,
  type RegionId,
  type Resources,
} from '@vampire/data';
import { CHARACTER_EFFECT_VP } from './characterValues';
import { WEIGHTS, type Weights } from './weights';

/** Какая доля партии ещё впереди (1 — начало, 0 — конец). */
export function futureShare(state: GameState): number {
  if (state.phase === 'gameOver') return 0;
  const inRound: Record<Phase, number> = {
    draft: 0,
    upgrade: 0.1,
    placement: 0.3,
    combat: 0.6,
    upkeep: 0.9,
    gameOver: 1,
  };
  const done = (state.round - 1 + inRound[state.phase]) / state.config.rounds;
  return Math.max(0, 1 - done);
}

/** Сколько раундов (вместе с текущим) у персонажа ещё есть, чтобы сработать. */
function roundsLeft(state: GameState): number {
  const current = state.phase === 'draft' || state.phase === 'upgrade' ? 1 : 0;
  return state.config.rounds - state.round + current;
}

/** ПО за отметки и доля пути к следующей отметке трека. */
function trackValue(value: number, marks: readonly number[], w: Weights): number {
  const reached = marks.filter((m) => value >= m).length;
  const next = marks.find((m) => m > value);
  if (next === undefined) return reached;
  const prev = [...marks].reverse().find((m) => m <= value) ?? 0;
  return reached + (w.markPartial * (value - prev)) / (next - prev);
}

/** Ценность одного срабатывания персонажа: по эффекту или одинаковая (прежние версии). */
function characterRoundValue(character: CharacterId, w: Weights): number {
  return w.characterByEffect ? CHARACTER_EFFECT_VP[character] : w.characterPerRound;
}

function endPrestige(upkeep: number): number {
  return UPKEEP_TIERS.find((t) => t.upkeep === upkeep)?.endPrestige ?? 0;
}

/** Ценность ресурсов в «золоте»; кровь сверх будущего содержания — дешевле. */
function resourceValue(r: Resources, bloodNeed: number, w: Weights): number {
  const fullBlood = Math.min(r.blood, bloodNeed + w.bloodReserve);
  const surplus = r.blood - fullBlood;
  return (
    r.gold * w.resource.gold +
    (fullBlood + surplus * w.bloodSurplus) * w.resource.blood +
    r.ore * w.resource.ore +
    r.compromat * w.resource.compromat +
    Math.floor(r.compromat / 2) * w.compromatPair +
    (r.compromat % 2) * w.compromatSingle
  );
}

/** Вероятность победы в бою по разнице сил. */
function winChance(diff: number, w: Weights): number {
  return 1 / (1 + Math.exp(-w.combatSharpness * diff));
}

/** v2: +ПО за 1-е место там, где стоит Правитель (п. 106). */
function presenceVp(state: GameState, region: RegionId): number {
  return state.ruler?.presence === region ? PRESENCE.winVp : 0;
}

/**
 * v2, Город: шанс своей стороны (суммы сторон, известные ставки, жетон Правителя — среднее мешка,
 * пока не вскрыт) × ценность своего места на стороне. Своя ставка компромата уже потрачена.
 */
function cityValue(state: GameState, player: PlayerId, w: Weights): number {
  const contributions = cityContributions(state);
  const intrigues = state.combat?.region === 'city' ? (state.combat.intrigues ?? []) : [];
  const bag = CITY_CONFLICT.rulerTokenBag;
  const meanToken = bag.reduce((a, b) => a + b, 0) / Math.max(1, bag.length);
  const total = (side: (typeof CITY_SIDES)[number]) =>
    contributions.filter((x) => x.side === side).reduce((s, x) => s + x.strength, 0) +
    intrigues
      .filter((x) => x.side === side)
      .reduce((s, x) => s + x.count * CITY_CONFLICT.intrigueStrength, 0) +
    // Догадку determinize о жетоне не подсматриваем — до вскрытия только среднее.
    (state.ruler?.revealed.includes('city') ? (state.ruler.cityTokens[side] ?? 0) : meanToken);
  let value = 0;
  for (const mine of contributions.filter((x) => x.player === player)) {
    const other = CITY_SIDES.find((s) => s !== mine.side) ?? mine.side;
    const chance = winChance(total(mine.side) - total(other), w);
    const ahead = contributions.filter(
      (x) => x.side === mine.side && x.player !== player && x.strength >= mine.strength,
    ).length;
    const card = state.ruler?.cityCard;
    const paid = card ? CITY_CARDS[card].places.length : 0;
    const first = w.combatWinValue + presenceVp(state, 'city');
    const place = ahead === 0 ? first : ahead < paid ? w.battleSecondValue : 0;
    value += chance * place;
  }
  const spent = intrigues.filter((x) => x.player === player).reduce((s, x) => s + x.count, 0);
  return value - spent * w.resource.compromat * w.goldToVp;
}

/** Абсолютная ценность позиции игрока в «ПО». */
export function playerValue(
  state: GameState,
  player: PlayerId,
  w: Weights = WEIGHTS,
  /** Чьими глазами (кто что подсмотрел разведкой); по умолчанию — сам игрок. */
  viewer: PlayerId = player,
): number {
  const p = state.players[player];
  if (!p) return 0;
  const future = futureShare(state);
  const scores = getScores(state);
  const score = scores.find((s) => s.player === player);
  if (state.phase === 'gameOver') {
    return (score?.vp ?? 0) + (score?.rank === 1 ? w.winBonus : 0) + (score?.prestige ?? 0) * 0.01;
  }
  // Квесты компромата: пока раскладка не закончена, награды разложенных квестов — как будущие ПО.
  let questValue = 0;
  if (state.quests && !state.quests.done[player]) {
    for (const s of state.quests.scored[player] ?? []) {
      const tier = questTierReached(state, player, s);
      if (tier === 0) continue;
      const r = questReward(s.quest, tier);
      questValue += (r.vp ?? 0) + (r.prestige ?? 0) * w.questPrestigeVp;
    }
    // До раскладки: карта на руке, чей уровень I уже выполнен, — доля его награды. Так бот при
    // сбросе за потраченный компромат оставляет перспективные карты, а не случайные.
    if ((state.quests.scored[player] ?? []).length === 0) {
      for (const id of state.quests.hands[player] ?? []) {
        if (!questConditionMet(state, player, questCard(id).tiers[0].condition)) continue;
        const r = questReward(id, 1);
        questValue += w.questHandShare * ((r.vp ?? 0) + (r.prestige ?? 0) * w.questPrestigeVp);
      }
    }
  }

  // Влияние и первенство: ПО по позициям уже в getScores, сверху — продвижение к отметкам.
  // Постоянные ПО Шпиля (эксперимент influenceModel=reverse) — как есть.
  let value = (score?.firstVp ?? 0) + (score?.spireVp ?? 0);
  const reverse = state.config.rules.influenceModel === 'reverse';
  const hope = Math.min(1, 0.5 + future);
  // Запас больших зданий кончился (3 на игрока, п. 81) — порог звезды больше ничего не даёт.
  const monumentsLeft = !atBuildingLimit(state, player, 'citadel');
  for (const region of REGION_ORDER) {
    const track = TRACKS[region];
    const inf = p.influence[region];
    value += trackValue(inf, track.vpMarks, w) * hope;
    value += inf * w.influenceExtraVp * hope;
    // Порог Цитадели, пока на звезде есть место (обратные треки: Шпиль и Обелиск, до 2 мест).
    const citadelFree =
      monumentsLeft &&
      (reverse
        ? monumentsAt(state, region).length < monumentSlots(state)
        : !state.buildings.some((b) => b.type === 'citadel' && b.region === region));
    if (citadelFree && inf >= track.citadelAt) value += w.citadelAccess * future;
    if (reverse && citadelFree && inf <= REVERSE_TRACK.min) value += w.citadelAccess * future;
    // Постоянная сила отметки −3 работает в боях до конца партии.
    if (reverse)
      value += p.undergroundStrength[region] * w.undergroundStrengthPerRound * roundsLeft(state);
    // Гонка за жетоном первенства: ценность пути к максимуму у лидера трека.
    if (state.firstToMax[region] === undefined) {
      const best = Math.max(...state.players.map((o) => o.influence[region]));
      if (inf > 0 && inf === best) value += ((w.firstTokenChase * inf) / track.max) * hope;
    }
  }

  // Престиж с учётом будущего престижа за персонажей.
  const own = state.workers.filter((w) => w.owner === player);
  const characters = [
    ...own.flatMap((w) => (w.character ? [w.character] : [])),
    ...(p.draftPick.character ? [p.draftPick.character] : []),
  ];
  // На содержании последнего раунда оплаченный персонаж принесёт престиж наверняка.
  const keep =
    state.round === state.config.rounds && state.phase === 'upkeep' ? 1 : w.keepCharacter;
  const expectedPrestige = characters.reduce(
    (s, c) => s + keep * endPrestige(CHARACTERS[c].upkeep),
    0,
  );
  value += trackValue(
    Math.min(PRESTIGE_TRACK.max, p.prestige + expectedPrestige),
    PRESTIGE_TRACK.vpMarks,
    w,
  );

  // Кровь на содержание до конца партии: своих персонажей и взятого на драфте.
  const rounds = roundsLeft(state);
  const upkeepPerRound =
    own.reduce((s, x) => s + (x.character ? CHARACTERS[x.character].upkeep : 0), 0) +
    (p.draftPick.character ? CHARACTERS[p.draftPick.character].upkeep : 0);
  const bloodNeed = upkeepPerRound * Math.max(1, rounds);

  // Ресурсы теряют цену к концу партии.
  value +=
    resourceValue(p.resources, bloodNeed, w) *
    w.goldToVp *
    (w.resourceFloor + (1 - w.resourceFloor) * future);

  // Персонажи и профессии работают каждый раунд; содержание — плата за раунд. Если кровь в
  // избытке, содержание обходится дешевле: платим кровью, которую больше не на что тратить.
  const marginalBlood = p.resources.blood > bloodNeed + w.bloodReserve ? w.bloodSurplus : 1;
  const bloodVp = w.resource.blood * w.goldToVp * marginalBlood;
  // Аристократ экономит вход в Город: доля текущей цены (в «золоте») за раунд.
  const entry = cityEntryPrice(state);
  const entryGold = (entry.gold ?? 0) * w.resource.gold + (entry.blood ?? 0) * w.resource.blood;
  const aristocratBonus = w.aristocratEntryShare * entryGold * w.goldToVp;
  for (const worker of own) {
    if (worker.character === null) continue;
    const prof =
      (worker.profession === 'spy' ? w.spyPerRound : w.professionPerRound) +
      (worker.profession === 'aristocrat' ? aristocratBonus : 0);
    const upkeep = CHARACTERS[worker.character].upkeep;
    value +=
      rounds *
      (characterRoundValue(worker.character, w) + upkeep * (w.characterPerUpkeep - bloodVp) + prof);
  }
  if (p.draftPick.character) {
    const upkeep = CHARACTERS[p.draftPick.character].upkeep;
    value +=
      rounds *
      (characterRoundValue(p.draftPick.character, w) + upkeep * (w.characterPerUpkeep - bloodVp));
  }

  // Нехватка крови на содержание в конце раунда.
  if (state.phase !== 'upkeep') {
    const held = [
      ...own.flatMap((x) => (x.character ? [x.character] : [])),
      ...(p.draftPick.character ? [p.draftPick.character] : []),
    ];
    const upkeep = held.reduce((s, c) => s + CHARACTERS[c].upkeep, 0);
    const shortage = upkeep - p.resources.blood;
    if (shortage > 0) {
      if (!w.shortageByCharacter) value -= shortage * w.upkeepShortage;
      else {
        // Мысленно сбрасываем самых дешёвых персонажей, пока не хватит крови.
        const worth = (c: CharacterId) =>
          rounds * characterRoundValue(c, w) +
          w.keepCharacter * endPrestige(CHARACTERS[c].upkeep) * w.prestigeVp;
        const byWorth = held
          .filter((c) => CHARACTERS[c].upkeep > 0)
          .sort((a, b) => worth(a) - worth(b));
        let covered = 0;
        let loss = 0;
        for (const c of byWorth) {
          if (covered >= shortage) break;
          covered += CHARACTERS[c].upkeep;
          loss += worth(c);
        }
        const phase = state.phase as keyof typeof w.shortagePhase;
        value -= loss * (w.shortagePhase[phase] ?? 1);
      }
    }
  }

  // Бои этого раунда, которые ещё впереди.
  if (state.phase === 'placement' || state.phase === 'combat') {
    for (const region of REGION_ORDER) {
      if (region in state.combatWinners) continue;
      const strengths = combatStrengths(state, region);
      const mine = strengths.find((s) => s.player === player);
      if (!mine) continue;
      if (state.ruler && region === 'city') {
        value += cityValue(state, player, w);
        continue;
      }
      const rulerStrength = state.ruler?.strength[region];
      if (state.ruler && rulerStrength !== undefined) {
        // v2: карта битвы закрыта — ожидание по колоде (догадку determinize не подсматриваем);
        // подсмотренная разведкой (своя) или вскрытая карта известна.
        const ruler = state.ruler;
        const known =
          ruler.revealed.includes(region) ||
          ruler.peeks.some((p) => p.player === viewer && p.region === region);
        const own = ruler.battle[region];
        const shown = ruler.revealed.flatMap((r) => ruler.battle[r] ?? []);
        const deck = known && own ? [own] : BATTLE_CARD_ORDER.filter((c) => !shown.includes(c));
        const side = { strength: rulerStrength, workers: RULER.workers };
        let sum = 0;
        for (const c of deck) {
          const places = battlePlaces(BATTLE_CARDS[c].criterion, strengths, side);
          if (places[0] === player) sum += w.combatWinValue + presenceVp(state, region);
          else if (places[1] === player) sum += w.battleSecondValue;
        }
        value += sum / Math.max(1, deck.length);
        continue;
      }
      const rivals = strengths.filter((s) => s.player !== player);
      const chance =
        rivals.length === 0
          ? w.combatUncontested
          : winChance(mine.strength - Math.max(...rivals.map((s) => s.strength)), w);
      value += chance * w.combatWinValue;
    }
  }

  // Здания приносят пользу до конца партии.
  for (const b of state.buildings) {
    if (b.owner === player) value += w.building[b.type] * future;
    if (reverse && b.owner === player && b.type === 'citadel') {
      value += w.spireVpPerRound * roundsLeft(state);
    }
  }
  // Начатая цепочка зданий обещает престиж следующего здания того же типа. Большие здания — не
  // цепочка: следующее зависит от порога влияния на звезде (citadelAccess выше).
  if (w.buildingChain > 0) {
    for (const type of BUILDING_ORDER) {
      if (MONUMENTS.includes(type)) continue;
      const owned = state.buildings.filter((b) => b.owner === player && b.type === type).length;
      const next = BUILDINGS[type].prestige[owned];
      if (owned === 0 || next === undefined) continue;
      value += w.buildingChain * future * next * w.prestigeVp;
    }
  }

  // Ходы впереди: рабочие в запасе во время размещения.
  if (state.phase === 'placement' && !p.passed) {
    value += own.filter((w) => w.position.kind === 'reserve').length * w.reserveWorker;
  }

  // v2, разведка: трек ценен как будущий просмотр; уже подсмотренная карта ещё не вскрыта — выгода
  // знания (одноходовая оценка иначе не видит смысла тратить трек).
  if (state.ruler) {
    for (const n of Object.values(state.ruler.recon[player] ?? {}))
      value += (n ?? 0) * w.reconPoint;
    for (const pk of state.ruler.peeks) {
      if (pk.player === player && !state.ruler.revealed.includes(pk.region)) value += w.peekValue;
    }
  }

  // Жетоны боя в руке.
  const hand = p.combatTokens.hand;
  value += (hand.attack + 2 * hand.massacre + hand.defense) * w.combatTokenStrength;
  return value + questValue;
}

/** Оценка для игрока: своя ценность против сильнейшего и среднего соперника. */
export function evaluate(state: GameState, player: PlayerId, w: Weights = WEIGHTS): number {
  // v2: победа Правителя — проигрыш всех; у порога его очки дороги каждому.
  const ruler = state.ruler;
  if (ruler?.won) return -w.rulerWonPenalty;
  const pressure = ruler
    ? Math.max(0, ruler.vp - (RULER.vpTarget - w.rulerPressureWindow)) * w.rulerPressure
    : 0;
  const values = state.players.map((_, i) => playerValue(state, i, w, player));
  const mine = values[player] ?? 0;
  const rivals = values.filter((_, i) => i !== player);
  if (rivals.length === 0) return mine - pressure;
  const best = Math.max(...rivals);
  const mean = rivals.reduce((a, b) => a + b, 0) / rivals.length;
  return mine - w.versusBest * best - w.versusMean * mean - pressure;
}
