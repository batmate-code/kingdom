import {
  DISPLACEMENT,
  PROSPERITY,
  LOCATIONS,
  LOCATION_ORDER,
  PROFESSIONS,
  SENIORITY_PARAMS,
  SLOT_CAPACITY,
  type LocationId,
  type Resources,
  type SlotIndex,
} from '@vampire/data';
import { busyWorkerIds, distinctWorkers, getWorker, reserveWorkers, workersAt } from './board';
import { onDisplaced, onVisit } from './buildings';
import { onCharacterDisplaced } from './characters';
import type { Ctx } from './context';
import { canAfford, changeResources, cityEntryPrice, pay } from './economy';
import { burnSeniority, changeProfession, newProfessions } from './effectKit';
import {
  dealOwner,
  hasFaction,
  loseSeniority,
  tokenPlacementUseful,
  toTreasury,
  useFactionToken,
} from './factions';
import { raiseProsperity } from './prosperity';
import { presenceToll } from './ruler';
import type { Action, EffectStep, GameState, PlayerId, Task, Worker } from './types';

// Циклический импорт placement ↔ characters безопасен: на верхнем уровне модулей нет вызовов.

type PlaceAction = Extract<Action, { type: 'place' }>;

/** Вариант размещения без типа действия (общий для хода и для Комиссара). */
export type Placement = Omit<PlaceAction, 'type'>;

function paysCityEntry(w: Worker): boolean {
  return !(w.profession !== null && PROFESSIONS[w.profession].freeCityEntry);
}

/** Плата за размещение: вход в Город (кроме бесплатного входа) и пошлина присутствия Правителя. */
function entryPrice(
  state: GameState,
  worker: Worker,
  location: LocationId,
  freeEntry: boolean,
): Partial<Resources> {
  if (freeEntry) return {};
  const region = LOCATIONS[location].region;
  const price: Partial<Resources> =
    region === 'city' && paysCityEntry(worker) ? { ...cityEntryPrice(state) } : {};
  for (const [r, v] of Object.entries(presenceToll(state, region) ?? {}) as [
    keyof Resources,
    number,
  ][]) {
    price[r] = (price[r] ?? 0) + v;
  }
  return price;
}

/** Может ли рабочий, вставая во второй слот, вытеснить рабочих первого слота. */
function canDisplace(
  state: GameState,
  player: PlayerId,
  worker: Worker,
  occupants: readonly Worker[],
  location: LocationId,
  anyProfession: boolean,
): boolean {
  if (occupants.length === 0) return false;
  const tokens = state.locations[location].professionTokens;
  if (!anyProfession && (worker.profession === null || !tokens.includes(worker.profession))) {
    return false;
  }
  const busy = busyWorkerIds(state);
  return (
    occupants.every((o) => !busy.has(o.id)) &&
    occupants.every(
      (o) =>
        !(o.profession !== null && PROFESSIONS[o.profession].immuneToDisplacement) &&
        (state.config.rules.allowDisplaceOwnWorker || o.owner !== player),
    )
  );
}

export function isBlocked(state: GameState, location: LocationId): boolean {
  return state.blocks.some((b) => b.location === location);
}

/**
 * Варианты размещения рабочих `workers`. Лазутчик может встать в занятый первый слот (вторым),
 * Ночной охотник — в закрытый второй слот; локации Интригана закрыты для всех.
 * `freeEntry` — без платы за вход в Город и пошлины; `anyProfession` — вытеснение без совпадения
 * профессии (Костоправ, п. 139).
 */
export function placementsFor(
  state: GameState,
  player: PlayerId,
  workers: readonly Worker[],
  freeEntry = false,
  anyProfession = false,
): Placement[] {
  const out: Placement[] = [];
  for (const worker of distinctWorkers(workers)) {
    for (const location of LOCATION_ORDER) {
      if (isBlocked(state, location)) continue;
      if (!canAfford(state, player, entryPrice(state, worker, location, freeEntry))) continue;
      const slot1 = workersAt(state, location, 1);
      const slot2 = workersAt(state, location, 2);
      const base = { workerId: worker.id, location } as const;
      const infiltrates =
        worker.character === 'infiltrator' &&
        slot1.length >= SLOT_CAPACITY.first &&
        slot1.length < SLOT_CAPACITY.firstWithInfiltrator;
      if (slot1.length < SLOT_CAPACITY.first || infiltrates) {
        out.push({ ...base, slot: 1, displace: false });
      }
      const slot2Open =
        !state.locations[location].slot2Locked || worker.character === 'nightHunter';
      if (slot2.length < SLOT_CAPACITY.second && slot2Open) {
        out.push({ ...base, slot: 2, displace: false });
        if (canDisplace(state, player, worker, slot1, location, anyProfession)) {
          out.push({ ...base, slot: 2, displace: true });
        }
      }
    }
  }
  return out;
}

