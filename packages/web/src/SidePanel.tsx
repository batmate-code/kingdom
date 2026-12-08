import { playerName } from '@vampire/core';
import type { CSSProperties } from 'react';
import {
  battleCriterionText,
  cityContributions,
  decreeText,
  presenceText,
  placeRewardsText,
  reconTriggerText,
  buildingCost,
  getScores,
  questCard,
  questReward,
  type GameState,
  type Observation,
  type Worker,
} from '@vampire/core';
import {
  BATTLE_CARD_REGIONS,
  BATTLE_CARDS,
  BUILDING_EFFECTS,
  BUILDINGS,
  CHARACTERS,
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  PROFESSION_ORDER,
  PROFESSIONS,
  QUEST_GROUP_NAMES,
  QUEST_UPGRADE_COST,
  RECON,
  CITY_CARDS,
  CITY_CONFLICT,
  CITY_SIDE_NAMES,
  CITY_SIDES,
  DECREES,
  PRESENCE,
  RECON_CARDS,
  RULER,
  type QuestReward,
  type QuestTier,
  REGION_ORDER,
  type BuildingId,
  type RegionId,
} from '@vampire/data';
import { PLAYER_COLORS } from './players';
import { profStyle, QUEST_GROUP_COLORS } from './colors';
import { Icon, RichText } from './Icon';
import { locName, regionName, seatLabel } from './labels';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { BuildingBadge } from './BuildingBadge';
import { backUrl } from './cards';
import { useHoveredWorker } from './hover';
import { buildingName, isReverseView, OBELISK_TEXT, SPIRE_TEXT } from './reverseView';
import { CharacterCard } from './CharacterCard';
import { TOKEN_IMG } from './CombatModal';
import styles from './SidePanel.module.css';

/**
 * Правая колонка экрана партии (по образцу панелей игроков BGA): карточки игроков вкладками,
 * под планшетом своего игрока — рука компромата.
 */

const BUILDING_TEXT: Record<BuildingId, string> = {
  crypt: `+${BUILDING_EFFECTS.cryptStrength} к силе в бою региона, если ваш рабочий в соседней локации`,
  abbey: `+${BUILDING_EFFECTS.abbeyBloodPerDisplacement} кр за каждое вытеснение из соседней локации`,
  shop: `+${BUILDING_EFFECTS.shopGoldPerVisit} зол, когда чужой рабочий приходит в соседнюю локацию`,
  citadel: `Лес: +${BUILDING_EFFECTS.forestCitadelStrength} к силе в бою; Долина: содержание −${BUILDING_EFFECTS.valleyCitadelUpkeepDiscount} кр; Город: +${BUILDING_EFFECTS.cityCitadelCompromatPerVisit} комп за чужой визит`,
  obelisk: OBELISK_TEXT,
};

/** Текст здания с учётом режима: в эксперименте у Цитадели (Шпиля) другой эффект. */
function buildingText(obs: Observation, type: BuildingId): string {
  return type === 'citadel' && isReverseView(obs) ? SPIRE_TEXT : BUILDING_TEXT[type];
}

function where(w: Worker): string {
  const p = w.position;
  if (p.kind === 'reserve') return 'в запасе';
  if (p.kind === 'hospital') return 'в госпитале';
  if (p.kind === 'citadelSpot') return regionName(p.region);
  return `${locName(p.location)} · ${p.slot}`;
}

function costText(obs: Observation, type: BuildingId): string {
  const c = buildingCost(obs, type);
  // Все ресурсы цены: у Обелиска (эксперимент) — руда и компромат.
  return [
    c.gold ? `${c.gold} зол` : '',
    c.blood ? `${c.blood} кр` : '',
    c.ore ? `${c.ore} руд` : '',
    c.compromat ? `${c.compromat} комп` : '',
  ]
    .filter(Boolean)
    .join(' + ');
}

/** Награда уровня значками: престиж и ПО. */
export function QuestRewardIcons({ reward }: { reward: QuestReward }) {
  return (
    <span className={styles.questReward}>
      {reward.prestige ? (
        <span>
          {reward.prestige}
          <Icon name="prestige" size={12} />
        </span>
      ) : null}
      {reward.vp ? (
        <span>
          {reward.vp}
          <Icon name="vp" size={12} />
        </span>
      ) : null}
    </span>
  );
}

/**
 * Лицо карты компромата (автор 29.11): по строке на уровень — цена улучшения в картах компромата
 * (кроме первого) и требование, награда — в правом нижнем углу; группа в шапке.
 */
