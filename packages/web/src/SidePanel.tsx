import {
  plotName,
  freeHand,
  decreeText,
  playerName,
  presenceText,
  presenceWinVp,
  vpLine,
  rulerFightsIn,
} from '@vampire/core';
import {
  discardedTokens,
  getScores,
  rearmCost,
  type GameState,
  type Observation,
  type Worker,
} from '@vampire/core';
import {
  BUILDING_EFFECTS,
  BUILDINGS,
  BUILDING_PARTS,
  PARTS_BUILDING_PRESTIGE,
  CHARACTERS,
  DECREES,
  FACTIONS,
  PROFESSION_ORDER,
  PROFESSIONS,
  REGION_ORDER,
  RULER,
  type BuildingId,
} from '@vampire/data';
import { PLAYER_COLORS } from './players';
import { profStyle } from './colors';
import { Icon, RichText } from './Icon';
import { locName, regionName, rulerPower, seatLabel } from './labels';
import { useState, type CSSProperties } from 'react';
import { BuildingBadge } from './BuildingBadge';
import { backUrl, decreeArtUrl, factionArtUrl } from './cards';
import { useHoveredWorker } from './hover';
import { CharacterCard } from './CharacterCard';
import { FactionPanel, PartTile } from './FactionPanel';
import { TOKEN_IMG, TOKENS_SHOWN, tokenName, tokenText } from './CombatModal';
import { PerkMark, tokenPerk } from './TokenPerk';
import { PLAYER_FRAMES, RULER_FRAME } from './panelFrame';
import styles from './SidePanel.module.css';

/**
 * Правая колонка экрана партии (по образцу панелей игроков BGA): карточки игроков вкладками,
 * под планшетом своего игрока.
 */

const BUILDING_TEXT: Record<BuildingId, string> = {
  crypt: `+${BUILDING_EFFECTS.cryptStrength} к силе в бою региона, если ваш рабочий в соседней локации`,
  abbey: `+${BUILDING_EFFECTS.abbeyBloodPerDisplacement} кр за каждое вытеснение из соседней локации`,
  shop: `+${BUILDING_EFFECTS.shopGoldPerVisit} зол, когда чужой рабочий приходит в соседнюю локацию`,
};

/** Коротко, в одну строку («рядом» — в соседней локации); целиком — в подсказке. */
const BUILDING_SHORT: Record<BuildingId, string> = {
  crypt: `+${BUILDING_EFFECTS.cryptStrength} сила, если рядом ваш рабочий`,
  abbey: `+${BUILDING_EFFECTS.abbeyBloodPerDisplacement} кр за вытеснение рядом`,
  shop: `+${BUILDING_EFFECTS.shopGoldPerVisit} зол, если рядом встал чужой`,
};

function where(w: Worker): string {
  const p = w.position;
  if (p.kind === 'reserve') return 'в запасе';
  if (p.kind === 'hospital') return 'в госпитале';
  if (p.kind === 'starSpot') return regionName(p.region);
  return `${locName(p.location)} · ${p.slot}`;
}

function costText(type: BuildingId): string {
  const c = BUILDINGS[type].cost;
  return [
    c.gold ? `${c.gold} зол` : '',
    c.blood ? `${c.blood} кр` : '',
    c.ore ? `${c.ore} руд` : '',
  ]
    .filter(Boolean)
    .join(' + ');
}

/** Лупа карты рабочего: крупно слева от панели, на уровне карты (не выходя за экран). */
function CardZoom({ w, rect }: { w: Worker; rect: DOMRect }) {
  const back = backUrl();
  const width = Math.min(340, Math.max(220, window.innerWidth * 0.16));
  const height = (width * 7) / 5 + (w.profession ? 70 : 0);
  const top = Math.min(
    Math.max(8, rect.top + rect.height / 2 - height / 2),
    window.innerHeight - height - 8,
  );
  const left = Math.max(8, rect.left - width - 16);
  return (
    <div className={styles.zoom} style={{ top, left, width }}>
      {w.character ? (
        <CharacterCard id={w.character} size="lg" seniority={w.seniority ?? 0} />
      ) : (
        back && <img src={back} alt="Рубашка" />
      )}
      {w.profession && (
        <div className={styles.zoomProf} style={profStyle(w.profession)}>
          <b>{PROFESSIONS[w.profession].name}</b>
          <span>{PROFESSIONS[w.profession].text}</span>
        </div>
      )}
    </div>
  );
}

