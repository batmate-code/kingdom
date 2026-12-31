import {
  decisionTitle,
  getObservation,
  type Action,
  type GameState,
  type PlayerId,
} from '@vampire/core';
import { COMBAT_TOKENS, FACTIONS, type CombatTokenId, type FactionId } from '@vampire/data';
import { useEffect, useState } from 'react';
import { EffectLine, previewEffect } from './ActionBar';
import styles from './ChoiceModal.module.css';
import { DONE, stepOptions, type StepOption } from './choiceSteps';
import { TOKEN_IMG, tokenName, tokenText } from './CombatModal';
import { PartsGrid, UpgradeList } from './FactionPanel';
import { RichText } from './Icon';
import { playerName } from './labels';

/** Клетки сетки выбирают на ней самой, остальное — кнопками. */
const onButton = ({ action }: StepOption) =>
  action?.type !== 'takePart' && !(action?.type === 'movePart' && action.move);

/** Жетон боя карточкой: иконка, сила, что делает; у фракции один из жетонов особый (п. 137). */
function TokenCard({ token, faction }: { token: CombatTokenId; faction: FactionId | undefined }) {
  const { strength, sharesWith } = COMBAT_TOKENS[token];
  const special = faction && (faction === 'nobility' ? token === 'decoy' : sharesWith);
  return (
    <>
      <img src={TOKEN_IMG[token]} alt="" />
      <span className={styles.tokenName}>
        {tokenName(token)}
        {strength > 0 && ` +${strength}`}
      </span>
      <span className={styles.tokenText}>{tokenText(token)}</span>
      {special && (
        <span className={styles.special}>
          Ваш особый жетон: {FACTIONS[faction].combatToken.replace(/^[^:]+: /, '')}
        </span>
      )}
    </>
  );
}

/**
 * Окно выбора (автор 24.11): все выборы, которые предлагает игра, — кнопками в окне над полем;
 * вложенный выбор — по шагам (Канцелярия: первое действие, затем второе или «Готово»).
 */
export function ChoiceModal({
  state,
  actions,
  viewer,
  onPick,
  onCancel,
}: {
  state: GameState;
  actions: readonly Action[];
  viewer: PlayerId;
  onPick(a: Action): void;
  onCancel?: (() => void) | undefined;
}) {
  const [path, setPath] = useState<string[]>([]);
  // Звездочёт: деталь, взятая с сетки, — вторым кликом ставится в пустую клетку (п. 140).
  const [from, setFrom] = useState<number | null>(null);
  // Новое решение — с первого шага.
  useEffect(() => {
    setPath([]);
    setFrom(null);
  }, [actions]);
  const options = stepOptions(state, actions, path);
  const pending = state.pending;
  // Стройка из деталей (п. 137): клетку выбирают прямо на своей сетке.
  const moving = pending?.kind === 'movePart';
  const faction =
    pending?.kind === 'takePart' || moving ? state.players[pending.player]?.faction : undefined;
  const cells = new Map<number, () => void>();
  for (const a of actions) {
    if (a.type === 'takePart') cells.set(a.cell, () => onPick(a));
    if (a.type !== 'movePart' || !a.move) continue;
    const { move } = a;
    if (from === null) cells.set(move.from, () => setFrom(move.from));
    else if (move.from === from) cells.set(move.to, () => onPick(a));
  }
  // «Подмена» и откуп решаются по вскрытым жетонам.
  const revealed =
    pending?.kind === 'swapToken' || pending?.kind === 'bribe' ? (state.combat?.plays ?? []) : [];
  // Фонарщик подсмотрел жетон Правителя: число видит только он (п. 139).
  const peeked =
    pending?.kind === 'burnSeniority' && pending.effect === 'lamplighter'
      ? getObservation(state, viewer).ruler?.hidden?.[pending.region]
      : undefined;
  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog} role="dialog" aria-label="Выбор">
        <h2 className={styles.title}>{decisionTitle(state)}</h2>
        {path.length > 0 && (
          <div className={styles.path}>
            <RichText text={path.join(' · ')} />
          </div>
        )}
        {typeof peeked === 'number' && (
          <div className={styles.path}>На закрытом жетоне Правителя: {peeked}</div>
        )}
        {revealed.length > 0 && (
          <div className={styles.path}>
            {revealed
              .map((p) => `${playerName(p.player)}: ${COMBAT_TOKENS[p.token].name}`)
              .join(' · ')}
          </div>
        )}
        {moving && (
          <div className={styles.path}>
            {from === null ? 'Выберите деталь' : 'Выберите пустую клетку'}
          </div>
        )}
        {faction && (
          <>
            <PartsGrid
              faction={faction}
              cells={new Set(cells.keys())}
              held={from}
              onPick={(cell) => cells.get(cell)?.()}
            />
            <UpgradeList faction={faction} />
          </>
        )}
        <div className={styles.options}>
          {options.filter(onButton).map((o) => {
            const effect = o.action ? previewEffect(state, o.action, viewer) : null;
            // «Залог» (п. 148): какой жетон отдать, решают по его эффекту.
            const pledged = o.action?.type === 'pledge' ? o.action.token : undefined;
            return (
              <button
                key={o.label}
                type="button"
                className={`${styles.option} ${o.label === DONE ? styles.done : ''} ${pledged ? styles.tokenOption : ''} ${pledged === null ? styles.wide : ''}`}
                onClick={() => (o.action ? onPick(o.action) : setPath([...path, o.label]))}
              >
                {pledged ? (
                  <TokenCard token={pledged} faction={state.players[viewer]?.faction?.id} />
                ) : (
                  <span className={styles.label}>
                    <RichText text={o.label} />
                    {!o.action && ' →'}
                  </span>
                )}
                {effect && <EffectLine effect={effect} />}
              </button>
            );
          })}
        </div>
        <div className={styles.footer}>
          {(path.length > 0 || from !== null) && (
            <button
              type="button"
              onClick={() => (from !== null ? setFrom(null) : setPath(path.slice(0, -1)))}
            >
              ← Назад
            </button>
          )}
          {onCancel && (
            <button type="button" onClick={onCancel}>
              Отмена
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
