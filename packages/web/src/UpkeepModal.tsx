import { priceText, upkeepCost, upkeepTier, type GameState, type Worker } from '@vampire/core';
import { PROFESSIONS, type CharacterId } from '@vampire/data';
import { useState } from 'react';
import { CharacterCard } from './CharacterCard';
import styles from './ChoiceModal.module.css';
import { profStyle } from './colors';
import { RichText } from './Icon';

export type UpkeepPlan = Readonly<Record<string, 'pay' | 'discard'>>;

/** Карты игрока, за которые он ещё платит в этом раунде, — в порядке, в котором спросит движок. */
export function upkeepWorkers(state: GameState): (Worker & { character: CharacterId })[] {
  const d = state.pending;
  if (d?.kind !== 'upkeep') return [];
  const ids = [
    d.workerId,
    ...state.tasks.flatMap((t) =>
      t.t === 'askUpkeep' && t.player === d.player ? [t.workerId] : [],
    ),
  ];
  return ids.flatMap((id) => {
    const w = state.workers.find((x) => x.id === id);
    return w?.character ? [{ ...w, character: w.character }] : [];
  });
}

/** Сколько крови останется после плана; меньше нуля — на какой-то карте крови не хватит. */
export function bloodAfter(state: GameState, plan: UpkeepPlan): number {
  const player = state.pending?.player ?? 0;
  let blood = state.players[player]?.resources.blood ?? 0;
  let least = blood;
  for (const w of upkeepWorkers(state)) {
    blood +=
      plan[w.id] === 'discard'
        ? (upkeepTier(w.character).severance.blood ?? 0)
        : -upkeepCost(state, w);
    least = Math.min(least, blood);
  }
  return Math.min(blood, least);
}

/** Содержание (автор 01.01): все карты раунда в одном окне — кликом отмечают тех, кого отпускают. */
export function UpkeepModal({
  state,
  onConfirm,
}: {
  state: GameState;
  onConfirm(plan: UpkeepPlan): void;
}) {
  const workers = upkeepWorkers(state);
  const have = state.players[state.pending?.player ?? 0]?.resources.blood ?? 0;
  // Сначала оставлены все, на кого хватает крови, — по порядку.
  const [plan, setPlan] = useState<UpkeepPlan>(() => {
    let blood = have;
    return Object.fromEntries(
      workers.map((w) => {
        const cost = upkeepCost(state, w);
        if (cost > blood) return [w.id, 'discard'];
        blood -= cost;
        return [w.id, 'pay'];
      }),
    );
  });
  const left = bloodAfter(state, plan);
  const kept = workers.filter((w) => plan[w.id] === 'pay');
  const total = kept.reduce((sum, w) => sum + upkeepCost(state, w), 0);
  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog} role="dialog" aria-label="Содержание персонажей">
        <h2 className={styles.title}>Содержание</h2>
        <div className={styles.path}>
          <RichText text={`У вас ${have} крови. Нажмите на карту, чтобы отпустить или оставить`} />
        </div>
        <div className={styles.cards}>
          {workers.map((w) => {
            const stays = plan[w.id] === 'pay';
            const cost = upkeepCost(state, w);
            const severance = priceText(upkeepTier(w.character).severance);
            return (
              <button
                key={w.id}
                type="button"
                aria-pressed={stays}
                className={`${styles.card} ${stays ? '' : styles.leaves}`}
                onClick={() => setPlan({ ...plan, [w.id]: stays ? 'discard' : 'pay' })}
              >
                <CharacterCard id={w.character} size="md" seniority={w.seniority} />
                {w.profession && (
                  <span className={styles.prof} style={profStyle(w.profession)}>
                    {PROFESSIONS[w.profession].name}
                  </span>
                )}
                <span className={styles.verdict}>
                  <b>{stays ? 'Остаётся' : 'Уходит'}</b>{' '}
                  <RichText
                    text={
                      stays ? (cost ? `−${cost} крови` : 'бесплатно') : severance && `+${severance}`
                    }
                  />
                </span>
              </button>
            );
          })}
        </div>
        <div className={`${styles.footer} ${styles.sticky}`}>
          <button
            type="button"
            className={styles.pay}
            disabled={left < 0}
            onClick={() => onConfirm(plan)}
          >
            <RichText
              text={
                left < 0
                  ? `Не хватает крови: нужно ${total}`
                  : total > 0
                    ? `Заплатить ${total} крови`
                    : 'Готово'
              }
            />
          </button>
        </div>
      </div>
    </div>
  );
}
