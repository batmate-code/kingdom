import {
  freeHand,
  cityEntryPrice,
  presencePenalty,
  presenceWinVp,
  combatStrengths,
  getScores,
  type GameState,
  type PlayerId,
  type Phase,
  type Worker,
  hiddenPerRegion,
  rulerBag,
  rulerFightsIn,
  prosperityLevel,
  hasErrand,
  hasFaction,
  hasUpgrade,
} from '@vampire/core';
import {
  BANNER_TOKENS,
  BASE_WORKER_STRENGTH,
  BATTLE_REWARD,
  PARTS_BATTLE_REWARD,
  type PartsBattleReward,
  BUILDINGS,
  BUILDING_ORDER,
  CHARACTERS,
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  COMBAT_TOKENS_REFRESH_EVERY,
  ERRAND_PRESTIGE,
  FORTIFY,
  LOCATIONS,
  PROFESSIONS,
  PRESTIGE_TRACK,
  REGION_ORDER,
  RULER,
  UPKEEP_TIERS,
  type CharacterId,
  type CombatTokenId,
  type RegionId,
  type Resources,
} from '@vampire/data';
import { effectVp } from './characterValues';
import { buildHorizon, factionValue } from './factionValue';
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
  return w.characterByEffect ? effectVp(character, w.effectPrice) : w.characterPerRound;
}

function endPrestige(upkeep: number): number {
  return UPKEEP_TIERS.find((t) => t.upkeep === upkeep)?.endPrestige ?? 0;
}

/** Ценность ресурсов в «золоте»; запас сверх нужного — дешевле. */
function resourceValue(r: Resources, bloodNeed: number, w: Weights): number {
  const priced = (have: number, reserve: number, surplus: number) =>
    Math.min(have, reserve) + Math.max(0, have - reserve) * surplus;
  const stock = (id: 'gold' | 'ore' | 'compromat') =>
    priced(r[id], w.stock[id].reserve, w.stock[id].surplus) * w.resource[id];
  return (
    stock('gold') +
    stock('ore') +
    stock('compromat') +
    priced(r.blood, bloodNeed + w.bloodReserve, w.bloodSurplus) * w.resource.blood
  );
}

/** Вероятность победы в бою по разнице сил. */
function winChance(diff: number, w: Weights): number {
  return 1 / (1 + Math.exp(-w.combatSharpness * diff));
}

/** Ценность жетонов, оставленных на следующий раунд цикла (в единицах силы). */
function holdValue(hand: Record<CombatTokenId, number>, w: Weights): number {
  let units = 0;
  for (const t of COMBAT_TOKEN_ORDER) units += hand[t] * w.tokenHoldUnits[t];
  return units * w.combatTokenStrength;
}

function workerStrength(state: GameState, wk: Worker): number {
  // «Разоружение» (п. 120): Стражи и Шпионы без силы.
  if (state.ruler?.decree === 'disarm' && (wk.profession === 'guard' || wk.profession === 'spy')) {
    return 0;
  }
  return wk.profession ? PROFESSIONS[wk.profession].combatStrength : BASE_WORKER_STRENGTH;
}

/** Награда за бой (п. 133) в ПО: ПО + ресурс региона по ценности бота сейчас. */
function rewardValue(
  state: GameState,
  region: RegionId,
  r: PartsBattleReward | undefined,
  w: Weights,
): number {
  if (!r) return 0;
  const gold = r.amount * w.resource[BATTLE_REWARD.resource[region]];
  const future = futureShare(state);
  // П. 137: право стройки — вместе с ПО или вместо них.
  const right = r.build ? w.buildRight * buildHorizon(future, w) : 0;
  const vp = r.build === 'insteadOfVp' ? Math.max(r.vp, right) : r.vp + right;
  return vp + gold * w.goldToVp * Math.max(w.resourceFloor, future);
}

function workerRegion(wk: Worker): RegionId | null {
  const pos = wk.position;
  if (pos.kind === 'slot') return LOCATIONS[pos.location].region;
  return pos.kind === 'starSpot' ? pos.region : null;
}

