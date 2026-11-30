import {
  CHARACTERS,
  PLOTS,
  QUEST_CARDS,
  QUEST_DEFAULT_REWARDS,
  QUEST_UPGRADE_COST,
  REGION_ORDER,
  TRACKS,
  TRACK_BOOSTS,
  type BuildingId,
  type LocationId,
  type QuestBuildingFilter,
  type QuestCardDef,
  type QuestCardId,
  type QuestCondition,
  type QuestRange,
  type QuestReward,
  type QuestTier,
  type RegionId,
} from '@vampire/data';
import type { Ctx } from './context';
import { addPrestige } from './prestige';
import { shuffleInPlace } from './rng';
import type { Action, Building, GameState, PlayerId, QuestScore, QuestState } from './types';

/**
 * Квесты компромата (автор 29.11; с 30.11 — часть правил). Каждая единица компромата —
 * карта квеста в закрытой руке: `resources.compromat` всегда равен размеру руки минус карты,
 * которые игрок ещё должен сбросить за уже потраченный компромат (`owed`).
 */

const CARD_BY_ID = new Map(QUEST_CARDS.map((q) => [q.id, q]));

export function questCard(id: QuestCardId): QuestCardDef {
  const q = CARD_BY_ID.get(id);
  if (!q) throw new Error(`Нет карты квеста ${id}`);
  return q;
}

export function initQuests(players: number, holder: { rng: number }): QuestState {
  const deck = QUEST_CARDS.map((q) => q.id);
  shuffleInPlace(holder, deck);
  return {
    deck,
    discard: [],
    hands: Array.from({ length: players }, () => []),
    owed: Array.from({ length: players }, () => 0),
    scored: Array.from({ length: players }, () => []),
    done: Array.from({ length: players }, () => false),
  };
}

function drawCard(d: GameState, q: QuestState): QuestCardId {
  if (q.deck.length === 0) {
    // shortcut: колода и сброс пусты — в игру идёт новый набор карт (повторы); при росте числа
    // карт на руках пересмотреть.
    q.deck = q.discard.length > 0 ? q.discard : QUEST_CARDS.map((x) => x.id);
    q.discard = [];
    shuffleInPlace(d, q.deck);
  }
  const card = q.deck.pop();
  if (card === undefined) throw new Error('Колода квестов пуста');
  return card;
}

/** Компромат изменился (economy.changeResources): добор карт или долг сброса. */
export function onCompromatChanged(c: Ctx, player: PlayerId, delta: number): void {
  const d = c.draft;
  const q = d.quests;
  if (!q) return;
  if (delta > 0) {
    const cards = Array.from({ length: delta }, () => drawCard(d, q));
    q.hands[player]?.push(...cards);
    c.events.push({ type: 'questCardsDrawn', player, cards });
  } else if (delta < 0) {
    q.owed[player] = (q.owed[player] ?? 0) - delta;
    // Сброс — сразу, до остальных шагов: какие карты уходят, решает игрок.
    d.tasks.unshift({ t: 'askQuestDiscard', player });
  }
}

/** Карты, которые можно сбросить в счёт потраченного компромата (по одной). */
export function questDiscardOptions(state: GameState, player: PlayerId): Action[] {
  const hand = state.quests?.hands[player] ?? [];
  return [...new Set(hand)].map((card): Action => ({ type: 'questDiscard', card }));
}

export function applyQuestDiscard(c: Ctx, player: PlayerId, card: QuestCardId): void {
  const q = c.draft.quests;
  const hand = q?.hands[player];
  const i = hand?.indexOf(card) ?? -1;
  if (!q || !hand || i < 0 || (q.owed[player] ?? 0) <= 0) {
    throw new Error(`Нельзя сбросить карту квеста ${card}`);
  }
  hand.splice(i, 1);
  q.discard.push(card);
  q.owed[player] = (q.owed[player] ?? 0) - 1;
  c.events.push({ type: 'questCardDiscarded', player, card });
  // Потрачено сразу несколько — спрашиваем следующую карту.
  if ((q.owed[player] ?? 0) > 0) c.draft.tasks.unshift({ t: 'askQuestDiscard', player });
}

// --- Подсчёт в конце партии ---------------------------------------------------------------

/** Уровень квеста по числу вложенных карт (QUEST_UPGRADE_COST: сколько всего карт для II и III). */
export function questLevel(upgrades: number): QuestTier {
  if (upgrades >= QUEST_UPGRADE_COST[3]) return 3;
  return upgrades >= QUEST_UPGRADE_COST[2] ? 2 : 1;
}

