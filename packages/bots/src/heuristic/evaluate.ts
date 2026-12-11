import {
  cityEntryPrice,
  presencePenalty,
  presenceWinVp,
  combatStrengths,
  getScores,
  type GameState,
  type PlayerId,
  type Phase,
  type Worker,
} from '@vampire/core';
import {
  BASE_WORKER_STRENGTH,
  BUILDINGS,
  BUILDING_ORDER,
  CHARACTERS,
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  COMBAT_TOKENS_REFRESH_EVERY,
  FORTIFY,
  LOCATIONS,
  PROFESSIONS,
  PRESTIGE_TRACK,
  REGION_ORDER,
  RULER,
  TRACKS,
  UPKEEP_TIERS,
  type CharacterId,
  type CombatTokenId,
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
    r.ore * w.resource.ore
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

function workerStrength(wk: Worker): number {
  return wk.profession ? PROFESSIONS[wk.profession].combatStrength : BASE_WORKER_STRENGTH;
}

function workerRegion(wk: Worker): RegionId | null {
  const pos = wk.position;
  if (pos.kind === 'slot') return LOCATIONS[pos.location].region;
  return pos.kind === 'starSpot' ? pos.region : null;
}

/** Жетоны, которые планировщик раздаёт по боям раунда (остальные только берегутся). */
const PLAN_TOKENS = ['thrust', 'plus2', 'shield', 'reinforce'] as const;

/** Жетон уходит из руки; Манёвр — вместе со вторым вариантом (п. 116). */
function spend(hand: Record<CombatTokenId, number>, t: CombatTokenId): void {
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
  const hand = { ...p.combatTokens.hand };
  const combat = state.combat;
  const regions = REGION_ORDER.filter((r) => !(r in state.combatWinners));
  const own = state.workers.filter((wk) => wk.owner === player);
  const rivalHas = (t: CombatTokenId) =>
    state.players.some((o, i) => i !== player && o.combatTokens.hand[t] > 0);
  const shieldRisk = rivalHas('shield') ? w.reinforceAmbushRisk : 0;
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
    /** Жетон уже положен в идущем бою (до вскрытия). */
    fixed: CombatTokenId | null;
  }
  const battles: Battle[] = regions.map((region) => {
    const strengths = combatStrengths(state, region);
    const mine = strengths.find((s) => s.player === player)?.strength ?? null;
    const rivals = [
      ...strengths.filter((s) => s.player !== player).map((s) => s.strength),
      ...(state.ruler ? [state.ruler.strength[region]] : []),
    ];
    const played =
      combat?.region === region && !combat.revealed
        ? (combat.plays.find((x) => x.player === player)?.token ?? null)
        : null;
    if (played) spend(hand, played);
    return {
      region,
      mine,
      rival: rivals.length > 0 ? Math.max(...rivals) : null,
      presence:
        state.ruler?.presence === region ? presenceWinVp(presencePenalty(state, region)) : 0,
      fixed: played,
    };
  });
  const elsewhere = (region: RegionId) =>
    own.reduce((s, wk) => {
      const at = workerRegion(wk);
      return at !== null && at !== region ? s + workerStrength(wk) : s;
    }, 0);
  const bonus = (b: Battle, t: CombatTokenId | null): number => {
    if (t === 'thrust') return COMBAT_TOKENS.thrust.strength * (1 - thrustRisk);
    if (t === 'plus2') return COMBAT_TOKENS.plus2.strength * (1 - plus2Risk);
    if (t === 'reinforce') return elsewhere(b.region) * (1 - shieldRisk);
    // Щит: сила — если что-то сломал; ещё ценен тем, что пойманное Подкрепление уходит с поля.
    if (t === 'shield') return COMBAT_TOKENS.shield.strength * shieldHit + rivalReinforce;
    return t ? COMBAT_TOKENS[t].strength : 0;
  };
  const rawChance = (b: Battle, t: CombatTokenId | null): number => {
    if (b.mine === null || t === 'retreat') return 0;
    const mine = b.mine + bonus(b, t);
    return b.rival === null ? w.combatUncontested : winChance(mine - b.rival, w);
  };
  const chanceOf = (b: Battle, t: CombatTokenId | null): number =>
    rawChance(b, t) * (w.combatWinValue + b.presence);
  // Эксперимент «Арсенал»: в режиме buy рука не возвращается сама — несыгранное ценно всегда.
  const rules = state.config.rules;
  const refresh = rules.tokenRefresh === 'cycle' && state.round % COMBAT_TOKENS_REFRESH_EVERY === 0;
  // И2: проигравший забирает Натиск, Выпад и Щит обратно — жетон теряется только при победе.
  const keepsOnLoss = rules.tokenLoss === 'winner';
  // Прежний бот (heuristic-v6): бои без жетонов, рука — плоская ценность.
  if (!w.tokenPlanner) {
    return battles.reduce((s, b) => s + chanceOf(b, null), 0) + holdValue(p.combatTokens.hand, w);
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
    for (const t of PLAN_TOKENS) {
      if (hand[t] - plan.filter((x, i) => i !== k && x === t).length <= 0) continue;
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
  return Number.isFinite(best) ? best : 0;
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
  // Влияние и первенство: ПО по позициям уже в getScores, сверху — продвижение к отметкам.
  let value = score?.firstVp ?? 0;
  const hope = Math.min(1, 0.5 + future);
  for (const region of REGION_ORDER) {
    const track = TRACKS[region];
    const inf = p.influence[region];
    value += trackValue(inf, track.vpMarks, w) * hope;
    value += inf * w.influenceExtraVp * hope;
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
  const entry = cityEntryPrice(state, player);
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
    value += holdValue(p.combatTokens.hand, w);
  }

  // Здания приносят пользу до конца партии.
  for (const b of state.buildings) {
    // Т1: укреплённое здание работает вдвое сильнее.
    if (b.owner === player)
      value += w.building[b.type] * future * (b.fortified ? FORTIFY.multiplier : 1);
  }
  // Начатая цепочка зданий обещает престиж следующего здания того же типа.
  if (w.buildingChain > 0) {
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

/** Оценка для игрока: своя ценность против сильнейшего и среднего соперника. */
export function evaluate(state: GameState, player: PlayerId, w: Weights = WEIGHTS): number {
  // Победа Правителя — проигрыш всех; у порога его очки дороги каждому.
  const ruler = state.ruler;
  if (ruler?.won) return -w.rulerWonPenalty;
  const pressure = ruler
    ? Math.max(0, ruler.vp - (RULER.vpTarget - w.rulerPressureWindow)) * w.rulerPressure
    : 0;
  const values = state.players.map((_, i) => playerValue(state, i, w));
  const mine = values[player] ?? 0;
  const rivals = values.filter((_, i) => i !== player);
  if (rivals.length === 0) return mine - pressure;
  const best = Math.max(...rivals);
  const mean = rivals.reduce((a, b) => a + b, 0) / rivals.length;
  return mine - w.versusBest * best - w.versusMean * mean - pressure;
}
