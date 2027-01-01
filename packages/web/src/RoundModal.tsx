import {
  decreeText,
  getObservation,
  playerName,
  presenceText,
  presenceWinVp,
  regionName,
  vpLine,
  rulerFightsIn,
} from '@vampire/core';
import {
  DECREES,
  FACTIONS,
  REGION_ORDER,
  RULER,
  type FactionId,
  type FactionSettings,
} from '@vampire/data';
import { decreeArtUrl, factionArtUrl } from './cards';
import { rulerPower, seatLabel } from './labels';
import type { FactionState, GameState, PlayerScore } from '@vampire/core';
import { useEffect } from 'react';
import { UpgradeList } from './FactionPanel';
import { FactionTokens } from './FactionTokens';
import { PLAYER_COLORS } from './players';
import { Icon, RichText } from './Icon';
import styles from './RoundModal.module.css';

/** Enter / Esc закрывают окно. */
function useCloseKeys(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

/** Начало партии: какая фракция досталась (решение автора 31.12). Показывается один раз, до окна раунда. */
export function FactionModal({
  faction,
  settings,
  onClose,
}: {
  faction: FactionState;
  settings: FactionSettings;
  onClose(): void;
}) {
  useCloseKeys(onClose);
  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        className={`${styles.dialog} ${styles.intro}`}
        role="dialog"
        aria-label="Ваша фракция"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.kicker}>Ваша фракция</div>
        <h2 className={styles.round}>{FACTIONS[faction.id].name}</h2>
        <img className={styles.introScene} src={factionArtUrl(faction.id, 'scene')} alt="" />
        <FactionTokens id={faction.id} settings={settings} />
        <div className={styles.introUpgrades}>
          <UpgradeList faction={faction} />
        </div>
        <button type="button" className={`primary ${styles.go}`} onClick={onClose}>
          Дальше ▸
        </button>
      </div>
    </div>
  );
}

/** Кто в строке очков: портрет фракции в рамке цвета игрока, без фракций — кружок с номером. */
export function PlayerFace({
  player,
  faction,
}: {
  player: number;
  faction: FactionId | undefined;
}) {
  const color = PLAYER_COLORS[player];
  return faction ? (
    <img
      className={styles.face}
      style={{ borderColor: color }}
      src={factionArtUrl(faction, 'face')}
      alt={FACTIONS[faction].name}
      title={FACTIONS[faction].name}
    />
  ) : (
    <span className={styles.dot} style={{ background: color }}>
      {player + 1}
    </span>
  );
}

/**
 * Начало раунда (решение автора 23.11): крупно номер раунда и вертикальная лесенка игроков по ПО —
 * место, очки, из чего сложились, сколько набрано за прошлый раунд. Enter / Esc / кнопка — дальше.
 */
export function RoundModal({
  state,
  scores,
  previous,
  seats,
  viewer,
  onClose,
}: {
  state: GameState;
  scores: PlayerScore[];
  /** Очки на начало прошлого раунда (для «+N за раунд»); null — первый раунд. */
  previous: PlayerScore[] | null;
  seats: readonly string[];
  viewer: number;
  onClose(): void;
}) {
  useCloseKeys(onClose);
  const ladder = [...scores].sort(
    (a, b) => a.rank - b.rank || b.vp - a.vp || b.prestige - a.prestige,
  );
  const last = state.round === state.config.rounds;
  // Сила Правителя — глазами игрока: закрытые жетоны в самом состоянии известны.
  const obs = getObservation(state, viewer);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-label="Новый раунд"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.kicker}>{last ? 'Последний раунд' : 'Новый раунд'}</div>
        <h2 className={styles.round}>
          Раунд {state.round} <span className={styles.of}>из {state.config.rounds}</span>
        </h2>
        {state.ruler && (
          // Указ и место Правителя открываются в начале раунда (пп. 103, 105).
          <div className={styles.scene}>
            {state.ruler.decree && <img src={decreeArtUrl(state.ruler.decree)} alt="" />}
            <div className={styles.sceneText}>
              {state.ruler.decree && (
                <>
                  <b className={styles.sceneName}>Указ «{DECREES[state.ruler.decree].name}»</b>
                  <span className={styles.sceneLine}>
                    <RichText text={decreeText(state.ruler.decree)} />
                  </span>
                </>
              )}
              <b>
                Правитель {state.ruler.vp}/{RULER.vpTarget}
              </b>
              <span>
                Сила:{' '}
                {REGION_ORDER.filter((r) => rulerFightsIn(state, r))
                  .map(
                    (r) =>
                      `${regionName(r)} ♜${rulerPower(obs, r)}${state.ruler?.presence === r ? '★' : ''}`,
                  )
                  .join(' · ')}
              </span>
              {state.ruler.presence && (
                <span>
                  Стоит в регионе {regionName(state.ruler.presence)}
                  <RichText
                    text={`${state.ruler.decree ? ` — ${presenceText(DECREES[state.ruler.decree].presence)}` : ''}${vpLine(
                      presenceWinVp(
                        state.ruler.decree ? DECREES[state.ruler.decree].presence : null,
                      ),
                    )}`}
                  />
                </span>
              )}
            </div>
          </div>
        )}
        <ol className={styles.ladder}>
          {ladder.map((s) => {
            const before = previous?.find((p) => p.player === s.player);
            const gained = before ? s.vp - before.vp : null;
            const color = PLAYER_COLORS[s.player];
            const faction = state.players[s.player]?.faction?.id;
            return (
              <li key={s.player} className={styles.row} style={{ ['--c' as string]: color }}>
                <span className={styles.place}>{s.rank}</span>
                <PlayerFace player={s.player} faction={faction} />
                <span className={styles.name}>
                  {playerName(s.player)}
                  <span className={styles.seat}>
                    {s.player === viewer ? ' · вы' : seatLabel(seats[s.player])}
                  </span>
                  {/* Кто ходит первым в этом раунде (автор 24.11). */}
                  {s.player === state.firstPlayer && (
                    <span className={styles.first} title="Ходит первым в этом раунде">
                      первый
                    </span>
                  )}
                </span>
                <span className={styles.breakdown} title="Из чего сложились очки">
                  престиж {s.prestigeVp} · бои и Подполье {s.bonusVp}
                </span>
                {gained !== null && (
                  <span className={gained > 0 ? styles.gain : styles.same} title="За прошлый раунд">
                    {gained > 0 ? `+${gained}` : '±0'}
                  </span>
                )}
                <span className={styles.vp}>
                  {s.vp} <Icon name="vp" size={28} />
                </span>
              </li>
            );
          })}
        </ol>
        <button type="button" className={`primary ${styles.go}`} onClick={onClose}>
          К драфту ▸
        </button>
      </div>
    </div>
  );
}
