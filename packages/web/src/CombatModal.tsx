import {
  freeHand,
  strengthParts,
  type Action,
  type GameState,
  type Observation,
  rulerFightsIn,
} from '@vampire/core';
import {
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  PROFESSIONS,
  REGIONS,
  type CombatTokenId,
  type RegionId,
} from '@vampire/data';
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
import { playerName, rulerPower, rulerTokens } from './labels';
import { Icon } from './Icon';
import { profStyle } from './colors';
import { PlayerFace } from './RoundModal';
import { PerkMark, tokenPerk } from './TokenPerk';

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

/** Участник боя: из чего его сила (рабочие, жетоны силы, здания) и какими жетонами он может ответить. */
function Fighter({
  state,
  obs,
  region,
  player,
  strength,
  viewer,
  status,
}: {
  state: GameState;
  obs: Observation;
  region: RegionId;
  player: number;
  strength: number;
  viewer: number;
  status: string;
}) {
  const parts = strengthParts(state, player, region);
  const hand = freeHand(obs, player);
  const faction = obs.players[player]?.faction?.id;
  // Чужой залог закрыт (п. 148): видно, что жетон занят, но не какой.
  const pledged = obs.sites.filter((s) => s.owner === player && s.pledge === null).length;
  return (
    <div
      className={`${styles.side} ${player === viewer ? styles.me : ''}`}
      style={{ ['--c' as string]: PLAYER_COLORS[player] }}
    >
      <div className={styles.sideHead}>
        <PlayerFace player={player} faction={faction} />
        <span className={styles.sideName}>{player === viewer ? 'Вы' : playerName(player)}</span>
        <span className={styles.power} title="Сила без жетона боя">
          {strength}
        </span>
        <span className={styles.state}>{status}</span>
      </div>
      <div className={styles.parts}>
        {parts.workers.map(({ worker, counts, strength: power }) => (
          <span
            key={worker.id}
            className={`${styles.worker} ${counts ? '' : styles.idle}`}
            style={worker.profession ? profStyle(worker.profession) : undefined}
            title={counts ? 'Рабочий и его сила' : 'Второй слот: в бою участвует, но силы не даёт'}
          >
            {worker.profession ? PROFESSIONS[worker.profession].name : 'Рабочий'} <b>{power}</b>
          </span>
        ))}
        <span className={styles.part} title="Жетоны силы в регионе, по 1 силе каждый">
          <Icon name="strengthToken" size={24} />×{parts.powerTokens}
        </span>
        {parts.crypts > 0 && (
          <span className={styles.part} title="Склепы рядом со своими рабочими">
            Склеп +{parts.crypts}
          </span>
        )}
        {parts.commissariat > 0 && (
          <span className={styles.part} title="Жетон Комиссариата: сила за рабочих в госпитале">
            Комиссариат +{parts.commissariat}
          </span>
        )}
      </div>
      <div className={styles.parts}>
        {TOKENS_SHOWN.map((t) => {
          const perk = tokenPerk(t, faction, obs.config.factionSettings);
          const status = hand[t] > 0 ? 'в руке, может сыграть' : 'в сбросе или в залоге';
          return (
            <span
              key={t}
              className={`${styles.handToken} ${hand[t] > 0 ? '' : styles.spent}`}
              title={[
                `${tokenName(t)}: ${status}`,
                tokenText(t),
                perk && `Особенность фракции: ${perk}`,
              ]
                .filter(Boolean)
                .join('\n')}
            >
              <img src={TOKEN_IMG[t]} alt={`${tokenName(t)}: ${status}`} />
              {faction && perk && <PerkMark faction={faction} corner />}
            </span>
          );
        })}
        {pledged > 0 && (
          <span
            className={styles.part}
            title="Столько этих жетонов лежит в залоге под деталями и в бою не участвует; какие — скрыто"
          >
            🔒{pledged}
          </span>
        )}
      </div>
    </div>
  );
}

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
          {sides.map((side) => (
            <Fighter
              key={side.player}
              state={state}
              obs={obs}
              region={region}
              player={side.player}
              strength={side.strength}
              viewer={viewer}
              status={
                (side.player === obs.combat?.aside ? 'уступает Правителю · ' : '') +
                (side.player === viewer
                  ? 'выбираете'
                  : played.has(side.player)
                    ? 'жетон положен'
                    : 'ещё не выбрал')
              }
            />
          ))}
          {obs.ruler && rulerFightsIn(obs, region) && sides.length > 0 && (
            <div
              className={`${styles.side} ${styles.rulerSide}`}
              title="Правитель дерётся в бою региона своей фигурки, где есть игроки"
            >
              <div className={styles.sideHead}>
                <span className={`${styles.dot} ${styles.rulerDot}`}>♜</span>
                <span className={styles.sideName}>Правитель</span>
                <span className={styles.power}>{rulerPower(obs, region)}</span>
              </div>
              <div className={styles.parts} title="Жетоны силы Правителя; «?» вскроется в бою">
                {rulerTokens(obs, region).map((t, i) => (
                  <span key={i} className={`${styles.rulerToken} ${styles[t.kind] ?? ''}`}>
                    {t.text}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <p className={styles.note}>
          {state.config.rules.tokenRefresh === 'buy'
            ? 'Жетоны вскрываются одновременно. Сыгранный уходит в сброс, выкуп — за золото в конце раунда.'
            : 'Жетоны вскрываются одновременно. Сыгранный уходит в сброс до конца чётного раунда.'}
        </p>

        <div className={styles.grid}>
          {TOKENS_SHOWN.map((t) => {
            const def = COMBAT_TOKENS[t];
            const faction = me?.faction?.id;
            const perk = tokenPerk(t, faction, obs.config.factionSettings);
            const icon = (
              <span className={styles.icon}>
                <img src={TOKEN_IMG[t]} alt="" />
                {faction && perk && <PerkMark faction={faction} corner />}
              </span>
            );
            const inHand = me ? freeHand(obs, viewer)[t] : 0;
            // Заложенный жетон (п. 148) в бою не участвует, но и не в сбросе.
            const away = (me?.combatTokens.hand[t] ?? 0) > 0 ? 'в залоге' : 'в сбросе';
            const action = options.find((a) => a.token === t);
            const partner = def.sharesWith;
            if (partner) {
              // Манёвр: один жетон, вариант выбирается при выкладке.
              const variants: CombatTokenId[] = [t, partner];
              if (faction === 'power') variants.push('banner');
              const any = variants.some((v) => options.some((a) => a.token === v));
              return (
                <div key={t} className={`${styles.token} ${styles.maneuver}`} aria-disabled={!any}>
                  <span className={styles.count}>
                    {inHand === 0 ? away : any ? `×${inHand}` : 'не в Городе'}
                  </span>
                  {icon}
                  <span className={styles.name}>Манёвр</span>
                  <span className={styles.text}>{MANEUVER_TEXT}</span>
                  {perk && <span className={styles.perk}>{perk}</span>}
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
                data-tour={`token:${t}`}
                disabled={!action}
                onClick={() => action && onPick(action)}
              >
                <span className={styles.count}>
                  {inHand === 0 ? away : action ? `×${inHand}` : 'не в Городе'}
                </span>
                {icon}
                <span className={styles.name}>{def.name}</span>
                {def.strength > 0 && <span className={styles.plus}>+{def.strength}</span>}
                <span className={styles.text}>{def.text}</span>
                {perk && <span className={styles.perk}>{perk}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
