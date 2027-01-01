import {
  actionLabel,
  combatStrengths,
  getLegalActions,
  getObservation,
  strengthParts,
  type Action,
  type FactionState,
  type GameState,
  type Observation,
  type Worker,
} from '@vampire/core';
import { REGION_ORDER } from '@vampire/data';
import { effectText, previewEffect } from './ActionBar';
import type { BoardStrengths } from './board/BoardSvg';

/**
 * Что показывает экран партии в данный момент — чистые функции от состояния. Ими пользуются
 * и компонент игры, и прогон интерфейса случайными ботами (uiStress.test.tsx).
 */

type PlaceAction = Extract<Action, { type: 'place' }>;

/** Ключ «одинаковых» рабочих: ядро предлагает ход только для одного из них. */
export const pairKey = (w: Worker) => `${w.owner}|${w.profession ?? '-'}|${w.character ?? '-'}`;

function groupBy(actions: Action[], key: (a: Action) => string | null): Record<string, Action[]> {
  const out: Record<string, Action[]> = {};
  for (const a of actions) {
    const k = key(a);
    if (k !== null) (out[k] ??= []).push(a);
  }
  return out;
}

export interface ScreenView {
  /** Чьими глазами смотрим: ходящий человек или первый человек за столом. */
  viewer: number;
  obs: Observation;
  botTurn: boolean;
  /** Допустимые ходы человека (пусто, когда ходит бот). */
  legal: Action[];
  /** Цели на поле: гнёзда (`локация:слот`) и участки (id). */
  slots: Record<string, Action[]>;
  plots: Record<string, Action[]>;
  /** Варианты в строке решения: всё, что не выбирается на поле и в окнах (или варианты одной цели). */
  barLegal: Action[];
  strengths: BoardStrengths | undefined;
  drafting: boolean;
}

/**
 * Экран фракции (автор 31.12) — в начале партии, пока зритель ничего не взял на драфте: после
 * перезагрузки посреди 1-го раунда он уже не нужен.
 */
export function factionIntro(state: GameState, viewer: number): FactionState | undefined {
  const p = state.players[viewer];
  const fresh =
    state.round === 1 &&
    state.pending?.kind === 'draftPick' &&
    p?.draftPick.character === null &&
    p.draftPick.profession === null;
  return fresh ? p.faction : undefined;
}

/**
 * Экран гостя онлайн-партии: зритель фиксирован (своё кресло), состояние — determinize от его
 * наблюдения, допустимые ходы присылает хост (он же их проверяет).
 */
export interface RemoteSeat {
  viewer: number;
  legal: Action[];
}

export function screenView(
  state: GameState,
  seats: readonly string[],
  selected: string | null,
  focus: Action[] | null,
  remote: RemoteSeat | null = null,
): ScreenView {
  const pending = state.pending;
  // Гость: ходит только когда очередь его кресла; остальные кресла для него — «чужой ход».
  const botTurn = remote
    ? pending !== null && pending.player !== remote.viewer
    : pending !== null && seats[pending.player] !== 'human';
  const viewer = remote
    ? remote.viewer
    : pending && !botTurn
      ? pending.player
      : Math.max(0, seats.indexOf('human'));
  const obs = getObservation(state, viewer);
  const legal = pending && !botTurn ? (remote ? remote.legal : getLegalActions(state)) : [];

  // Размещение — выбранным рабочим (или любым), стройка — на участках.
  const placements = legal.filter((a): a is PlaceAction => a.type === 'place');
  const selectedWorker = obs.workers.find((w) => w.id === selected);
  const actingId = selectedWorker
    ? placements.find((a) => {
        const w = obs.workers.find((x) => x.id === a.workerId);
        return w && pairKey(w) === pairKey(selectedWorker);
      })?.workerId
    : undefined;
  const usable = selectedWorker ? placements.filter((a) => a.workerId === actingId) : placements;
  // Палач: цель — слот, где стоит рабочий-жертва (автор 24.11: выбор кликом по полю).
  const victimSlot = (id: string) => {
    const p = obs.workers.find((w) => w.id === id)?.position;
    return p?.kind === 'slot' ? `${p.location}:${p.slot}` : null;
  };
  const slots = groupBy(
    [
      ...usable,
      ...legal.filter((a) => a.type === 'spyMove' && a.location),
      ...legal.filter((a) => a.type === 'executioner' && a.target),
      ...legal.filter((a) => a.type === 'transfer' && a.to),
    ],
    (a) =>
      a.type === 'place'
        ? `${a.location}:${a.slot}`
        : // Шпион перед боем переходит кликом по слоту на поле, как при выставлении (автор 24.11).
          a.type === 'spyMove' && a.location
          ? `${a.location}:${a.slot ?? 1}`
          : a.type === 'executioner' && a.target
            ? victimSlot(a.target)
            : a.type === 'transfer' && a.to
              ? `${a.to.location}:${a.to.slot}`
              : null,
  );
  const plots = groupBy(legal, (a) =>
    (a.type === 'build' || a.type === 'part') && a.choice ? a.choice.plot : null,
  );

  const strengths: BoardStrengths | undefined =
    state.phase === 'placement' || state.phase === 'combat'
      ? Object.fromEntries(
          REGION_ORDER.map((r) => [
            r,
            combatStrengths(state, r).map(({ player, strength }) => {
              const { workers, crypts, commissariat } = strengthParts(state, player, r);
              const own = workers.reduce((sum, w) => sum + w.strength, 0);
              return { player, strength, workers: own, crypts, commissariat };
            }),
          ]),
        )
      : undefined;

  const barLegal =
    focus ??
    legal.filter(
      (a) =>
        a.type !== 'place' &&
        a.type !== 'draftPick' &&
        a.type !== 'combatToken' &&
        !(a.type === 'spyMove' && a.location) &&
        !(a.type === 'executioner' && a.target) &&
        !(a.type === 'transfer' && a.to) &&
        a.type !== 'part' &&
        !(a.type === 'build' && a.choice),
    );

  return {
    viewer,
    obs,
    botTurn,
    legal,
    slots,
    plots,
    barLegal,
    strengths,
    drafting: obs.phase === 'draft' || obs.phase === 'upgrade',
  };
}

/** Подсказка цели на поле: подпись хода и его итог. */
export function targetHint(state: GameState, viewer: number, actions: Action[]): string {
  return actions
    .map((a) => {
      const e = effectText(previewEffect(state, a, viewer));
      return `${actionLabel(state, a)}${e ? ` — ${e}` : ''}`;
    })
    .join('\n');
}

/** Узкий экран (телефон): панель игроков выдвижная, шапка свёрнута в меню. Как в App.module.css. */
const NARROW = '(max-width: 899px)';
export const isNarrow = () => window.matchMedia(NARROW).matches;
