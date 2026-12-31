import { COMBAT_TOKEN_ORDER, type RegionId } from '@vampire/data';
import { freeHand, heldTokens } from './arsenal';
import { characterDeck } from './config';
import { randomInt, seedToState, shuffleInPlace } from './rng';
import { hiddenPerRegion, rulerBag } from './ruler';
import type { GameState, Observation } from './types';

/**
 * Правдоподобное полное состояние по наблюдению игрока (для ботов, которые примеряют ходы,
 * и для ISMCTS). Скрытое раскладывается случайно по seed:
 * - колода — невидимые игроку карты в случайном порядке;
 * - заложенные жетоны соперников (п. 148) — случайные из их руки: рука их не выдаёт;
 * - закрытые жетоны боя соперников — случайный жетон из остатка руки (рука открыта);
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

  const sites = obs.sites.map((s) => ({ ...s }));
  for (const s of sites) {
    if (s.pledge !== null) continue;
    const pool = heldTokens({ players: obs.players, sites }, s.owner);
    const guess = pool[randomInt(holder, pool.length)];
    if (!guess) throw new Error(`У игрока ${s.owner} нет жетонов для догадки о залоге`);
    s.pledge = guess;
  }

  const combat = obs.combat && {
    region: obs.combat.region,
    revealed: obs.combat.revealed,
    before: obs.combat.before,
    ...(obs.combat.aside !== undefined ? { aside: obs.combat.aside } : {}),
    plays: obs.combat.plays.map(({ token, ...play }) => {
      const { player } = play;
      if (token !== null) return { ...play, token };
      const hand = freeHand({ players: obs.players, sites }, player);
      const pool = COMBAT_TOKEN_ORDER.flatMap((t) => Array.from({ length: hand[t] }, () => t));
      const guess = pool[randomInt(holder, pool.length)];
      if (!guess) throw new Error(`У игрока ${player} нет жетонов боя для догадки`);
      return { player, token: guess };
    }),
  };

  return {
    config: { ...obs.config, checkInvariants: false },
    round: obs.round,
    firstPlayer: obs.firstPlayer,
    phase: obs.phase,
    players: obs.players,
    workers: obs.workers,
    locations: obs.locations,
    lair: obs.lair,
    prosperity: obs.prosperity,
    powerTokens: obs.powerTokens,
    commissariat: obs.commissariat,
    buildings: obs.buildings,
    sites,
    combat,
    combatWinners: obs.combatWinners,
    cardStash: obs.cardStash,
    blocks: obs.blocks,
    alchemy: obs.alchemy,
    ...(obs.alchemyOre !== undefined ? { alchemyOre: obs.alchemyOre } : {}),
    placementCurrent: obs.placementCurrent,
    deck: deck.slice(0, obs.deckSize),
    discard: obs.discard,
    offer: obs.offer,
    professionPool: obs.professionPool,
    tasks: obs.tasks,
    pending: obs.pending,
    ruler: obs.ruler && {
      ...obs.ruler,
      ...guessRulerHidden(obs, holder),
      ...(obs.ruler.decreeDeck && { decreeDeck: shuffled(holder, obs.ruler.decreeDeck) }),
    },
    rng: holder.rng,
  };
}

function shuffled<T>(holder: { rng: GameState['rng'] }, items: readonly T[]): T[] {
  const out = [...items];
  shuffleInPlace(holder, out);
  return out;
}

/** Закрытые жетоны Правителя (п. 117): случайно из мешка без уже открытых в этом раунде. */
function guessRulerHidden(
  obs: Observation,
  holder: { rng: GameState['rng'] },
): { hidden: Partial<Record<RegionId, number>>; bag?: number[] } {
  const bag = rulerBag(obs.ruler?.decree);
  for (const t of obs.ruler?.drawn ?? []) {
    const i = bag.indexOf(t);
    if (i >= 0) bag.splice(i, 1);
  }
  // Подсмотренный жетон (Фонарщик) в мешке уже не лежит.
  // Сумму нескольких жетонов («Усиление гарнизонов») на жетоны не разложить — мешок не трогаем.
  const single = hiddenPerRegion(obs.ruler?.decree) === 1;
  for (const known of Object.values(obs.ruler?.hidden ?? {})) {
    const i = single && typeof known === 'number' ? bag.indexOf(known) : -1;
    if (i >= 0) bag.splice(i, 1);
  }
  shuffleInPlace(holder, bag);
  const out: Partial<Record<RegionId, number>> = {};
  for (const [region, value] of Object.entries(obs.ruler?.hidden ?? {})) {
    if (typeof value === 'number') {
      out[region as RegionId] = value;
      continue;
    }
    let sum = 0;
    for (let i = 0; i < hiddenPerRegion(obs.ruler?.decree); i++) sum += bag.pop() ?? 0;
    out[region as RegionId] = sum;
  }
  // Остаток мешка нужен только «Знамени» Власти (п. 137).
  return obs.config.rules.factions ? { hidden: out, bag } : { hidden: out };
}
