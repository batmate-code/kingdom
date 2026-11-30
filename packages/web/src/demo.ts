/**
 * Демо-состояния для проверки экранов (только dev-сборка): `?demo=quests` — конец партии,
 * раскладка квестов компромата, в руке квест с выполненным II, квест с выполненным I и пустые карты.
 */
import {
  applyAction,
  createGame,
  getLegalActions,
  questCard,
  questConditionMet,
  type GameState,
} from '@vampire/core';

export function demoState(name: string | null): GameState | null {
  if (name !== 'quests') return null;
  let s = createGame({ playerCount: 3 }, 77);
  // Партия «первым непасом» до раскладки квестов первого игрока.
  while (s.pending && !(s.pending.kind === 'questScoring' && s.pending.player === 0)) {
    const legal = getLegalActions(s);
    const a = legal.find((x) => x.type !== 'pass') ?? legal[0];
    if (!a) return null;
    s = applyAction(s, a).state;
  }
  // Состояние — чистый JSON: копия правится напрямую.
  const d = structuredClone(s);
  const q = d.quests;
  const p = d.players[0];
  if (!q || !p) return null;
  const all = [...q.deck, ...(q.hands[0] ?? [])];
  const met = (id: string) => questCard(id).tiers.map((t) => questConditionMet(d, 0, t.condition));
  const hand = [
    ...all.filter((id) => met(id)[1]).slice(0, 1),
    ...all.filter((id) => met(id)[0] && !met(id)[1]).slice(0, 2),
    ...all.filter((id) => !met(id).some(Boolean)).slice(0, 3),
  ];
  q.deck = all.filter((id) => !hand.includes(id));
  q.hands[0] = hand;
  p.resources.compromat = hand.length;
  return d;
}
