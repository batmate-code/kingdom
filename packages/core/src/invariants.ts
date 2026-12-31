import { freeHand } from './arsenal';
import { characterDeck } from './config';
import {
  BUILDING_ORDER,
  MAX_BUILDINGS_PER_TYPE,
  PLOTS,
  PRESTIGE_TRACK,
  PROFESSION_ORDER,
  SLOT_CAPACITY,
  DEAL_SLOT_CAPACITY,
  GRID_SIZE,
  PART_ORDER,
  FACTIONS,
  COMBAT_TOKEN_ORDER,
  DRAFT_BY_PLAYERS,
  GAME,
  LOCATION_ORDER,
  REGION_ORDER,
  type CharacterId,
  type ResourceId,
  COMBAT_TOKENS,
} from '@vampire/data';
import { workersAt } from './board';
import type { GameState } from './types';

const RESOURCES: readonly ResourceId[] = ['gold', 'blood', 'ore', 'compromat'];

/** Возвращает список нарушений инвариантов (пустой — всё в порядке). */
export function findInvariantViolations(state: GameState): string[] {
  const errors: string[] = [];
  state.players.forEach((p, i) => {
    for (const r of RESOURCES) {
      const v = p.resources[r];
      if (!Number.isInteger(v) || v < 0) errors.push(`игрок ${i}: ресурс ${r} = ${v}`);
    }
    // Жетоны боя: каждый из набора либо в руке, либо в сбросе.
    for (const t of COMBAT_TOKEN_ORDER) {
      const { hand, discard } = p.combatTokens;
      const invested = p.combatTokens.invested?.[t] ?? 0;
      if (
        hand[t] < 0 ||
        discard[t] < 0 ||
        hand[t] + discard[t] + invested !== COMBAT_TOKENS[t].count
      ) {
        errors.push(`игрок ${i}: жетонов боя ${t} в руке ${hand[t]}, в сбросе ${discard[t]}`);
      }
    }
    const count = state.workers.filter((w) => w.owner === i).length;
    if (count !== GAME.workersPerPlayer) errors.push(`игрок ${i}: рабочих ${count}`);
  });
  if (new Set(state.workers.map((w) => w.id)).size !== state.workers.length) {
    errors.push('повторяющиеся id рабочих');
  }
  for (const loc of LOCATION_ORDER) {
    // Второй рабочий в первом слоте возможен только через Лазутчика (его персонажа потом могут
    // сбросить на содержании или заменить — пара остаётся).
    if (workersAt(state, loc, 1).length > SLOT_CAPACITY.firstWithInfiltrator) {
      errors.push(`${loc}: лишний рабочий в слоте 1`);
    }
    const slot2 = workersAt(state, loc, 2).length;
    // «Сделка» Торговцев ставит второго рабочего в занятый слот (п. 137).
    const max2 = state.config.rules.factions ? DEAL_SLOT_CAPACITY : SLOT_CAPACITY.second;
    if (slot2 > max2) errors.push(`${loc}: больше одного рабочего в слоте 2`);
    // В закрытый второй слот встаёт только Ночной охотник. На шаге содержания его персонажа могут
    // сбросить, а рабочий ещё стоит в слоте, поэтому на всей фазе содержания проверка не делается
    // (новых размещений там нет — ошибка движка в этой фазе сюда не попадёт).
    const lockedBy = workersAt(state, loc, 2).filter((w) => w.character !== 'nightHunter');
    if (state.locations[loc].slot2Locked && lockedBy.length > 0 && state.phase !== 'upkeep') {
      errors.push(`${loc}: рабочий в закрытом слоте 2`);
    }
  }
  // Здания: не больше 3 одного типа у игрока (с `factions` — без лимита, п. 152), один дом на участок.
  state.players.forEach((p, i) => {
    if (!Number.isInteger(p.prestige) || p.prestige < 0 || p.prestige > PRESTIGE_TRACK.max) {
      errors.push(`игрок ${i}: престиж ${p.prestige}`);
    }
    for (const type of BUILDING_ORDER) {
      const n = state.buildings.filter((b) => b.owner === i && b.type === type).length;
      if (!state.config.rules.factions && n > MAX_BUILDINGS_PER_TYPE)
        errors.push(`игрок ${i}: зданий ${type} ${n}`);
    }
  });
  const plots = state.buildings.map((b) => b.plot);
  if (new Set(plots).size !== plots.length) errors.push('два здания на одном участке');
  for (const b of state.buildings) {
    const plot = PLOTS.find((p) => p.id === b.plot);
    if (plot?.region !== b.region) errors.push(`участок ${b.plot} не в ${b.region}`);
  }
  // Детали (п. 137): каждая пустая клетка — деталь в недостройке, в здании или сгоревшая.
  state.players.forEach((p, i) => {
    const f = p.faction;
    if (!f || state.pending?.kind === 'takePart') return;
    const out =
      state.sites.filter((s) => s.owner === i).length +
      state.buildings.filter((b) => b.owner === i).length * 2 +
      f.burned;
    const empty = f.grid.filter((x) => x === null).length;
    if (f.grid.length !== GRID_SIZE ** 2 || empty !== out) {
      errors.push(`игрок ${i}: пустых клеток ${empty}, деталей вышло ${out}`);
    }
    for (const part of PART_ORDER) {
      if (f.grid.filter((x) => x === part).length > FACTIONS[f.id].parts[part]) {
        errors.push(`игрок ${i}: лишние детали ${part}`);
      }
    }
    const cells = f.upgrades.flatMap((u) => u.cells);
    if (new Set(cells).size !== cells.length || cells.some((x) => f.grid[x] !== null)) {
      errors.push(`игрок ${i}: клетки созвездий пересекаются или не пусты`);
    }
  });
  if (state.sites.some((s) => plots.includes(s.plot))) errors.push('недостройка под зданием');
  // «Залог» (п. 148): заложенный участок — только хозяина, один жетон — под одной деталью.
  for (const s of state.sites) {
    if (s.pledge === undefined) continue;
    if (state.sites.some((o) => o !== s && o.plot === s.plot)) {
      errors.push(`${s.plot}: чужая деталь на заложенном участке`);
    }
    if (Object.values(freeHand(state, s.owner)).some((n) => n < 0)) {
      errors.push(`игрок ${s.owner}: заложен жетон, которого нет в руке`);
    }
  }
  if (state.combat !== null && state.phase !== 'combat') errors.push('бой идёт вне фазы боёв');
  if (state.lair.stash < 0) errors.push('копилка Логова отрицательна');

  // Персонаж и профессия у рабочего всегда вместе.
  for (const w of state.workers) {
    if ((w.character === null) !== (w.profession === null)) {
      errors.push(`${w.id}: персонаж без профессии или наоборот`);
    }
  }
  // Каждая карта персонажа ровно в одном месте: колода, сброс, драфт/Таверна, выбор игрока, рабочий.
  const cards: CharacterId[] = [
    ...state.deck,
    ...state.discard,
    ...state.offer.characters,
    ...state.players.flatMap((p) => (p.draftPick.character ? [p.draftPick.character] : [])),
    ...state.workers.flatMap((w) => (w.character ? [w.character] : [])),
  ];
  // Урезанная колода прогонов содержит копии карт — сравниваем составы целиком.
  const all = characterDeck(state.config);
  if ([...cards].sort().join() !== [...all].sort().join()) {
    errors.push(`карт персонажей ${cards.length}, должно быть ${all.length} (состав не совпадает)`);
  }
  // Драфт по числу игроков: каждый жетон профессии — в пуле, на драфте/в Таверне, у игрока или рабочего.
  if (state.config.rules.draftSize === 'players') {
    const profs = [
      ...state.professionPool,
      ...state.offer.professions,
      ...state.players.flatMap((p) => (p.draftPick.profession ? [p.draftPick.profession] : [])),
      ...state.workers.flatMap((w) => (w.profession ? [w.profession] : [])),
    ];
    for (const prof of PROFESSION_ORDER) {
      const n = profs.filter((x) => x === prof).length;
      if (n !== DRAFT_BY_PLAYERS.copiesPerProfession)
        errors.push(`жетонов профессии ${prof}: ${n}`);
    }
  }
  const ruler = state.ruler;
  if (ruler) {
    if (!Number.isInteger(ruler.vp) || ruler.vp < 0) errors.push(`очки Правителя ${ruler.vp}`);
    for (const r of REGION_ORDER) {
      if (!(ruler.strength[r] >= 0)) errors.push(`сила Правителя ${r}: ${ruler.strength[r]}`);
    }
  }
  if (state.round < 1 || state.round > state.config.rounds) errors.push(`раунд ${state.round}`);
  if (state.phase !== 'gameOver' && state.pending === null) errors.push('нет ожидаемого решения');
  return errors;
}

export function assertInvariants(state: GameState): void {
  const errors = findInvariantViolations(state);
  if (errors.length > 0) throw new Error(`Нарушены инварианты:\n${errors.join('\n')}`);
}
