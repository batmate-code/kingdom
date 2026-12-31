import {
  freeHand,
  type Action,
  type GameState,
  type Observation,
  rulerFightsIn,
} from '@vampire/core';
import { COMBAT_TOKENS, COMBAT_TOKEN_ORDER, REGIONS, type CombatTokenId } from '@vampire/data';
import { useEffect, useState } from 'react';
import decoyImg from './assets/tokens/decoy.svg';
import plus2Img from './assets/tokens/plus2.svg';
import reinforceImg from './assets/tokens/reinforce.svg';
import retreatImg from './assets/tokens/retreat.svg';
import shieldImg from './assets/tokens/shield.svg';
import thrustImg from './assets/tokens/thrust.svg';
import { PLAYER_COLORS } from './players';
import type { BoardStrengths } from './board/BoardSvg';
import styles from './CombatModal.module.css';
import { hiddenMark, playerName } from './labels';

/** Одноцветные иконки жетонов боя (автор 11.12, п. 113). */
export const TOKEN_IMG: Record<CombatTokenId, string> = {
  decoy: decoyImg,
  thrust: thrustImg,
  plus2: plus2Img,
  shield: shieldImg,
  retreat: retreatImg,
  reinforce: reinforceImg,
  // «Знамя» Власти — режим того же Манёвра (п. 137).
  banner: reinforceImg,
};

/** Манёвр — один физический жетон на два варианта: в списках показываем его один раз. */
export const TOKENS_SHOWN = COMBAT_TOKEN_ORDER.filter((t) => {
  if (t === 'banner') return false;
  const partner = COMBAT_TOKENS[t].sharesWith;
  return !partner || COMBAT_TOKEN_ORDER.indexOf(partner) > COMBAT_TOKEN_ORDER.indexOf(t);
});

/** Имя физического жетона: «Манёвр» вместо варианта. */
export const tokenName = (t: CombatTokenId) =>
  COMBAT_TOKENS[t].sharesWith ? 'Манёвр' : COMBAT_TOKENS[t].name;

/** Вариант Манёвра без приставки: «Отступление», «Подкрепление». */
const variantName = (t: CombatTokenId) => COMBAT_TOKENS[t].name.replace(/^Манёвр: /, '');

/** Манёвр одной карточкой: оба варианта коротко, полный текст — в подсказке кнопки. */
const MANEUVER_TEXT =
  'Отступление — увести рабочих в регион без боя. Подкрепление — привести своих из других регионов. Щит ловит Манёвр';

/** Что делает физический жетон: у Манёвра — оба варианта. */
export const tokenText = (t: CombatTokenId) =>
  COMBAT_TOKENS[t].sharesWith ? MANEUVER_TEXT : COMBAT_TOKENS[t].text;

/**
 * Выбор жетона боя отдельным окном поверх поля (решение автора 23.11): у каждого жетона иконка,
 * сила и эффект, сверху — какой регион, порядок боёв и силы участников. Окно можно скрыть,
 * чтобы посмотреть на поле.
 */
