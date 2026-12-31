import {
  LAIR_STASH_PER_ROUND,
  LOCATION_ORDER,
  LOCATION_PROFESSION_PAIRS,
  LOCATION_PROFESSION_TOKENS,
  REGION_ORDER,
  RULER,
  type LocationId,
  type ProfessionId,
} from '@vampire/data';
import { combatTokensRefreshAfter, refreshCombatTokens } from './combat';
import type { Ctx } from './context';
import { clearAlchemy } from './economy';
import { accrueSeniority } from './factions';
import { clearOffer, dealDraft } from './draft';
import { canTakePlacementTurn } from './placement';
import { awardCharacterPrestige } from './prestige';
import { grantAfter } from './arsenal';
import { shuffleInPlace } from './rng';
import { addRulerVp, dealRuler } from './ruler';
import type { GameState, PlayerId } from './types';

/**
 * Подготовка раунда: открыто раздать жетоны профессий локаций, выложить драфт.
 * Дальше в очереди: драфт → улучшение → размещение.
 */
export function startRound(c: Ctx): void {
  const d = c.draft;
  d.phase = 'draft';
  c.events.push({ type: 'roundStarted', round: d.round, firstPlayer: d.firstPlayer });

  // Жетоны профессий: один раз на партию (правило автора 23.11) или заново каждый раунд;
  // автор 24.11 — заново и после возврата жетонов боя в руку (в конце прошлого раунда).
  const reroll =
    d.config.rules.professionTokensReroll && d.round > 1 && combatTokensRefreshAfter(d.round - 1);
  if (!d.config.rules.professionTokensOnce || d.round === 1 || reroll) {
    // Автор 30.11: пары профессий (каждая с каждой); professionPairs=false — по одной.
    const sets: ProfessionId[][] = d.config.rules.professionPairs
      ? LOCATION_PROFESSION_PAIRS.map((pair) => [...pair])
      : LOCATION_PROFESSION_TOKENS.map((t) => [t]);
    shuffleInPlace(d, sets);
    const dealt = {} as Record<LocationId, ProfessionId[]>;
    LOCATION_ORDER.forEach((loc, i) => {
      const set = sets[i] ?? [];
      d.locations[loc].professionTokens = set;
      dealt[loc] = set;
    });
    c.events.push({ type: 'professionTokensDealt', tokens: dealt });
  }

  dealRuler(c);
  for (const p of d.players) {
    p.passed = false;
    if (p.faction) p.faction.tokenUsed = false;
  }
  d.placementCurrent = d.firstPlayer;
  d.tasks.unshift(...dealDraft(c), { t: 'placementTurn', first: true });
}

/**
 * Передать ход размещения следующему по часовой стрелке игроку, который ещё может ходить.
 * Если таких нет — размещение окончено, начинаются бои.
 */
export function placementTurn(c: Ctx, first: boolean): void {
  const d = c.draft;
  d.phase = 'placement';
  clearAlchemy(c);
  const n = d.players.length;
  const start = first ? d.placementCurrent : d.placementCurrent + 1;
  if (!turnOrderFrom(d, start).some((p) => canTakePlacementTurn(d, p))) {
    // Размещение окончено: до владельцев блоков очередь не дошла — блоки ждут следующего раунда.
    startCombats(c);
    return;
  }
  for (let k = 0; k < n; k++) {
    const player = (start + k) % n;
    // Блок Интригана снимается в начале хода владельца — когда до него доходит очередь,
    // даже если он спасовал (ответ автора).
    unblockOwner(c, player);
    if (canTakePlacementTurn(d, player)) {
      d.placementCurrent = player;
      d.pending = { kind: 'placement', player };
      return;
    }
  }
  startCombats(c);
}

function turnOrderFrom(state: GameState, start: number): PlayerId[] {
  const n = state.players.length;
  return Array.from({ length: n }, (_, k) => (start + k) % n);
}

function unblockOwner(c: Ctx, player: PlayerId): void {
  const d = c.draft;
  for (const b of d.blocks.filter((x) => x.owner === player)) {
    c.events.push({ type: 'locationUnblocked', location: b.location });
  }
  d.blocks = d.blocks.filter((x) => x.owner !== player);
}

function startCombats(c: Ctx): void {
  const d = c.draft;
  d.phase = 'combat';
  d.combatWinners = {};
  d.tasks.unshift(
    { t: 'transfers' }, // п. 136: переходы из Ратуши до Шпионов
    { t: 'spyMoves' },
    ...REGION_ORDER.map((region) => ({ t: 'combat' as const, region })),
    { t: 'startUpkeep' },
  );
}

/**
 * Конец раунда, часть 2: все рабочие возвращаются, снимаются жетоны силы и замки, пул Таверны
 * уходит в сброс, копилка Логова, переход первого игрока.
 */
export function finishRound(c: Ctx): void {
  const d = c.draft;
  accrueSeniority(c);
  for (const w of d.workers) {
    w.position = { kind: 'reserve' };
    delete w.transfer;
  }
  for (const loc of LOCATION_ORDER) d.locations[loc].slot2Locked = false;
  d.powerTokens = [];
  clearAlchemy(c);
  d.commissariat = null;
  // Эксперимент «Арсенал»: в режиме buy бесплатного возврата нет, кроме выдачи tokenGrant.
  const free =
    d.config.rules.tokenRefresh === 'cycle'
      ? combatTokensRefreshAfter(d.round)
      : d.config.rules.tokenGrant === 'half' && grantAfter(d.round);
  // «Перемирие» (п. 120): все жетоны боя бесплатно возвращаются в руку.
  if (free || d.ruler?.decree === 'truce') refreshCombatTokens(c);
  clearOffer(c);
  if (!d.lair.slot2Taken) d.lair.stash += LAIR_STASH_PER_ROUND;
  d.lair.slot2Taken = false;
  c.events.push({ type: 'roundEnded', round: d.round });
  // Прирост Правителя в конце раунда (п. 91); дошёл до порога — партия окончена.
  addRulerVp(c, RULER.vpPerRound, 'round');
  if (d.ruler?.won) return;

  if (d.round >= d.config.rounds) {
    awardCharacterPrestige(c);
    d.tasks.unshift({ t: 'endGame' });
    return;
  }
  d.round += 1;
  d.firstPlayer = (d.firstPlayer + 1) % d.players.length;
  d.tasks.unshift({ t: 'startRound' });
}
