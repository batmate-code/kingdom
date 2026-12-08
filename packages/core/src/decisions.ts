import { CITY_SIDES } from '@vampire/data';
import {
  applyCombatReward,
  applyCombatToken,
  applyRetreat,
  applySpyMove,
  combatTokenOptions,
  decoyLosses,
  lossMax,
  deployGarrison,
  laterRegions,
  spyDestinations,
} from './combat';
import { applyBuild, buildOptions } from './buildings';
import { applyCharacterChoice, characterOptions } from './characters';
import {
  applyQuestDiscard,
  applyQuestScoring,
  questDiscardOptions,
  questScoringOptions,
} from './quests';
import { isReverse, ownsSpire } from './reverse';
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
import {
  applyCityIntrigue,
  applyCitySide,
  applyPeek,
  cityIntrigueOptions,
  peekOptions,
} from './ruler';
import type { Action, Decision, GameState } from './types';
import { applyUpkeep, upkeepOptions } from './upkeep';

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
    legal: (state, d) => [
      ...placementActions(state, d.player),
      ...peekOptions(state, d.player),
      { type: 'pass' },
    ],
    apply(c, d, action) {
      if (action.type === 'peek') {
        // Разведка не тратит ход: решение размещения остаётся за игроком.
        applyPeek(c, d.player, action.region);
        c.draft.pending = d;
      } else if (action.type === 'pass') applyPass(c, d.player);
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
  combatReward: {
    autoResolve: true,
    legal: (state, d) => [
      { type: 'combatReward', choice: 'influence' },
      ...(buildOptions(state, d.player, { kind: 'reward', region: d.region }).length > 0
        ? [{ type: 'combatReward', choice: 'build' } as const]
        : []),
      // Эксперимент influenceModel=reverse: владелец Шпиля может взять ПО вместо награды.
      ...(ownsSpire(state, d.player, d.region)
        ? [{ type: 'combatReward', choice: 'vp' } as const]
        : []),
    ],
    apply: (c, d, action) =>
      applyCombatReward(c, d.player, d.region, expectAction(action, 'combatReward').choice),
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
      ...buildOptions(state, d.player, d.source).map((choice): Action => ({
        type: 'build',
        choice,
      })),
      { type: 'build', choice: null },
    ],
    apply(c, d, action) {
      const { choice } = expectAction(action, 'build');
      if (choice) applyBuild(c, d.player, choice);
    },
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
  combatToken: {
    autoResolve: true,
    legal: (state, d) =>
      combatTokenOptions(state, d.player).flatMap((token): Action[] =>
        lossMax(token) !== null && isReverse(state)
          ? decoyLosses(state, d.player, d.region, token).map((influenceLoss) => ({
              type: 'combatToken',
              token,
              influenceLoss,
            }))
          : [{ type: 'combatToken', token }],
      ),
    apply: (c, d, action) => {
      const a = expectAction(action, 'combatToken');
      applyCombatToken(c, d.player, a.token, a.influenceLoss);
    },
  },
  citySide: {
    autoResolve: false,
    legal: () => CITY_SIDES.map((side): Action => ({ type: 'citySide', side })),
    apply: (c, d, action) => {
      applyCitySide(c, d.player, d.workerId, expectAction(action, 'citySide').side);
    },
  },
  cityIntrigue: {
    autoResolve: true,
    legal: (state, d) => cityIntrigueOptions(state, d.player),
    apply: (c, d, action) => {
      const a = expectAction(action, 'cityIntrigue');
      applyCityIntrigue(c, d.player, a.side, a.count);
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
  questDiscard: {
    autoResolve: true,
    legal: (state, d) => questDiscardOptions(state, d.player),
    apply: (c, d, action) =>
      applyQuestDiscard(c, d.player, expectAction(action, 'questDiscard').card),
  },
  questScoring: {
    autoResolve: true,
    legal: (state, d) => questScoringOptions(state, d.player),
    apply: (c, d, action) => {
      applyQuestScoring(c, d.player, expectAction(action, 'questScoring'));
      // Раскладка продолжается, пока игрок не закончит.
      if (!c.draft.quests?.done[d.player]) {
        c.draft.tasks.unshift({ t: 'askQuestScoring', player: d.player });
      }
    },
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