export function CombatModal({
  state,
  obs,
  legal,
  strengths,
  viewer,
  onPick,
}: {
  state: GameState;
  obs: Observation;
  legal: Action[];
  strengths: BoardStrengths | undefined;
  viewer: number;
  onPick(a: Action): void;
}) {
  const pending = state.pending;
  const region = pending?.kind === 'combatToken' ? pending.region : null;
  const [hidden, setHidden] = useState(false);
  // Новый бой — окно снова открыто.
  useEffect(() => setHidden(false), [region, obs.round]);

  const options = legal.filter(
    (a): a is Extract<Action, { type: 'combatToken' }> => a.type === 'combatToken',
  );
  if (region === null || options.length === 0) return null;

  if (hidden) {
    return (
      <button type="button" className={styles.show} onClick={() => setHidden(false)}>
        ▴ Выбрать жетон боя — {REGIONS.find((r) => r.id === region)?.name}
      </button>
    );
  }

  const me = obs.players[viewer];
  const regionIdx = REGIONS.findIndex((r) => r.id === region);
  const played = new Set(obs.combat?.plays.map((p) => p.player) ?? []);
  const sides = strengths?.[region] ?? [];

  return (
    <div className={styles.backdrop}>
      <div className={`${styles.dialog} ${styles[region]}`} role="dialog" aria-label="Жетон боя">
        <header className={styles.head}>
          <ol className={styles.steps}>
            {REGIONS.map((r, i) => (
              <li
                key={r.id}
                className={i === regionIdx ? styles.current : i < regionIdx ? styles.done : ''}
              >
                {r.name}
              </li>
            ))}
          </ol>
          <h2 className={styles.title}>Бой · {REGIONS[regionIdx]?.name}</h2>
          <button type="button" className={styles.hide} onClick={() => setHidden(true)}>
            Скрыть — посмотреть поле ▾
          </button>
        </header>

        <div className={styles.sides}>
          {sides.map((s) => (
            <div
              key={s.player}
              className={`${styles.side} ${s.player === viewer ? styles.me : ''}`}
              style={{ ['--c' as string]: PLAYER_COLORS[s.player] }}
            >
              <span className={styles.dot} style={{ background: PLAYER_COLORS[s.player] }}>
                {s.player + 1}
              </span>
              <span className={styles.sideName}>
                {s.player === viewer ? 'Вы' : playerName(s.player)}
              </span>
              <span className={styles.power} title="Сила без жетона боя">
                {s.strength}
              </span>
              <span className={styles.state}>
                {s.player === obs.combat?.aside ? 'уступает Правителю · ' : ''}
                {s.player === viewer
                  ? 'выбираете'
                  : played.has(s.player)
                    ? 'жетон положен'
                    : 'ещё не выбрал'}
              </span>
            </div>
          ))}
          {obs.ruler && rulerFightsIn(obs, region) && sides.length > 0 && (
            <div
              className={styles.side}
              title="Правитель дерётся в бою региона своей фигурки, где есть игроки"
            >
              <span className={`${styles.dot} ${styles.rulerDot}`}>♜</span>
              <span className={styles.sideName}>Правитель</span>
              <span className={styles.power}>
                {obs.ruler.strength[region]}
                {hiddenMark(obs.ruler.hidden?.[region])}
              </span>
              <span className={styles.state}>
                {obs.ruler.hidden?.[region] !== undefined ? 'закрытый жетон' : ''}
              </span>
            </div>
          )}
        </div>

        <p className={styles.note}>
          Жетон кладётся в закрытую, все вскрываются одновременно. Пустышка сразу возвращается в
          руку.{' '}
          {state.config.rules.tokenRefresh === 'buy'
            ? 'Сыгранный жетон теряет победитель боя (Манёвр — всегда); из сброса жетоны выкупают за золото в конце раунда.'
            : 'Сыгранный уходит в сброс до конца чётного раунда.'}
        </p>

        <div className={styles.grid}>
          {TOKENS_SHOWN.map((t) => {
            const def = COMBAT_TOKENS[t];
            const inHand = me ? freeHand(obs, viewer)[t] : 0;
            // Заложенный жетон (п. 148) в бою не участвует, но и не в сбросе.
            const away = (me?.combatTokens.hand[t] ?? 0) > 0 ? 'в залоге' : 'в сбросе';
            const action = options.find((a) => a.token === t);
            const partner = def.sharesWith;
            if (partner) {
              // Манёвр: один жетон, вариант выбирается при выкладке.
              const variants: CombatTokenId[] = [t, partner];
              if (me?.faction?.id === 'power') variants.push('banner');
              const any = variants.some((v) => options.some((a) => a.token === v));
              return (
                <div key={t} className={`${styles.token} ${styles.maneuver}`} aria-disabled={!any}>
                  <span className={styles.count}>
                    {inHand === 0 ? away : any ? `×${inHand}` : 'не в Городе'}
                  </span>
                  <img className={styles.icon} src={TOKEN_IMG[t]} alt="" />
                  <span className={styles.name}>Манёвр</span>
                  <span className={styles.text}>{MANEUVER_TEXT}</span>
                  <div className={styles.variants}>
                    {variants.map((v) => {
                      const va = options.find((a) => a.token === v);
                      return (
                        <button
                          key={v}
                          type="button"
                          className={styles.variant}
                          disabled={!va}
                          onClick={() => va && onPick(va)}
                          title={COMBAT_TOKENS[v].text}
                        >
                          {variantName(v)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }
            return (
              <button
                key={t}
                type="button"
                className={styles.token}
                disabled={!action}
                onClick={() => action && onPick(action)}
              >
                <span className={styles.count}>
                  {inHand === 0 ? away : action ? `×${inHand}` : 'не в Городе'}
                </span>
                <img className={styles.icon} src={TOKEN_IMG[t]} alt="" />
                <span className={styles.name}>{def.name}</span>
                {def.strength > 0 && <span className={styles.plus}>+{def.strength}</span>}
                <span className={styles.text}>{def.text}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
