import {
  ALCHEMY,
  BLOOD_PER_PRESTIGE,
  CITY_ENTRY,
  CITY_ENTRY_MIXED,
  DECREE_EFFECT,
  GOLD_INSTEAD,
  type ResourceId,
  type Resources,
} from '@vampire/data';
import type { Ctx } from './context';
import { hasUpgrade } from './factions';
import { addPrestige } from './prestige';
import type { AlchemyUse, GameState, PlayerId, ResourceReason } from './types';

const RESOURCE_IDS: readonly ResourceId[] = ['gold', 'blood', 'ore', 'compromat'];

/**
 * Чем игрок оплатит цену: сначала своим ресурсом, нехватку — золотом («Золото») или престижем за
 * кровь («Статус обязывает»), пп. 137, 147. null — оплатить нечем. Престиж считается по нехватке одной
 * оплаты с округлением вверх (OQ-85).
 */
function settleCost(
  state: GameState,
  player: PlayerId,
  cost: Partial<Resources>,
): { paid: Partial<Resources>; prestige: number } | null {
  const p = state.players[player];
  if (!p) return null;
  const paid: Partial<Resources> = { ...cost };
  let prestige = 0;
  for (const r of RESOURCE_IDS) {
    const short = (cost[r] ?? 0) - p.resources[r];
    if (short <= 0) continue;
    if ((r === 'blood' || r === 'ore') && hasUpgrade(state, player, 'gold')) {
      paid.gold = (paid.gold ?? 0) + short * GOLD_INSTEAD[r];
    } else if (r === 'blood' && hasUpgrade(state, player, 'status')) {
      prestige += Math.ceil(short / BLOOD_PER_PRESTIGE);
    } else return null;
    paid[r] = p.resources[r];
  }
  return (paid.gold ?? 0) <= p.resources.gold && prestige <= p.prestige ? { paid, prestige } : null;
}

export function canAfford(state: GameState, player: PlayerId, cost: Partial<Resources>): boolean {
  return settleCost(state, player, cost) !== null;
}

/** Изменить ресурсы игрока на delta (отрицательные значения — оплата). Нехватка — ошибка движка. */
export function changeResources(
  c: Ctx,
  player: PlayerId,
  delta: Partial<Resources>,
  reason: ResourceReason,
): void {
  const p = c.draft.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  const clean: Partial<Resources> = {};
  const cost: Partial<Resources> = {};
  for (const r of RESOURCE_IDS) if ((delta[r] ?? 0) < 0) cost[r] = -(delta[r] ?? 0);
  const settled = settleCost(c.draft, player, cost);
  if (!settled) {
    throw new Error(`Игроку ${player} не хватает ресурсов ${JSON.stringify(cost)} (${reason})`);
  }
  addPrestige(c, player, -settled.prestige, 'status');
  for (const r of RESOURCE_IDS) {
    const d = Math.max(0, delta[r] ?? 0) - (settled.paid[r] ?? 0);
    if (d === 0) continue;
    p.resources[r] += d;
    clean[r] = d;
  }
  if (Object.keys(clean).length > 0) {
    c.events.push({ type: 'resourcesChanged', player, delta: clean, reason });
  }
}

export function pay(
  c: Ctx,
  player: PlayerId,
  cost: Partial<Resources>,
  reason: ResourceReason,
): void {
  const delta: Partial<Resources> = {};
  for (const r of RESOURCE_IDS) {
    const v = cost[r];
    if (v) delta[r] = -v;
  }
  changeResources(c, player, delta, reason);
}

/** Алхимик активен у игрока в текущем размещении. */
export function alchemyActive(state: GameState, player: PlayerId): boolean {
  return state.alchemy === player;
}

/** Сколько единиц руды заменяет выбор игрока. */
export function alchemyCount(use: AlchemyUse | undefined): number {
  if (use === undefined) return 0;
  return use === true ? ALCHEMY.oreReplaced : use;
}

