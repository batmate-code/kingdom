import {
  DEAL_SLOT_CAPACITY,
  FACTION_ORDER,
  FACTIONS,
  PROSPERITY,
  GRID_SIZE,
  LINEAGE_PRESTIGE,
  type LocationId,
  PART_ORDER,
  TREASURY_PRESTIGE,
  type FactionId,
  type PartId,
  type RegionId,
  type Resources,
  type SlotIndex,
  type UpgradeDef,
  type UpgradeId,
} from '@vampire/data';
import { workersAt } from './board';
import type { Ctx } from './context';
import { changeResources } from './economy';
import { addPrestige } from './prestige';
import { raiseProsperity } from './prosperity';
import { shuffleInPlace } from './rng';
import type { FactionState, GameState, PlayerId, Worker } from './types';

/** Фракции варианта `factions` (п. 137): раздача, созвездия, апгрейды, стаж, жетон раз в раунд. */

type Players = Pick<GameState, 'players'>;

export function hasFaction(state: Players, player: PlayerId, id: FactionId): boolean {
  return state.players[player]?.faction?.id === id;
}

export function hasUpgrade(state: Players, player: PlayerId, id: UpgradeId): boolean {
  return state.players[player]?.faction?.upgrades.some((u) => u.id === id) ?? false;
}

/** У кого открыт апгрейд (фракция в партии одна). */
export function upgradeOwner(state: Players, id: UpgradeId): PlayerId | null {
  const i = state.players.findIndex((_, p) => hasUpgrade(state, p, id));
  return i < 0 ? null : i;
}

/** Начало партии: каждому своя фракция и случайная раскладка деталей. */
export function dealFactions(c: Ctx): void {
  const d = c.draft;
  if (!d.config.rules.factions) return;
  const ids = [...FACTION_ORDER];
  shuffleInPlace(d, ids);
  d.players.forEach((p, i) => {
    const id = ids[i];
    if (!id) throw new Error(`Нет фракции игроку ${i}`);
    const grid: (PartId | null)[] = PART_ORDER.flatMap((part) =>
      Array.from({ length: FACTIONS[id].parts[part] }, () => part),
    );
    shuffleInPlace(d, grid);
    p.faction = { id, grid, upgrades: [], tokenUsed: false, burned: 0 };
  });
}

/** Все положения созвездия на сетке (сдвиг без поворота): номера клеток построчно. */
export function constellationCells(def: Pick<UpgradeDef, 'constellation'>): number[][] {
  const points = def.constellation.flatMap((row, y) =>
    [...row].flatMap((ch, x) => (ch === 'O' ? [{ x, y }] : [])),
  );
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const width = Math.max(...points.map((p) => p.x)) - minX;
  const height = Math.max(...points.map((p) => p.y)) - minY;
  const out: number[][] = [];
  for (let y = 0; y + height < GRID_SIZE; y++) {
    for (let x = 0; x + width < GRID_SIZE; x++) {
      out.push(points.map((p) => (p.y - minY + y) * GRID_SIZE + p.x - minX + x));
    }
  }
  return out;
}

/** Положения всех созвездий — считаются один раз. */
const POSITIONS = new Map<UpgradeId, number[][]>(
  FACTION_ORDER.flatMap((f) =>
    FACTIONS[f].upgrades.map((u): [UpgradeId, number[][]] => [u.id, constellationCells(u)]),
  ),
);

export function upgradePositions(id: UpgradeId): readonly (readonly number[])[] {
  return POSITIONS.get(id) ?? [];
}

/** Апгрейды, которые можно открыть сейчас: пустые клетки, не занятые другими созвездиями. */
export function openableUpgrades(f: FactionState): { upgrade: UpgradeId; cells: number[] }[] {
  const used = new Set(f.upgrades.flatMap((u) => u.cells));
  return FACTIONS[f.id].upgrades
    .filter((u) => !f.upgrades.some((x) => x.id === u.id))
    .flatMap((u) =>
      upgradePositions(u.id)
        .filter((cells) => cells.every((i) => f.grid[i] === null && !used.has(i)))
        .map((cells) => ({ upgrade: u.id, cells: [...cells] })),
    );
}

export function openUpgrade(c: Ctx, player: PlayerId, upgrade: UpgradeId, cells: number[]): void {
  c.draft.players[player]?.faction?.upgrades.push({ id: upgrade, cells });
  c.events.push({ type: 'upgradeOpened', player, upgrade, cells });
  c.draft.tasks.unshift({ t: 'checkConstellations', player });
}

/** После взятия детали: одно созвездие открывается само, из нескольких выбирает игрок (OQ-87). */
export function checkConstellations(c: Ctx, player: PlayerId): void {
  const f = c.draft.players[player]?.faction;
  const options = f ? openableUpgrades(f) : [];
  const only = options[0];
  if (!only) return;
  if (options.length === 1) openUpgrade(c, player, only.upgrade, only.cells);
  else c.draft.pending = { kind: 'constellation', player };
}