/** Все варианты размещения для хода игрока (без паса). */
export function placementActions(state: GameState, player: PlayerId): PlaceAction[] {
  const reserve = reserveWorkers(state, player);
  const plain = placementsFor(state, player, reserve);
  return [
    ...plain,
    ...hypocritePlacements(state, player, reserve, plain),
    ...tokenPlacements(state, player, reserve, plain),
  ].map((p) => ({ type: 'place', ...p }));
}

/**
 * Лицемер со стажем (п. 139): сменить профессию до выставления. Предлагается только там, где это
 * что-то даёт: вытеснение по новой профессии или бесплатный вход; остальное делает бесплатная смена
 * после выставления.
 */
function hypocritePlacements(
  state: GameState,
  player: PlayerId,
  reserve: readonly Worker[],
  plain: readonly Placement[],
): Placement[] {
  return reserve
    .filter(
      (w) => w.character === 'hypocrite2' && (w.seniority ?? 0) >= SENIORITY_PARAMS.hypocrite2.burn,
    )
    .flatMap((w) =>
      newProfessions(state, w).flatMap((profession) => {
        const changed = { ...w, profession };
        const savesEntry = paysCityEntry(w) && !paysCityEntry(changed);
        return placementsFor(state, player, [changed])
          .filter(
            (p) =>
              (savesEntry && LOCATIONS[p.location].region === 'city') ||
              (p.displace &&
                !plain.some((x) => x.workerId === w.id && x.location === p.location && x.displace)),
          )
          .map((p) => ({ ...p, profession }));
      }),
    );
}

/** Размещения с жетоном фракции «раз в раунд» (п. 137). */
function tokenPlacements(
  state: GameState,
  player: PlayerId,
  reserve: readonly Worker[],
  plain: readonly Placement[],
): Placement[] {
  if (state.players[player]?.faction?.tokenUsed !== false) return [];
  if (!hasFaction(state, player, 'merchants')) {
    return plain
      .filter((p) =>
        tokenPlacementUseful(state, getWorker(state, p.workerId), LOCATIONS[p.location].region),
      )
      .map((p) => ({ ...p, token: true }));
  }
  const out: Placement[] = [];
  for (const worker of distinctWorkers(reserve)) {
    for (const location of LOCATION_ORDER) {
      if (isBlocked(state, location)) continue;
      const price = entryPrice(state, worker, location, false);
      price.gold = (price.gold ?? 0) + state.config.factionSettings.dealGold;
      if (!canAfford(state, player, price)) continue;
      for (const slot of [1, 2] as const) {
        if (dealOwner(state, player, location, slot) === null) continue;
        out.push({ workerId: worker.id, location, slot, displace: false, token: true });
      }
    }
  }
  return out;
}

/** Вытеснить рабочего в госпиталь: компенсация владельцу и хуки (Аббатство, Доносчик, Мародёр). */
export function displaceWorker(
  c: Ctx,
  by: Worker,
  victim: Worker,
  location: LocationId,
  method: 'slot2' | 'executioner',
): void {
  victim.position = { kind: 'hospital' };
  loseSeniority(c, victim);
  const compensation =
    method === 'executioner' ? DISPLACEMENT.executionerCompensation : DISPLACEMENT.compensation;
  changeResources(
    c,
    victim.owner,
    { compromat: compensation },
    method === 'executioner' ? 'executioner' : 'displaced',
  );
  c.events.push({
    type: 'workerDisplaced',
    by: by.owner,
    workerId: victim.id,
    owner: victim.owner,
    location,
    method,
  });
  // П. 126: вытеснение (и Палачом) поднимает Процветание региона.
  raiseProsperity(c, LOCATIONS[location].region, PROSPERITY.perDisplacement, 'displacement');
  // OQ-33 (автор): Аббатство платит за каждого вытесненного рабочего (пара — +4).
  onDisplaced(c, location);
  onCharacterDisplaced(c, by, victim);
}