/** Жетоны, которые планировщик раздаёт по боям раунда (остальные только берегутся). */
const PLAN_TOKENS = ['thrust', 'plus2', 'shield', 'reinforce'] as const;
/** У Власти (п. 137) Манёвр ещё и «Знамя» — тот же жетон, что Подкрепление. */
const PLAN_TOKENS_POWER = [...PLAN_TOKENS, 'banner'] as const;
const physical = (t: CombatTokenId | null) => (t === 'banner' ? 'reinforce' : t);

/** Жетон уходит из руки; Манёвр — вместе со вторым вариантом (п. 116). */
function spend(hand: Record<CombatTokenId, number>, t: CombatTokenId): void {
  if (t === 'banner') return spend(hand, 'reinforce');
  hand[t] -= 1;
  const shared = COMBAT_TOKENS[t].sharesWith;
  if (shared) hand[shared] -= 1;
}

/**
 * Бои раунда впереди с учётом своих жетонов: по одному жетону каждого вида на весь цикл, поэтому
 * перебираем, какой жетон в какой бой положить (или сберечь). Подкрепление приводит всех своих
 * рабочих из других регионов — в остальных боях раунда игрок тогда не участвует. Жетоны,
 * не положенные в этом раунде, ценны, только если рука не возвращается в конце раунда.
 */
