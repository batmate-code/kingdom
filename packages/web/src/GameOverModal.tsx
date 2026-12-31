import { playerName } from '@vampire/core';
import type { GameState, PlayerScore } from '@vampire/core';
import { useEffect } from 'react';
import { Icon } from './Icon';
import { seatLabel } from './labels';
import { PLAYER_COLORS } from './players';
import { PlayerFace } from './RoundModal';
import round from './RoundModal.module.css';
import styles from './GameOverModal.module.css';

/** Имя игрока для заголовка: «Игрок 2» или «Вы». */
function who(player: number, viewer: number): string {
  return player === viewer ? 'Вы' : playerName(player);
}

/**
 * Конец партии (автор 24.11): победитель крупно и итоговая лесенка — ПО, из чего сложились, престиж
 * (первый тай-брейк). Закрыть — посмотреть поле; «Новая партия» — на экран настройки.
 */
export function GameOverModal({
  state,
  scores,
  seats,
  viewer,
  onClose,
  onNewGame,
  newGameLabel,
}: {
  state: GameState;
  scores: PlayerScore[];
  seats: readonly string[];
  viewer: number;
  onClose(): void;
  onNewGame(): void;
  newGameLabel: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ladder = [...scores].sort(
    (a, b) => a.rank - b.rank || b.vp - a.vp || b.prestige - a.prestige,
  );
  const winners = ladder.filter((s) => s.rank === 1);
  const top = winners[0];
  // Победитель определился тай-брейком (равные ПО у первых мест) — поясняем чем.
  const tiedOnVp = top !== undefined && ladder.some((s) => s.rank > 1 && s.vp === top.vp);
  const viewerWon = winners.some((s) => s.player === viewer);

  // Правитель дошёл до порога — проиграли все (п. 90).
  const rulerWon = state.ruler?.won === true;
  const headline = rulerWon
    ? `Победил Правитель (${state.ruler?.vp ?? 0} очков) — все проиграли`
    : winners.length > 1
      ? `Ничья: ${winners.map((s) => who(s.player, viewer)).join(' и ')}`
      : top
        ? top.player === viewer
          ? 'Вы победили!'
          : `Победил Игрок ${top.player + 1}`
        : 'Партия окончена';

  return (
    <div className={round.backdrop} onClick={onClose}>
      <div
        className={`${round.dialog} ${styles.dialog}`}
        role="dialog"
        aria-label="Конец партии"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={round.kicker}>Партия окончена · {state.config.rounds} раундов</div>
        <h2
          className={`${round.round} ${viewerWon && !rulerWon ? styles.won : ''}`}
          style={
            top && !rulerWon && winners.length === 1
              ? { color: PLAYER_COLORS[top.player] }
              : undefined
          }
        >
          {headline}
        </h2>
        {top && !rulerWon && (
          <div className={styles.sub}>
            {top.vp} ПО
            {tiedOnVp && winners.length === 1 ? ' · при равных ПО решил престиж' : ''}
            {winners.length > 1 ? ' · равны ПО и престиж' : ''}
          </div>
        )}
        <ol className={round.ladder}>
          {ladder.map((s) => {
            const color = PLAYER_COLORS[s.player];
            return (
              <li
                key={s.player}
                className={`${round.row} ${s.rank === 1 ? styles.winner : ''}`}
                style={{ ['--c' as string]: color }}
              >
                <span className={round.place}>{s.rank === 1 ? '♛' : s.rank}</span>
                <PlayerFace player={s.player} faction={state.players[s.player]?.faction?.id} />
                <span className={round.name}>
                  {playerName(s.player)}
                  <span className={round.seat}>
                    {s.player === viewer ? ' · вы' : seatLabel(seats[s.player])}
                  </span>
                </span>
                <span className={round.breakdown} title="Из чего сложились очки">
                  престиж {s.prestigeVp} · бои и Подполье {s.bonusVp}
                  {s.presenceVp > 0 ? ` · присутствие Правителя ${s.presenceVp}` : ''}
                </span>
                <span className={round.same} title="Престиж на треке (первый тай-брейк)">
                  {s.prestige} <Icon name="prestige" size={18} />
                </span>
                <span className={round.vp}>
                  {s.vp} <Icon name="vp" size={28} />
                </span>
              </li>
            );
          })}
        </ol>
        <div className={styles.buttons}>
          <button type="button" onClick={onClose}>
            Посмотреть поле
          </button>
          <button type="button" className={`primary ${round.go}`} onClick={onNewGame}>
            {newGameLabel} ▸
          </button>
        </div>
      </div>
    </div>
  );
}
