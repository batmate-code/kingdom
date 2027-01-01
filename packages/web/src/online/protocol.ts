import type { Action, GameEvent, Observation } from '@vampire/core';

/**
 * Протокол онлайн-партии (docs/online-plan.md). Хост держит партию; гость шлёт только ходы и
 * получает полные снимки своего наблюдения. Каждое сообщение — простой JSON.
 */

/** Версия протокола: при расхождении гость видит «обновите страницу». */
export const PROTOCOL_VERSION = 27; // 27: ничья в бою, Процветание от прихода Правителя, Латник, Гонец, Могильщик (пп. 164–168); 26: локации и выкуп жетонов боя (пп. 161–163); 25: созвездия 3 × 3 (п. 160); 24: созвездия «Казны» и «Права вето», «Свои люди» без награды за 2-е (п. 158); 23: цены деталей (п. 157), «Родословная» до нового стажа (п. 155); 22: «Свои люди» на выбор, взрыв Ренегата, без лимита зданий (пп. 149–152); 21: «Залог» (п. 148); 20: «Стаж в бой», «Статус обязывает», «Знамя», Звездочёт, Могильщик (п. 147); 19: «Высочайшее поручение» +3 престижа (п. 146); 17: Перевёртыш за 3 крови, Пустышка Знати 1 престиж (пп. 143–144); 16: правки 13 карт (п. 142); 15: Ренегат и Звездочёт (п. 140); 14: колода со стажем (п. 139); 13: Ратуша и вариант factions (пп. 136–137); 12: пороги Процветания 0/5/10 (п. 135); 11: п. 134, событие buildSkipped; 10: пп. 131–133; 9: без права стройки за бой (п. 129); 8: награды за бой по уровням (п. 128); 7: Процветание вместо влияния (п. 126); 6: компромат в ресурсах (п. 122)

/**
 * Метка сборки (vite.config.ts: define). Хост и гость должны играть одной сборкой — иначе правила
 * у них разные. В тестах и без метки — 'dev'.
 */
export const BUILD_ID: string = import.meta.env.VITE_BUILD_ID ?? 'dev';

/** Проверка связи: обе стороны шлют сообщение не реже, чем раз в HEARTBEAT_MS. */
export const HEARTBEAT_MS = 2000;
/** Тишина дольше LINK_TIMEOUT_MS — связь считается оборванной и закрывается. */
export const LINK_TIMEOUT_MS = 7000;
/** Гость повторяет hello, пока не получит первый снимок (хост мог ещё не открыть комнату). */
export const HELLO_RETRY_MS = 1000;

/** Длина ключа кресла (newKey: 16 байт в hex); длиннее — заведомо не наш. */
const MAX_KEY_LENGTH = 64;

/**
 * Просьба отменить ход (решение автора 23.11 — отмену подтверждают все игроки): кто просит,
 * что откатится (строки журнала), кто должен согласиться и кто уже согласился.
 */
export interface UndoVote {
  id: number;
  requester: number;
  lines: string[];
  need: number[];
  approved: number[];
}

/** Гость → хост. */
export type GuestMessage =
  /** Представиться: ключ кресла из ссылки-приглашения и версия протокола. */
  | { type: 'hello'; seatKey: string; protocol: number; build: string }
  /** Сделать ход; seq — номер снимка, на котором гость выбирал ход. */
  | { type: 'act'; seq: number; action: Action }
  /** Проверка связи. */
  | { type: 'ping' }
  /** Попросить отменить свой последний ход (seq — снимок, на котором гость нажал «отменить»). */
  | { type: 'undo'; seq: number }
  /** Ответ на просьбу об отмене id: согласен или нет. */
  | { type: 'undoVote'; id: number; accept: boolean };

/** Хост → гость. */
export type HostMessage =
  /**
   * Снимок: наблюдение гостя, его допустимые ходы (пусто, если ходит не он) и события с
   * прошлого снимка, уже отфильтрованные eventsFor для этого кресла.
   */
  | {
      type: 'snapshot';
      seq: number;
      seat: number;
      observation: Observation;
      legal: Action[];
      events: GameEvent[];
      /** Можно ли гостю попросить отмену своего последнего хода. */
      canUndo: boolean;
      /** Идущая просьба об отмене (null — нет). */
      undoVote: UndoVote | null;
    }
  /** Отказ: неверный ключ, чужая версия, устаревший или недопустимый ход. */
  | { type: 'reject'; reason: RejectReason; message: string }
  /** Ответ на проверку связи. */
  | { type: 'pong' };

export type RejectReason =
  | 'badKey'
  | 'protocol'
  | 'stale'
  | 'notYourTurn'
  | 'illegal'
  | 'notJoined'
  | 'alreadyJoined'
  | 'failed'
  | 'cannotUndo';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Разбор сообщения гостя (данные из сети не доверенные — проверяем форму). */
export function parseGuestMessage(raw: unknown): GuestMessage | null {
  if (!isObject(raw)) return null;
  if (
    raw.type === 'hello' &&
    typeof raw.seatKey === 'string' &&
    raw.seatKey.length <= MAX_KEY_LENGTH &&
    Number.isInteger(raw.protocol)
  ) {
    const build = typeof raw.build === 'string' ? raw.build.slice(0, MAX_KEY_LENGTH) : '';
    return { type: 'hello', seatKey: raw.seatKey, protocol: Number(raw.protocol), build };
  }
  if (raw.type === 'act' && Number.isInteger(raw.seq) && isObject(raw.action)) {
    // Форму самого хода проверяет хост: применяется только совпавший ход из допустимых.
    return { type: 'act', seq: Number(raw.seq), action: raw.action as Action };
  }
  if (raw.type === 'ping') return { type: 'ping' };
  if (raw.type === 'undo' && Number.isInteger(raw.seq))
    return { type: 'undo', seq: Number(raw.seq) };
  if (raw.type === 'undoVote' && Number.isInteger(raw.id) && typeof raw.accept === 'boolean') {
    return { type: 'undoVote', id: Number(raw.id), accept: raw.accept };
  }
  return null;
}

/** Разбор сообщения хоста. Хост доверенный, но битый снимок не должен ронять экран гостя. */
export function parseHostMessage(raw: unknown): HostMessage | null {
  if (!isObject(raw)) return null;
  if (raw.type === 'pong') return { type: 'pong' };
  if (raw.type === 'reject' && typeof raw.reason === 'string' && typeof raw.message === 'string') {
    return raw as HostMessage;
  }
  if (
    raw.type === 'snapshot' &&
    Number.isInteger(raw.seq) &&
    Number.isInteger(raw.seat) &&
    isObject(raw.observation) &&
    Array.isArray(raw.legal) &&
    Array.isArray(raw.events)
  ) {
    return raw as HostMessage;
  }
  return null;
}

/** JSON с ключами по алфавиту: одинаковые ходы дают одну строку при любом порядке полей. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isObject(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Сравнение ходов: ход гостя допустим, только если совпадает с одним из допустимых. */
export const sameAction = (a: Action, b: Action): boolean => canonical(a) === canonical(b);
