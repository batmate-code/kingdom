import {
  questCard,
  questConditionMet,
  questLevel,
  questReward,
  questTierReached,
  type Action,
  type GameState,
} from '@vampire/core';
import { QUEST_UPGRADE_COST, type QuestReward, type QuestTier } from '@vampire/data';
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { QuestCardFace, QuestRewardIcons } from './SidePanel';
import styles from './QuestScoringModal.module.css';

type Scoring = Extract<Action, { type: 'questScoring' }>;

const ROMAN = ['', 'I', 'II', 'III'] as const;
/** Сколько карт вложить ради уровня: I — 0, II и III — QUEST_UPGRADE_COST. */
const COST: Record<QuestTier, number> = {
  1: 0,
  2: QUEST_UPGRADE_COST[2],
  3: QUEST_UPGRADE_COST[3],
};

/**
 * Раскладка квестов компромата в конце партии (автор 30.11) по шагам: 1) карта квеста из руки,
 * 2) уровень награды из выполненных, на которые хватает карт, 3) какими картами его оплатить.
 * Повторяется, пока есть квесты. В движок уходят те же ходы: «выложить квест» и «вложить карту».
 */
export function QuestScoringModal({
  state,
  player,
  legal,
  onPick,
}: {
  state: GameState;
  player: number;
  legal: readonly Action[];
  onPick(action: Action): void;
}) {
  const [quest, setQuest] = useState<string | null>(null);
  const [tier, setTier] = useState<QuestTier | null>(null);
  const [spend, setSpend] = useState<string[]>([]);
  const reset = () => {
    setQuest(null);
    setTier(null);
    setSpend([]);
  };
  // Новое состояние (ход сделан) — выбор начинается заново.
  useEffect(() => {
    setQuest(null);
    setTier(null);
    setSpend([]);
  }, [state]);

  const moves = legal.filter((a): a is Scoring => a.type === 'questScoring');
  const scored = state.quests?.scored[player] ?? [];
  const free = moves.flatMap((a) => (a.op === 'quest' ? [a.card] : []));
  const done = moves.find((a) => a.op === 'done');
  const metTiers = (id: string) =>
    questCard(id).tiers.flatMap((t, k) =>
      questConditionMet(state, player, t.condition) ? [(k + 1) as QuestTier] : [],
    );

  const total = scored.reduce<Required<QuestReward>>(
    (sum, s) => {
      const t = questTierReached(state, player, s);
      if (t === 0) return sum;
      const r = questReward(s.quest, t);
      return { prestige: sum.prestige + (r.prestige ?? 0), vp: sum.vp + (r.vp ?? 0) };
    },
    { prestige: 0, vp: 0 },
  );

  const need = tier ? COST[tier] : 0;
  const others = free.filter((id) => id !== quest);
  const confirm = () => {
    if (!quest || !tier) return;
    const index = scored.length;
    onPick({ type: 'questScoring', op: 'quest', card: quest });
    for (const card of spend) onPick({ type: 'questScoring', op: 'upgrade', quest: index, card });
  };

  const step = !quest ? 1 : !tier ? 2 : 3;
  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog} role="dialog" aria-label="Раскладка квестов компромата">
        <div className={styles.kicker}>Конец партии</div>
        <h2 className={styles.title}>Квесты компромата</h2>

        {scored.length > 0 && (
          <>
            <h3 className={styles.section}>Выложенные квесты ({scored.length})</h3>
            <div className={styles.cards}>
              {scored.map((s, i) => (
                <div key={s.quest} className={styles.card}>
                  <span className={styles.face}>
                    <QuestCardFace
                      id={s.quest}
                      reached={questTierReached(state, player, s)}
                      paid={questLevel(s.upgrades.length)}
                    />
                  </span>
                  <span className={styles.caption}>
                    {s.upgrades.length > 0
                      ? `оплачено картами: ${s.upgrades.length}`
                      : 'без оплаты'}
                  </span>
                  {/* Переиграть: квест и карты оплаты вернутся в руку (автор 30.11). */}
                  <button
                    type="button"
                    className={styles.remove}
                    onClick={() => onPick({ type: 'questScoring', op: 'remove', quest: i })}
                  >
                    Убрать ✕
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <ol className={styles.steps}>
          {['Квест', 'Награда', 'Оплата'].map((name, i) => (
            <li
              key={name}
              className={i + 1 === step ? styles.current : i + 1 < step ? styles.passed : ''}
            >
              {i + 1}. {name}
            </li>
          ))}
        </ol>

        {step === 1 && (
          <>
            <p className={styles.note}>Выберите карту квеста из руки.</p>
            <div className={styles.cards}>
              {free.map((id) => {
                const met = metTiers(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={styles.card}
                    disabled={met.length === 0}
                    onClick={() => setQuest(id)}
                  >
                    <span className={styles.face}>
                      <QuestCardFace id={id} />
                    </span>
                    <span className={met.length ? styles.met : styles.unmet}>
                      {met.length
                        ? `выполнено: ${met.map((t) => ROMAN[t]).join(', ')}`
                        : 'условия не выполнены'}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {step === 2 && quest && (
          <>
            <p className={styles.note}>Какую награду берёте? Доступны выполненные уровни.</p>
            <div className={styles.pick}>
              <span className={styles.face}>
                <QuestCardFace id={quest} />
              </span>
              <div className={styles.tiers}>
                {metTiers(quest).map((t) => {
                  const short = others.length < COST[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      className={styles.tier}
                      disabled={short}
                      onClick={() => {
                        // Без оплаты — квест выкладывается сразу.
                        if (COST[t] === 0) {
                          onPick({ type: 'questScoring', op: 'quest', card: quest });
                          return;
                        }
                        setTier(t);
                        // Платить нечем выбирать — все оставшиеся карты уходят в оплату.
                        if (COST[t] === others.length) setSpend(others);
                      }}
                    >
                      <b>Уровень {ROMAN[t]}</b>
                      <QuestRewardIcons reward={questReward(quest, t)} />
                      <span className={styles.cost}>
                        {COST[t] ? (
                          <>
                            {COST[t]} <Icon name="compromat" size={14} /> из руки
                          </>
                        ) : (
                          'без оплаты'
                        )}
                        {short && ' — не хватает карт'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {step === 3 && quest && tier && (
          <>
            <p className={styles.note}>
              Выберите карты для оплаты: {spend.length} из {need}. Они уйдут из руки.
            </p>
            <div className={styles.cards}>
              {others.map((id) => {
                const on = spend.includes(id);
                // Квест с выполненным условием — подсвечен: его жалко отдать в оплату.
                const met = metTiers(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`${styles.card} ${on ? styles.selected : met.length ? styles.valuable : ''}`}
                    disabled={!on && spend.length >= need}
                    onClick={() => setSpend(on ? spend.filter((x) => x !== id) : [...spend, id])}
                  >
                    <span className={styles.face}>
                      <QuestCardFace id={id} />
                    </span>
                    <span className={met.length ? styles.met : styles.unmet}>
                      {met.length
                        ? `выполнено: ${met.map((t) => ROMAN[t]).join(', ')}`
                        : 'условия не выполнены'}
                    </span>
                    {on && <span className={styles.badge}>в оплату</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <footer className={styles.footer}>
          <span className={styles.total}>
            Итого:{' '}
            {total.prestige || total.vp ? <QuestRewardIcons reward={total} /> : 'пока ничего'}
          </span>
          {step > 1 && (
            <button type="button" className={styles.done} onClick={reset}>
              Назад
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              className={styles.primary}
              disabled={spend.length !== need}
              onClick={confirm}
            >
              Выложить квест
            </button>
          )}
          {step === 1 && done && (
            <button type="button" className={styles.done} onClick={() => onPick(done)}>
              Закончить раскладку
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