/**
 * Встать в слот: вытеснение, замок, право перехода из Ратуши-2 (п. 136). `by` — вытесняющий для
 * эффектов (при переходе — без персонажа). Возвращает слот, действие которого выполняется.
 */
export function occupySlot(
  c: Ctx,
  worker: Worker,
  a: { location: LocationId; slot: SlotIndex; displace: boolean },
  by: Worker,
): SlotIndex {
  const d = c.draft;
  // Копилка Логова не растёт, если кто-то занял его второй слот (ответ автора, 22.11).
  if (a.location === 'lair' && a.slot === 2) d.lair.slot2Taken = true;
  if (a.displace) {
    for (const victim of workersAt(d, a.location, 1)) {
      displaceWorker(c, by, victim, a.location, 'slot2');
    }
    // Вытесняющий выполняет действие второго слота, но встаёт в первый; второй слот закрывается.
    d.locations[a.location].slot2Locked = true;
  }
  worker.position = { kind: 'slot', location: a.location, slot: a.displace ? 1 : a.slot };
  if (LOCATIONS[a.location].slots[a.slot - 1]?.kind === 'transfer') worker.transfer = true;
  else delete worker.transfer;
  return a.slot;
}

/**
 * Размещение: плата за вход в Город, вытеснение (по желанию), затем по порядку
 * эффект персонажа → действие локации → эффект профессии (OQ-21).
 * `nested` — размещение внутри чужого эффекта (Комиссар): ход не передаётся.
 */
export function applyPlace(
  c: Ctx,
  player: PlayerId,
  a: Placement,
  opts: { nested?: boolean } = {},
): void {
  const d = c.draft;
  const worker = getWorker(d, a.workerId);
  const def = LOCATIONS[a.location];

  if (a.profession) {
    if (worker.character !== 'hypocrite2') throw new Error('Профессию меняет только Лицемер');
    burnSeniority(c, worker, SENIORITY_PARAMS.hypocrite2.burn);
    changeProfession(c, player, worker, a.profession);
  }

  // Вход в Город платят и при размещении Комиссаром (автор 24.11).
  if (def.region === 'city' && paysCityEntry(worker)) {
    const price = cityEntryPrice(d);
    pay(c, player, price, 'cityEntry');
    c.events.push({ type: 'cityEntryPaid', player, price });
    toTreasury(c, player, price);
  }
  // Пошлина за рабочего в регионе присутствия Правителя (п. 105).
  const toll = presenceToll(d, def.region);
  if (toll) {
    pay(c, player, toll, 'presenceToll');
    toTreasury(c, player, toll);
  }
  if (a.token) {
    const host = dealOwner(d, player, a.location, a.slot);
    if (host !== null) {
      const gold = d.config.factionSettings.dealGold;
      pay(c, player, { gold }, 'deal');
      changeResources(c, host, { gold }, 'deal');
    }
    useFactionToken(c, player, def.region);
  }
  const toPower = a.token && hasFaction(d, player, 'nobility');
  const actionSlot = occupySlot(c, worker, a, worker);
  c.events.push({
    type: 'workerPlaced',
    player,
    workerId: worker.id,
    location: a.location,
    slot: worker.position.kind === 'slot' ? worker.position.slot : a.slot,
  });
  onVisit(c, player, a.location);

  // Палач — только при размещении прямо в первый слот; переход туда вытеснением — OQ-16.
  // Автор 29.11: Палач срабатывает в любом слоте (executionerAnySlot); прежнее — только первый слот.
  const directSlot1 =
    d.config.rules.executionerAnySlot ||
    a.slot === 1 ||
    (a.displace && d.config.rules.executionerOnDisplacement);
  const context = { workerId: worker.id, location: a.location, slot: actionSlot, copy: false };
  const steps: Task[] =
    d.config.rules.effectOrder === 'free'
      ? [
          {
            t: 'chooseEffect',
            player,
            workerId: worker.id,
            remaining: effectSteps(worker, directSlot1),
            context,
            directSlot1,
            character: worker.character,
            ...(toPower ? { toPower: def.region } : {}),
          },
        ]
      : [
          { t: 'characterEffect', player, workerId: worker.id },
          ...(toPower
            ? [{ t: 'seniorityPower' as const, workerId: worker.id, region: def.region }]
            : []),
          { t: 'askLocationAction', player, context },
          { t: 'professionEffect', player, workerId: worker.id, directSlot1 },
        ];
  d.tasks.unshift(
    ...steps,
    ...(opts.nested ? [] : [{ t: 'placementTurn' as const, first: false }]),
  );
}