function battlePlanValue(state: GameState, player: PlayerId, w: Weights): number {
  const p = state.players[player];
  if (!p) return 0;
  const hand = freeHand(state, player);
  const combat = state.combat;
  const regions = REGION_ORDER.filter((r) => !(r in state.combatWinners));
  const own = state.workers.filter((wk) => wk.owner === player);
  const rivalHas = (t: CombatTokenId) =>
    state.players.some((_, i) => i !== player && freeHand(state, i)[t] > 0);
  const canBribe =
    hasFaction(state, player, 'merchants') &&
    p.resources.gold >= state.config.factionSettings.bribeGold;
  const shieldRisk =
    (rivalHas('shield') ? w.reinforceAmbushRisk : 0) * (canBribe ? w.bribedRisk : 1);
  // П. 137: «Свои люди» не соперничают в регионе Правителя; ничьи — за «Правом вето»;
  // победа Знати с Пустышкой приносит престиж.
  // П. 150: уступить Правителю Власть решает перед самым боем; до того возможно и то и другое.
  const asideIn = (region: RegionId) => (combat?.region === region ? combat.aside : undefined);
  const allyMode = (region: RegionId): Battle['ally'] => {
    if (!rulerFightsIn(state, region) || !hasUpgrade(state, player, 'ownPeople')) return 'no';
    const aside = asideIn(region);
    return aside === undefined ? 'may' : aside === player ? 'yes' : 'no';
  };
  const tieBonus = hasUpgrade(state, player, 'veto') ? w.vetoStrength : 0;
  const decoyWin = hasFaction(state, player, 'nobility')
    ? state.config.factionSettings.decoyPrestige * w.prestigeVp
    : 0;
  const planTokens = hasFaction(state, player, 'power') ? PLAN_TOKENS_POWER : PLAN_TOKENS;
  const rewards = state.config.rules.factions ? PARTS_BATTLE_REWARD : BATTLE_REWARD;
  const thrustRisk = rivalHas('shield') ? w.thrustShieldRisk : 0;
  const plus2Risk = rivalHas('plus2') ? w.plus2CancelRisk : 0;
  const rivalReinforce = rivalHas('reinforce')
    ? w.reinforceAmbushRisk * w.tokenHoldUnits.reinforce
    : 0;
  // Щит даёт силу, только если сломал Натиск или Манёвр соперника.
  const shieldHit = Math.min(
    1,
    (rivalHas('thrust') ? w.thrustShieldRisk : 0) +
      (rivalHas('reinforce') ? w.reinforceAmbushRisk : 0),
  );

  interface Battle {
    region: RegionId;
    mine: number | null;
    rival: number | null;
    presence: number;
    /** Соперников в бою (с Правителем). */
    rivals: number;
    /** Ценность награды за 2-е место (0 — её нет). */
    second: number;
    /** Ценность 1-го места: право стройки и ПО по Процветанию (п. 126). */
    win: number;
    /** «Усиление гарнизонов» в регионе Правителя: награду за 1-е даёт победа над Правителем. */
    ruler: number | null;
    /** «Свои люди»: уступил Правителю (награда за 1-е — его победа), ещё может или нет. */
    ally: 'yes' | 'may' | 'no';
    /** Жетон уже положен в идущем бою (до вскрытия). */
    fixed: CombatTokenId | null;
  }
  const level = (region: RegionId) => prosperityLevel(state, region) - 1;
  const battles: Battle[] = regions.map((region) => {
    const strengths = combatStrengths(state, region);
    const mine = strengths.find((s) => s.player === player)?.strength ?? null;
    const rivals = [
      ...strengths
        .filter((s) => s.player !== player && s.player !== asideIn(region))
        .map((s) => s.strength),
      ...(rulerFightsIn(state, region) ? [rulerExpected(state, region, player)] : []),
    ];
    const played =
      combat?.region === region && !combat.revealed
        ? (combat.plays.find((x) => x.player === player)?.token ?? null)
        : null;
    if (played) spend(hand, played);
    const penalty = presencePenalty(state, region);
    return {
      region,
      mine,
      rival: rivals.length > 0 ? Math.max(...rivals) : null,
      presence: state.ruler?.presence === region ? presenceWinVp(penalty) : 0,
      rivals: rivals.length,
      second:
        penalty?.kind === 'noSecond'
          ? 0
          : rewardValue(state, region, rewards.second[level(region)], w),
      win:
        rewardValue(state, region, rewards.first[level(region)], w) +
        (hasErrand(state, player, region) ? ERRAND_PRESTIGE * w.prestigeVp : 0),
      ruler:
        penalty?.kind === 'beatRuler' && rulerFightsIn(state, region)
          ? rulerExpected(state, region, player)
          : null,
      ally: allyMode(region),
      fixed: played,
    };
  });
  const elsewhere = (region: RegionId) =>
    own.reduce((s, wk) => {
      const at = workerRegion(wk);
      return at !== null && at !== region ? s + workerStrength(state, wk) : s;
    }, 0);
  const bonus = (b: Battle, t: CombatTokenId | null): number => {
    if (t === 'thrust') return COMBAT_TOKENS.thrust.strength * (1 - thrustRisk);
    if (t === 'plus2') return COMBAT_TOKENS.plus2.strength * (1 - plus2Risk);
    if (t === 'reinforce') return elsewhere(b.region) * (1 - shieldRisk);
    if (t === 'banner') return BANNER_TOKENS * rulerTokenMean(state) * (1 - shieldRisk);
    // Щит: сила — если что-то сломал; ещё ценен тем, что пойманное Подкрепление уходит с поля.
    if (t === 'shield') return COMBAT_TOKENS.shield.strength * shieldHit + rivalReinforce;
    return t ? COMBAT_TOKENS[t].strength : 0;
  };
  const rawChance = (b: Battle, t: CombatTokenId | null): number => {
    if (b.mine === null || t === 'retreat') return 0;
    const mine = b.mine + bonus(b, t) + tieBonus;
    return b.rival === null ? w.combatUncontested : winChance(mine - b.rival, w);
  };
  const asideValue = (b: Battle, t: CombatTokenId | null): number => {
    if (b.mine === null || t === 'retreat') return 0;
    // Среди соперников Правителя тоже считали: сильнейший без него.
    const others = combatStrengths(state, b.region).filter((s) => s.player !== player);
    const chance =
      others.length === 0
        ? w.combatUncontested
        : winChance(
            rulerExpected(state, b.region, player) - Math.max(...others.map((s) => s.strength)),
            w,
          );
    return chance * (b.win - rulerWinCost(state, w));
  };
  // П. 126: 1-е место — право стройки и ПО по Процветанию (+ПО присутствия), иначе, возможно, 2-е.
  // «Усиление гарнизонов»: награду за 1-е даёт и победа над одним Правителем.
  const chanceOf = (b: Battle, t: CombatTokenId | null): number => {
    if (b.ally === 'yes') return asideValue(b, t);
    const first = rawChance(b, t);
    const beat =
      b.ruler !== null && b.mine !== null && t !== 'retreat'
        ? Math.max(first, winChance(b.mine + bonus(b, t) - b.ruler, w))
        : first;
    const secondShare = b.rivals <= 1 ? 1 : w.secondPlaceShare;
    const second = b.mine === null || t === 'retreat' ? 0 : (1 - beat) * secondShare * b.second;
    const decoy = t === null || t === 'decoy' ? first * decoyWin : 0;
    const fight = first * b.presence + beat * b.win + second + decoy;
    return b.ally === 'may' ? Math.max(fight, asideValue(b, t)) : fight;
  };
  // Эксперимент «Арсенал»: в режиме buy рука не возвращается сама — несыгранное ценно всегда.
  const rules = state.config.rules;
  // «Перемирие» (п. 120): жетоны возвращаются в конце этого раунда.
  // После последнего раунда жетоны ничего не стоят.
  const refresh =
    state.round >= state.config.rounds ||
    state.ruler?.decree === 'truce' ||
    (rules.tokenRefresh === 'cycle' && state.round % COMBAT_TOKENS_REFRESH_EVERY === 0);
  // И2: проигравший забирает Натиск, Выпад и Щит обратно — жетон теряется только при победе.
  const keepsOnLoss = rules.tokenLoss === 'winner';
  // Прежний бот (heuristic-v6): бои без жетонов, рука — плоская ценность.
  if (!w.tokenPlanner) {
    return battles.reduce((s, b) => s + chanceOf(b, null), 0) + holdValue(hand, w);
  }

  let best = -Infinity;
  const plan: (CombatTokenId | null)[] = battles.map((b) => b.fixed);
  const walk = (k: number): void => {
    if (k === battles.length) {
      const reinforced = plan.indexOf('reinforce');
      let v = 0;
      battles.forEach((b, i) => {
        // Подкрепление увело рабочих: в других боях раунда игрок не участвует.
        if (reinforced >= 0 && reinforced !== i && b.fixed === null) return;
        v += chanceOf(b, plan[i] ?? null);
      });
      if (!refresh) {
        const left = { ...hand };
        plan.forEach((t, i) => {
          if (t && battles[i]?.fixed === null) spend(left, t);
        });
        v += holdValue(left, w);
        if (keepsOnLoss) {
          plan.forEach((t, i) => {
            const b = battles[i];
            if (!t || !b || COMBAT_TOKENS[t].sharesWith || t === 'decoy') return;
            v += (1 - rawChance(b, t)) * w.tokenHoldUnits[t] * w.combatTokenStrength;
          });
        }
      }
      best = Math.max(best, v);
      return;
    }
    const b = battles[k] as Battle;
    if (b.fixed !== null) return walk(k + 1);
    plan[k] = null;
    walk(k + 1);
    if (b.mine === null) return;
    for (const t of planTokens) {
      const held = physical(t) ?? t;
      if (hand[held] - plan.filter((x, i) => i !== k && physical(x) === held).length <= 0) continue;
      plan[k] = t;
      walk(k + 1);
    }
    plan[k] = null;
  };
  // Уже положенный, но не вскрытый жетон считается как положенный.
  battles.forEach((b, i) => {
    if (b.fixed) plan[i] = b.fixed;
  });
  walk(0);
  // Заложенный жетон (п. 148) не вернётся вместе со сбросом — его не будет и в следующих боях.
  const locked =
    refresh && state.round < state.config.rounds
      ? holdValue(p.combatTokens.hand, w) - holdValue(freeHand(state, player), w)
      : 0;
  return Number.isFinite(best) ? best - locked : 0;
}

