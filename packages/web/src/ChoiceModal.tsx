import {
  buildingOf,
  decisionTitle,
  getObservation,
  partCost,
  plotName,
  type Action,
  type GameState,
  type PlayerId,
} from '@vampire/core';
import {
  COMBAT_TOKENS,
  type CombatTokenId,
  type FactionId,
  type FactionSettings,
  type PartId,
  type Resources,
} from '@vampire/data';
import { useEffect, useState } from 'react';
import { EffectLine, previewEffect } from './ActionBar';
import styles from './ChoiceModal.module.css';
import { DONE, stepOptions, type StepOption } from './choiceSteps';
import { TOKEN_IMG, tokenName, tokenText } from './CombatModal';
import { PerkMark, tokenPerk } from './TokenPerk';
import { PartsGrid, UpgradeList, type PartOffer } from './FactionPanel';
import { RichText } from './Icon';
import { playerName } from './labels';

/** Клетки сетки выбирают на ней самой, остальное — кнопками. */
const onButton = ({ action }: StepOption) =>
  action?.type !== 'takePart' && !(action?.type === 'movePart' && action.move);

/** Жетон боя карточкой: иконка, сила, что делает; у фракции один из жетонов особый (п. 137). */
export function TokenCard({
  token,
  faction,
  settings,
}: {
  token: CombatTokenId;
  faction: FactionId | undefined;
  settings: FactionSettings;
}) {
  const { strength } = COMBAT_TOKENS[token];
  const perk = tokenPerk(token, faction, settings);
  return (
    <>
      <img src={TOKEN_IMG[token]} alt="" />
      <span className={styles.tokenName}>
        {tokenName(token)}
        {strength > 0 && ` +${strength}`}
      </span>
      <span className={styles.tokenText}>{tokenText(token)}</span>
      {faction && perk && (
        <span className={styles.special}>
          <PerkMark faction={faction} /> {perk}
        </span>
      )}
    </>
  );
}

type PartAction = Extract<Action, { type: 'part' }>;

/** Цены трёх деталей на участке: настоящая трата хода, а если положить нельзя — цена по правилам. */
function partOffers(
  state: GameState,
  plot: string,
  player: PlayerId,
  open: ReadonlyMap<PartId, PartAction>,
): Record<PartId, PartOffer> {
  const own = state.sites.find((s) => s.plot === plot && s.owner === player);
  const offer = (part: PartId): PartOffer => {
    const a = open.get(part);
    const building = own ? buildingOf(own.part, part) : null;
    const spent = a && previewEffect(state, a, player)?.resources;
    const region = [...open.values()][0]!.choice.region;
    const cost: Partial<Resources> = spent
      ? Object.fromEntries(Object.entries(spent).flatMap(([r, n]) => (n < 0 ? [[r, -n]] : [])))
      : partCost(state, { part, region, plot, ...(building ? { building } : {}) });
    return { cost, building, open: a !== undefined };
  };
  return { roof: offer('roof'), body: offer('body'), base: offer('base') };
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
  onPart,
  onCancel,
}: {
  state: GameState;
  actions: readonly Action[];
  viewer: PlayerId;
  onPick(a: Action): void;
  /** Стройка: какую деталь положить и с какой клетки сетки её взять. */
  onPart(a: Action, cell: number): void;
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
  // Участок выбран (автор 01.01): деталь и её клетку берут одним кликом по сетке. Если у детали
  // несколько способов оплаты (прежние правила), остаётся выбор кнопками.
  const parts = new Map(actions.flatMap((a) => (a.type === 'part' ? [[a.choice.part, a]] : [])));
  const plot =
    parts.size > 0 && parts.size === actions.length ? [...parts.values()][0]?.choice.plot : null;
  const faction =
    pending && (pending.kind === 'takePart' || moving || plot)
      ? state.players[pending.player]?.faction
      : undefined;
  const cells = new Map<number, () => void>();
  if (plot)
    faction?.grid.forEach((part, cell) => {
      const a = part && parts.get(part);
      if (a) cells.set(cell, () => onPart(a, cell));
    });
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
        {plot && (
          <div className={styles.path}>
            Участок: {plotName(plot)}. Выберите деталь на своей сетке
          </div>
        )}
        {moving && (
          <div className={styles.path}>
            {from === null ? 'Выберите деталь' : 'Выберите пустую клетку'}
          </div>
        )}
        {faction && (
          <div className={styles.parts}>
            <PartsGrid
              faction={faction}
              cells={new Set(cells.keys())}
              held={from}
              offers={plot && pending ? partOffers(state, plot, pending.player, parts) : undefined}
              onPick={(cell) => cells.get(cell)?.()}
            />
            <UpgradeList faction={faction} />
          </div>
        )}
        <div className={styles.options}>
          {(plot ? [] : options.filter(onButton)).map((o) => {
            const effect = o.action ? previewEffect(state, o.action, viewer) : null;
            // «Залог» (п. 148): какой жетон отдать, решают по его эффекту.
            const pledged = o.action?.type === 'pledge' ? o.action.token : undefined;
            return (
              <button
                key={o.label}
                type="button"
                className={`${styles.option} ${o.label === DONE ? styles.done : ''} ${pledged ? styles.tokenOption : ''} ${pledged === null ? styles.wide : ''}`}
                data-tour={pledged === null ? 'no-pledge' : undefined}
                onClick={() => (o.action ? onPick(o.action) : setPath([...path, o.label]))}
              >
                {pledged ? (
                  <TokenCard
                    token={pledged}
                    faction={state.players[viewer]?.faction?.id}
                    settings={state.config.factionSettings}
                  />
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
