import {
  BATTLE_CARD_ORDER,
  BATTLE_CARD_REGIONS,
  CITY_CONFLICT,
  CITY_SIDES,
  COMBAT_TOKEN_ORDER,
  QUEST_CARDS,
} from '@vampire/data';
import { characterDeck } from './config';
import { randomInt, seedToState, shuffleInPlace } from './rng';
import type { GameState, Observation } from './types';

/**
 * Правдоподобное полное состояние по наблюдению игрока (для ботов, которые примеряют ходы,
 * и для ISMCTS). Скрытое раскладывается случайно по seed:
 * - колода — невидимые игроку карты в случайном порядке;
 * - закрытые жетоны боя соперников — случайный жетон из их руки (рука открыта);
 * - генератор случайных чисел — новый.
 * Всё открытое берётся из наблюдения как есть. Проверка инвариантов выключена: это черновик для
 * перебора, а не настоящая партия.
 */
export function determinize(obs: Observation, seed: number): GameState {
  const holder = { rng: seedToState(seed) };

  // Колода — все карты партии минус открытые (с учётом копий в урезанной колоде прогонов).
  const deck = characterDeck(obs.config);
  for (const c of [
    ...obs.discard,
    ...obs.offer.characters,
    ...obs.players.flatMap((p) => (p.draftPick.character ? [p.draftPick.character] : [])),
    ...obs.workers.flatMap((w) => (w.character ? [w.character] : [])),
  ]) {
    const i = deck.indexOf(c);
    if (i >= 0) deck.splice(i, 1);
  }
  shuffleInPlace(holder, deck);

  const combat = obs.combat && {
    region: obs.combat.region,
    revealed: obs.combat.revealed,
    plays: obs.combat.plays.map(({ player, token, influenceLoss }) => {
      if (token !== null) {
        return { player, token, ...(influenceLoss !== undefined ? { influenceLoss } : {}) };
      }
      const hand = obs.players[player]?.combatTokens.hand;
      const pool = COMBAT_TOKEN_ORDER.flatMap((t) =>
        Array.from({ length: hand?.[t] ?? 0 }, () => t),
      );
      const guess = pool[randomInt(holder, pool.length)];
      if (!guess) throw new Error(`У игрока ${player} нет жетонов боя для догадки`);
      return { player, token: guess };
    }),
    // Город: чужие закрытые ставки неизвестны — в догадке их нет (shortcut: бот не угадывает
    // ставки соперников; если ISMCTS начнёт играть Город — тянуть ставку по их компромату).
    ...(obs.combat.intrigues ? { intrigues: obs.combat.intrigues.map((x) => ({ ...x })) } : {}),
  };

  // Квесты: чужие руки, колода и сброс — из невидимых игроку карт в случайном порядке.
  let quests: GameState['quests'] = null;
  if (obs.quests) {
    const q = obs.quests;
    const unseen = QUEST_CARDS.map((c) => c.id);
    for (const c of [...q.hand, ...q.scored.flat().flatMap((s) => [s.quest, ...s.upgrades])]) {
      const i = unseen.indexOf(c);
      if (i >= 0) unseen.splice(i, 1);
    }
    shuffleInPlace(holder, unseen);
    // shortcut: при повторах карт (колода исчерпана) невидимых может не хватить — берём что есть.
    const take = (n: number) => unseen.splice(0, n);
    quests = {
      // Разложенные в конце карты открыты и остаются в руке владельца; добираем только скрытые.
      hands: q.handSizes.map((size, p) => {
        if (p === obs.viewer) return [...q.hand];
        const open = (q.scored[p] ?? []).flatMap((x) => [x.quest, ...x.upgrades]);
        return [...open, ...take(size - open.length)];
      }),
      deck: take(q.deckSize),
      discard: take(q.discardSize),
      owed: q.owed,
      scored: q.scored,
      done: q.done,
    };
  }

  // Правитель: закрытые карты битвы — случайные из не вскрытых в этом раунде.
  let ruler: GameState['ruler'] = null;
  if (obs.ruler) {
    const shown = Object.values(obs.ruler.battle);
    const unseen = BATTLE_CARD_ORDER.filter((c) => !shown.includes(c));
    shuffleInPlace(holder, unseen);
    const battle = { ...obs.ruler.battle };
    for (const r of BATTLE_CARD_REGIONS) {
      if (battle[r] !== undefined || obs.ruler.strength[r] === undefined) continue;
      const card = unseen.shift();
      if (!card) throw new Error('Не хватает карт битвы для догадки');
      battle[r] = card;
    }
    // Жетоны Правителя на сторонах Города до вскрытия — случайные из мешка.
    let cityTokens = obs.ruler.cityTokens;
    if (obs.ruler.cityCard !== undefined && Object.keys(cityTokens).length === 0) {
      const bag = [...CITY_CONFLICT.rulerTokenBag];
      shuffleInPlace(holder, bag);
      cityTokens = Object.fromEntries(CITY_SIDES.map((side, i) => [side, bag[i] ?? 0]));
    }
    ruler = { ...obs.ruler, battle, cityTokens };
  }

  return {
    config: { ...obs.config, checkInvariants: false },
    round: obs.round,
    firstPlayer: obs.firstPlayer,
    phase: obs.phase,
    players: obs.players,
    workers: obs.workers,
    locations: obs.locations,
    lair: obs.lair,
    cityEntryRaisedRegions: obs.cityEntryRaisedRegions,
    firstToMax: obs.firstToMax,
    powerTokens: obs.powerTokens,
    commissariat: obs.commissariat,
    buildings: obs.buildings,
    combat,
    combatWinners: obs.combatWinners,
    cardStash: obs.cardStash,
    blocks: obs.blocks,
    alchemy: obs.alchemy,
    placementCurrent: obs.placementCurrent,
    deck: deck.slice(0, obs.deckSize),
    discard: obs.discard,
    offer: obs.offer,
    professionPool: obs.professionPool,
    tasks: obs.tasks,
    pending: obs.pending,
    quests,
    ruler,
    rng: holder.rng,
  };
}