/** Абсолютная ценность позиции игрока в «ПО». */
export function playerValue(state: GameState, player: PlayerId, w: Weights = WEIGHTS): number {
  const p = state.players[player];
  if (!p) return 0;
  const future = futureShare(state);
  const scores = getScores(state);
  const score = scores.find((s) => s.player === player);
  if (state.phase === 'gameOver') {
    return (score?.vp ?? 0) + (score?.rank === 1 ? w.winBonus : 0) + (score?.prestige ?? 0) * 0.01;
  }
  // П. 126: ПО наград за бой и Подполья уже начислены.
  let value = p.bonusVp;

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
  const bloodVp = w.upkeepBlood * w.resource.blood * w.goldToVp * marginalBlood;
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

  // Бои этого раунда, которые ещё впереди, и жетоны боя в руке.
  if (state.phase === 'placement' || state.phase === 'combat') {
    value += battlePlanValue(state, player, w);
  } else {
    value += holdValue(freeHand(state, player), w);
  }

  // Здания приносят пользу до конца партии.
  for (const b of state.buildings) {
    // Т1: укреплённое здание работает вдвое сильнее.
    if (b.owner === player)
      value += w.building[b.type] * future * (b.fortified ? FORTIFY.multiplier : 1);
  }
  // Начатая цепочка зданий обещает престиж следующего здания того же типа.
  value += factionValue(state, player, future, w);
  if (w.buildingChain > 0 && !p.faction) {
    for (const type of BUILDING_ORDER) {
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

  return value;
}

function rulerPressure(vp: number, w: Weights): number {
  return Math.max(0, vp - (RULER.vpTarget - w.rulerPressureWindow)) * w.rulerPressure;
}

/** Насколько ещё одна победа Правителя приближает общее поражение (для «Своих людей»). */
function rulerWinCost(state: GameState, w: Weights): number {
  const vp = state.ruler?.vp ?? 0;
  if (vp + RULER.vpPerWin >= RULER.vpTarget) return w.rulerWonPenalty;
  return rulerPressure(vp + RULER.vpPerWin, w) - rulerPressure(vp, w);
}

/** Оценка для игрока: своя ценность против сильнейшего и среднего соперника. */
export function evaluate(state: GameState, player: PlayerId, w: Weights = WEIGHTS): number {
  // Победа Правителя — проигрыш всех; у порога его очки дороги каждому.
  const ruler = state.ruler;
  if (ruler?.won) return -w.rulerWonPenalty;
  const pressure = ruler ? rulerPressure(ruler.vp, w) : 0;
  const values = state.players.map((_, i) => playerValue(state, i, w));
  const mine = values[player] ?? 0;
  const rivals = values.filter((_, i) => i !== player);
  if (rivals.length === 0) return mine - pressure;
  const best = Math.max(...rivals);
  const mean = rivals.reduce((a, b) => a + b, 0) / rivals.length;
  return mine - w.versusBest * best - w.versusMean * mean - pressure;
}

/** Средний жетон силы Правителя в мешке раунда (с жетонами указа, п. 118). */
function rulerTokenMean(state: GameState): number {
  const bag = rulerBag(state.ruler?.decree);
  return bag.reduce((a, b) => a + b, 0) / Math.max(1, bag.length);
}

/**
 * Ожидаемая сила Правителя в бою региона: открытая часть + невскрытые закрытые жетоны (п. 117) по
 * среднему мешка — бот не подглядывает и не верит случайной догадке determinize. Подсмотревший
 * Фонарщиком (п. 139) знает число.
 */
function rulerExpected(state: GameState, region: RegionId, player: PlayerId): number {
  const ruler = state.ruler;
  if (!ruler) return 0;
  const known = ruler.hidden?.[region];
  if (typeof known === 'number' && ruler.peeked?.[region]?.includes(player)) {
    return ruler.strength[region] + known;
  }
  const hidden = known !== undefined;
  return (
    ruler.strength[region] + (hidden ? hiddenPerRegion(ruler.decree) * rulerTokenMean(state) : 0)
  );
}
