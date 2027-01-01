import { battleRewardTexts, returnsToHand, type RuleToggles } from '@vampire/core';
import { COMBAT_TOKENS, REGIONS, RULER, type FactionId } from '@vampire/data';
import { useEffect } from 'react';
import { PLAYER_COLORS } from './players';
import base from './CombatModal.module.css';
import { TOKEN_IMG } from './CombatModal';
import styles from './CombatResultModal.module.css';
import { playerName } from './labels';
import { PlayerFace } from './RoundModal';
import type { CombatReport } from './store';

/**
 * Итоги боя (решение автора 23.11): после вскрытия жетонов и до награды за бой — кто что
 * сыграл, итоговые силы и победитель. Боты ждут, пока окно открыто; Enter/Esc — дальше.
 */
export function CombatResultModal({
  report,
  earlier,
  viewer,
  veto,
  factions,
  rules,
  onClose,
}: {
  report: CombatReport;
  /** Правила партии: при tokenLoss = winner проигравшие забирают жетон обратно. */
  rules: RuleToggles;
  /** Уже прошедшие бои этого раунда — для полосы Лес → Долина → Город. */
  earlier: CombatReport[];
  viewer: number;
  /** У кого открыто «Право вето» (п. 137): ничья за ним. */
  veto: number | null;
  /** Фракции по местам — для портретов. */
  factions: readonly (FactionId | undefined)[];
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
      play: report.plays.find((p) => p.player === player),
      token: report.plays.find((p) => p.player === player)?.token ?? null,
      strength: report.strengths.find((s) => s.player === player)?.strength ?? null,
    }))
    .sort((a, b) => (b.strength ?? -1) - (a.strength ?? -1));
  const winner = report.winner;
  const byVeto =
    winner !== null &&
    winner === veto &&
    [...rows.filter((r) => r.player !== winner), ...(report.ruler ? [report.ruler] : [])].some(
      (r) => r.strength === rows.find((x) => x.player === winner)?.strength,
    );
  const rewards = battleRewardTexts(report.region, report.level, rules);
  const who = (p: number) => (p === viewer ? 'Вы' : playerName(p));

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

        <ul className={styles.rows}>
          {rows.map((r) => (
            <li
              key={r.player}
              className={`${styles.row} ${r.player === winner ? styles.win : ''}`}
              style={{ ['--c' as string]: PLAYER_COLORS[r.player] }}
            >
              <PlayerFace player={r.player} faction={factions[r.player]} />
              <span className={styles.name}>{who(r.player)}</span>
              <span className={styles.token}>
                {r.token ? (
                  <>
                    <img src={TOKEN_IMG[r.token]} alt="" />
                    {COMBAT_TOKENS[r.token].name}
                    {r.play?.banner !== undefined && ` (+${r.play.banner})`}
                    {r.play?.bribed && <small> откупился от Щита</small>}
                    {returnsToHand(rules, r.player, r.token, winner) && (
                      <small title="Проигравший забирает жетон обратно в руку"> ↩ в руку</small>
                    )}
                  </>
                ) : (
                  <i>без жетона</i>
                )}
              </span>
              <span className={styles.power}>
                {r.strength === null ? <i>отступил</i> : r.strength}
              </span>
              <span className={styles.crown}>{r.player === winner ? '♛' : ''}</span>
            </li>
          ))}
          {report.ruler && (
            <li className={`${styles.row} ${report.ruler.wins ? styles.win : ''}`}>
              <span className={`${base.dot} ${base.rulerDot}`}>♜</span>
              <span className={styles.name}>Правитель</span>
              <span className={styles.token}>
                <RulerParts ruler={report.ruler} />
              </span>
              <span className={styles.power}>{report.ruler.strength}</span>
              <span className={styles.crown}>{report.ruler.wins ? '♛' : ''}</span>
            </li>
          )}
        </ul>

        <p className={styles.verdict}>
          {report.ruler?.wins
            ? `Первое место у Правителя: +${RULER.vpPerWin} к его очкам`
            : winner === null
              ? 'Ничья за 1-е место: первого нет'
              : `1-е место: ${who(winner)}${byVeto ? ' (силы равны — решило «Право вето»)' : ''} — ${rewards.first}`}
          {report.second.length > 0 &&
            `. ${report.second.length > 1 ? 'Награда за 2-е место' : '2-е место'}: ${report.second.map(who).join(', ')} — ${rewards.second}`}
          {report.presenceVp && winner !== null
            ? `. Здесь стоит Правитель: ${who(winner)} +${report.presenceVp} ПО`
            : ''}
          {report.errand &&
            `. Высочайшее поручение: ${who(report.errand.player)} +${report.errand.prestige} престижа`}
        </p>
        <button type="button" className="primary" onClick={onClose} autoFocus>
          Дальше ▸
        </button>
      </div>
    </div>
  );
}

/**
 * Из чего сложилась сила Правителя (п. 117): открытый жетон, прибавки (фигурка, указ) и закрытый
 * жетон, вскрытый в бою. Старые записи без разбора — только итог.
 */
function RulerParts({ ruler }: { ruler: NonNullable<CombatReport['ruler']> }) {
  if (ruler.open === undefined) return <>{ruler.workers} раб.</>;
  const token = ruler.token ?? ruler.open;
  const figure = ruler.figure ?? 0;
  const decree = ruler.open - token - figure;
  const signed = (n: number) => ` ${n > 0 ? '+' : '−'} ${Math.abs(n)}`;
  return (
    <span title="Сила Правителя: открытый жетон + фигурка Правителя в регионе + указ + закрытый жетон, вскрытый в бою">
      жетон {token}
      {figure !== 0 && `${signed(figure)} фигурка`}
      {decree !== 0 && `${signed(decree)} указ`}
      {ruler.hidden ? ` + ${ruler.hidden} закрытый` : ''}
    </span>
  );
}
