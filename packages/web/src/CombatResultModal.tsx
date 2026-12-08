import { battleCriterionText, placeRewardsText, resText } from '@vampire/core';
import type { BattleReward } from '@vampire/data';
import {
  BATTLE_CARDS,
  CITY_CARDS,
  CITY_SIDE_NAMES,
  COMBAT_REWARD,
  COMBAT_TOKENS,
  REGIONS,
  RULER,
} from '@vampire/data';
import { useEffect } from 'react';
import { PLAYER_COLORS } from './players';
import base from './CombatModal.module.css';
import { TOKEN_IMG } from './CombatModal';
import styles from './CombatResultModal.module.css';
import { playerName } from './labels';
import type { CombatReport } from './store';

/** Номер места на карте битвы (не занял — в конец). */
const rank = (places: readonly (number | 'ruler' | null)[], p: number | 'ruler') => {
  const i = places.indexOf(p);
  return i < 0 ? places.length : i;
};

/**
 * Итоги боя (решение автора 23.11): после вскрытия жетонов и до награды за бой — кто что
 * сыграл, итоговые силы и победитель. Боты ждут, пока окно открыто; Enter/Esc — дальше.
 */
export function CombatResultModal({
  report,
  earlier,
  viewer,
  onClose,
}: {
  report: CombatReport;
  /** Уже прошедшие бои этого раунда — для полосы Лес → Долина → Город. */
  earlier: CombatReport[];
  viewer: number;
  onClose(): void;
}) {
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

  const regionIdx = REGIONS.findIndex((r) => r.id === report.region);
  const players = [
    ...new Set([...report.strengths.map((s) => s.player), ...report.plays.map((p) => p.player)]),
  ];
  const rows = players
    .map((player) => ({
      player,
      token: report.plays.find((p) => p.player === player)?.token ?? null,
      strength: report.city
        ? (report.city.contributions.find((s) => s.player === player)?.strength ?? null)
        : (report.strengths.find((s) => s.player === player)?.strength ?? null),
    }))
    // v2: строки по местам карты битвы (Правитель — отдельной строкой ниже); иначе по силе.
    .sort((a, b) =>
      report.city
        ? rank(report.city.places, a.player) - rank(report.city.places, b.player)
        : report.battle
          ? rank(report.battle.places, a.player) - rank(report.battle.places, b.player)
          : (b.strength ?? -1) - (a.strength ?? -1),
    );
  const winner = report.winner;
  const domination =
    winner !== null && report.plays.some((p) => p.player === winner && p.token === 'domination');
  const gain = COMBAT_REWARD.influence + (domination ? COMBAT_REWARD.dominationInfluence : 0);
  const who = (p: number) => (p === viewer ? 'Вы' : playerName(p));
  // v2: карта битвы — места по её условию, Правитель тоже участник.
  const battle = report.battle;
  // v2, Город: стороны и места победившей стороны.
  const city = report.city;
  const card = battle ? BATTLE_CARDS[battle.card] : null;
  // Место и его награда с карты: «2-е · +2 кр». Правителю ресурсы не положены.
  const placeText = (
    places: readonly (number | 'ruler' | null)[],
    rewards: readonly (readonly BattleReward[])[],
    p: number | 'ruler',
  ) => {
    const i = places.indexOf(p);
    if (i < 0) return '';
    const list = p === 'ruler' ? [] : (rewards[i] ?? []);
    const prize = list
      .map((r) => (r.kind === 'combatChoice' ? 'награда боя' : resText(r.resources)))
      .join(', ');
    return prize ? `${i + 1}-е · ${prize}` : `${i + 1}-е`;
  };
  const cityPlace = (p: number) =>
    city ? placeText(city.places, CITY_CARDS[city.card].places, p) : '';
  const placeOf = (p: number | 'ruler') =>
    battle && card ? placeText(battle.places, card.places, p) : '';
  const verdict = city
    ? city.winner === 'ruler'
      ? `Равенство сторон — побеждает Правитель: +${RULER.vpPerWin} к его очкам, наград нет`
      : `Побеждают ${CITY_SIDE_NAMES[city.winner]}` +
        (winner === null
          ? ', первое место — ничья'
          : `: 1-е место — ${who(winner)}, +${COMBAT_REWARD.influence} влияния, дальше награда на выбор`)
    : !battle
      ? winner === null
        ? 'Ничья — победителя нет, награды нет'
        : `Победа: ${who(winner)} — +${gain} влияния${domination ? ' (с Доминацией)' : ''}, дальше награда на выбор`
      : battle.places[0] === 'ruler'
        ? `Первое место у Правителя: +${RULER.vpPerWin} к его очкам, награды за победу нет`
        : winner === null
          ? 'Первое место — ничья, награды за победу нет'
          : `Победа: ${who(winner)} — +${COMBAT_REWARD.influence} влияния, дальше награда на выбор`;

  return (
    <div className={base.backdrop} onClick={onClose}>
      <div
        className={`${base.dialog} ${base[report.region]} ${styles.dialog}`}
        role="dialog"
        aria-label="Итоги боя"
        onClick={(e) => e.stopPropagation()}
      >
        <ol className={`${base.steps} ${styles.steps}`}>
          {REGIONS.map((r, i) => {
            const past = earlier.find((x) => x.region === r.id);
            const w = i === regionIdx ? winner : past?.winner;
            return (
              <li
                key={r.id}
                className={i === regionIdx ? base.current : i < regionIdx ? base.done : ''}
              >
                {r.name}
                {w !== undefined && w !== null && (
                  <span className={styles.mini} style={{ background: PLAYER_COLORS[w] }}>
                    {w + 1}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <span className={styles.kicker}>Итоги боя · раунд {report.round}</span>
        <h2 className={base.title}>{REGIONS[regionIdx]?.name}</h2>
        {city && (
          <>
            <p className={styles.verdict}>
              Карта наград «{CITY_CARDS[city.card].name}»:{' '}
              {placeRewardsText(CITY_CARDS[city.card].places)}
            </p>
            <ul className={styles.rows}>
              {city.sides.map((x) => (
                <li
                  key={x.side}
                  className={`${styles.row} ${x.side === city.winner ? styles.win : ''}`}
                >
                  <span className={base.dot}>{CITY_SIDE_NAMES[x.side].charAt(0)}</span>
                  <span className={styles.name}>{CITY_SIDE_NAMES[x.side]}</span>
                  <span
                    className={styles.token}
                    title={`Рабочие ${x.strength}, компромат ${x.intrigue}, жетон Правителя ${x.ruler}`}
                  >
                    {x.strength} + {x.intrigue} комп + {x.ruler} ♜
                  </span>
                  <span className={styles.power}>{x.total}</span>
                  <span className={styles.crown}>{x.side === city.winner ? '♛' : ''}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {card && (
          <p className={styles.verdict}>
            Карта битвы «{card.name}»: {battleCriterionText(card.criterion)}
          </p>
        )}

        <ul className={styles.rows}>
          {rows.map((r) => (
            <li
              key={r.player}
              className={`${styles.row} ${r.player === winner ? styles.win : ''}`}
              style={{
                borderColor: PLAYER_COLORS[r.player],
                ...(battle ? { order: rank(battle.places, r.player) } : {}),
              }}
            >
              <span className={base.dot} style={{ background: PLAYER_COLORS[r.player] }}>
                {r.player + 1}
              </span>
              <span className={styles.name}>{who(r.player)}</span>
              <span className={styles.token}>
                {city ? (
                  cityPlace(r.player)
                ) : battle ? (
                  placeOf(r.player)
                ) : r.token ? (
                  <>
                    <img src={TOKEN_IMG[r.token]} alt="" />
                    {COMBAT_TOKENS[r.token].name}
                  </>
                ) : (
                  <i>без жетона</i>
                )}
              </span>
              <span className={styles.power}>
                {r.strength !== null ? r.strength : city ? '—' : <i>отступил</i>}
              </span>
              <span className={styles.crown}>{r.player === winner ? '♛' : ''}</span>
            </li>
          ))}
          {battle && (
            <li
              className={`${styles.row} ${battle.places[0] === 'ruler' ? styles.win : ''}`}
              style={{ order: battle.places.indexOf('ruler') }}
            >
              <span className={base.dot}>♜</span>
              <span className={styles.name}>Правитель</span>
              <span className={styles.token}>{placeOf('ruler')}</span>
              <span className={styles.power}>{battle.rulerStrength}</span>
              <span className={styles.crown}>{battle.places[0] === 'ruler' ? '♛' : ''}</span>
            </li>
          )}
        </ul>

        <p className={styles.verdict}>
          {verdict}
          {report.presenceVp && winner !== null
            ? `. Здесь стоит Правитель: ${who(winner)} +${report.presenceVp} ПО`
            : ''}
        </p>
        <button type="button" className={styles.go} onClick={onClose} autoFocus>
          Дальше ▸
        </button>
      </div>
    </div>
  );
}