/** Персонаж уходит с рабочего: стаж сгорает, с «Продажей» — ресурс за каждый жетон. */
export function dropSeniority(c: Ctx, worker: Worker): void {
  const tokens = worker.seniority ?? 0;
  delete worker.seniority;
  if (tokens === 0 || !hasUpgrade(c.draft, worker.owner, 'sale')) return;
  const { saleAmount, saleResource } = c.draft.config.factionSettings;
  changeResources(c, worker.owner, { [saleResource]: tokens * saleAmount }, 'sale');
}

/** Вытеснение снимает часть стажа (OQ-84). */
export function loseSeniority(c: Ctx, worker: Worker): void {
  if (!worker.seniority) return;
  worker.seniority = Math.max(0, worker.seniority - c.draft.config.factionSettings.seniorityLoss);
}

/** Конец раунда: «Родословная» по прежнему стажу, затем сохранённые персонажи копят новый (п. 155). */
export function accrueSeniority(c: Ctx): void {
  const d = c.draft;
  if (!d.config.rules.factions) return;
  const player = upgradeOwner(d, 'lineage');
  if (player !== null) {
    const senior = d.workers.filter((w) => w.owner === player && (w.seniority ?? 0) > 0).length;
    addPrestige(c, player, senior * LINEAGE_PRESTIGE, 'lineage');
  }
  const s = d.config.factionSettings;
  for (const w of d.workers) {
    if (w.character === null) continue;
    const step = hasUpgrade(d, w.owner, 'fastSeniority') ? s.seniorityFast : s.seniorityPerRound;
    w.seniority = Math.min(s.seniorityMax, (w.seniority ?? 0) + step);
  }
}

/** «Казна»: плата соперников за вход в Город и пошлины указов достаются Власти, плюс престиж за каждую плату. */
export function toTreasury(c: Ctx, payer: PlayerId, price: Partial<Resources>): void {
  const owner = upgradeOwner(c.draft, 'treasury');
  if (owner === null || owner === payer || !Object.values(price).some((v) => v > 0)) return;
  changeResources(c, owner, price, 'treasury');
  addPrestige(c, owner, TREASURY_PRESTIGE, 'treasury');
}

/** Можно ли выставить рабочего с жетоном «раз в раунд» (кроме «Сделки» — у неё свои слоты). */
export function tokenPlacementUseful(state: GameState, worker: Worker, region: RegionId): boolean {
  const f = state.players[worker.owner]?.faction;
  if (!f || f.tokenUsed) return false;
  if (f.id === 'nobility') return (worker.seniority ?? 0) > 0;
  return f.id === 'power' && !!state.ruler?.presence && state.ruler.presence !== region;
}

/** «Сделка»: хозяин чужого занятого слота или null, если встать туда нельзя. */
export function dealOwner(
  state: GameState,
  player: PlayerId,
  location: LocationId,
  slot: SlotIndex,
): PlayerId | null {
  const f = state.players[player]?.faction;
  if (f?.id !== 'merchants' || f.tokenUsed) return null;
  const there = workersAt(state, location, slot);
  const host = there[0];
  if (!host || there.length >= DEAL_SLOT_CAPACITY || host.owner === player) return null;
  return host.owner;
}

/** «Высочайшее поручение» (п. 145): игрок привёл Правителя в этот регион в этом раунде. */
export function hasErrand(
  state: Pick<GameState, 'players' | 'ruler'>,
  player: PlayerId,
  region: RegionId,
): boolean {
  const f = state.players[player]?.faction;
  return f?.id === 'power' && f.tokenUsed && state.ruler?.presence === region;
}

/** «Высочайшее поручение»: фигурка Правителя переходит со своей силой и закрытыми жетонами. */
function moveRuler(c: Ctx, to: RegionId): void {
  const ruler = c.draft.ruler;
  const from = ruler?.presence;
  if (!ruler || !from || from === to) return;
  ruler.presence = to;
  raiseProsperity(c, to, PROSPERITY.perRuler, 'ruler'); // пп. 165–166: привели — тоже пришёл
  // Правитель бьётся во всех регионах — жетоны остаются на местах.
  if (c.draft.config.rules.rulerRegions === 'all') return;
  ruler.strength[to] = ruler.strength[from];
  ruler.strength[from] = 0;
  for (const tokens of [ruler.hidden, ruler.token]) {
    if (tokens?.[from] === undefined) continue;
    tokens[to] = tokens[from];
    delete tokens[from];
  }
  if (ruler.peeked?.[from]) {
    ruler.peeked[to] = ruler.peeked[from];
    delete ruler.peeked[from];
  }
}

/** Применить жетон фракции при выставлении рабочего (золото «Сделки» платит applyPlace). */
export function useFactionToken(c: Ctx, player: PlayerId, region: RegionId): void {
  const f = c.draft.players[player]?.faction;
  if (!f || f.tokenUsed) throw new Error(`Жетон фракции игрока ${player} уже использован`);
  f.tokenUsed = true;
  c.events.push({ type: 'factionTokenUsed', player, faction: f.id, region });
  if (f.id === 'power') moveRuler(c, region);
}
