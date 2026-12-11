import {
  BUILDING_ORDER,
  BUILDINGS,
  BUILDING_EFFECTS,
  DECREE_EFFECT,
  LOCATIONS,
  MAX_BUILDINGS_PER_TYPE,
  PLOTS,
  PLOT_SURCHARGE_CHOICES,
  PLOT_SURCHARGE_VARIANTS,
  REGION_ORDER,
  type BuildingId,
  type LocationId,
  type RegionId,
  type Resources,
} from '@vampire/data';
import { getWorker } from './board';
import type { Ctx } from './context';
import { changeResources, payMaybeAlchemy, paymentVariants } from './economy';
import { suspicionExtra } from './ruler';
import { addPrestige } from './prestige';
import { buildingMultiplier, fortifyTokens, investToken } from './arsenal';
import type { BuildChoice, BuildSource, GameState, PlayerId } from './types';

/** Доплата за участок по текущему правилу plotSurcharge. */
export function plotSurcharge(
  state: Pick<GameState, 'config'>,
  plotId: string | null,
): Partial<Resources> {
  const plot = plotId === null ? null : PLOTS.find((p) => p.id === plotId);
  if (!plot) return {};
  const variant = state.config.rules.plotSurcharge;
  if (variant === 'base' || Object.keys(plot.surcharge).length === 0) return plot.surcharge;
  return PLOT_SURCHARGE_VARIANTS[variant][plot.region];
}

/** Цена постройки: цена здания + доплата двойного участка. */
export function buildCost(
  state: Pick<GameState, 'config' | 'ruler'>,
  choice: BuildChoice,
  who?: { player: PlayerId; source: BuildSource },
): Partial<Resources> {
  const cost: Partial<Resources> = { ...BUILDINGS[choice.building].cost };
  // Указ «Налог на стройку» — все здания дороже золотом, право из награды за бой — ещё (OQ-68).
  if (state.ruler?.decree === 'buildTax') {
    cost.gold = (cost.gold ?? 0) + DECREE_EFFECT.buildTaxGold;
    if (who?.source.kind === 'reward') cost.gold += DECREE_EFFECT.buildTaxRewardGold;
  }
  // «Подозрение»: лидер по ПО платит за здания больше (OQ-68).
  if (who && suspicionExtra(state, who.player) > 0) {
    cost.gold = (cost.gold ?? 0) + suspicionExtra(state, who.player);
  }
  for (const [r, v] of Object.entries(choice.surcharge ?? plotSurcharge(state, choice.plot)) as [
    keyof Resources,
    number,
  ][]) {
    cost[r] = (cost[r] ?? 0) + v;
  }
  return cost;
}

function ownedOfType(state: GameState, player: PlayerId, type: BuildingId): number {
  return state.buildings.filter((b) => b.owner === player && b.type === type).length;
}

/** Где строит источник: регионы и (для Архитектора) участки рядом с его локацией. */
function sourceScope(
  state: GameState,
  source: BuildSource,
): { regions: readonly RegionId[]; nearLocation: LocationId | null } {
  if (source.kind === 'chancery') return { regions: REGION_ORDER, nearLocation: null };
  if (source.kind === 'reward' || source.kind === 'renegade' || source.kind === 'contractor') {
    return { regions: [source.region], nearLocation: null };
  }
  const w = getWorker(state, source.workerId);
  if (w.position.kind !== 'slot') return { regions: [], nearLocation: null };
  const location = w.position.location;
  return { regions: [LOCATIONS[location].region], nearLocation: location };
}

/**
 * Все постройки, доступные игроку из источника: свободный участок (для Архитектора — рядом с его
 * локацией), не больше 3 зданий типа,
 * хватает ресурсов на цену с доплатой.
 */
export function buildOptions(
  state: GameState,
  player: PlayerId,
  source: BuildSource,
): BuildChoice[] {
  const p = state.players[player];
  if (!p) return [];
  const { regions, nearLocation } = sourceScope(state, source);
  const taken = new Set(state.buildings.map((b) => b.plot));
  const out: BuildChoice[] = [];
  for (const building of BUILDING_ORDER) {
    if (atBuildingLimit(state, player, building)) continue;
    for (const region of regions) {
      const candidates = PLOTS.filter(
        (plot) =>
          plot.region === region &&
          !taken.has(plot.id) &&
          (nearLocation === null || plot.adjacent.includes(nearLocation)),
      ).flatMap((plot): BuildChoice[] => {
        const base = { building, region, plot: plot.id };
        const choices = PLOT_SURCHARGE_CHOICES[plot.id];
        return choices ? choices.map((surcharge) => ({ ...base, surcharge })) : [base];
      });
      for (const choice of candidates) {
        // Т1: постройку можно укрепить жетоном из руки.
        const fortify = fortifyTokens(state, player, building);
        for (const v of paymentVariants(
          state,
          player,
          buildCost(state, choice, { player, source }),
        )) {
          const base: BuildChoice = v.alchemy ? { ...choice, alchemy: true } : choice;
          out.push(base);
          for (const t of fortify) out.push({ ...base, fortify: t });
        }
      }
    }
  }
  return out;
}

/** Лимит зданий у игрока: не больше MAX_BUILDINGS_PER_TYPE каждого типа. */
export function atBuildingLimit(state: GameState, player: PlayerId, building: BuildingId): boolean {
  return ownedOfType(state, player, building) >= MAX_BUILDINGS_PER_TYPE;
}

/** Построить: оплата, здание на участке, престиж по номеру здания типа. */
export function applyBuild(
  c: Ctx,
  player: PlayerId,
  choice: BuildChoice,
  source: BuildSource,
): void {
  const number = ownedOfType(c.draft, player, choice.building);
  const cost = buildCost(c.draft, choice, { player, source });
  payMaybeAlchemy(c, player, cost, choice.alchemy, 'build');
  if (choice.fortify) investToken(c, player, choice.fortify);
  c.draft.buildings.push({
    type: choice.building,
    owner: player,
    region: choice.region,
    plot: choice.plot,
    ...(choice.fortify ? { fortified: choice.fortify } : {}),
  });
  const { alchemy: _alchemy, ...built } = choice;
  c.events.push({ type: 'buildingBuilt', player, ...built });
  addPrestige(c, player, BUILDINGS[choice.building].prestige[number] ?? 0, 'building');
}

function adjacentBuildings(state: GameState, type: BuildingId, location: LocationId) {
  return state.buildings.filter((b) => {
    if (b.type !== type || b.plot === null) return false;
    return PLOTS.find((p) => p.id === b.plot)?.adjacent.includes(location) ?? false;
  });
}

/** Аббатство: +2 крови владельцу за каждое вытеснение из соседней локации (и Палачом). */
export function onDisplaced(c: Ctx, location: LocationId): void {
  for (const b of adjacentBuildings(c.draft, 'abbey', location)) {
    changeResources(
      c,
      b.owner,
      { blood: BUILDING_EFFECTS.abbeyBloodPerDisplacement * buildingMultiplier(b) },
      'abbey',
    );
  }
}

/**
 * Рабочий игрока пришёл в локацию (размещение, не копия и не перемещение к звезде региона):
 * Лавка рядом даёт владельцу золото, если рабочий чужой.
 */
export function onVisit(c: Ctx, player: PlayerId, location: LocationId): void {
  for (const b of adjacentBuildings(c.draft, 'shop', location)) {
    if (b.owner !== player) {
      changeResources(
        c,
        b.owner,
        { gold: BUILDING_EFFECTS.shopGoldPerVisit * buildingMultiplier(b) },
        'shop',
      );
    }
  }
}
