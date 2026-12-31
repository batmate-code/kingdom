import {
  applyBribe,
  applyCombatToken,
  applyRetreat,
  applySwapToken,
  applySpyMove,
  combatTokenOptions,
  deployGarrison,
  laterRegions,
  spyDestinations,
  swapOptions,
} from './combat';
import { openableUpgrades, openUpgrade } from './factions';
import {
  applyMovePart,
  applyPledge,
  pledgeOptions,
  applyPart,
  applyTakePart,
  canBuild,
  partCells,
  partMoves,
  partOptions,
} from './parts';
import { addBonusVp } from './prosperity';
import { applyBuild, buildOptions } from './buildings';
import { applyCharacterChoice, characterOptions } from './characters';
import { applyBurn } from './seniorityEffects';
import { applyTransfer, transferTargets } from './transfer';
import type { Ctx } from './context';
import { applyDraftPick, applyUpgrade, draftOptions, upgradeOptions } from './draft';
import { applyLocationChoice, locationChoices } from './locationActions';
import {
  applyEffectOrder,
  applyPass,
  applyPlace,
  effectOrderOptions,
  placementActions,
} from './placement';
import { applyExecutioner, executionerTargets } from './professions';
import type { Action, Decision, GameState } from './types';
import { applyUpkeep, upkeepOptions } from './upkeep';
import { applyRearm, rearmOptions } from './arsenal';

type DecisionOf<K extends Decision['kind']> = Extract<Decision, { kind: K }>;
type ActionOf<T extends Action['type']> = Extract<Action, { type: T }>;

/**
 * Обработчик решения: допустимые действия и их применение.
 * Новый вид решения добавляется одной записью — компилятор не даст пропустить вид.
 */
interface DecisionHandler<D extends Decision> {
  /** Принимать автоматически, если вариант всего один. */
  autoResolve: boolean;
  legal(state: GameState, decision: D): Action[];
  apply(c: Ctx, decision: D, action: Action): void;
}

function expectAction<T extends Action['type']>(action: Action, type: T): ActionOf<T> {
  if (action.type !== type) throw new Error(`Ожидалось действие ${type}, получено ${action.type}`);
  return action as ActionOf<T>;
}

