import {
  actionLabel,
  buildPlaceLabel,
  chanceryStepText,
  fortifyLabel,
  fortifyTokens,
  locName,
  playerName,
  regionName,
  workerLabel,
  type Action,
  type AlchemyUse,
  type CharacterChoice,
  type GameState,
  type LocationChoice,
  type PlayerId,
} from '@vampire/core';
import {
  CHARACTERS,
  COMBAT_TOKENS,
  PROFESSIONS,
  type CharacterId,
  type CombatTokenId,
  type LocationId,
  type ProfessionId,
  type RegionId,
} from '@vampire/data';

/** Место на поле, по которому делают выбор: регион, локация целиком, её слот, рабочий. */
export type Spot =
  | `region:${RegionId}`
  | `location:${LocationId}`
  | `slot:${LocationId}:${number}`
  | `worker:${string}`;

/** Чем показать вариант, если места на поле у него нет: картинкой вместо строки текста. */
export type Face =
  | { kind: 'token'; id: CombatTokenId }
  | { kind: 'character'; id: CharacterId }
  | { kind: 'profession'; id: ProfessionId }
  | { kind: 'worker'; id: string }
  | { kind: 'player'; id: PlayerId }
  | { kind: 'burn'; count: number };

export interface Step {
  label: string;
  spot?: Spot | undefined;
  face?: Face | undefined;
  /** Подпись уже говорит всё значками: крупно и без строки итога. */
  big?: true;
  /** Предлагается, только когда остальное уже выбрано (сброс стажа после целей). */
  last?: true;
}

/**
 * Выбор (автор 24.11, 01.01) раскладывается на шаги. Каждый ход — путь из шагов; на каждом шаге
 * экран показывает различные шаги среди подходящих ходов: у кого есть место на поле — подсветкой
 * на нём, остальные — картинками. `all` — все ходы, из которых выбирают.
 */
export function choiceSteps(
  state: GameState,
  a: Action,
  all: readonly Action[] = [a],
): readonly Step[] {
  switch (a.type) {
    case 'place':
      return placeSteps(state, a, all);
    case 'locationAction':
      return locationSteps(state, a, a.choice, all);
    case 'character': {
      const { pending } = state;
      const asker =
        pending?.kind === 'character' ? findWorker(state, pending.workerId)?.character : null;
      return characterSteps(state, a.choice, asker ?? null);
    }
    case 'retreat':
      return [region(a.to)];
    case 'battleReward':
      return [
        {
          label:
            a.take === 'vp' && state.pending?.kind === 'battleReward'
              ? `+${state.pending.vp} ПО`
              : '+1 стройка',
          big: true,
        },
      ];
    case 'swapToken':
      return [a.token ? token(a.token) : { label: actionLabel(state, a) }];
    // «Арсенал» (Т1): постройка, затем шаг «укрепить жетоном / без укрепления».
    case 'build':
      if (a.choice && state.pending?.kind === 'build') {
        const c = a.choice;
        if (fortifyTokens(state, state.pending.player, c.building).length > 0) {
          const fort = c.fortify ? fortifyLabel(c.building, c.fortify) : null;
          return [
            { label: `Построить ${buildPlaceLabel(c)}` },
            { label: fort ? fort[0]?.toUpperCase() + fort.slice(1) : NO_FORTIFY },
          ];
        }
      }
  }
  return [{ label: actionLabel(state, a) }];
}

const findWorker = (state: GameState, id: string) => state.workers.find((w) => w.id === id);
const region = (id: RegionId): Step => ({ label: regionName(id), spot: `region:${id}` });
const token = (id: CombatTokenId): Step => ({
  label: COMBAT_TOKENS[id].name,
  face: { kind: 'token', id },
});

function workerStep(state: GameState, id: string): Step {
  const w = findWorker(state, id);
  return { label: w ? workerLabel(w) : id, spot: `worker:${id}`, face: { kind: 'worker', id } };
}

