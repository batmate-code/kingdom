import { BOT_FACTORIES, type Bot } from '@vampire/bots';
import {
  applyAction,
  createGameWithEvents,
  findInvariantViolations,
  getLegalActions,
  getObservation,
  setPlayerNames,
  type Action,
  type CombatPlay,
  type CombatStrength,
  type GameEvent,
  type GameState,
  type PlayerId,
  type RuleToggles,
} from '@vampire/core';
import type { FactionSettings, RegionId } from '@vampire/data';
import { create } from 'zustand';
import { eventText } from './labels';
import {
  beginLesson,
  dealSeed,
  rivalMove,
  type Lesson,
  type LessonProgress,
} from './tutorial/lesson';
import { findLesson } from './tutorial/lessons';
import { inviteFrom } from './online/invite';
import type { UndoVote } from './online/protocol';
import { newKey } from './online/keys';
import { chooseInWorker } from './botClient';

/**
 * Кто сидит в кресле: человек за этим компьютером, гость по ссылке (онлайн, ходит через хоста),
 * remote — соперник на экране гостя (кто он, гость не знает) или бот по имени из BOT_FACTORIES.
 */
export type Seat = 'human' | 'guest' | 'remote' | string;

/** Онлайн, хост: комната и ключи кресел гостей (для ссылок-приглашений). */
export interface HostRoom {
  room: string;
  invites: { seat: number; key: string }[];
}

/** Онлайн, гость: своё кресло, номер снимка хоста и допустимые ходы из него. */
export interface GuestSeat {
  seat: number;
  seq: number;
  legal: Action[];
  /** Хост разрешает попросить отмену своего последнего хода. */
  canUndo: boolean;
}

interface LogLine {
  id: number;
  text: string;
}

/** Последний ход бота на поле: какие слоты (`локация:слот`) и участки (id) он занял. */
export interface LastMove {
  player: number;
  slots: string[];
  plots: string[];
}

/** Что на поле изменил ход: размещения и постройки. */
function moveMarks(events: readonly GameEvent[]): { slots: string[]; plots: string[] } {
  const slots: string[] = [];
  const plots: string[] = [];
  for (const e of events) {
    if (e.type === 'workerPlaced') slots.push(`${e.location}:${e.slot}`);
    if (e.type === 'buildingBuilt' || e.type === 'partPlaced') plots.push(e.plot);
  }
  return { slots, plots };
}

/** Итог боя региона для окна итогов: вскрытые жетоны, силы, победитель. */
export interface CombatReport {
  id: number;
  round: number;
  region: RegionId;
  plays: CombatPlay[];
  /** Силы без отступивших (как считает ядро). */
  strengths: CombatStrength[];
  winner: PlayerId | null;
  /** Правитель-участник боя (OQ-67); null — Правителя нет. */
  ruler: Extract<GameEvent, { type: 'combatResolved' }>['ruler'];
  /** 2-е место (п. 119): при ничьей за 1-е — все сильнейшие. */
  second: PlayerId[];
  /** +ПО за 1-е место там, где стоит Правитель (п. 106). */
  presenceVp?: number;
  /** Власть выполнила «Высочайшее поручение» в этом бою (пп. 145–146). */
  errand?: { player: PlayerId; prestige: number };
  /** +ПО за 1-е место по уровню Процветания региона (п. 126). */
  vp?: number;
  /** Уровень Процветания региона в момент боя (п. 128). */
  level: number;
}

