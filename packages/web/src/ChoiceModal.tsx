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
  PROFESSIONS,
  type CombatTokenId,
  type FactionId,
  type FactionSettings,
  type PartId,
  type Resources,
} from '@vampire/data';
import { useLayoutEffect, useRef, useState } from 'react';
import { EffectLine, isDecline, previewEffect, type Effect } from './ActionBar';
import { factionArtUrl } from './cards';
import { CharacterCard } from './CharacterCard';
import styles from './ChoiceModal.module.css';
import { DONE, type Face, type StepOption } from './choiceSteps';
import { profStyle } from './colors';
import { TOKEN_IMG, tokenName, tokenText } from './CombatModal';
import { PerkMark, tokenPerk } from './TokenPerk';
import { PartsGrid, UpgradeList, type PartOffer } from './FactionPanel';
import { Icon, RichText } from './Icon';
import { playerName } from './labels';
import { placeNear } from './placeNear';
import { PLAYER_COLORS } from './players';
import { Chevron } from './Seniority';
import { workerNumber } from './Token';
import { isNarrow } from './view';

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

/** Карты — столбиками своей ширины, остальные картинки — как жетоны боя. */
const FACE_CLASS: Partial<Record<Face['kind'], string | undefined>> = {
  character: styles.cardOption,
  worker: styles.cardOption,
  profession: styles.profOption,
};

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

/** Картинка варианта: карта, жетон, портрет, нашивки стажа. */
function FaceView({ face, state, label }: { face: Face; state: GameState; label: string }) {
  switch (face.kind) {
    case 'token':
      return (
        <TokenCard
          token={face.id}
          faction={state.players[state.pending?.player ?? 0]?.faction?.id}
          settings={state.config.factionSettings}
        />
      );
    case 'character':
      return <CharacterCard id={face.id} size="md" />;
    case 'profession':
      return (
        <>
          <span className={styles.prof} style={profStyle(face.id)}>
            {PROFESSIONS[face.id].name}
          </span>
          <span className={styles.tokenText}>
            <RichText text={PROFESSIONS[face.id].text} />
          </span>
        </>
      );
    case 'worker': {
      const w = state.workers.find((x) => x.id === face.id);
      if (!w?.character)
        return (
          <>
            {w && (
              <span className={styles.disc} style={{ background: PLAYER_COLORS[w.owner] }}>
                {workerNumber(w)}
              </span>
            )}
            <span className={styles.label}>без улучшения</span>
          </>
        );
      return (
        <>
          <CharacterCard id={w.character} size="md" seniority={w.seniority} />
          {w.profession && (
            <span className={styles.prof} style={profStyle(w.profession)}>
              {PROFESSIONS[w.profession].name}
            </span>
          )}
        </>
      );
    }
    case 'player': {
      const faction = state.players[face.id]?.faction;
      return (
        <>
          {faction && (
            <img
              className={styles.portrait}
              style={{ borderColor: PLAYER_COLORS[face.id] }}
              src={factionArtUrl(faction.id, 'face')}
              alt=""
            />
          )}
          <span className={styles.label}>{label}</span>
        </>
      );
    }
    case 'burn':
      return (
        <>
          <span className={styles.chevrons}>
            {Array.from({ length: face.count }, (_, i) => (
              <Chevron key={i} burn />
            ))}
          </span>
          <span className={styles.label}>
            <RichText text={label} />
          </span>
        </>
      );
  }
}

const RES = ['gold', 'blood', 'ore', 'compromat'] as const;

/** Обмен значками: «2 золота → 1 руда»; null — ход не обмен. */
function Trade({ effect }: { effect: Effect }) {
  const side = (sign: 1 | -1) => [
    ...RES.flatMap((r) => {
      const n = (effect.resources[r] ?? 0) * sign;
      return n > 0 ? [[n, r] as const] : [];
    }),
    ...(effect.vp * sign > 0 ? [[effect.vp * sign, 'vp'] as const] : []),
  ];
  const show = (list: ReturnType<typeof side>) =>
    list.map(([n, icon], i) => (
      <span key={icon}>
        {i > 0 && '+ '}
        {n} <Icon name={icon} size={30} />
      </span>
    ));
  return (
    <span className={styles.trade}>
      {show(side(-1))} → {show(side(1))}
    </span>
  );
}
const isTrade = ({ resources, vp }: Effect) =>
  RES.some((r) => (resources[r] ?? 0) < 0) && (vp > 0 || RES.some((r) => (resources[r] ?? 0) > 0));