/** Одно гнездо — несколько ходов: кем встать и (Лицемер) с какой профессией. */
function placeSteps(
  state: GameState,
  a: Extract<Action, { type: 'place' }>,
  all: readonly Action[],
): Step[] {
  const many = all.some((x) => x.type === 'place' && x.workerId !== a.workerId);
  const steps: Step[] = many ? [{ ...workerStep(state, a.workerId), spot: undefined }] : [];
  if (a.profession)
    steps.push({
      label: `Сбросить стаж и стать: ${PROFESSIONS[a.profession].name}`,
      face: { kind: 'profession', id: a.profession },
    });
  return steps.length > 0 ? steps : [{ label: 'Не менять профессию' }];
}

/** Чем платить руду, если можно и золотом (Ростовщик, «Золото»). */
const paySteps = (
  use: AlchemyUse | undefined,
  kind: LocationChoice['kind'],
  all: readonly Action[],
): Step[] =>
  all.some(
    (x) =>
      x.type === 'locationAction' &&
      x.choice.kind === kind &&
      'alchemy' in x.choice &&
      x.choice.alchemy !== undefined,
  )
    ? [{ label: use ? `Золотом вместо ${use === true ? '' : `${use} `}руды` : 'Рудой' }]
    : [];

function locationSteps(
  state: GameState,
  a: Action,
  c: LocationChoice,
  all: readonly Action[],
): readonly Step[] {
  switch (c.kind) {
    case 'chancery':
      return c.conversions.map((x) => ({ label: chanceryStepText(x), big: true }));
    // Ратуша-1: жетоны по одному (п. 126).
    case 'recallTokens':
      return c.tokens.map(token);
    case 'powerToken':
      return [region(c.region), ...paySteps(c.alchemy, c.kind, all)];
    case 'commissariat':
      return [region(c.region)];
    case 'copy':
      return [
        { label: `${locName(c.location)}, слот ${c.slot}`, spot: `slot:${c.location}:${c.slot}` },
      ];
    case 'tavernSwap':
      return [
        {
          label: CHARACTERS[c.character].name,
          face: { kind: 'character', id: c.character },
        },
        {
          label: PROFESSIONS[c.profession].name,
          face: { kind: 'profession', id: c.profession },
        },
        ...paySteps(c.alchemy, c.kind, all),
      ];
    default:
      return [{ label: actionLabel(state, a) }];
  }
}

/** Сброс стажа виден по числу или месту целей: второй локации, жетону, рабочему. */
const BURN_BY_TARGETS: ReadonlySet<CharacterId> = new Set([
  'gatekeeper',
  'messenger',
  'armsmith',
  'slanderer',
  'bonesetter',
]);

