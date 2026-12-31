import {
  BUILDING_ORDER,
  BUILDING_PARTS,
  DECREE_EFFECT,
  PART_ORDER,
  PARTS,
  PARTS_BUILDING_PRESTIGE,
  PLOTS,
  PROSPERITY,
  type BuildingId,
  type CombatTokenId,
  type PartId,
  type Resources,
} from '@vampire/data';
import { fortifyTokens, heldTokens, investToken, variants } from './arsenal';
import { buildOptions, plotSurcharge, sourceScope } from './buildings';
import type { Ctx } from './context';
import { alchemyField, payMaybeAlchemy, paymentVariants } from './economy';
import { addPrestige } from './prestige';
import { raiseProsperity } from './prosperity';
import type { BuildSource, GameState, PartChoice, PartMove, PlayerId } from './types';

/** Стройка из деталей (вариант `factions`, п. 137): каждое право стройки кладёт одну деталь. */

/** Здание из двух разных деталей. */
export function buildingOf(a: PartId, b: PartId): BuildingId | null {
  return (
    BUILDING_ORDER.find((id) => a !== b && [a, b].every((p) => BUILDING_PARTS[id].includes(p))) ??
    null
  );
}

/** Лежит ли на участке деталь с залогом (п. 148). */
function isPledged(state: Pick<GameState, 'sites'>, plot: string): boolean {
  return state.sites.some((s) => s.plot === plot && s.pledge !== undefined);
}

/**
 * Цена детали. OQ-86: доплата двойного участка — один раз, за первую свою деталь на нём; «Налог на
 * стройку» — за достройку. «Залог» (п. 148): достройка бесплатно, но налог указа остаётся (OQ-95).
 */
export function partCost(
  state: Pick<GameState, 'config' | 'ruler' | 'sites'>,
  choice: PartChoice,
): Partial<Resources> {
  // На заложенном участке достраивает только хозяин, поэтому чей залог — не важно.
  const free = choice.building !== undefined && isPledged(state, choice.plot);
  const cost: Partial<Resources> = free ? {} : { ...PARTS[choice.part].cost };
  if (choice.building) {
    if (state.ruler?.decree === 'buildTax') {
      cost.gold = (cost.gold ?? 0) + DECREE_EFFECT.buildTaxGold;
    }
    return cost;
  }
  for (const [r, v] of Object.entries(plotSurcharge(state, choice.plot)) as [
    keyof Resources,
    number,
  ][]) {
    cost[r] = (cost[r] ?? 0) + v;
  }
  return cost;
}

/** Участки источника, где ещё нет здания (чужие недостройки не мешают). */
function openPlots(state: GameState, source: BuildSource) {
  const { regions, nearLocation } = sourceScope(state, source);
  const built = new Set(state.buildings.map((b) => b.plot));
  return PLOTS.filter(
    (p) =>
      regions.includes(p.region) &&
      !built.has(p.id) &&
      (nearLocation === null || p.adjacent.includes(nearLocation)),
  );
}

/** Какую деталь и куда можно положить: достроить свою недостройку или начать новую. */
export function partOptions(state: GameState, player: PlayerId, source: BuildSource): PartChoice[] {
  const f = state.players[player]?.faction;
  if (!f) return [];
  const left = PART_ORDER.filter((part) => f.grid.includes(part));
  const out: PartChoice[] = [];
  for (const plot of openPlots(state, source)) {
    const own = state.sites.find((s) => s.plot === plot.id && s.owner === player);
    // «Залог» закрывает участок для соперников.
    if (!own && isPledged(state, plot.id)) continue;
    // Подрядчик колоды со стажем только достраивает.
    if (source.kind === 'finish' && !own) continue;
    for (const part of left) {
      const building = own ? buildingOf(own.part, part) : null;
      if (own && !building) continue;
      const base: PartChoice = {
        part,
        region: plot.region,
        plot: plot.id,
        ...(building ? { building } : {}),
      };
      for (const v of paymentVariants(state, player, partCost(state, base))) {
        const choice: PartChoice = { ...base, ...alchemyField(v.alchemy) };
        out.push(choice);
        if (building) {
          for (const t of fortifyTokens(state, player, building))
            out.push({ ...choice, fortify: t });
        }
      }
    }
  }
  return out;
}

/** Есть ли что построить по праву `source` (в любом варианте стройки). */
export function canBuild(state: GameState, player: PlayerId, source: BuildSource): boolean {
  return state.config.rules.factions
    ? partOptions(state, player, source).length > 0
    : buildOptions(state, player, source).length > 0;
}

/** Почему право стройки сгорело: нет участков или не хватает ресурсов и деталей. */
export function buildBlockedBy(state: GameState, source: BuildSource): 'plots' | 'resources' {
  return openPlots(state, source).length === 0 ? 'plots' : 'resources';
}

