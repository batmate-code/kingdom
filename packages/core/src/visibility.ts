import type { Decision, GameEvent, PlayerId } from './types';

/**
 * Видимость событий для зрителя (онлайн-режим: хост шлёт гостю только то, что тот вправе знать).
 *
 * public — событие открыто всем; own — только участнику события (поле player); hidden — никому.
 * Таблица исчерпывающая: новый тип события не скомпилируется, пока для него не решено, видно ли
 * оно. Сейчас все события открыты: жетон боя до вскрытия передаётся без вида жетона
 * (combatTokenPlayed), колода раскрывается только выкладкой на драфт.
 */
export type Visibility = 'public' | 'own' | 'hidden';

/** Таблица видимости: для каждого типа события — кому оно открыто. */
export type VisibilityTable = Record<GameEvent['type'], Visibility>;

const EVENT_VISIBILITY: VisibilityTable = {
  roundStarted: 'public',
  professionTokensDealt: 'public',
  workerPlaced: 'public',
  cityEntryPaid: 'public',
  workerDisplaced: 'public',
  passed: 'public',
  locationActionResolved: 'public',
  resourcesChanged: 'public',
  prosperityRaised: 'public',
  vpGained: 'public',
  tokensRecalled: 'public',
  workerMoved: 'public',
  garrisonDeployed: 'public',
  buildingBuilt: 'public',
  buildSkipped: 'public',
  buildDeclined: 'public',
  partPlaced: 'public',
  partBurned: 'public',
  partMoved: 'public',
  pledged: 'public',
  pledgeSpent: 'public',
  upgradeOpened: 'public',
  factionTokenUsed: 'public',
  tokenSwapped: 'public',
  shieldBribed: 'public',
  bannerDrawn: 'public',
  ownPeopleChosen: 'public',
  seniorityChanged: 'public',
  // Число жетона в событии не передаётся — его видит только подсмотревший в своём наблюдении.
  rulerTokenPeeked: 'public',
  rulerTokenDropped: 'public',
  tokensRearmed: 'public',
  prestigeChanged: 'public',
  characterTriggered: 'public',
  characterChoice: 'public',
  locationBlocked: 'public',
  locationUnblocked: 'public',
  professionChanged: 'public',
  workerReturned: 'public',
  commissariatTaken: 'public',
  combatTokenPlayed: 'public',
  combatTokensRevealed: 'public',
  ambushCaught: 'public',
  combatTokensRefreshed: 'public',
  combatResolved: 'public',
  draftOffered: 'public',
  draftPicked: 'public',
  workerUpgraded: 'public',
  pairDiscarded: 'public',
  upkeepPaid: 'public',
  tavernSwapped: 'public',
  roundEnded: 'public',
  rulerVp: 'public',
  rulerWon: 'public',
  decreeRevealed: 'public',
  presenceVp: 'public',
  gameOver: 'public',
};

/** Видимость события данного типа (для тестов и проверок протокола). */
export function eventVisibility(type: GameEvent['type']): Visibility {
  return EVENT_VISIBILITY[type];
}

/**
 * Фильтр по таблице (отдельно — чтобы проверять ветки own/hidden на искусственной таблице).
 * own: событие видно только игроку из поля player; у события без player — никому.
 */
export function filterEvents(
  events: readonly GameEvent[],
  viewer: PlayerId,
  table: VisibilityTable,
): GameEvent[] {
  return events.filter((e) => {
    const v = table[e.type];
    if (v === 'public') return true;
    if (v === 'own') return 'player' in e && e.player === viewer;
    return false;
  });
}

/** События, которые зритель вправе увидеть (в том же порядке). */
export function eventsFor(events: readonly GameEvent[], viewer: PlayerId): GameEvent[] {
  return filterEvents(events, viewer, EVENT_VISIBILITY);
}

/**
 * Решения, где примерка хода (предпросмотр итога в интерфейсе) раскрыла бы скрытое: исход
 * зависит от жетонов боя соперников. Таблица исчерпывающая — новое решение не скомпилируется,
 * пока не решено, можно ли показывать его итог заранее.
 */
const PREVIEW_HIDES_INFO: Record<Decision['kind'], boolean> = {
  draftPick: false,
  upgrade: false,
  placement: false,
  effectOrder: false,
  character: false,
  locationAction: false,
  transfer: false,
  executioner: false,
  build: false,
  upkeep: false,
  combatToken: true,
  rearm: false,
  takePart: false,
  movePart: false,
  pledge: false,
  constellation: false,
  battleReward: false,
  // Жетоны уже вскрыты, но итог боя зависит от закрытого жетона Правителя.
  swapToken: true,
  bribe: true,
  ownPeople: true,
  burnSeniority: false,
  retreat: true,
  spyMove: true,
  // Решение принимается до вскрытия жетонов боя: итог зависит от скрытого.
  garrison: true,
};

/** Можно ли показывать итог хода в этом решении заранее (false — раскрыло бы скрытое). */
export function previewHidesInfo(kind: Decision['kind']): boolean {
  return PREVIEW_HIDES_INFO[kind];
}