/** Место на поле, о котором выбор: локация рабочего или трек региона. */
function anchorOf(state: GameState, actions: readonly Action[]): string | null {
  const d = state.pending;
  const [first] = actions;
  if (!d) return null;
  if (first?.type === 'place') return first.location;
  const id =
    d.kind === 'locationAction' ? d.context.workerId : 'workerId' in d ? d.workerId : undefined;
  const at = state.workers.find((w) => w.id === id)?.position;
  if (at?.kind === 'slot') return at.location;
  return 'region' in d ? `track:${d.region}` : null;
}

/**
 * Окошко выбора (автор 24.11, 01.01): варианты, у которых нет места на поле, — картинками рядом с
 * локацией, о которой речь; поле остаётся видно. Сетка деталей и залог — по центру с затемнением.
 */
export function ChoiceModal({
  state,
  actions,
  path = [],
  options,
  viewer,
  onStep,
  onPick,
  onPart,
  onBack,
  onCancel,
}: {
  state: GameState;
  actions: readonly Action[];
  /** Пройденные шаги и варианты очередного (screenView). */
  path?: readonly StepOption[];
  options: readonly StepOption[];
  viewer: PlayerId;
  onStep(o: StepOption): void;
  onPick(a: Action): void;
  /** Стройка: какую деталь положить и с какой клетки сетки её взять. */
  onPart(a: Action, cell: number): void;
  onBack?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
}) {
  // Звездочёт: деталь, взятая с сетки, — вторым кликом ставится в пустую клетку (п. 140).
  const [from, setFrom] = useState<number | null>(null);
  useLayoutEffect(() => setFrom(null), [actions]);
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
  // «Готово» — после вариантов, отдельной строкой.
  const buttons = plot ? [] : options.filter((o) => onButton(o) && o.label !== DONE);
  buttons.push(...options.filter((o) => o.label === DONE));
  const anchor = faction || pending?.kind === 'pledge' ? null : anchorOf(state, actions);
  const dialog = useRef<HTMLDivElement>(null);
  // На телефоне окошко прижато к низу (CSS), на широком экране — рядом со своим местом поля.
  useLayoutEffect(() => {
    const el = dialog.current;
    const veil = el?.parentElement;
    if (!el || !veil || !anchor) return;
    const place = () => {
      const target = isNarrow() ? null : document.querySelector(`[data-tour="${anchor}"]`);
      const frame = veil.getBoundingClientRect();
      const at =
        target && placeNear(target.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, frame);
      el.style.position = at ? 'absolute' : '';
      el.style.left = at ? `${at[0] - frame.left}px` : '';
      el.style.top = at ? `${at[1] - frame.top}px` : '';
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, options]);
  return (
    <div className={`${styles.backdrop} ${anchor ? styles.light : ''}`}>
      <div ref={dialog} className={styles.dialog} role="dialog" aria-label="Выбор">
        {/* Чей это выбор, написано в полосе внизу. */}
        <h2 className={styles.title}>
          {!anchor
            ? decisionTitle(state)
            : pending?.kind === 'placement'
              ? 'Кого поставить'
              : decisionTitle(state).replace(/^.*?: (действие — |эффект — )?/, '')}
        </h2>
        {path.length > 0 && (
          <div className={styles.path}>
            <RichText text={path.map((o) => o.label).join(' · ')} />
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
          {buttons.map((o) => {
            // «Кого поставить» — без итога хода: эффект уже написан на карте (автор 02.01).
            const effect =
              o.action && pending?.kind !== 'placement'
                ? previewEffect(state, o.action, viewer)
                : null;
            // «Залог» (п. 148): какой жетон отдать, решают по его эффекту.
            const pledged = o.action?.type === 'pledge' ? o.action.token : undefined;
            const face: Face | undefined = pledged ? { kind: 'token', id: pledged } : o.face;
            const trade = !face && path.length === 0 && effect && isTrade(effect);
            return (
              <button
                key={o.label}
                type="button"
                className={[
                  styles.option,
                  o.label === DONE && styles.done,
                  face && (FACE_CLASS[face.kind] ?? styles.tokenOption),
                  (pledged === null || o.label === DONE || isDecline(o.label)) && styles.wide,
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-tour={pledged === null ? 'no-pledge' : undefined}
                title={trade ? o.label : undefined}
                onClick={() => onStep(o)}
              >
                {face ? (
                  <FaceView face={face} state={state} label={o.label} />
                ) : trade ? (
                  <Trade effect={effect} />
                ) : (
                  <span className={o.big ? styles.trade : styles.label}>
                    <RichText text={o.label} />
                  </span>
                )}
                {effect && !trade && !o.big && <EffectLine effect={effect} />}
              </button>
            );
          })}
        </div>
        <div className={styles.footer}>
          {(onBack || from !== null) && (
            <button type="button" onClick={() => (from !== null ? setFrom(null) : onBack?.())}>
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
