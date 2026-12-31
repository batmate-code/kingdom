import { hasUpgrade, upgradePositions, type GameState, type PlayerId } from '@vampire/core';
import { FACTIONS, PARTS_BUILDING_PRESTIGE, type CharacterId } from '@vampire/data';
import { SENIORITY_TOKEN_VP } from './characterValues';
import type { Weights } from './weights';

/** Право стройки или недостройка под конец партии почти ничего не стоят: достроить не успеть. */
export function buildHorizon(future: number, w: Weights): number {
  return Math.min(1, future * w.buildHorizon);
}

/**
 * Вариант `factions` (п. 137): недостройки, открытые и начатые апгрейды, стаж и жетон «раз в раунд»
 * в «ПО». Вне варианта — 0.
 */
export function factionValue(
  state: GameState,
  player: PlayerId,
  future: number,
  w: Weights,
): number {
  const f = state.players[player]?.faction;
  if (!f) return 0;
  const horizon = buildHorizon(future, w);
  let value = 0;

  for (const site of state.sites) {
    if (site.owner !== player) continue;
    const contested = state.sites.some((s) => s.plot === site.plot && s.owner !== player);
    value +=
      w.siteShare *
      PARTS_BUILDING_PRESTIGE *
      w.prestigeVp *
      horizon *
      (contested ? w.siteContested : 1);
    // «Залог» (п. 148): вторая деталь даром и никто не перехватит.
    if (site.pledge) value += w.sitePledged * horizon;
  }

  const used = new Set(f.upgrades.flatMap((u) => u.cells));
  for (const { id } of FACTIONS[f.id].upgrades) {
    if (f.upgrades.some((u) => u.id === id)) {
      value += w.upgrade[id] * future;
      continue;
    }
    // Начатое созвездие: лучшая по заполненности позиция, ещё не занятая другим апгрейдом.
    const filled = upgradePositions(id).map((cells) =>
      cells.some((c) => used.has(c))
        ? 0
        : cells.filter((c) => f.grid[c] === null).length / cells.length,
    );
    value += w.upgrade[id] * w.upgradeProgress * horizon * future * Math.max(0, ...filled) ** 2;
  }

  const own = state.workers.filter((x) => x.owner === player);
  const s = state.config.factionSettings;
  const perToken =
    f.id === 'nobility'
      ? w.seniorityToken * horizon
      : hasUpgrade(state, player, 'sale')
        ? s.saleAmount * w.resource[s.saleResource] * w.goldToVp * future
        : 0;
  // В последнем раунде сброс даром: копить больше не для чего.
  // Жетон стажа идёт либо на эффект карты (п. 139), либо на свойство фракции — берём лучшее.
  const rounds = state.config.rounds - state.round;
  for (const x of own) {
    if (!x.seniority || !x.character) continue;
    const { keep = 0, burn = 0 } = tokenValue(x.character);
    value += x.seniority * Math.max(perToken, keep * rounds + (rounds > 0 ? burn * horizon : 0));
  }

  const canStillPlace =
    state.phase === 'placement' &&
    !state.players[player]?.passed &&
    own.some((x) => x.position.kind === 'reserve');
  if (canStillPlace && !f.tokenUsed) value += w.factionToken;
  return value;
}

const tokenValue = (id: CharacterId): { keep?: number; burn?: number } =>
  Object.hasOwn(SENIORITY_TOKEN_VP, id)
    ? SENIORITY_TOKEN_VP[id as keyof typeof SENIORITY_TOKEN_VP]
    : {};