/** Собрать итоги боёв из событий хода (жетоны вскрываются раньше, чем бой разрешается). */
function collectCombat(
  reports: CombatReport[],
  revealed: Partial<Record<RegionId, CombatPlay[]>>,
  round: number,
  events: readonly GameEvent[],
): { combatReports: CombatReport[]; revealed: Partial<Record<RegionId, CombatPlay[]>> } {
  let r = reports;
  let v = revealed;
  for (const e of events) {
    if (e.type === 'combatTokensRevealed') v = { ...v, [e.region]: e.plays };
    // Вариант factions: подмена жетона, откуп и «Знамя» идут после вскрытия.
    if (e.type === 'tokenSwapped' || e.type === 'shieldBribed' || e.type === 'bannerDrawn') {
      const change =
        e.type === 'tokenSwapped'
          ? { token: e.token }
          : e.type === 'shieldBribed'
            ? { bribed: true as const }
            : { banner: e.strength };
      const plays = (v[e.region] ?? []).map((p) =>
        p.player === e.player ? { ...p, ...change } : p,
      );
      v = { ...v, [e.region]: plays };
    }
    // Событие идёт сразу после combatResolved своего региона — дописываем в последний отчёт.
    const last = r[r.length - 1];
    if (e.type === 'presenceVp' && last?.region === e.region && last.round === round) {
      r = [...r.slice(0, -1), { ...last, presenceVp: e.vp }];
    }
    if (e.type === 'prestigeChanged' && e.reason === 'errand' && last?.round === round) {
      r = [...r.slice(0, -1), { ...last, errand: { player: e.player, prestige: e.to - e.from } }];
    }
    if (e.type === 'vpGained' && e.reason === 'battle' && last?.round === round) {
      r = [...r.slice(0, -1), { ...last, vp: e.vp }];
    }
    if (e.type === 'combatResolved' && (e.strengths.length > 0 || e.ruler)) {
      r = [
        ...r,
        {
          id: reportId++,
          round,
          region: e.region,
          plays: v[e.region] ?? [],
          strengths: e.strengths,
          winner: e.winner,
          second: e.second ?? [],
          ruler: e.ruler,
          level: e.level ?? 1,
        },
      ];
    }
    if (e.type === 'roundStarted') v = {};
  }
  return { combatReports: r, revealed: v };
}

/** Снимок до хода: к нему возвращает отмена. */
interface Snapshot {
  state: GameState;
  log: LogLine[];
  combatReports: CombatReport[];
  revealed: Partial<Record<RegionId, CombatPlay[]>>;
  /** Место в уроке: отмена хода возвращает и реплику. */
  lesson?: LessonProgress | null;
  /** Чей был ход: отмена откатывает до последнего хода человека. */
  byHuman: boolean;
  /** Кресло, которое ходило (онлайн: какой ход отменяет просьба игрока). */
  actor?: number | null;
}

/**
 * Онлайн-отмена: индекс снимка перед последним ходом кресла `seat` (-1 — такого хода нет или
 * история старая, без кресел ходов). Ходы после него откатываются тоже — с согласия всех.
 */
export function undoIndex(history: readonly Snapshot[], seat: number): number {
  for (let i = history.length - 1; i >= 0; i--) {
    const actor = history[i]!.actor;
    if (actor === undefined || actor === null) return -1;
    if (actor === seat && !isFollowUp(history[i]!, history[i - 1])) return i;
  }
  return -1;
}

/**
 * Продолжение выбора, сделанного одним нажатием (автор 01.01): клетка детали, содержание следующей
 * карты. Отмена возвращает сразу к началу такого выбора.
 */
const isFollowUp = ({ state: { pending } }: Snapshot, before: Snapshot | undefined) =>
  pending?.kind === 'takePart' ||
  (pending?.kind === 'upkeep' &&
    before?.state.pending?.kind === 'upkeep' &&
    before.state.pending.player === pending.player);

export type { UndoVote } from './online/protocol';

interface SeatBot {
  bot: Bot;
  seat: string;
  seed: number;
}

function makeBot(seat: string, seed: number): SeatBot | null {
  const bot = BOT_FACTORIES[seat]?.(seed);
  return bot ? { bot, seat, seed } : null;
}

/** Партия, для которой бот уже думает в фоне: повторный вызов не запускает второй расчёт. */
let thinkingFor: GameState | null = null;