/** Сколько карт ещё можно вложить в квест. */
function upgradesLeft(score: QuestScore): number {
  return QUEST_UPGRADE_COST[3] - score.upgrades.length;
}

/**
 * Вложение имеет смысл, только если выполнено условие уровня выше уже оплаченного (автор 30.11):
 * иначе карта тратится без награды. II не выполнен, а III выполнен — вкладывать можно (путь к III).
 */
function higherTierMet(state: GameState, player: PlayerId, score: QuestScore): boolean {
  return questCard(score.quest)
    .tiers.slice(questLevel(score.upgrades.length))
    .some((t) => questConditionMet(state, player, t.condition));
}

/** Карты руки, ещё не разложенные в квесты (с повторами). */
function freeCards(q: QuestState, player: PlayerId): QuestCardId[] {
  const free = [...(q.hands[player] ?? [])];
  for (const s of q.scored[player] ?? []) {
    for (const used of [s.quest, ...s.upgrades]) {
      const i = free.indexOf(used);
      if (i >= 0) free.splice(i, 1);
    }
  }
  return free;
}

/** Раскладка в конце: сделать карту квестом, вложить карту в квест или закончить. */
export function questScoringOptions(state: GameState, player: PlayerId): Action[] {
  const q = state.quests;
  if (!q) return [];
  const free = [...new Set(freeCards(q, player))];
  const out: Action[] = free.map((card) => ({ type: 'questScoring', op: 'quest', card }));
  (q.scored[player] ?? []).forEach((s, quest) => {
    if (upgradesLeft(s) <= 0 || !higherTierMet(state, player, s)) return;
    for (const card of free) out.push({ type: 'questScoring', op: 'upgrade', quest, card });
  });
  (q.scored[player] ?? []).forEach((_, quest) =>
    out.push({ type: 'questScoring', op: 'remove', quest }),
  );
  out.push({ type: 'questScoring', op: 'done' });
  return out;
}

export function applyQuestScoring(
  c: Ctx,
  player: PlayerId,
  action: Extract<Action, { type: 'questScoring' }>,
): void {
  const q = c.draft.quests;
  if (!q) throw new Error('Квесты компромата выключены');
  const scored = q.scored[player];
  if (!scored) throw new Error(`Нет игрока ${player}`);
  if (action.op === 'done') {
    q.done[player] = true;
    for (const s of scored) awardQuest(c, player, s);
    return;
  }
  // Награды начисляются только по «закончить» — снять квест можно без последствий.
  if (action.op === 'remove') {
    if (!scored[action.quest]) throw new Error(`Квеста ${action.quest} нет`);
    scored.splice(action.quest, 1);
    return;
  }
  if (!freeCards(q, player).includes(action.card)) {
    throw new Error(`Карта ${action.card} уже разложена`);
  }
  if (action.op === 'quest') scored.push({ quest: action.card, upgrades: [] });
  else {
    const s = scored[action.quest];
    if (!s || upgradesLeft(s) <= 0) throw new Error(`Квест ${action.quest} не улучшить`);
    s.upgrades.push(action.card);
  }
  // Карт не осталось — раскладка закончена сама.
  if (freeCards(q, player).length === 0)
    applyQuestScoring(c, player, { type: 'questScoring', op: 'done' });
}

/** Выполненный уровень квеста: высший уровень не выше вложенного, условие которого выполнено. */
export function questTierReached(
  state: GameState,
  player: PlayerId,
  score: QuestScore,
): QuestTier | 0 {
  const card = questCard(score.quest);
  for (let t = questLevel(score.upgrades.length); t >= 1; t--) {
    const tier = card.tiers[t - 1];
    if (tier && questConditionMet(state, player, tier.condition)) return t as QuestTier;
  }
  return 0;
}

export function questReward(id: QuestCardId, tier: QuestTier): QuestReward {
  return questCard(id).tiers[tier - 1]?.reward ?? QUEST_DEFAULT_REWARDS[tier];
}

function awardQuest(c: Ctx, player: PlayerId, score: QuestScore): void {
  const tier = questTierReached(c.draft, player, score);
  const reward = tier === 0 ? {} : questReward(score.quest, tier);
  addPrestige(c, player, reward.prestige ?? 0, 'quest');
  const p = c.draft.players[player];
  if (p && reward.vp) p.questVp += reward.vp;
  c.events.push({
    type: 'questScored',
    player,
    quest: score.quest,
    level: questLevel(score.upgrades.length),
    tier,
    reward,
  });
}