/**
 * Эффекты, из которых выбирают при свободном порядке. Персонаж и профессия без эффекта
 * в выбор не попадают, чтобы не плодить пустые решения.
 */
function effectSteps(worker: Worker, directSlot1: boolean): EffectStep[] {
  const steps: EffectStep[] = [];
  if (worker.character !== null) steps.push('character');
  steps.push('location');
  if (
    worker.profession === 'architect' ||
    (worker.profession === 'executioner' && directSlot1) ||
    // Лицемер (и Перевёртыш его эффектом) может сменить себе профессию на Архитектора или Палача.
    worker.character === 'hypocrite' ||
    worker.character === 'hypocrite2' ||
    worker.character === 'shapeshifter2'
  ) {
    steps.push('profession');
  }
  return steps;
}

/** Свободный порядок: варианты следующего эффекта (единственный разыгрывается сам). */
export function effectOrderOptions(state: GameState, workerId: string): EffectStep[] {
  const task = state.tasks.find((t) => t.t === 'chooseEffect' && t.workerId === workerId);
  return task?.t === 'chooseEffect' ? task.remaining : [];
}

/** Шаг свободного порядка: спросить игрока или, если эффект один, сразу его разыграть. */
export function chooseEffect(c: Ctx, task: Extract<Task, { t: 'chooseEffect' }>): void {
  if (task.remaining.length === 0) return;
  // Решение ссылается на задачу, поэтому она возвращается в очередь до выбора.
  c.draft.tasks.unshift(task);
  if (task.remaining.length === 1) {
    applyEffectOrder(c, task.workerId, task.remaining[0] as EffectStep);
    return;
  }
  c.draft.pending = { kind: 'effectOrder', player: task.player, workerId: task.workerId };
}

/** Разыграть выбранный эффект; остальные остаются в выборе. */
export function applyEffectOrder(c: Ctx, workerId: string, step: EffectStep): void {
  const d = c.draft;
  const i = d.tasks.findIndex((t) => t.t === 'chooseEffect' && t.workerId === workerId);
  const task = d.tasks[i];
  if (!task || task.t !== 'chooseEffect' || !task.remaining.includes(step)) {
    throw new Error(`Эффект ${step} рабочего ${workerId} уже разыгран`);
  }
  const rest = { ...task, remaining: task.remaining.filter((s) => s !== step) };
  const worker = getWorker(d, workerId);
  const now: Task[] = [];
  if (step === 'character') {
    // Персонаж сменился (Таверна) — новый в этом размещении не срабатывает.
    if (worker.character === task.character) {
      now.push({ t: 'characterEffect', player: task.player, workerId });
    }
    if (task.toPower) now.push({ t: 'seniorityPower', workerId, region: task.toPower });
  } else if (step === 'location') {
    now.push({ t: 'askLocationAction', player: task.player, context: task.context });
  } else {
    now.push({
      t: 'professionEffect',
      player: task.player,
      workerId,
      directSlot1: task.directSlot1,
    });
  }
  d.tasks.splice(i, 1, ...now, rest);
}

/**
 * Эффект профессии после действия локации. Профессию берём на этот момент (Лицемер мог её сменить).
 * Палач — при размещении в первый слот; Архитектор — в любом слоте (OQ-30).
 */
export function professionEffect(
  c: Ctx,
  player: PlayerId,
  workerId: string,
  directSlot1: boolean,
): void {
  const worker = getWorker(c.draft, workerId);
  if (worker.position.kind !== 'slot') return;
  if (worker.profession === 'executioner' && directSlot1) {
    c.draft.tasks.unshift({ t: 'askExecutioner', player, workerId });
  } else if (worker.profession === 'architect') {
    c.draft.tasks.unshift({ t: 'askBuild', player, source: { kind: 'architect', workerId } });
  }
}

export function applyPass(c: Ctx, player: PlayerId): void {
  const p = c.draft.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  p.passed = true;
  c.events.push({ type: 'passed', player });
  c.draft.tasks.unshift({ t: 'placementTurn', first: false });
}

/** Игрок ещё участвует в размещении: не спасовал и есть рабочие в запасе. */
export function canTakePlacementTurn(state: GameState, player: PlayerId): boolean {
  const p = state.players[player];
  return !!p && !p.passed && reserveWorkers(state, player).length > 0;
}