interface GameStore {
  state: GameState | null;
  history: Snapshot[];
  seats: Seat[];
  /** Боты по креслам: сам бот (для расчёта на месте) и имя с зерном — для фонового потока. */
  bots: (SeatBot | null)[];
  log: LogLine[];
  error: string | null;
  /** Последний ход бота с размещением или постройкой — подсвечивается на поле. */
  lastMove: LastMove | null;
  /** Итоги боёв партии по порядку; окно показывает ещё не просмотренные. */
  combatReports: CombatReport[];
  /** Вскрытые жетоны боёв, которые ещё не разрешились. */
  revealed: Partial<Record<RegionId, CombatPlay[]>>;
  /** События последнего хода для тостов (у хоста — каждый ход, у гостя — каждый снимок). */
  feed: { id: number; events: GameEvent[] } | null;
  /** Растёт с каждым ходом; события этого хода — для рассылки гостям (online/connect.ts). */
  version: number;
  lastEvents: GameEvent[];
  /** Идёт урок (null — обычная партия). */
  lesson: LessonProgress | null;
  startLesson(lesson: Lesson): void;
  setLesson(lesson: LessonProgress | null): void;
  /** Онлайн, хост: комната (null — партия только за этим компьютером). */
  hostRoom: HostRoom | null;
  /** Онлайн, гость: своё кресло (null — не гость). state у гостя — determinize снимка. */
  guest: GuestSeat | null;
  /** Онлайн, гость: отправить ход хосту (ставит online/connect.ts). */
  sendAction: ((action: Action) => void) | null;
  /** Онлайн, гость: попросить хоста отменить свой последний ход / ответить на просьбу. */
  sendUndo: (() => void) | null;
  sendUndoVote: ((id: number, accept: boolean) => void) | null;
  /** Онлайн: идущая просьба отменить ход (у хоста — с индексом снимка, у гостя — копия). */
  undoVote: (UndoVote & { index: number }) | null;
  /** Хост: можно ли креслу попросить отмену и сама просьба. */
  canRequestUndo(seat: number): boolean;
  requestUndo(seat: number): boolean;
  /** Хост: ответ кресел на просьбу (отказ любого — просьба снята; согласились все — откат). */
  voteUndo(seats: readonly number[], id: number, accept: boolean): void;
  /** Ответ на просьбу с этого экрана (хост — за своих людей, гость — через хоста). */
  answerUndo(accept: boolean): void;
  start(
    seats: Seat[],
    seed: number,
    rules?: Partial<RuleToggles>,
    names?: string[],
    factionSettings?: Partial<FactionSettings>,
  ): void;
  /** Онлайн, гость: принять снимок хоста (уже в виде полного состояния) и его события. */
  loadSnapshot(state: GameState, events: readonly GameEvent[], guest: GuestSeat): void;
  act(action: Action, byHuman?: boolean): void;
  /** Отменить последний ход человека (и ходы ботов после него). */
  undo(): void;
  /** Откатить один любой ход (выход с экрана ошибки). */
  back(): void;
  canUndo(): boolean;
  /** Ход бота, если сейчас его очередь. Возвращает true, если ход сделан. */
  botStep(): boolean;
  reset(): void;
}

let lineId = 0;
let reportId = 0;
let undoVoteId = 0;
let feedId = 0;

/** Откат партии хоста к снимку истории (после согласия всех на отмену). */
function rollback(index: number): void {
  const { history, version } = useGame.getState();
  const snap = history[index];
  if (!snap) return;
  useGame.setState({
    state: snap.state,
    log: snap.log,
    combatReports: snap.combatReports,
    revealed: snap.revealed,
    history: history.slice(0, index),
    error: null,
    lastMove: null,
    undoVote: null,
    // Новая версия — гости получат снимок отменённой партии.
    version: version + 1,
    lastEvents: [],
  });
}
const MAX_LOG = 400;
const MAX_HISTORY = 500;

function appendLog(log: LogLine[], state: GameState, events: readonly GameEvent[]): LogLine[] {
  const lines = events.flatMap((e) => {
    const text = eventText(state, e);
    return text ? [{ id: lineId++, text }] : [];
  });
  return [...log, ...lines].slice(-MAX_LOG);
}

