import {
  actionLabel,
  combatStrengths,
  getLegalActions,
  getObservation,
  strengthParts,
  type Action,
  type Decision,
  type FactionState,
  type GameState,
  type Observation,
  type Worker,
} from '@vampire/core';
import { REGION_ORDER } from '@vampire/data';
import { effectText, previewEffect } from './ActionBar';
import type { BoardStrengths } from './board/BoardSvg';
import { DONE, stepOptions, type Spot, type StepOption } from './choiceSteps';

/**
 * Что показывает экран партии в данный момент — чистые функции от состояния. Ими пользуются
 * и компонент игры, и прогон интерфейса случайными ботами (uiStress.test.tsx).
 */

type PlaceAction = Extract<Action, { type: 'place' }>;

/** Эти решения принимают на поле или в своём окне, общее окно выбора им не нужно. */
const OWN_WINDOW: ReadonlySet<Decision['kind']> = new Set([
  'placement',
  'build',
  'draftPick',
  'upgrade',
  'combatToken',
  'rearm',
  'upkeep',
]);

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
  /** Вложенный выбор: ходы, из которых выбирают (null — выбора нет), и пройденные шаги. */
  choices: Action[] | null;
  path: readonly StepOption[];
  /** Варианты очередного шага, у которых есть место на поле: их выбирают кликом, окно не нужно. */
  spots: Partial<Record<Spot, StepOption>>;
  /** Остальные варианты шага: в окошке, а если есть места на поле — кнопками внизу. */
  options: StepOption[];
  /** Жетон фракции: можно ли его тратить сейчас и тратится ли он (переключатель внизу). */
  token: { on: boolean } | null;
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

/** Что игрок уже нажал на экране, не сделав хода. */
export interface ScreenInput {
  /** Выбранный рабочий. */
  selected?: string | null;
  /** Ходы одной цели на поле. */
  focus?: Action[] | null;
  /** Пройденные шаги вложенного выбора. */
  path?: readonly StepOption[];
  /** Ставить рабочего с жетоном фракции. */
  token?: boolean;
}

export function screenView(
  state: GameState,
  seats: readonly string[],
  { selected = null, focus = null, path = [], token = false }: ScreenInput = {},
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
  // Жетон фракции — переключатель внизу экрана: иначе у каждого гнезда по два хода. Обычных ходов не
  // осталось — включён сам.
  const tokenOn = placements.some((a) => a.token) && (token || placements.every((a) => a.token));
  const usable = placements.filter(
    (a) => (!selectedWorker || a.workerId === actingId) && Boolean(a.token) === tokenOn,
  );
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
        ? // Вытесняя, рабочий встаёт на место вытесненного — по нему и кликают.
          `${a.location}:${a.displace ? 1 : a.slot}`
        : // Шпион перед боем переходит кликом по слоту на поле, как при выставлении (автор 24.11).
          a.type === 'spyMove' && a.location
          ? `${a.location}:${a.slot ?? 1}`
          : a.type === 'executioner' && a.target
            ? victimSlot(a.target)
            : a.type === 'transfer' && a.to
              ? `${a.to.location}:${a.to.displace ? 1 : a.to.slot}`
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

  const hasTargets = Object.keys(slots).length + Object.keys(plots).length > 0;
  const choices =
    focus ??
    (!hasTargets && pending && !OWN_WINDOW.has(pending.kind) && barLegal.length >= 2
      ? barLegal
      : null);
  // Единственный вариант шага выбирается сам.
  const steps = [...path];
  const next = () =>
    choices
      ? stepOptions(
          state,
          choices,
          steps.map((o) => o.label),
        )
      : [];
  let all = next();
  while (all.length === 1 && all[0]?.action === null) {
    steps.push(all[0]);
    all = next();
  }
  const onBoard = (spot: Spot) =>
    !spot.startsWith('worker:') ||
    obs.workers.some((w) => spot === `worker:${w.id}` && w.position.kind !== 'reserve');
  const spots: ScreenView['spots'] = {};
  const options: StepOption[] = [];
  for (const o of all) {
    if (o.spot && onBoard(o.spot)) spots[o.spot] = o;
    else options.push(o);
  }
  // Закончить можно и повторным кликом по выбранному.
  const done = options.find((o) => o.label === DONE);
  const last = steps.at(-1)?.spot;
  if (done && last && onBoard(last)) spots[last] ??= done;

  return {
    viewer,
    obs,
    botTurn,
    legal,
    slots,
    plots,
    choices,
    path: steps,
    spots,
    options,
    token: placements.some((a) => a.token) ? { on: tokenOn } : null,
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