/** Поле `alchemy` выбора: нет замены — нет поля, одна — true (как у Алхимика), больше — число. */
export function alchemyField(ore: number): { alchemy?: AlchemyUse } {
  if (ore === 0) return {};
  return { alchemy: ore === ALCHEMY.oreReplaced ? true : ore };
}

/** Цена с заменой `ore` руды золотом (Алхимик, Ростовщик). */
function alchemize(cost: Partial<Resources>, ore: number): Partial<Resources> {
  if (ore === 0) return cost;
  return {
    ...cost,
    ore: (cost.ore ?? 0) - ore,
    gold: (cost.gold ?? 0) + (ore * ALCHEMY.goldInstead) / ALCHEMY.oreReplaced,
  };
}

/**
 * Оплатить цену; с заменой — часть руды золотом. Замены считаются на всё размещение: у Алхимика
 * одна (ответ автора, 22.11), у Ростовщика — alchemyOre; когда кончились, он больше не действует.
 */
export function payMaybeAlchemy(
  c: Ctx,
  player: PlayerId,
  cost: Partial<Resources>,
  alchemy: AlchemyUse | undefined,
  reason: ResourceReason,
): void {
  const ore = alchemyCount(alchemy);
  if (ore > 0) {
    if (c.draft.alchemy !== player) throw new Error('Алхимик сейчас не действует');
    const left = (c.draft.alchemyOre ?? ALCHEMY.oreReplaced) - ore;
    if (left < 0) throw new Error('Столько руды заменить нельзя');
    if (left > 0) c.draft.alchemyOre = left;
    else clearAlchemy(c);
  }
  pay(c, player, alchemize(cost, ore), reason);
}

/** Замена руды золотом больше не действует. */
export function clearAlchemy(c: Ctx): void {
  c.draft.alchemy = null;
  delete c.draft.alchemyOre;
}

/** Варианты оплаты: обычная и (если доступно) с заменой руды золотом; только по карману. */
export function paymentVariants(
  state: GameState,
  player: PlayerId,
  cost: Partial<Resources>,
): { cost: Partial<Resources>; alchemy: number }[] {
  const max = alchemyActive(state, player)
    ? Math.min(state.alchemyOre ?? ALCHEMY.oreReplaced, cost.ore ?? 0)
    : 0;
  return Array.from({ length: max + 1 }, (_, ore) => ({
    cost: alchemize(cost, ore),
    alchemy: ore,
  })).filter((v) => canAfford(state, player, v.cost));
}

type CityEntryView = Pick<GameState, 'config' | 'ruler'>;

/** Общая цена входа в Город (сумма ресурсов): база и надбавка указа. */
export function cityEntryCost(state: CityEntryView): number {
  // «Открытые ворота» (п. 120): вход бесплатный весь раунд.
  if (state.ruler?.decree === 'openGates') return 0;
  // «Городская пошлина» — до конца партии за каждую открытую копию (п. 120).
  return CITY_ENTRY.base + DECREE_EFFECT.cityTollExtra * (state.ruler?.cityToll ?? 0);
}

/**
 * Цена входа в Город по ресурсам (переключатель cityEntryResource): целиком золотом, целиком кровью
 * или 'mixed' — база кровью, подорожания золотом (CITY_ENTRY_MIXED).
 */
export function cityEntryPrice(state: CityEntryView): Partial<Resources> {
  return baseCityEntryPrice(state);
}

function baseCityEntryPrice(state: CityEntryView): Partial<Resources> {
  const total = cityEntryCost(state);
  const mode = state.config.rules.cityEntryResource;
  if (mode !== 'mixed') return { [mode]: total };
  const base = Math.min(CITY_ENTRY.base, total);
  const raise = total - base;
  const price: Partial<Resources> = { [CITY_ENTRY_MIXED.base]: base };
  if (raise > 0) price[CITY_ENTRY_MIXED.raise] = raise;
  return price;
}
