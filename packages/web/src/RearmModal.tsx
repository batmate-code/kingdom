import {
  decisionTitle,
  discardedTokens,
  rearmCost,
  type Action,
  type GameState,
} from '@vampire/core';
import { COMBAT_TOKENS, type CombatTokenId } from '@vampire/data';
import { useEffect, useState } from 'react';
import styles from './ChoiceModal.module.css';
import { TOKEN_IMG } from './CombatModal';
import { Icon } from './Icon';

/** Манёвр — один физический жетон (в сбросе записан как Отступление). */
const tokenName = (t: CombatTokenId) =>
  COMBAT_TOKENS[t].sharesWith ? 'Манёвр' : COMBAT_TOKENS[t].name;

const sameSet = (a: readonly CombatTokenId[], b: readonly CombatTokenId[]) =>
  a.length === b.length && a.every((t) => b.includes(t));

/**
 * «Арсенал» (И1): выкуп жетонов из сброса в конце раунда. Цена каждого жетона зависит от размера
 * сброса на момент выкупа; игрок отмечает жетоны, окно считает итог.
 */
export function RearmModal({
  state,
  actions,
  onPick,
}: {
  state: GameState;
  actions: readonly Action[];
  onPick(a: Action): void;
}) {
  const [picked, setPicked] = useState<CombatTokenId[]>([]);
  useEffect(() => setPicked([]), [actions]);
  const player = state.pending?.kind === 'rearm' ? state.pending.player : null;
  const p = player === null ? undefined : state.players[player];
  if (!p) return null;
  const rules = state.config.rules;
  const discard = discardedTokens(p);
  const find = (tokens: readonly CombatTokenId[]) =>
    actions.find((a) => a.type === 'rearm' && sameSet(a.tokens, tokens));
  const buy = find(picked);
  const skip = find([]);
  const total = rearmCost(rules, discard.length, picked);
  const unit =
    rules.rearmPrice === 'perToken' ? rearmCost(rules, discard.length, ['thrust']) : null;
  const toggle = (t: CombatTokenId) =>
    setPicked(picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t]);

  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog} role="dialog" aria-label="Арсенал">
        <h2 className={styles.title}>{decisionTitle(state)}</h2>
        <div className={styles.path}>
          В сбросе {discard.length}
          {unit !== null && (
            <>
              {' '}
              — каждый жетон стоит {unit === 0 ? 'бесплатно' : `${unit}`}{' '}
              {unit > 0 && <Icon name="gold" size={16} />}
            </>
          )}
          . У вас {p.resources.gold} <Icon name="gold" size={16} />
        </div>
        <div className={styles.options}>
          {discard.map((t) => {
            const price = rules.rearmPrice === 'flat' ? rearmCost(rules, 1, [t]) : null;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={picked.includes(t)}
                className={`${styles.option} ${picked.includes(t) ? styles.done : ''}`}
                onClick={() => toggle(t)}
              >
                <span className={styles.label}>
                  {picked.includes(t) ? '☑' : '☐'} <img src={TOKEN_IMG[t]} alt="" width={20} />{' '}
                  {tokenName(t)}
                  {price !== null && ` — ${price} зол`}
                </span>
                <span>{COMBAT_TOKENS[t].text}</span>
              </button>
            );
          })}
        </div>
        <div className={styles.footer}>
          <button
            type="button"
            disabled={!buy || picked.length === 0}
            onClick={() => buy && onPick(buy)}
          >
            {total === null
              ? 'Так выкупить нельзя'
              : picked.length > 0 && !buy
                ? `Не хватает золота: нужно ${total}`
                : `Выкупить${picked.length ? ` (${picked.length}) за ${total} зол` : ''}`}
          </button>
          {skip && (
            <button type="button" onClick={() => onPick(skip)}>
              Не выкупать
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