export const useGame = create<GameStore>((set, get) => ({
  state: null,
  history: [],
  seats: [],
  bots: [],
  log: [],
  error: null,
  lastMove: null,
  combatReports: [],
  revealed: {},
  feed: null,
  version: 0,
  lastEvents: [],
  lesson: null,
  hostRoom: null,
  guest: null,
  sendAction: null,
  sendUndo: null,
  sendUndoVote: null,
  undoVote: null,

  startLesson(lesson) {
    get().start([...lesson.seats], dealSeed(lesson), lesson.rules);
    set({ lesson: beginLesson(lesson.id) });
  },

  setLesson(lesson) {
    set({ lesson });
  },

  start(seats, seed, rules = {}, names = [], factionSettings = {}) {
    // Журнал начала партии уже с именами.
    setPlayerNames(names);
    const { state, events } = createGameWithEvents(
      { playerCount: seats.length, rules, playerNames: names, factionSettings },
      seed,
    );
    const bots = seats.map((seat, i) => (seat === 'human' ? null : makeBot(seat, seed * 31 + i)));
    const invites = seats.flatMap((seat, i) =>
      seat === 'guest' ? [{ seat: i, key: newKey() }] : [],
    );
    set({
      state,
      seats,
      bots,
      log: appendLog([], state, events),
      error: null,
      history: [],
      lastMove: null,
      combatReports: [],
      revealed: {},
      version: get().version + 1,
      lastEvents: events,
      lesson: null,
      hostRoom: invites.length > 0 ? { room: newKey(), invites } : null,
      guest: null,
      sendAction: null,
      sendUndo: null,
    });
  },

  loadSnapshot(state, events, guest) {
    const { log, combatReports, revealed } = get();
    const marks = moveMarks(events);
    const actor = get().state?.pending?.player;
    set({
      state,
      guest,
      // Своё кресло — человек; кто в остальных (люди или боты хоста), гость не знает: remote.
      seats: state.players.map((_, i) => (i === guest.seat ? 'human' : 'remote')),
      log: appendLog(log, state, events),
      ...collectCombat(combatReports, revealed, state.round, events),
      ...(events.length > 0 ? { feed: { id: feedId++, events: [...events] } } : {}),
      ...(marks.slots.length + marks.plots.length > 0 && actor !== undefined && actor !== guest.seat
        ? { lastMove: { player: actor, ...marks } }
        : {}),
      error: null,
    });
  },

  act(action, byHuman = true) {
    const { state, log, history, combatReports, revealed, lesson, sendAction } = get();
    if (!state) return;
    // Гость: ход уходит хосту, партия обновится его снимком.
    if (sendAction) {
      sendAction(action);
      return;
    }
    try {
      const r = applyAction(state, action);
      const actor = state.pending?.player;
      // Новый ход снимает просьбу об отмене: откатилось бы не то, о чём спрашивали.
      if (get().undoVote) set({ undoVote: null });
      const marks = moveMarks(r.events);
      const moved = marks.slots.length + marks.plots.length > 0;
      set({
        ...(moved && !byHuman && actor !== undefined
          ? { lastMove: { player: actor, ...marks } }
          : {}),
        state: r.state,
        log: appendLog(log, r.state, r.events),
        error: null,
        ...collectCombat(combatReports, revealed, state.round, r.events),
        history: [
          ...history,
          { state, log, byHuman, combatReports, revealed, lesson, actor: actor ?? null },
        ].slice(-MAX_HISTORY),
        version: get().version + 1,
        lastEvents: r.events,
        feed: { id: feedId++, events: r.events },
      });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  botStep() {
    const { state, bots } = get();
    const player = state?.pending?.player;
    if (!state || player === undefined) return false;
    const seatBot = bots[player];
    if (!seatBot) return false;
    // Уже думает над этой позицией — второй расчёт не нужен.
    if (thinkingFor === state) return true;
    const observation = getObservation(state, player);
    const legal = getLegalActions(state);
    // Урок: соперники ходят по его сценарию, пока он не кончился.
    const { lesson } = get();
    const course = findLesson(lesson?.id);
    const scripted = course && lesson ? rivalMove(course, lesson, player, legal) : null;
    if (scripted) {
      get().act(scripted.action, false);
      set({ lesson: scripted.at });
      return true;
    }
    // Браузер: бот думает в фоновом потоке, страница не замирает (поле двигается и зумится).
    const remote = chooseInWorker(seatBot.seat, seatBot.seed, observation, legal);
    if (remote) {
      thinkingFor = state;
      void remote.then((action) => {
        if (thinkingFor === state) thinkingFor = null;
        // Пока бот думал, партия могла измениться (отмена, новая партия) — ход уже не к месту.
        if (!action || get().state !== state) return;
        get().act(action, false);
      });
      return true;
    }
    get().act(seatBot.bot.chooseAction(observation, legal), false);
    return true;
  },

  canRequestUndo(seat) {
    const { history, undoVote } = get();
    return undoVote === null && undoIndex(history, seat) >= 0;
  },

  requestUndo(seat) {
    const { history, log, seats, undoVote, version } = get();
    const index = undoIndex(history, seat);
    const snap = history[index];
    if (undoVote || !snap) return false;
    // Согласиться должны все живые игроки, кроме попросившего: люди за экраном хоста и гости.
    const need = seats.flatMap((s, i) =>
      i !== seat && (s === 'human' || s === 'guest') ? [i] : [],
    );
    if (need.length === 0) {
      rollback(index);
      return true;
    }
    const vote = {
      id: undoVoteId++,
      requester: seat,
      lines: log.slice(snap.log.length).map((l) => l.text),
      need,
      approved: [],
      index,
    };
    set({ undoVote: vote, version: version + 1, lastEvents: [] });
    return true;
  },

  voteUndo(voters, id, accept) {
    const { undoVote, version } = get();
    if (!undoVote || undoVote.id !== id) return;
    const relevant = voters.filter((v) => undoVote.need.includes(v) || v === undoVote.requester);
    if (relevant.length === 0) return;
    if (!accept) {
      set({ undoVote: null, version: version + 1, lastEvents: [] });
      return;
    }
    const approved = [...new Set([...undoVote.approved, ...relevant])].filter((v) =>
      undoVote.need.includes(v),
    );
    if (undoVote.need.every((n) => approved.includes(n))) {
      rollback(undoVote.index);
      return;
    }
    set({ undoVote: { ...undoVote, approved }, version: version + 1, lastEvents: [] });
  },

  answerUndo(accept) {
    const { guest, undoVote, sendUndoVote, seats } = get();
    if (!undoVote) return;
    if (guest) sendUndoVote?.(undoVote.id, accept);
    else get().voteUndo([...localSeats(seats)], undoVote.id, accept);
  },

  undo() {
    const { hostRoom, guest, sendUndo, seats } = get();
    // Онлайн: просьба отменить свой последний ход — откат после согласия всех игроков.
    if (guest) {
      if (guest.canUndo) sendUndo?.();
      return;
    }
    if (hostRoom) {
      // Из людей за экраном хоста — тот, кто ходил последним.
      const mine = localSeats(seats);
      const last = [...get().history].reverse().find((h) => h.actor != null && mine.has(h.actor));
      if (last?.actor != null) get().requestUndo(last.actor);
      return;
    }
    const history = [...get().history];
    while (history.length > 0) {
      const snap = history.pop()!;
      if (snap.byHuman && !isFollowUp(snap, history.at(-1))) {
        set({
          state: snap.state,
          log: snap.log,
          combatReports: snap.combatReports,
          revealed: snap.revealed,
          lesson: snap.lesson ?? null,
          history,
          error: null,
        });
        return;
      }
    }
  },

  back() {
    const history = [...get().history];
    const snap = history.pop();
    if (!snap) return;
    set({
      state: snap.state,
      log: snap.log,
      combatReports: snap.combatReports,
      revealed: snap.revealed,
      lesson: snap.lesson ?? null,
      history,
      error: null,
    });
  },

  canUndo() {
    const { hostRoom, guest, seats, undoVote } = get();
    if (undoVote) return false;
    if (guest) return guest.canUndo;
    if (hostRoom) return [...localSeats(seats)].some((s) => get().canRequestUndo(s));
    return get().history.some((h) => h.byHuman);
  },

  reset() {
    set({
      state: null,
      seats: [],
      bots: [],
      log: [],
      error: null,
      history: [],
      lastMove: null,
      combatReports: [],
      revealed: {},
      lastEvents: [],
      lesson: null,
      hostRoom: null,
      guest: null,
      sendAction: null,
      sendUndo: null,
      sendUndoVote: null,
      undoVote: null,
    });
  },
}));

/** Кресла людей за этим экраном. */
function localSeats(seats: readonly Seat[]): Set<number> {
  return new Set(seats.flatMap((s, i) => (s === 'human' ? [i] : [])));
}

/**
 * Партия сохраняется в localStorage после каждого хода: после обновления страницы или ошибки
 * она продолжается с того же места. Боты пересоздаются по имени кресла.
 */
const SAVE_KEY = 'vampire-game-save';
/**
 * Версия формата сохранения: поднимать, когда меняется форма состояния партии или store, — старые
 * сохранения тогда отбрасываются (партия начинается с экрана настройки, а не падает).
 */
const SAVE_VERSION = 24; // 24: Перевёртыш за 3 крови, Пустышка Знати 1 престиж (пп. 143–144); 23: правки 13 карт (п. 142), стаж при вытеснении цел (п. 141); 22: Ренегат и Звездочёт (п. 140); 21: колода со стажем (п. 139); 20: Ратуша и вариант factions (пп. 136–137); 19: пороги Процветания снова 0/5/10 (п. 135); 18: п. 134 (Склеп, пороги, Канцелярия, выкуп, сброс жетонов); 17: Комиссариат-2 за руду, награды-лесенка (пп. 131–133); 16: без права стройки за бой (п. 129); 15: награды за бой по уровням (п. 128); 14: Процветание вместо влияния (п. 126); 13: Интрига (п. 125); 12: Правитель в одном регионе (п. 123); 11: компромат (п. 122); 10: Комиссариат возвращает всех (п. 121); 9: колода из 17 указов (пп. 119–120), награда за 2-е место; 8: колода из 10 указов, цель указа (OQ-68); 7: Правитель и указы (v3); 6: 6: без второго ресурса и квестов; 5: без обратных треков и центральных зданий (v3); 4: пары профессий на локациях (professionTokens)

/** Страница открыта по ссылке-приглашению (онлайн-гость). */
function isGuestPage(): boolean {
  return typeof window !== 'undefined' && inviteFrom(window.location) !== null;
}
const SAVE_HISTORY = 40;

try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const saved = JSON.parse(raw) as Pick<
      GameStore,
      'state' | 'seats' | 'log' | 'history' | 'combatReports' | 'revealed' | 'hostRoom'
    > & { saveVersion?: number; version?: number; lesson?: LessonProgress | null };
    // Сохранение подходит, если формат той же версии и партия цела по инвариантам ядра (правила
    // могли поменяться с тех пор, как её сохранили).
    const compatible =
      saved.saveVersion === SAVE_VERSION &&
      saved.state !== null &&
      findInvariantViolations(saved.state).length === 0;
    // Гость по ссылке не подхватывает своё сохранение: его партия — у хоста.
    if (compatible && saved.state && !isGuestPage()) {
      const bots = saved.seats.map((seat, i) =>
        seat === 'human' ? null : makeBot(seat, saved.state!.round * 31 + i),
      );
      // Счётчики id продолжаются после перезагрузки: иначе новые итоги боёв получат id уже
      // просмотренных и окно итогов их не покажет.
      reportId = Math.max(reportId, ...saved.combatReports.map((r) => r.id + 1));
      lineId = Math.max(lineId, ...saved.log.map((l) => l.id + 1));
      useGame.setState({
        ...saved,
        hostRoom: saved.hostRoom ?? null,
        lesson: saved.lesson ?? null,
        // Номер версии продолжается после перезагрузки: по нему хост нумерует снимки для гостей,
        // а гость отбрасывает снимки с меньшим номером.
        version: typeof saved.version === 'number' ? saved.version : 0,
        bots,
        error: null,
        lastMove: null,
      });
    }
  }
} catch {
  // Испорченное сохранение — начинаем с экрана настройки.
}

useGame.subscribe((s) => {
  try {
    // Гость не сохраняет и не стирает сохранение: его партия — у хоста (и сохранение этого
    // браузера может принадлежать вкладке хоста).
    if (s.guest || isGuestPage()) return;
    if (!s.state) {
      localStorage.removeItem(SAVE_KEY);
      return;
    }
    const { state, seats, log, combatReports, revealed, lesson, hostRoom, version } = s;
    const history = s.history.slice(-SAVE_HISTORY);
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        saveVersion: SAVE_VERSION,
        state,
        seats,
        log,
        history,
        combatReports,
        revealed,
        lesson,
        hostRoom: hostRoom ?? null,
        version,
      }),
    );
  } catch {
    // Нет места или нет доступа — играем без сохранения.
  }
});

// Имена игроков партии (config.playerNames) — во все подписи «Игрок N»: хост, гость, загрузка.
const syncNames = (state: GameState | null) => setPlayerNames(state?.config.playerNames ?? []);
// Сохранённая партия загружается раньше подписки — имена берутся сразу.
syncNames(useGame.getState().state);
useGame.subscribe((s, prev) => {
  if (s.state?.config !== prev.state?.config) syncNames(s.state);
});