/** Положить деталь; кто первым достроил — у того здание, детали соперников сгорают. */
export function applyPart(c: Ctx, player: PlayerId, choice: PartChoice, source: BuildSource): void {
  const d = c.draft;
  const { part, region, plot, building } = choice;
  payMaybeAlchemy(c, player, partCost(d, choice), choice.alchemy, 'build');
  c.events.push({ type: 'partPlaced', player, source: source.kind, part, region, plot });
  if (building) {
    for (const s of d.sites) {
      const rival = d.players[s.owner]?.faction;
      if (s.plot !== plot || s.owner === player || !rival) continue;
      rival.burned += 1;
      c.events.push({ type: 'partBurned', player: s.owner, part: s.part, plot });
    }
    const pledge = d.sites.find((s) => s.plot === plot && s.owner === player)?.pledge;
    d.sites = d.sites.filter((s) => s.plot !== plot);
    if (pledge) spendPledge(c, player, pledge, plot);
    if (choice.fortify) investToken(c, player, choice.fortify);
    const fortified = choice.fortify ? { fortified: choice.fortify } : {};
    d.buildings.push({ type: building, owner: player, region, plot, ...fortified });
    c.events.push({
      type: 'buildingBuilt',
      player,
      source: source.kind,
      building,
      region,
      plot,
      ...(choice.fortify ? { fortify: choice.fortify } : {}),
    });
    raiseProsperity(c, region, PROSPERITY.perBuilding, 'build');
    addPrestige(c, player, PARTS_BUILDING_PRESTIGE, 'building');
  } else {
    d.sites.push({ plot, region, owner: player, part });
  }
  // Звездочёт кладёт детали подряд; отказ обрывает серию.
  if (source.kind === 'stargazer' && source.left > 1) {
    d.tasks.unshift({ t: 'askBuild', player, source: { ...source, left: source.left - 1 } });
  }
  // «Залог» — сразу за своей деталью, до следующей стройки.
  if (pledgeOptions(d, player, plot).length > 0) d.tasks.unshift({ t: 'askPledge', player, plot });
  d.pending = { kind: 'takePart', player, part };
}

/**
 * «Залог» (п. 148): какие жетоны можно положить под свою недостройку. Пустышку нельзя; если на
 * участке уже есть чужая деталь — тоже нельзя, иначе залогом выгоняли бы соперника.
 */
export function pledgeOptions(state: GameState, player: PlayerId, plot: string): CombatTokenId[] {
  if (!state.config.rules.pledge) return [];
  const here = state.sites.filter((s) => s.plot === plot);
  if (here.length !== 1 || here[0]?.owner !== player || here[0].pledge !== undefined) return [];
  return heldTokens(state, player);
}

export function applyPledge(c: Ctx, player: PlayerId, plot: string, token: CombatTokenId): void {
  const site = c.draft.sites.find((s) => s.plot === plot && s.owner === player);
  if (!site) throw new Error(`Нет недостройки игрока ${player} на ${plot}`);
  site.pledge = token;
  c.events.push({ type: 'pledged', player, plot });
}

/** Здание достроено: заложенный жетон вскрывается и уходит в сброс. */
function spendPledge(c: Ctx, player: PlayerId, token: CombatTokenId, plot: string): void {
  const p = c.draft.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  for (const v of variants(token)) {
    p.combatTokens.hand[v] -= 1;
    p.combatTokens.discard[v] += 1;
  }
  c.events.push({ type: 'pledgeSpent', player, token, plot });
}

/** Клетки сетки, откуда можно взять деталь. */
export function partCells(state: GameState, player: PlayerId, part: PartId): number[] {
  return (state.players[player]?.faction?.grid ?? []).flatMap((p, i) => (p === part ? [i] : []));
}

/** Взять деталь из клетки: пустая клетка может открыть апгрейд. */
export function applyTakePart(c: Ctx, player: PlayerId, cell: number): void {
  const f = c.draft.players[player]?.faction;
  if (!f) throw new Error(`У игрока ${player} нет сетки деталей`);
  f.grid[cell] = null;
  c.draft.tasks.unshift({ t: 'checkConstellations', player });
}

/** Звездочёт: любая деталь сетки — в любую пустую клетку, кроме ушедших в созвездия. */
export function partMoves(state: GameState, player: PlayerId): PartMove[] {
  const f = state.players[player]?.faction;
  if (!f) return [];
  const used = new Set(f.upgrades.flatMap((u) => u.cells));
  const free = f.grid.flatMap((p, i) => (p === null && !used.has(i) ? [i] : []));
  return f.grid.flatMap((p, from) => (p === null ? [] : free.map((to) => ({ from, to }))));
}

/** Передвинуть деталь: освободившаяся клетка может открыть апгрейд. */
export function applyMovePart(c: Ctx, player: PlayerId, { from, to }: PartMove): void {
  const f = c.draft.players[player]?.faction;
  const part = f?.grid[from];
  if (!f || !part || f.grid[to] !== null) throw new Error(`Нельзя передвинуть ${from} → ${to}`);
  f.grid[to] = part;
  f.grid[from] = null;
  c.events.push({ type: 'partMoved', player, part, from, to });
  c.draft.tasks.unshift({ t: 'checkConstellations', player });
}