/** Шестиугольник цепочки престижа: заливка цветом игрока, если здание построено. */
function PrestigeHex({ value, filled, color }: { value: number; filled: boolean; color: string }) {
  return (
    <span className={styles.hexBox}>
      <svg viewBox="0 0 52 46" className={styles.hexSvg} aria-hidden>
        <polygon
          points="13,2 39,2 51,23 39,44 13,44 1,23"
          fill={filled ? color : '#1c161d'}
          stroke={filled ? '#0d090c' : '#cfc4b3'}
          strokeWidth={2.5}
        />
      </svg>
      <span className={`${styles.hexVal} ${filled ? styles.hexValOn : ''}`}>
        {value}
        <Icon name="prestige" size={13} />
      </span>
    </span>
  );
}

/**
 * Планшет игрока как на картоне автора: слева цепочки зданий (силуэт, цена, три шестиугольника
 * престижа со стрелками), внизу три карты рабочих с номерами. Эффект здания —
 * подсказкой при наведении на строку. С фракциями — рецепт, эффект и очки, без цепочки.
 */
/** Выбор рабочего кликом по его карте (свой ход размещения, автор 24.11). */
interface WorkerPick {
  selected: string | null;
  onPick(id: string): void;
}

function Planshet({
  obs,
  player,
  pick,
}: {
  obs: Observation;
  player: number;
  pick?: WorkerPick | undefined;
}) {
  const [zoom, setZoom] = useState<{ w: Worker; rect: DOMRect } | null>(null);
  const setHovered = useHoveredWorker((s) => s.set);
  const color = PLAYER_COLORS[player] ?? '#999';
  const own = obs.workers
    .filter((w) => w.owner === player)
    .sort((a, b) => a.id.localeCompare(b.id));
  const builtOf = (type: BuildingId) =>
    obs.buildings.filter((b) => b.owner === player && b.type === type);
  const p = obs.players[player];
  return (
    <div className={styles.planshet}>
      <div className={p?.faction && styles.top} data-tour="recipes">
        {p?.faction && (
          <div className={styles.faction}>
            <img src={factionArtUrl(p.faction.id, 'face')} alt="" />
            <b>{FACTIONS[p.faction.id].name}</b>
          </div>
        )}
        <div className={`${styles.chains} ${p?.faction ? styles.recipes : ''}`}>
          {(['crypt', 'abbey', 'shop'] as const).map((type) => {
            const built = builtOf(type).length;
            return (
              <div
                key={type}
                className={styles.chainRow}
                title={`${BUILDINGS[type].name}: ${BUILDING_TEXT[type].replace(/ зол/g, ' золото').replace(/ кр /g, ' крови ')}`}
              >
                {p?.faction ? (
                  // Лимита зданий нет (п. 152), престиж одинаковый: рецепт, эффект и очки одной строкой.
                  <>
                    <BuildingBadge type={type} size={24} />
                    {BUILDING_PARTS[type].map((x) => (
                      <PartTile key={x} part={x} />
                    ))}
                    <span className={styles.bEffect}>
                      <b>{BUILDINGS[type].name}</b>
                      <RichText text={BUILDING_SHORT[type]} />
                    </span>
                    <b>
                      {PARTS_BUILDING_PRESTIGE} <Icon name="prestige" size={15} />
                    </b>
                  </>
                ) : (
                  <>
                    <span className={styles.bIcon}>
                      <BuildingBadge type={type} />
                      <span className={styles.bCost}>
                        <RichText text={costText(type)} />
                      </span>
                    </span>
                    {BUILDINGS[type].prestige.map((pr, i) => (
                      <span key={i} className={styles.chainStep}>
                        {i > 0 && <span className={styles.arrow}>→</span>}
                        <PrestigeHex value={pr} filled={i < built} color={color} />
                      </span>
                    ))}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className={styles.cards} data-tour="workers">
        {own.map((w, i) => {
          const back = backUrl();
          return (
            <div
              key={w.id}
              className={`${styles.cardSlot} ${w.position.kind !== 'reserve' ? styles.cardPlaced : ''} ${pick && w.position.kind === 'reserve' ? styles.cardPickable : ''} ${pick?.selected === w.id ? styles.cardSelected : ''}`}
              onClick={() => pick && w.position.kind === 'reserve' && pick.onPick(w.id)}
              onMouseEnter={(e) => {
                setZoom({ w, rect: e.currentTarget.getBoundingClientRect() });
                setHovered(w.id);
              }}
              onMouseLeave={() => {
                setZoom(null);
                setHovered(null);
              }}
              // У карты с персонажем подсказки нет: всё показывает лупа, а подсказка её закрывала.
              title={w.character ? undefined : `${i + 1}. Рабочий без улучшения. ${where(w)}`}
            >
              {w.character ? (
                <div className={styles.cardImg}>
                  <CharacterCard id={w.character} size="sm" seniority={w.seniority} />
                </div>
              ) : back ? (
                <img className={styles.cardImg} src={back} alt="" />
              ) : (
                <div className={styles.cardImg} />
              )}
              <span className={styles.cardNum}>
                {i + 1}
                {w.profession && (
                  <span
                    className={styles.prof}
                    style={profStyle(w.profession)}
                    title={`${PROFESSIONS[w.profession].name}: ${PROFESSIONS[w.profession].text}`}
                  >
                    {PROFESSIONS[w.profession].name}
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {p && (p.draftPick.character || p.draftPick.profession) && (
        <div className={styles.draftPick}>
          драфт: {p.draftPick.character ? CHARACTERS[p.draftPick.character].name : '—'}
          {p.draftPick.profession && (
            <span
              className={styles.prof}
              style={profStyle(p.draftPick.profession)}
              title={`${PROFESSIONS[p.draftPick.profession].name}: ${PROFESSIONS[p.draftPick.profession].text}`}
            >
              {PROFESSIONS[p.draftPick.profession].name}
            </span>
          )}
        </div>
      )}
      {zoom && <CardZoom w={zoom.w} rect={zoom.rect} />}
    </div>
  );
}

/** Карточка игрока: очки, ресурсы, влияние, рабочие, здания, жетоны боя. */
function PlayerCard({
  obs,
  state,
  player,
  seat,
  isViewer,
  pick,
}: {
  obs: Observation;
  state: GameState;
  player: number;
  seat: string;
  isViewer: boolean;
  pick?: WorkerPick | undefined;
}) {
  const p = obs.players[player];
  if (!p) return null;
  const score = getScores(state).find((s) => s.player === player);
  const turn = state.pending?.player === player;
  const color = PLAYER_COLORS[player];
  return (
    <section
      className={`${styles.player} ${turn ? styles.turn : ''}`}
      style={{
        borderImageSource: PLAYER_FRAMES[player],
        ...(turn ? { boxShadow: `0 0 16px ${color}` } : {}),
      }}
    >
      <header className={styles.head}>
        <span className={styles.dot} style={{ background: color }}>
          {player + 1}
        </span>
        <b className={styles.name}>
          {playerName(player)}
          <span className={styles.seat}>{isViewer ? ' · вы' : seatLabel(seat)}</span>
        </b>
        {obs.firstPlayer === player && (
          <span className={styles.first} title="Первый игрок в этом раунде">
            первый
          </span>
        )}
        <span className={styles.score} title="Победные очки и престиж">
          {score?.vp ?? 0} <Icon name="vp" size={20} />
          <span className={styles.prestige}>
            {p.prestige} <Icon name="prestige" size={18} />
          </span>
        </span>
      </header>

      <div className={styles.resources} data-tour="resources">
        {(['gold', 'blood', 'ore', 'compromat'] as const).map((r) => (
          <span key={r} className={styles.res}>
            <b>{p.resources[r]}</b> <Icon name={r} size={18} />
          </span>
        ))}
      </div>

      <Planshet obs={obs} player={player} pick={pick} />
      {p.faction && <FactionPanel faction={p.faction} />}

      <div className={styles.tokens} data-tour="tokens">
        {/* Жетоны боя: в руке — ярко, потраченные (в сбросе) — тускло и зачёркнуто. */}
        {TOKENS_SHOWN.flatMap((t) => {
          const hand = freeHand(obs, player);
          const { discard } = p.combatTokens;
          const perk = tokenPerk(t, p.faction?.id, obs.config.factionSettings);
          const chip = (n: number, spent: boolean) => (
            <span
              key={`${t}-${spent}`}
              className={`${styles.tokenChip} ${spent ? styles.spent : ''}`}
              title={`${tokenName(t)}${spent ? ' — потрачен' : ''}: ${tokenText(t)}${perk ? `\nОсобенность фракции: ${perk}` : ''}`}
            >
              <img src={TOKEN_IMG[t]} alt="" />
              {tokenName(t)}
              {p.faction && perk && <PerkMark faction={p.faction.id} />}
              {n > 1 ? ` ×${n}` : ''}
            </span>
          );
          return [
            ...(hand[t] > 0 ? [chip(hand[t], false)] : []),
            ...(discard[t] > 0 ? [chip(discard[t], true)] : []),
          ];
        })}
        {/* «Залог» (п. 148): свой жетон виден, у соперника — только то, что он есть. */}
        {obs.sites.map(
          (s) =>
            s.owner === player &&
            s.pledge !== undefined && (
              <span
                key={s.plot}
                className={`${styles.tokenChip} ${styles.pledged}`}
                title={`Залог под деталью (${plotName(s.plot)}): ${s.pledge ? 'жетон занят, пока вы не достроите здание' : 'один из жетонов этого игрока лежит здесь, в бою его не будет'}`}
              >
                🔒 {s.pledge ? tokenName(s.pledge) : 'залог'}
              </span>
            ),
        )}
      </div>
      <RearmNote state={state} player={player} />
    </section>
  );
}

/** «Арсенал»: сколько жетонов в сбросе и почём их выкупить в конце раунда. */
function RearmNote({ state, player }: { state: GameState; player: number }) {
  const p = state.players[player];
  const rules = state.config.rules;
  if (!p || rules.tokenRefresh !== 'buy') return null;
  const n = discardedTokens(p).length;
  if (n === 0) return null;
  const unit = rules.rearmPrice === 'perToken' ? rearmCost(rules, n, ['thrust']) : null;
  return (
    <div className={styles.rearmNote}>
      В сбросе {n} — выкуп в конце раунда
      {unit !== null && `: ${unit === 0 ? 'бесплатно' : `${unit} зол за жетон`}`}
    </div>
  );
}

/** Полоса Правителя: очки до порога, указ, где стоит и сила по регионам (п. 112, OQ-67). */
function RulerStrip({ obs }: { obs: Observation }) {
  const ruler = obs.ruler;
  if (!ruler) return null;
  const penalty = ruler.decree ? DECREES[ruler.decree].presence : null;
  return (
    <div className={styles.ruler} style={{ borderImageSource: RULER_FRAME }}>
      <div
        className={styles.rulerHead}
        title={`Правитель: +${RULER.vpPerRound} в конце раунда, +${RULER.vpPerWin} за первое место в бою региона. Наберёт ${RULER.vpTarget} — все проиграли`}
      >
        <b>
          ♜ Правитель {ruler.vp}/{RULER.vpTarget}
        </b>
        <span title="Сила Правителя в бою каждого региона в этом раунде: наименьшая и наибольшая, пока закрытые жетоны не вскрыты">
          {REGION_ORDER.filter((r) => rulerFightsIn(obs, r)).map((r) => (
            <span
              key={r}
              className={`${styles.rulerForce} ${ruler.presence === r ? styles.rulerHere : ''}`}
            >
              {regionName(r)} {rulerPower(obs, r)}
            </span>
          ))}
        </span>
      </div>
      {ruler.decree ? (
        <div className={styles.decree}>
          <img className={styles.decreeArt} src={decreeArtUrl(ruler.decree)} alt="" />
          <span>
            <span className={styles.decreeName}>Указ «{DECREES[ruler.decree].name}»</span>
            <span className={styles.decreeText}>
              <RichText text={decreeText(ruler.decree)} />
            </span>
          </span>
        </div>
      ) : (
        <div className={styles.decree}>Указа нет</div>
      )}
      {ruler.presence && (
        <div className={styles.presence}>
          Правитель стоит в регионе <b>{regionName(ruler.presence)}</b>
          <RichText
            text={`${penalty ? `: ${presenceText(penalty)}` : ''}${vpLine(presenceWinVp(penalty))}`}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Игроки вкладками (решение автора: без длинной прокрутки): на вкладке — номер, очки и отметка хода,
 * под вкладками — карточка выбранного игрока; по умолчанию — смотрящий. Тексты зданий — в подсказках планшета.
 */
export function PlayersPanel({
  obs,
  state,
  viewer,
  seats,
  pick,
}: {
  obs: Observation;
  state: GameState;
  viewer: number;
  seats: readonly string[];
  /** Свой ход размещения: клик по карте рабочего на планшете выбирает его. */
  pick?: WorkerPick | undefined;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const player = picked ?? viewer;
  const scores = getScores(state);
  return (
    <div className={styles.panel}>
      <RulerStrip obs={obs} />
      <div className={styles.tabs} role="tablist" data-tour="tabs">
        {obs.players.map((_, i) => {
          const color = PLAYER_COLORS[i];
          const turn = state.pending?.player === i;
          const res = obs.players[i]?.resources;
          return (
            <button
              key={i}
              role="tab"
              aria-selected={i === player}
              className={`${styles.tab} ${i === player ? styles.tabActive : ''}`}
              style={{ '--c': color } as CSSProperties}
              onClick={() => setPicked(i === viewer ? null : i)}
              title={`${playerName(i)}${i === viewer ? ' (вы)' : seats[i] === 'guest' ? ' (гость)' : seats[i] === 'human' || seats[i] === 'remote' ? '' : ' (бот)'}${turn ? ' — сейчас ходит' : ''}`}
            >
              <span className={styles.tabHead}>
                {turn && <span className={styles.turnMark}>▶</span>}
                {playerName(i)}
                <span className={styles.tabVp}>
                  {scores.find((s) => s.player === i)?.vp ?? 0}
                  <Icon name="vp" size={14} />
                </span>
              </span>
              {/* Ресурсы игрока второй строкой во вкладке (автор 24.11). */}
              <span className={styles.tabRes}>
                {(['gold', 'blood', 'ore', 'compromat'] as const).map((r) => (
                  <span key={r}>
                    {res?.[r] ?? 0}
                    <Icon name={r} size={12} />
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <PlayerCard
        obs={obs}
        state={state}
        player={player}
        seat={seats[player] ?? 'human'}
        isViewer={player === viewer}
        pick={player === viewer ? pick : undefined}
      />
      {/* Справка по профессиям (автор 30.11): навести или зажать — эффект. */}
      <div className={styles.profLegend} data-tour="profession-legend">
        <span className={styles.muted}>Профессии:</span>
        {PROFESSION_ORDER.map((p) => (
          <span
            key={p}
            className={styles.prof}
            style={profStyle(p)}
            title={`${PROFESSIONS[p].name}: ${PROFESSIONS[p].text}`}
          >
            {PROFESSIONS[p].name}
          </span>
        ))}
      </div>
    </div>
  );
}