const DECISIONS: { [K in Decision['kind']]: DecisionHandler<DecisionOf<K>> } = {
  placement: {
    autoResolve: false,
    legal: (state, d) => [...placementActions(state, d.player), { type: 'pass' }],
    apply(c, d, action) {
      if (action.type === 'pass') applyPass(c, d.player);
      else applyPlace(c, d.player, expectAction(action, 'place'));
    },
  },
  locationAction: {
    autoResolve: true,
    legal: (state, d) =>
      locationChoices(state, d.player, d.context).map((choice) => ({
        type: 'locationAction',
        choice,
      })),
    apply: (c, d, action) =>
      applyLocationChoice(c, d.player, d.context, expectAction(action, 'locationAction').choice),
  },
  character: {
    autoResolve: true,
    legal: (state, d) =>
      characterOptions(state, d.player, d.workerId).map((choice): Action => ({
        type: 'character',
        choice,
      })),
    apply: (c, d, action) =>
      applyCharacterChoice(c, d.player, d.workerId, expectAction(action, 'character').choice),
  },
  effectOrder: {
    autoResolve: true,
    legal: (state, d) =>
      effectOrderOptions(state, d.workerId).map((effect): Action => ({
        type: 'effectOrder',
        effect,
      })),
    apply: (c, d, action) => {
      // Задача выбора уже в очереди (её вернул chooseEffect).
      applyEffectOrder(c, d.workerId, expectAction(action, 'effectOrder').effect);
    },
  },
  build: {
    autoResolve: true,
    legal: (state, d) => [
      ...(state.config.rules.factions
        ? partOptions(state, d.player, d.source).map((choice): Action => ({ type: 'part', choice }))
        : buildOptions(state, d.player, d.source).map((choice): Action => ({
            type: 'build',
            choice,
          }))),
      { type: 'build', choice: null },
    ],
    apply(c, d, action) {
      if (action.type === 'part') return applyPart(c, d.player, action.choice, d.source);
      const { choice } = expectAction(action, 'build');
      if (choice) applyBuild(c, d.player, choice, d.source);
      else c.events.push({ type: 'buildDeclined', player: d.player, source: d.source.kind });
    },
  },
  takePart: {
    autoResolve: true,
    legal: (state, d) =>
      partCells(state, d.player, d.part).map((cell): Action => ({ type: 'takePart', cell })),
    apply: (c, d, action) => applyTakePart(c, d.player, expectAction(action, 'takePart').cell),
  },
  movePart: {
    autoResolve: true,
    // OQ-93: двигать деталь не обязательно.
    legal: (state, d) => [
      ...partMoves(state, d.player).map((move): Action => ({ type: 'movePart', move })),
      { type: 'movePart', move: null },
    ],
    apply: (c, d, action) => {
      const { move } = expectAction(action, 'movePart');
      if (move) applyMovePart(c, d.player, move);
    },
  },
  pledge: {
    autoResolve: true,
    legal: (state, d) => [
      ...pledgeOptions(state, d.player, d.plot).map((token): Action => ({ type: 'pledge', token })),
      { type: 'pledge', token: null },
    ],
    apply: (c, d, action) => {
      const { token } = expectAction(action, 'pledge');
      if (token) applyPledge(c, d.player, d.plot, token);
    },
  },
  constellation: {
    autoResolve: true,
    legal: (state, d) => {
      const f = state.players[d.player]?.faction;
      return f ? openableUpgrades(f).map((o): Action => ({ type: 'constellation', ...o })) : [];
    },
    apply: (c, d, action) => {
      const { upgrade, cells } = expectAction(action, 'constellation');
      openUpgrade(c, d.player, upgrade, [...cells]);
    },
  },
  battleReward: {
    autoResolve: true,
    legal: (state, d) => [
      { type: 'battleReward', take: 'vp' },
      ...(canBuild(state, d.player, { kind: 'battle', region: d.region })
        ? [{ type: 'battleReward', take: 'build' } as const]
        : []),
    ],
    apply(c, d, action) {
      if (expectAction(action, 'battleReward').take === 'vp') {
        addBonusVp(c, d.player, d.vp, 'battle');
        return;
      }
      const source = { kind: 'battle' as const, region: d.region };
      c.draft.tasks.unshift({ t: 'askBuild', player: d.player, source });
    },
  },
  swapToken: {
    autoResolve: true,
    legal: (state, d) => [
      ...swapOptions(state, d.player).map((token): Action => ({ type: 'swapToken', token })),
      { type: 'swapToken', token: null },
    ],
    apply: (c, d, action) => applySwapToken(c, d.player, expectAction(action, 'swapToken').token),
  },
  ownPeople: {
    autoResolve: true,
    legal: () => [
      { type: 'ownPeople', aside: false },
      { type: 'ownPeople', aside: true },
    ],
    apply: (c, d, action) => {
      const { aside } = expectAction(action, 'ownPeople');
      if (c.draft.combat) c.draft.combat.aside = aside ? d.player : null;
      c.events.push({ type: 'ownPeopleChosen', player: d.player, region: d.region, aside });
    },
  },
  bribe: {
    autoResolve: true,
    legal: () => [
      { type: 'bribe', pay: true },
      { type: 'bribe', pay: false },
    ],
    apply: (c, d, action) => {
      if (expectAction(action, 'bribe').pay) applyBribe(c, d.player);
    },
  },
  burnSeniority: {
    autoResolve: false,
    legal: () => [
      { type: 'burnSeniority', burn: true },
      { type: 'burnSeniority', burn: false },
    ],
    apply: (c, d, action) => applyBurn(c, d, expectAction(action, 'burnSeniority').burn),
  },
  draftPick: {
    autoResolve: true,
    legal: (state, d) =>
      draftOptions(state, d.player, d.circle).map((pick) => ({ type: 'draftPick', pick })),
    apply: (c, d, action) => applyDraftPick(c, d.player, expectAction(action, 'draftPick').pick),
  },
  upgrade: {
    autoResolve: true,
    legal: (state, d) =>
      upgradeOptions(state, d.player).map((choice) => ({ type: 'upgrade', choice })),
    apply: (c, d, action) => applyUpgrade(c, d.player, expectAction(action, 'upgrade').choice),
  },
  upkeep: {
    autoResolve: true,
    legal: (state, d) =>
      upkeepOptions(state, d.player, d.workerId).map((choice) => ({ type: 'upkeep', choice })),
    apply: (c, d, action) =>
      applyUpkeep(c, d.player, d.workerId, expectAction(action, 'upkeep').choice),
  },
  executioner: {
    autoResolve: true,
    legal: (state, d) => [
      ...executionerTargets(state, d.player, d.workerId).map((target): Action => ({
        type: 'executioner',
        target,
      })),
      { type: 'executioner', target: null },
    ],
    apply: (c, d, action) =>
      applyExecutioner(c, d.player, d.workerId, expectAction(action, 'executioner').target),
  },
  spyMove: {
    autoResolve: true,
    legal: (state, d) => [
      { type: 'spyMove', region: null },
      ...spyDestinations(state, d.workerId).map(({ region, location, slot }): Action => ({
        type: 'spyMove',
        region,
        location,
        slot,
      })),
    ],
    apply: (c, d, action) => {
      const a = expectAction(action, 'spyMove');
      applySpyMove(c, d.workerId, a.region, a.location, a.slot);
    },
  },
  transfer: {
    autoResolve: true,
    legal: (state, d) => [
      { type: 'transfer', to: null },
      ...transferTargets(state, d.workerId).map((to): Action => ({ type: 'transfer', to })),
    ],
    apply: (c, d, action) => applyTransfer(c, d.workerId, expectAction(action, 'transfer').to),
  },
  combatToken: {
    autoResolve: true,
    legal: (state, d) =>
      combatTokenOptions(state, d.player).map((token): Action => ({ type: 'combatToken', token })),
    apply: (c, d, action) => {
      const a = expectAction(action, 'combatToken');
      applyCombatToken(c, d.player, a.token);
    },
  },
  garrison: {
    autoResolve: true,
    legal: () => [
      { type: 'garrison', deploy: true },
      { type: 'garrison', deploy: false },
    ],
    apply: (c, d, action) => {
      if (expectAction(action, 'garrison').deploy) deployGarrison(c, d.player, d.region);
    },
  },
  rearm: {
    autoResolve: true,
    legal: (state, d) =>
      rearmOptions(state, d.player).map((tokens): Action => ({ type: 'rearm', tokens })),
    apply: (c, d, action) => applyRearm(c, d.player, expectAction(action, 'rearm').tokens),
  },
  retreat: {
    autoResolve: true,
    legal: (_state, d) => laterRegions(d.region).map((to): Action => ({ type: 'retreat', to })),
    apply: (c, d, action) =>
      applyRetreat(c, d.player, d.region, expectAction(action, 'retreat').to),
  },
};

function handlerFor(decision: Decision): DecisionHandler<Decision> {
  return DECISIONS[decision.kind] as DecisionHandler<Decision>;
}

export function legalFor(state: GameState, decision: Decision): Action[] {
  return handlerFor(decision).legal(state, decision);
}

export function autoResolves(decision: Decision): boolean {
  return handlerFor(decision).autoResolve;
}

/** Выполнить решение текущего pending. Действие уже проверено на допустимость. */
export function resolve(c: Ctx, action: Action): void {
  const decision = c.draft.pending;
  if (!decision) throw new Error('Партия не ждёт решения');
  c.draft.pending = null;
  handlerFor(decision).apply(c, decision, action);
}