// --- Условия -----------------------------------------------------------------------------------

const REGULAR: readonly BuildingId[] = ['crypt', 'abbey', 'shop'];
const MONUMENT: readonly BuildingId[] = ['citadel', 'obelisk'];

function matches(b: Building, of: QuestBuildingFilter): boolean {
  if (of === 'any') return true;
  if (of === 'regular') return REGULAR.includes(b.type);
  if (of === 'monument') return MONUMENT.includes(b.type);
  return b.type === of;
}

function inRange(v: number, r: QuestRange | undefined): boolean {
  return r === undefined || (v >= (r.min ?? -Infinity) && v <= (r.max ?? Infinity));
}

/** Сколько регионов нужно: число или все из списка. */
function needed(count: number | 'all', of: readonly RegionId[]): number {
  return count === 'all' ? of.length : count;
}

/** Проверка условия; хватает открытой части состояния (её видит и интерфейс по наблюдению). */
export function questConditionMet(
  state: Pick<GameState, 'players' | 'workers' | 'buildings' | 'firstToMax'>,
  player: PlayerId,
  cond: QuestCondition,
): boolean {
  const me = state.players[player];
  if (!me) return false;
  const rivals = state.players.filter((_, i) => i !== player);
  const own = state.buildings.filter((b) => b.owner === player);
  const workers = state.workers.filter((w) => w.owner === player);
  const inf = (p: (typeof state.players)[number], r: RegionId) => p.influence[r];

  switch (cond.kind) {
    case 'buildings': {
      const of = own.filter((b) => matches(b, cond.of));
      const per = REGION_ORDER.map((r) => of.filter((b) => b.region === r).length);
      if (cond.per === 'total') return of.length >= cond.min;
      if (cond.per === 'inRegion') {
        return of.filter((b) => b.region === cond.region).length >= cond.min;
      }
      if (cond.per === 'oneRegion') return Math.max(...per) >= cond.min;
      if (cond.per === 'eachRegion') return per.every((n) => n >= cond.min);
      return per.filter((n) => n > 0).length >= cond.min;
    }
    case 'buildingTypes': {
      const counts = REGULAR.map((t) => own.filter((b) => b.type === t).length);
      return (
        (cond.distinct === undefined || counts.filter((n) => n > 0).length >= cond.distinct) &&
        (cond.eachMin === undefined || counts.every((n) => n >= (cond.eachMin ?? 0)))
      );
    }
    case 'monuments': {
      const spires = own.filter((b) => b.type === 'citadel');
      const obelisks = own.filter((b) => b.type === 'obelisk');
      if (!cond.both) return spires.length + obelisks.length > 0;
      if (!cond.sameRegion) return spires.length > 0 && obelisks.length > 0;
      return spires.some((s) => obelisks.some((o) => o.region === s.region));
    }
    case 'adjacentToLocation': {
      const counts = new Map<LocationId, number>();
      for (const b of own) {
        if (!matches(b, cond.of) || b.plot === null) continue;
        if (cond.region && b.region !== cond.region) continue;
        for (const loc of PLOTS.find((p) => p.id === b.plot)?.adjacent ?? []) {
          counts.set(loc, (counts.get(loc) ?? 0) + 1);
        }
      }
      return Math.max(0, ...counts.values()) >= cond.min;
    }
    case 'doublePlots': {
      const doubles = own.filter(
        (b) => b.plot !== null && (PLOTS.find((p) => p.id === b.plot)?.adjacent.length ?? 0) > 1,
      );
      if (!cond.oneRegion) return doubles.length >= cond.min;
      return REGION_ORDER.some((r) => doubles.filter((b) => b.region === r).length >= cond.min);
    }
    case 'influence': {
      const regions = cond.regions ?? REGION_ORDER;
      const ok = regions.filter((r) => {
        const v = inf(me, r);
        const min = cond.min === 'max' ? TRACKS[r].max : (cond.min ?? -Infinity);
        return v >= min && v <= (cond.max ?? Infinity);
      });
      return ok.length >= needed(cond.count, regions);
    }
    case 'influenceRank': {
      const regions = cond.region ? [cond.region] : REGION_ORDER;
      const beats = (mine: number, other: number) =>
        cond.dir === 'above'
          ? cond.strict
            ? mine > other
            : mine >= other
          : cond.strict
            ? mine < other
            : mine <= other;
      const ok = regions.filter((r) => {
        const mine = inf(me, r);
        if (cond.value !== undefined && mine !== cond.value) return false;
        const others = rivals.map((o) => inf(o, r));
        return cond.vs === 'all'
          ? others.every((o) => beats(mine, o))
          : others.some((o) => beats(mine, o));
      });
      return ok.length >= needed(cond.count, regions);
    }
    case 'influencePair': {
      const high = cond.highRegions ?? REGION_ORDER;
      return high.some(
        (r1) =>
          inf(me, r1) >= cond.high &&
          REGION_ORDER.some((r2) => r2 !== r1 && inf(me, r2) <= cond.low),
      );
    }
    case 'equalInfluence': {
      const values = REGION_ORDER.map((r) => inf(me, r));
      return values.some(
        (v) =>
          v >= cond.min &&
          (cond.exact === undefined || v === cond.exact) &&
          values.filter((x) => x === v).length >= cond.count,
      );
    }
    case 'resources':
      return (
        inRange(me.resources.gold, cond.gold) &&
        inRange(me.resources.blood, cond.blood) &&
        inRange(me.resources.ore, cond.ore) &&
        inRange(me.resources.compromat, cond.compromat)
      );
    case 'prestige':
      return me.prestige >= cond.min;
    case 'firstTokens': {
      const mine = REGION_ORDER.filter((r) => state.firstToMax[r] === player);
      return cond.region ? mine.includes(cond.region) : mine.length >= cond.min;
    }
    case 'spireVp':
      return me.bonusVp >= cond.min;
    case 'undergroundStrength':
      return REGION_ORDER.filter((r) => me.undergroundStrength[r] > 0).length >= cond.min;
    case 'trackBoosts': {
      // Ключи бонусов позиций — «регион-позиция» (forest-2); отметки снизу (forest--3) не считаются.
      const taken = (r: RegionId) =>
        TRACK_BOOSTS[r].filter((x) => me.trackBoostsTaken.includes(`${r}-${x.at}`)).length;
      if (cond.allIn) return taken(cond.allIn) === TRACK_BOOSTS[cond.allIn].length;
      return REGION_ORDER.filter((r) => taken(r) > 0).length >= (cond.regions ?? 1);
    }
    case 'influenceSum':
      return REGION_ORDER.reduce((s, r) => s + inf(me, r), 0) >= cond.min;
    case 'rivalNeighbours': {
      const near = (owner: (o: PlayerId) => boolean) =>
        new Set(
          state.buildings.flatMap((b) =>
            b.plot !== null && owner(b.owner)
              ? (PLOTS.find((p) => p.id === b.plot)?.adjacent ?? [])
              : [],
          ),
        );
      const rivalsNear = near((o) => o !== player);
      return [...near((o) => o === player)].filter((l) => rivalsNear.has(l)).length >= cond.min;
    }
    case 'resourceSum':
      return me.resources.gold + me.resources.blood + me.resources.ore >= cond.min;
    case 'resourceRank': {
      const mine = me.resources[cond.res];
      const others = rivals.map((o) => o.resources[cond.res]);
      const beats = (o: number) => (cond.strict ? mine > o : mine >= o);
      if (cond.vs === 'sum') return beats(others.reduce((s, o) => s + o, 0));
      return cond.vs === 'all' ? others.every(beats) : others.some(beats);
    }
    case 'upgraded':
      return workers.filter((w) => w.character !== null).length >= cond.min;
    case 'professions': {
      const profs = workers.flatMap((w) => (w.profession ? [w.profession] : []));
      const freq = (p: string) => profs.filter((x) => x === p).length;
      return (
        (cond.profession === undefined || freq(cond.profession) >= (cond.min ?? 1)) &&
        (cond.sameMin === undefined || Math.max(0, ...profs.map(freq)) >= cond.sameMin) &&
        (cond.distinct === undefined || new Set(profs).size >= cond.distinct)
      );
    }
    case 'upkeep': {
      const costs = workers.flatMap((w) => (w.character ? [CHARACTERS[w.character].upkeep] : []));
      const set = [...costs].sort((a, b) => a - b).join();
      return (
        (cond.value === undefined ||
          costs.filter((x) => x === cond.value).length >= (cond.min ?? 1)) &&
        (cond.distinct === undefined || new Set(costs).size >= cond.distinct) &&
        (cond.exactSet === undefined || set === [...cond.exactSet].sort((a, b) => a - b).join())
      );
    }
  }
}