function characterSteps(
  state: GameState,
  c: CharacterChoice,
  who: CharacterId | null,
): readonly Step[] {
  switch (c.kind) {
    case 'intriguer':
      return [{ label: locName(c.location), spot: `location:${c.location}` }];
    case 'hypocrite':
      return [
        c.profession
          ? {
              label: PROFESSIONS[c.profession].name,
              face: { kind: 'profession', id: c.profession },
            }
          : { label: 'Не менять профессию' },
      ];
    case 'shapeshifter': {
      return [
        { label: CHARACTERS[c.character].name, face: { kind: 'character', id: c.character } },
        ...(c.inner ? characterSteps(state, c.inner, c.character) : []),
      ];
    }
    case 'seniority':
      break;
    default:
      return [{ label: actionLabel(state, { type: 'character', choice: c }) }];
  }
  const { place } = c;
  const ids = c.workerIds ?? [];
  // Служака берёт всех сразу; у Наставника выбирают только карту, чей id в списке повторён.
  const chosen =
    who === 'veteran' ? [] : who === 'mentor' ? ids.filter((id, i) => ids.indexOf(id) !== i) : ids;
  const steps: Step[] = [
    ...(c.region ? [region(c.region)] : []),
    ...(c.locations ?? []).map((l): Step => ({ label: locName(l), spot: `location:${l}` })),
    ...chosen.map((id) => workerStep(state, id)),
    ...(c.players ?? []).map((id): Step => ({
      label: playerName(id),
      face: { kind: 'player', id },
    })),
    ...(c.tokens ?? []).map(token),
  ];
  if (place) {
    // Вытесняя, рабочий встаёт в первый слот на место вытесненного.
    const slot = place.displace ? 1 : place.slot;
    steps.push(workerStep(state, place.workerId), {
      label: `${locName(place.location)}, слот ${slot}${place.displace ? ' (вытеснить)' : ''}`,
      spot: `slot:${place.location}:${slot}`,
    });
  }
  if (c.burn > 0 && who && !BURN_BY_TARGETS.has(who)) {
    const line = CHARACTERS[who].seniority?.find((l) => l.kind === 'burn');
    steps.push({
      label: `Сбросить стаж${line ? `: ${line.text}` : ''}`,
      face: { kind: 'burn', count: c.burn },
      last: true,
    });
  }
  return steps.length > 0 ? steps : [{ label: c.workerIds ? 'Никого' : 'Без сброса стажа' }];
}

export const NO_FORTIFY = 'Без укрепления';

/** Подпись «закончить на этом шаге»: ход, путь которого кончается здесь. */
export const DONE = 'Готово';

export interface StepOption extends Step {
  /** Ход, если выбор на этом шаге последний. */
  action: Action | null;
}

/**
 * Сколько первых шагов идут по порядку; остальные — набор, который можно выбрать в любой
 * последовательности (Канцелярия, возврат жетонов, цели карт со стажем).
 */
function orderedSteps(a: Action): number {
  const unordered =
    a.type === 'locationAction'
      ? a.choice.kind === 'chancery' || a.choice.kind === 'recallTokens'
      : a.type === 'character' && a.choice.kind === 'seniority' && !a.choice.place;
  return unordered ? 0 : Infinity;
}

/**
 * Совпадает ли путь `path` с началом шагов хода: первые `ordered` — по порядку, дальше путь должен
 * входить в набор шагов. Возвращает оставшиеся шаги или null.
 */
function rest(steps: readonly Step[], path: readonly string[], ordered: number): Step[] | null {
  const left = [...steps];
  for (const [i, p] of path.entries()) {
    const at = i < ordered ? (left[0]?.label === p ? 0 : -1) : left.findIndex((s) => s.label === p);
    if (at < 0) return null;
    left.splice(at, 1);
  }
  return left;
}

/** Варианты очередного шага после выбранного пути `path`. */
export function stepOptions(
  state: GameState,
  actions: readonly Action[],
  path: readonly string[],
): StepOption[] {
  const out: StepOption[] = [];
  const index = new Map<string, number>();
  for (const a of actions) {
    const ordered = orderedSteps(a);
    const left = rest(choiceSteps(state, a, actions), path, ordered);
    const anyOrder = path.length >= ordered;
    if (left === null) continue;
    // Упорядоченный выбор (Ратуша: обмен → регион) — только следующий шаг; набор (Канцелярия) — любой.
    const free = left.filter((s) => !s.last);
    const steps: readonly Step[] =
      left.length === 0
        ? [{ label: DONE }]
        : !anyOrder
          ? left.slice(0, 1)
          : free.length
            ? free
            : left;
    for (const step of steps) {
      const { label } = step;
      const leaf = left.length <= 1;
      const at = index.get(label);
      if (at === undefined) {
        index.set(label, out.length);
        out.push({ ...step, action: leaf ? a : null });
      } else if (!leaf) {
        // У этого шага есть продолжение — это не последний выбор.
        (out[at] as StepOption).action = null;
      }
    }
  }
  return out;
}