export function QuestCardFace({
  id,
  reached = 0,
  paid = 3,
}: {
  id: string;
  /** Раскладка в конце партии: уровень, награду за который игрок получит (подсвечен). */
  reached?: number;
  /** Оплаченный вложенными картами уровень: выше — приглушены. */
  paid?: number;
}) {
  const q = questCard(id);
  const cost = [0, QUEST_UPGRADE_COST[2], QUEST_UPGRADE_COST[3]];
  return (
    <div
      className={styles.questCard}
      style={{ '--qc': QUEST_GROUP_COLORS[q.group] } as CSSProperties}
    >
      <div className={styles.questHeader}>{QUEST_GROUP_NAMES[q.group]}</div>
      <div className={styles.questTiers}>
        {q.tiers.map((t, k) => (
          <div
            key={k}
            className={`${styles.questTier} ${reached === k + 1 ? styles.questTierWon : ''} ${k + 1 > paid ? styles.questTierUnpaid : ''}`}
          >
            {/* Награда — первой в разметке: она плавает в правом нижнем углу, текст её обтекает. */}
            <QuestRewardIcons reward={questReward(id, (k + 1) as QuestTier)} />
            <span className={styles.questText}>
              {cost[k] ? (
                <>
                  <span className={styles.questCost}>
                    {cost[k]}
                    <Icon name="compromat" size={9} />
                  </span>
                  +{' '}
                </>
              ) : null}
              {t.text}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Во сколько раз увеличенная карта (поверх экрана) больше карты в руке. */
const QUEST_PREVIEW_SCALE = 2;

/**
 * Квесты компромата: своя рука карт внахлёст (автор 29.11). Наведённая карта показывается
 * увеличенной поверх всего экрана (портал в body, мимо обрезки панели); мышь её не ловит, поэтому
 * можно вести курсор вдоль руки. Выполнение до конца партии не показывается — проверка в конце.
 */
function QuestHand({ obs, player }: { obs: Observation; player: number }) {
  const hand = obs.viewer === player ? (obs.quests?.hand ?? []) : [];
  const [hover, setHover] = useState<{ index: number; rect: DOMRect } | null>(null);
  const shown = hover && hand[hover.index];
  let preview = null;
  if (hover && shown) {
    const w = 104 * QUEST_PREVIEW_SCALE;
    const h = 156 * QUEST_PREVIEW_SCALE;
    const left = Math.min(
      Math.max(8, hover.rect.left + hover.rect.width / 2 - w / 2),
      window.innerWidth - w - 8,
    );
    const top = Math.max(8, hover.rect.top - h + 40);
    preview = createPortal(
      <div className={styles.questPreview} style={{ left, top, width: w, height: h }}>
        <div style={{ transform: `scale(${QUEST_PREVIEW_SCALE})`, transformOrigin: 'top left' }}>
          <QuestCardFace id={shown} />
        </div>
      </div>,
      document.body,
    );
  }
  return (
    <div className={styles.quests}>
      <h4 className={styles.sectionTitle}>Компромат ({hand.length})</h4>
      {hand.length === 0 && <div className={styles.muted}>карт нет — их дают за компромат</div>}
      <div className={styles.questFan} onMouseLeave={() => setHover(null)}>
        {hand.map((id, i) => (
          <div
            key={`${id}-${i}`}
            className={`${styles.questSlot} ${hover?.index === i ? styles.questSlotActive : ''}`}
            onMouseEnter={(e) =>
              setHover({ index: i, rect: e.currentTarget.getBoundingClientRect() })
            }
          >
            <QuestCardFace id={id} />
          </div>
        ))}
      </div>
      {preview}
    </div>
  );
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
        <CharacterCard id={w.character} size="lg" />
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
 * престижа со стрелками), справа Цитадель, внизу три карты рабочих с номерами. Эффект здания —
 * подсказкой при наведении на строку.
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
  const citadel = builtOf('citadel')[0];
  const obelisk = builtOf('obelisk')[0];
  const p = obs.players[player];
  return (
    <div className={styles.planshet}>
      <div className={styles.chains}>
        {(['crypt', 'abbey', 'shop'] as const).map((type) => {
          const built = builtOf(type).length;
          return (
            <div
              key={type}
              className={styles.chainRow}
              title={`${BUILDINGS[type].name}: ${BUILDING_TEXT[type].replace(/ зол/g, ' золото').replace(/ кр /g, ' крови ')}`}
            >
              <span className={styles.bIcon}>
                <BuildingBadge type={type} />
                <span className={styles.bCost}>
                  <RichText text={costText(obs, type)} />
                </span>
              </span>
              {BUILDINGS[type].prestige.map((pr, i) => (
                <span key={i} className={styles.chainStep}>
                  {i > 0 && <span className={styles.arrow}>→</span>}
                  <PrestigeHex value={pr} filled={i < built} color={color} />
                </span>
              ))}
            </div>
          );
        })}
        {/* Цитадель (в эксперименте — Шпиль и Обелиск) одной строкой под зданиями: справа на
            планшете (310 px) для них нет места. */}
        <div className={styles.monuments}>
          <Monument
            obs={obs}
            type="citadel"
            built={citadel}
            color={color}
            note={isReverseView(obs) && (p?.bonusVp ?? 0) > 0 ? `+${p?.bonusVp} ПО` : null}
          />
          {isReverseView(obs) && !obs.ruler && (
            <Monument obs={obs} type="obelisk" color={color} built={obelisk} note={null} />
          )}
        </div>
      </div>
      <div className={styles.cards}>
        {own.map((w, i) => {
          const ch = w.character ? CHARACTERS[w.character] : null;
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
              title={
                ch
                  ? `${i + 1}. ${ch.name} (содержание ${ch.upkeep}): ${ch.text}${w.profession ? `. Профессия: ${PROFESSIONS[w.profession].name}` : ''}. ${where(w)}`
                  : `${i + 1}. Рабочий без улучшения. ${where(w)}`
              }
            >
              {w.character ? (
                <div className={styles.cardImg}>
                  <CharacterCard id={w.character} size="sm" />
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
      style={{ borderLeftColor: color, ...(turn ? { boxShadow: `0 0 0 2px ${color}` } : {}) }}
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

      <div className={styles.resources}>
        {(['gold', 'blood', 'ore', 'compromat'] as const).map((r) => (
          <span key={r} className={styles.res}>
            <b>{p.resources[r]}</b> <Icon name={r} size={18} />
          </span>
        ))}
      </div>

      {/* Эксперимент: постоянная сила с отметки −3 по регионам. */}
      {isReverseView(obs) && REGION_ORDER.some((r) => p.undergroundStrength[r] > 0) && (
        <div className={styles.underground} title="Постоянная сила в боях региона (отметка −3)">
          {REGION_ORDER.filter((r) => p.undergroundStrength[r] > 0).map((r) => (
            <span key={r} className={styles.res}>
              +{p.undergroundStrength[r]} <Icon name="strengthToken" size={16} /> {regionName(r)}
            </span>
          ))}
        </div>
      )}

      <Planshet obs={obs} player={player} pick={pick} />

      <div className={styles.tokens}>
        {/* Жетоны боя: в руке — ярко, потраченные (в сбросе) — тускло и зачёркнуто. v2: их нет. */}
        {(obs.ruler ? [] : COMBAT_TOKEN_ORDER).flatMap((t) => {
          const { hand, discard } = p.combatTokens;
          const chip = (n: number, spent: boolean) => (
            <span
              key={`${t}-${spent}`}
              className={`${styles.tokenChip} ${spent ? styles.spent : ''}`}
              title={`${COMBAT_TOKENS[t].name}${spent ? ' — потрачен' : ''}: ${COMBAT_TOKENS[t].text}`}
            >
              <img src={TOKEN_IMG[t]} alt="" />
              {COMBAT_TOKENS[t].name}
              {n > 1 ? ` ×${n}` : ''}
            </span>
          );
          return [
            ...(hand[t] > 0 ? [chip(hand[t], false)] : []),
            ...(discard[t] > 0 ? [chip(discard[t], true)] : []),
          ];
        })}
      </div>

      {/* Своя рука компромата — под планшетом (автор 30.11: без секции «Ваш запас»). */}
      {isViewer && obs.quests && <QuestHand obs={obs} player={player} />}
    </section>
  );
}

/**
 * Цитадель/Шпиль или Обелиск на планшете — как строка здания слева: значок, цена, престиж;
 * под ценой — где построено (и сколько ПО принёс Шпиль).
 */
function Monument({
  obs,
  type,
  color,
  built,
  note,
}: {
  obs: Observation;
  type: 'citadel' | 'obelisk';
  color: string;
  built: { region: RegionId } | undefined;
  note: string | null;
}) {
  const name = buildingName(obs, type);
  return (
    <div className={styles.chainRow} title={`${name}: ${buildingText(obs, type)}`}>
      <span className={styles.bIcon}>
        <BuildingBadge type={type} spire={isReverseView(obs)} />
        <span className={styles.bCost}>
          <RichText text={costText(obs, type)} />
        </span>
        {built && (
          <span className={styles.citadelWhere}>
            {regionName(built.region)}
            {note && <> · {note}</>}
          </span>
        )}
      </span>
      <PrestigeHex value={BUILDINGS[type].prestige[0] ?? 0} filled={!!built} color={color} />
    </div>
  );
}

/** Город (v2): открытая карта наград и сила рабочих по сторонам; жетоны Правителя скрыты. */
// Стороны рабочих открыты всем; жетоны Правителя — из наблюдения (скрыты до вскрытия).
export function cityInfo(obs: Observation, state: GameState) {
  const card = obs.ruler?.cityCard;
  if (!card) return null;
  const tokens = obs.ruler?.cityTokens ?? {};
  const bag = CITY_CONFLICT.rulerTokenBag;
  const range = `${Math.min(...bag)}–${Math.max(...bag)}`;
  const sides = CITY_SIDES.map((side) => {
    const strength = cityContributions(state)
      .filter((x) => x.side === side)
      .reduce((sum, x) => sum + x.strength, 0);
    return `${CITY_SIDE_NAMES[side]} ${strength} + ${tokens[side] ?? `?(${range})`}`;
  });
  return {
    name: CITY_CARDS[card].name,
    sides: sides.join(' против '),
    rewards: `Награды победившей стороны: ${placeRewardsText(CITY_CARDS[card].places)}. Равенство сторон — победа Правителя`,
  };
}

function CityLine({ obs, state }: { obs: Observation; state: GameState }) {
  const info = cityInfo(obs, state);
  if (!info) return null;
  return (
    <span title={info.rewards}>
      Город: «{info.name}» · {info.sides}
    </span>
  );
}

/**
 * v2: Правитель — очки до порога и конфликты раунда: сила открыта, карта битвы закрыта до вскрытия.
 */
function RulerStrip({ obs, state }: { obs: Observation; state: GameState }) {
  const ruler = obs.ruler;
  if (!ruler) return null;
  // Разведка: свой трек (общий или по регионам) и открытые карты-триггеры.
  const track = ruler.recon[obs.viewer] ?? {};
  const recon = obs.config.rules.reconTracks;
  return (
    <div
      className={styles.ruler}
      title={`Правитель: +${RULER.vpPerRound} в конце раунда, +${RULER.vpPerWin} за первое место в конфликте. Наберёт ${RULER.vpTarget} — все проиграли`}
    >
      <b>
        Правитель {ruler.vp}/{RULER.vpTarget}
      </b>
      {BATTLE_CARD_REGIONS.map((r) => {
        const card = ruler.battle[r];
        const strength = ruler.strength[r];
        if (strength === undefined) return null;
        return (
          <span
            key={r}
            title={
              card
                ? `«${BATTLE_CARDS[card].name}»: ${battleCriterionText(BATTLE_CARDS[card].criterion)}`
                : 'Карта битвы закрыта до конфликта'
            }
          >
            {regionName(r)}: сила {strength}, {card ? `«${BATTLE_CARDS[card].name}»` : 'карта ?'}
            {recon !== 'off' && ruler.reconCards[r] && (
              <i
                title={`Разведка: +${RECON_CARDS[ruler.reconCards[r]].gain}, если ${reconTriggerText(RECON_CARDS[ruler.reconCards[r]].trigger)}`}
              >
                {' '}
                · разведка: {reconTriggerText(RECON_CARDS[ruler.reconCards[r]].trigger)}
                {recon === 'perRegion' && ` (${track[r] ?? 0}/${RECON.threshold})`}
              </i>
            )}
          </span>
        );
      })}
      {(ruler.decree || ruler.presence) && (
        <span title={`Первое место там, где стоит Правитель, — +${PRESENCE.winVp} ПО`}>
          {ruler.decree
            ? `Указ «${DECREES[ruler.decree].name}»: ${decreeText(ruler.decree)}`
            : 'Указа нет'}
          {ruler.presence &&
            ` · Правитель: ${regionName(ruler.presence)}${ruler.decree ? ` — ${presenceText(DECREES[ruler.decree].presence)}` : ''}, 1-е место +${PRESENCE.winVp} ПО`}
        </span>
      )}
      {ruler.cityCard && <CityLine obs={obs} state={state} />}
      {recon === 'shared' && (
        <span title="Дошёл до порога — в свой ход можно тайно посмотреть карту битвы Леса или Долины">
          Ваша разведка: {track.shared ?? 0}/{RECON.threshold}
        </span>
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
      <RulerStrip obs={obs} state={state} />
      <div className={styles.tabs} role="tablist">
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
              style={{ borderColor: color, ...(i === player ? { background: color } : {}) }}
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
      <div className={styles.profLegend}>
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
