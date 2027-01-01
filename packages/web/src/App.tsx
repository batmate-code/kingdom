import {
  getScores,
  NEW_RULES,
  type Action,
  type PlayerScore,
  type RuleToggles,
  upgradeOwner,
} from '@vampire/core';
import {
  FACTIONS,
  FACTION_DEFAULTS,
  FACTION_ORDER,
  FACTION_SETTING_LABELS,
  type FactionSettings,
} from '@vampire/data';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './App.module.css';
import { ActionBar } from './ActionBar';
import { EntryPrice } from './EntryPrice';
import { Watch } from './Watch';
import { FRAME_VARS } from './panelFrame';
import { PLAYER_COLORS } from './players';
import { BoardSvg, type BoardTargets } from './board/BoardSvg';
import { Icon, RichText } from './Icon';
import { CombatModal } from './CombatModal';
import { CombatResultModal } from './CombatResultModal';
import { UndoVoteModal } from './UndoVoteModal';
import { ResourceToasts } from './ResourceToasts';
import { useMotionBusy } from './board/tokenMotion';
import { ChoiceModal } from './ChoiceModal';
import type { StepOption } from './choiceSteps';
import { RearmModal } from './RearmModal';
import { UpkeepModal, type UpkeepPlan } from './UpkeepModal';
import { DraftModal } from './DraftModal';
import { FactionModal, RoundModal } from './RoundModal';
import { GameOverModal } from './GameOverModal';
import { factionIntro, screenView, targetHint, isNarrow } from './view';
import { TurnToast } from './TurnToast';
import { PlayersPanel } from './SidePanel';
import { playerName } from './labels';
import { useGame, type HostRoom, type Seat } from './store';
import { inviteUrl, joinAsGuest, useOnline } from './online/connect';
import { inviteFrom } from './online/invite';
import { Coach } from './tutorial/Coach';
import {
  advance,
  allows,
  marks,
  momentOf,
  overBoard,
  seek,
  type LessonWindow,
} from './tutorial/lesson';
import { findLesson, LESSONS } from './tutorial/lessons';

const SALE_RESOURCES = [
  { id: 'gold', name: 'золото' },
  { id: 'blood', name: 'кровь' },
  { id: 'ore', name: 'руда' },
  { id: 'compromat', name: 'компромат' },
] as const;

const SEAT_NAME: Record<string, string> = {
  human: 'Человек',
  guest: 'Гость по ссылке',
  heuristic: 'Умный бот',
  random: 'Случайный бот',
  'random-grouped': 'Случайный бот (по ступеням)',
};
// В меню — только места из SEAT_NAME; служебные версии эвристики остаются для симулятора.
const BOT_OPTIONS = Object.keys(SEAT_NAME);

/** Стартовый экран (автор 02.01): «Начать» ведёт к настройкам партии, «Обучение» — сразу в урок. */
function Home() {
  const startLesson = useGame((s) => s.startLesson);
  const [setup, setSetup] = useState(false);
  if (setup) return <Setup onBack={() => setSetup(false)} />;
  // shortcut: урок один и запускается сразу; появится второй — нужен выбор из LESSONS.
  const [lesson] = LESSONS;
  return (
    <section className={`${styles.setup} ${styles.home}`}>
      <h1>Bloodministration</h1>
      <button className="primary" onClick={() => setSetup(true)}>
        Начать
      </button>
      {lesson && <button onClick={() => startLesson(lesson)}>Обучение</button>}
    </section>
  );
}

function Setup({ onBack }: { onBack(): void }) {
  const start = useGame((s) => s.start);
  const [seats, setSeats] = useState<Seat[]>(['human', 'heuristic', 'heuristic']);
  // Имена игроков (автор 30.11): пустое поле — «Игрок N».
  const [names, setNames] = useState<string[]>([]);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000));
  const [newRules, setNewRules] = useState(true);
  const [settings, setSettings] = useState<FactionSettings>(FACTION_DEFAULTS);
  // Фракций три — по одной на игрока (п. 137): вчетвером остаётся прежняя v3.
  const fits = seats.length <= FACTION_ORDER.length;
  const modern = newRules && fits;
  return (
    <section className={styles.setup}>
      <button className={styles.back} onClick={onBack}>
        ◂ Назад
      </button>
      <div className={styles.kicker}>Новая партия</div>
      <h1>Bloodministration</h1>

      <div className={styles.sectionHead}>
        <span>Игроки</span>
        <span className={styles.count}>
          <button
            disabled={seats.length <= 2}
            onClick={() => setSeats(seats.slice(0, -1))}
            title="Убрать игрока"
          >
            −
          </button>
          <button
            disabled={seats.length >= 4}
            onClick={() => setSeats([...seats, 'heuristic'])}
            title="Добавить игрока"
          >
            +
          </button>
        </span>
      </div>
      <ol className={styles.seats}>
        {seats.map((seat, i) => (
          <li key={i} className={styles.seatRow} style={{ ['--c' as string]: PLAYER_COLORS[i] }}>
            <span className={styles.seatNum} style={{ background: PLAYER_COLORS[i] }}>
              {i + 1}
            </span>
            <input
              className={styles.seatName}
              aria-label={`Имя игрока ${i + 1}`}
              placeholder={`Игрок ${i + 1}`}
              maxLength={16}
              value={names[i] ?? ''}
              onChange={(e) => {
                const next = [...names];
                next[i] = e.target.value;
                setNames(next);
              }}
            />
            <select
              aria-label={`Кто играет за игрока ${i + 1}`}
              value={seat}
              onChange={(e) => setSeats(seats.map((s, j) => (j === i ? e.target.value : s)))}
            >
              {BOT_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {SEAT_NAME[b] ?? b}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ol>

      <div className={styles.sectionHead}>Правила</div>
      <div className={styles.rules} role="radiogroup" aria-label="Правила">
        <label className={styles.rule}>
          <input
            type="radio"
            name="rules"
            checked={modern}
            disabled={!fits}
            onChange={() => setNewRules(true)}
          />
          <span>
            Новые: фракции, стройка из деталей, колода со стажем, «Залог»
            {!fits && ` — до ${FACTION_ORDER.length} игроков`}
          </span>
        </label>
        <label className={styles.rule}>
          <input type="radio" name="rules" checked={!modern} onChange={() => setNewRules(false)} />
          <span>Прежние (v3)</span>
        </label>
      </div>

      {modern && (
        <details className={styles.rules}>
          <summary>Числа варианта «Фракции»</summary>
          {(Object.keys(FACTION_DEFAULTS) as (keyof FactionSettings)[]).map((key) => (
            <label key={key} className={styles.setting}>
              <span>{FACTION_SETTING_LABELS[key]}</span>
              {key === 'saleResource' ? (
                <select
                  value={settings.saleResource}
                  onChange={(e) => {
                    const saleResource = SALE_RESOURCES.find((r) => r.id === e.target.value)?.id;
                    if (saleResource) setSettings({ ...settings, saleResource });
                  }}
                >
                  {SALE_RESOURCES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="number"
                  min={0}
                  max={9}
                  value={settings[key]}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      [key]: Math.min(9, Math.max(0, Math.floor(Number(e.target.value)))),
                    })
                  }
                />
              )}
            </label>
          ))}
        </details>
      )}

      <div className={styles.footer}>
        <label className={styles.seed}>
          Seed
          <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
        </label>
        <button
          className="primary"
          onClick={() =>
            start(seats, seed, modern ? NEW_RULES : {}, names.slice(0, seats.length), settings)
          }
        >
          Начать партию
        </button>
      </div>
    </section>
  );
}

function Game() {
  const {
    state,
    seats,
    log,
    error,
    botStep,
    reset,
    act,
    undo,
    canUndo: undoable,
    lastMove,
    combatReports,
    hostRoom,
    guest,
    undoVote,
    lesson,
    setLesson,
  } = useGame();
  const course = findLesson(lesson?.id);
  // Растёт, когда ученик пробует не тот ход: реплика урока встряхивается.
  const [nudge, setNudge] = useState(0);
  // Компонент подписан на весь store — кнопка пересчитывается после каждого хода. У гостя
  // своей истории нет: можно ли просить отмену, говорит снимок хоста.
  const canUndo = undoable();
  const [delay, setDelay] = useState(400);
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // Панель игроков: на широком экране открыта, на телефоне — выдвижная, по кнопке.
  const [sideOpen, setSideOpen] = useState(() => !isNarrow());
  const [menuOpen, setMenuOpen] = useState(false);
  const [focus, setFocus] = useState<Action[] | null>(null);
  // Пройденные шаги вложенного выбора и переключатель жетона фракции.
  const [path, setPath] = useState<readonly StepOption[]>([]);
  const [token, setToken] = useState(false);
  const cancel = () => {
    setFocus(null);
    setPath([]);
  };
  // Окно начала раунда: какой раунд уже показан; очки на начало каждого раунда — для «+N за раунд».
  const [roundShown, setRoundShown] = useState(0);
  // Экран фракции: кому уже показан (за одним экраном могут сидеть несколько людей).
  const [introShown, setIntroShown] = useState<readonly number[]>([]);
  const roundScores = useRef<Record<number, PlayerScore[]>>({});
  const roundOpen = state !== null && state.phase !== 'gameOver' && state.round > roundShown;
  if (state && roundScores.current[state.round] === undefined) {
    roundScores.current[state.round] = getScores(state);
  }
  // Окно конца партии (автор 24.11): показывается, пока его не закрыли.
  const [gameOverClosed, setGameOverClosed] = useState(false);
  useEffect(() => {
    if (state?.phase !== 'gameOver') setGameOverClosed(false);
  }, [state?.phase]);
  // Окно итогов боя: первый ещё не просмотренный бой (id итогов растут на всю сессию).
  // После перезагрузки бои, прошедшие до неё, считаются просмотренными — окна не встают в очередь.
  const [combatSeen, setCombatSeen] = useState(() =>
    Math.max(-1, ...useGame.getState().combatReports.map((r) => r.id)),
  );
  const combatResult = combatReports.find((r) => r.id > combatSeen) ?? null;
  const logEnd = useRef<HTMLDivElement>(null);
  const pending = state?.pending ?? null;
  const botTurn = pending !== null && seats[pending.player] !== 'human';

  // Новое состояние — сбросить выбор рабочего и варианты цели. До показа экрана: иначе сброс мог
  // прийти уже после быстрого клика и отменить его.
  useLayoutEffect(() => {
    setFocus(null);
    setSelected(null);
    setPath([]);
    setToken(false);
  }, [state]);

  // Стройка одним кликом: деталь уже положена — взять её с выбранной клетки. У гостя ответ хоста
  // приходит позже, поэтому клетка ждёт своего решения.
  const [wantedCell, setWantedCell] = useState<number | null>(null);
  useEffect(() => {
    if (wantedCell === null || pending?.kind === 'build') return;
    setWantedCell(null);
    if (pending?.kind === 'takePart') act({ type: 'takePart', cell: wantedCell });
  }, [wantedCell, pending, act]);

  // Содержание решено сразу за все карты: остальные ответы уходят, когда до карты дойдёт очередь.
  const [upkeep, setUpkeep] = useState<UpkeepPlan | null>(null);
  useEffect(() => {
    if (!upkeep) return;
    if (pending?.kind !== 'upkeep' || botTurn) {
      setUpkeep(null);
      return;
    }
    const { [pending.workerId]: choice, ...rest } = upkeep;
    if (!choice) {
      // Ответ за эту карту уже отправлен (гость ждёт хоста) — или платит уже следующий игрок.
      const mine = state?.workers.some((w) => w.id in rest && w.owner === pending.player);
      if (!mine) setUpkeep(null);
      return;
    }
    setUpkeep(Object.keys(rest).length > 0 ? rest : null);
    act({ type: 'upkeep', choice });
  }, [upkeep, pending, botTurn, act, state]);

  // Ctrl+Z — отменить ход; Esc — отменить выбор.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      }
      if (e.key === 'Escape') {
        setFocus(null);
        setPath([]);
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  const motionBusy = useMotionBusy();
  // Соперники ждут и пока ученик читает реплику урока.
  const reading =
    course && lesson && state && botTurn
      ? seek(course, lesson, momentOf(state, null, false, null), { state, legal: [] }) !== null
      : false;
  useEffect(() => {
    // Боты ждут, пока открыты окна и пока игроки решают, отменять ли ход.
    // …и пока фишка едет по полю и стоит полсекунды на месте (автор 24.11).
    if (!botTurn || paused || roundOpen || combatResult || undoVote || motionBusy || reading)
      return;
    const t = setTimeout(() => botStep(), delay);
    return () => clearTimeout(t);
  }, [
    state,
    botTurn,
    paused,
    roundOpen,
    combatResult,
    undoVote,
    motionBusy,
    reading,
    delay,
    botStep,
  ]);

  // Тело в фигурных скобках: в новых Chrome scrollIntoView возвращает Promise, а эффект может
  // вернуть только функцию очистки.
  useEffect(() => {
    void logEnd.current?.scrollIntoView({ block: 'end' });
  }, [log]);

  if (!state) return null;
  const view = screenView(
    state,
    seats,
    { selected, focus, path, token },
    guest ? { viewer: guest.seat, legal: guest.legal } : null,
  );
  const { viewer, obs, legal, slots, plots, choices, spots, options, barLegal } = view;
  const { strengths, drafting } = view;
  const intro = introShown.includes(viewer) ? undefined : factionIntro(state, viewer);
  // Урок: реплика для этого момента; ход, которого она не просит, не делается.
  const openWindow: LessonWindow | null = intro
    ? 'faction'
    : combatResult
      ? 'fight'
      : roundOpen
        ? 'round'
        : state.phase === 'gameOver' && !gameOverClosed
          ? 'end'
          : null;
  const moment = momentOf(state, openWindow, !botTurn, combatResult?.region ?? null);
  const lessonView = { state, legal: openWindow ? [] : legal };
  const line = course && lesson ? seek(course, lesson, moment, lessonView) : null;
  const allowed = (a: Action) => !line || allows(line.step, a, lessonView);
  const boardOnly = line !== null && overBoard(line.step, lessonView);
  const nextLine = () => {
    if (!course || !line) return;
    const after = advance(course, line.at);
    setLesson(after);
    // Последняя реплика об открытом окне закрывает и его.
    if (after && seek(course, after, moment, lessonView)) return;
    if (intro) setIntroShown([...introShown, viewer]);
    else if (combatResult) setCombatSeen(combatResult.id);
    else if (roundOpen) setRoundShown(state.round);
  };
  const play = (a: Action): boolean => {
    if (!allowed(a)) {
      setNudge(nudge + 1);
      return false;
    }
    act(a);
    nextLine();
    return true;
  };
  const only = (cells: Record<string, Action[]>) =>
    Object.fromEntries(
      Object.entries(cells).flatMap(([k, list]) => {
        const left = list.filter(allowed);
        return left.length > 0 ? [[k, left]] : [];
      }),
    );
  const myScore = getScores(state).find((sc) => sc.player === viewer);
  const step = (o: StepOption) => {
    if (o.action) play(o.action);
    else setPath([...view.path, o]);
  };
  const back = path.length > 0 ? () => setPath(path.slice(0, -1)) : undefined;
  const [spot] = Object.keys(spots);
  // Телефон: в фишку рабочего трудно попасть пальцем — эти варианты есть и кнопками.
  const barSteps =
    isNarrow() && spot?.startsWith('worker:')
      ? [...new Set([...Object.values(spots).flatMap((o) => o ?? []), ...options])]
      : options;
  // Окошко — только когда выбирать на поле нечего.
  const modalChoice =
    !spot && !(pending?.kind === 'takePart' && wantedCell !== null) ? choices : null;
  // Само окно ждёт, пока долетит фишка соперника; на клик по полю отвечает сразу.
  const choiceWaits = motionBusy && !focus && path.length === 0;
  const faction = obs.players[viewer]?.faction?.id;
  const targets: BoardTargets | undefined =
    spot || Object.keys(slots).length + Object.keys(plots).length > 0
      ? {
          slots: only(slots),
          plots: only(plots),
          spots,
          picked: view.path.flatMap((o) => o.spot ?? []),
          hint: (actions) => targetHint(state, viewer, actions),
          onPick: (actions) => {
            setPath([]);
            // Деталь выбирают на сетке, даже если подходит только одна.
            if (actions.length === 1 && actions[0]?.type !== 'part') play(actions[0]!);
            else setFocus(actions);
          },
          onStep: step,
        }
      : undefined;

  return (
    <div className={`${styles.game} ${sideOpen ? '' : styles.sideClosed}`}>
      <header className={styles.header}>
        <b>
          Раунд {state.round} / {state.config.rounds}
        </b>
        <span>
          <Icon name="cityEntry" /> <EntryPrice view={state} />
        </span>
        <span className={styles.deck}>Колода: {obs.deckSize}</span>
        <span className={styles.spacer} />
        {/* Телефон: свои ресурсы в шапке вместо колоды (автор 30.11). */}
        <span className={styles.myRes}>
          {(['gold', 'blood', 'ore', 'compromat'] as const).map((r) => (
            <span key={r}>
              {obs.players[viewer]?.resources[r] ?? 0}
              <Icon name={r} size={16} />
            </span>
          ))}
        </span>
        <button
          className={styles.menuButton}
          onClick={() => setMenuOpen(!menuOpen)}
          aria-expanded={menuOpen}
          title="Меню"
        >
          ⋯
        </button>
        {/* На телефоне — выпадающее меню «⋯», на широком экране — в строку шапки. */}
        <div className={`${styles.tools} ${menuOpen ? styles.toolsOpen : ''}`}>
          {hostRoom && <InvitePanel room={hostRoom} />}
          {guest && <GuestStatus />}
          <label>
            Скорость ботов{' '}
            <select value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
              <option value={1200}>медленно</option>
              <option value={400}>обычно</option>
              <option value={60}>быстро</option>
            </select>
          </label>
          <button onClick={() => setPaused(!paused)}>{paused ? '▶ Продолжить' : '⏸ Пауза'}</button>
          <button
            onClick={undo}
            disabled={!canUndo}
            title={
              hostRoom || guest
                ? 'Попросить отменить ваш последний ход — нужно согласие всех игроков'
                : 'Отменить ваш последний ход и ходы ботов после него (Ctrl+Z)'
            }
          >
            ↶ Отменить ход
          </button>
          <button
            onClick={() => {
              reset();
              // Гость уходит из комнаты на экран настройки.
              if (guest) leavePage();
            }}
          >
            {guest ? 'Выйти' : 'Новая партия'}
          </button>
        </div>
      </header>
      <main className={styles.boardArea}>
        <button
          className={styles.sideToggle}
          onClick={() => setSideOpen(!sideOpen)}
          aria-expanded={sideOpen}
          title={sideOpen ? 'Свернуть панель игроков' : 'Открыть панель игроков'}
        >
          {sideOpen ? '»' : '«'} {playerName(viewer)} <Icon name="vp" size={16} />
          {myScore?.vp ?? 0}
        </button>
        <UndoVoteModal />
        <ResourceToasts />
        <BoardSvg
          obs={obs}
          landscape
          targets={targets}
          lastMove={lastMove}
          strengths={strengths}
          openScroll={line?.step.openScroll}
          focus={
            line && isNarrow()
              ? marks(line.step, lessonView).find((m) => !m.startsWith('['))
              : undefined
          }
        />
        <TurnToast
          player={pending?.player ?? null}
          phase={state.phase}
          human={pending !== null && seats[pending.player] === 'human'}
        />
        {combatResult && (
          <CombatResultModal
            report={combatResult}
            earlier={combatReports.filter(
              (r) => r.round === combatResult.round && r.id < combatResult.id,
            )}
            viewer={viewer}
            veto={upgradeOwner(state, 'veto')}
            factions={state.players.map((p) => p.faction?.id)}
            rules={state.config.rules}
            onClose={() => setCombatSeen(combatResult.id)}
          />
        )}
        {state.phase === 'gameOver' && !combatResult && !gameOverClosed && (
          <GameOverModal
            state={state}
            scores={getScores(state)}
            seats={seats}
            viewer={viewer}
            onClose={() => setGameOverClosed(true)}
            onNewGame={() => {
              reset();
              if (guest) leavePage();
            }}
            newGameLabel={guest ? 'Выйти' : 'Новая партия'}
          />
        )}
        {intro && (
          <FactionModal
            faction={intro}
            settings={state.config.factionSettings}
            onClose={() => setIntroShown([...introShown, viewer])}
          />
        )}
        {roundOpen && !combatResult && !intro && (
          <RoundModal
            state={state}
            scores={getScores(state)}
            previous={roundScores.current[state.round - 1] ?? null}
            seats={seats}
            viewer={viewer}
            onClose={() => setRoundShown(state.round)}
          />
        )}
        {!roundOpen && !combatResult && !motionBusy && !boardOnly && (
          <CombatModal
            state={state}
            obs={obs}
            legal={legal}
            strengths={strengths}
            viewer={viewer}
            onPick={play}
          />
        )}
        {/* Выборы игры — в окне над полем (автор 24.11); на поле остаются клики по целям. */}
        {/* Сначала итоги боя, потом следующий выбор (содержание и т. п.). */}
        {modalChoice && !choiceWaits && !combatResult && !roundOpen && !boardOnly && (
          <ChoiceModal
            state={state}
            actions={modalChoice}
            path={view.path}
            options={options}
            viewer={viewer}
            onStep={step}
            onPick={play}
            onPart={(a, cell) => {
              if (play(a)) setWantedCell(cell);
            }}
            onBack={back}
            onCancel={focus ? cancel : undefined}
          />
        )}
        {pending?.kind === 'upkeep' &&
          !botTurn &&
          !upkeep &&
          !motionBusy &&
          !combatResult &&
          !boardOnly &&
          !roundOpen && (
            <UpkeepModal
              key={pending.workerId}
              state={state}
              onConfirm={(plan) => {
                const { [pending.workerId]: choice, ...rest } = plan;
                if (choice && play({ type: 'upkeep', choice }) && Object.keys(rest).length > 0)
                  setUpkeep(rest);
              }}
            />
          )}
        {pending?.kind === 'rearm' &&
          !botTurn &&
          barLegal.length > 0 &&
          !motionBusy &&
          !combatResult &&
          !boardOnly &&
          !roundOpen && <RearmModal state={state} actions={barLegal} onPick={play} />}
        {drafting && (
          <DraftModal
            state={state}
            obs={obs}
            legal={legal}
            onPick={play}
            viewer={viewer}
            pendingPlayer={pending?.player ?? null}
          />
        )}
      </main>
      {sideOpen && <div className={styles.sideBackdrop} onClick={() => setSideOpen(false)} />}
      <aside className={styles.side}>
        <button className={styles.sideClose} onClick={() => setSideOpen(false)}>
          Закрыть ✕
        </button>
        <PlayersPanel
          obs={obs}
          state={state}
          viewer={viewer}
          seats={seats}
          pick={
            pending?.kind === 'placement' && !botTurn
              ? {
                  selected,
                  onPick: (id) => {
                    setSelected(selected === id ? null : id);
                    // На телефоне панель закрывает поле — после выбора рабочего убрать её.
                    if (isNarrow()) setSideOpen(false);
                  },
                }
              : undefined
          }
        />
        <details className={styles.log}>
          <summary>Журнал</summary>
          {log.map((l) => (
            <div key={l.id}>
              <RichText text={l.text} />
            </div>
          ))}
          <div ref={logEnd} />
        </details>
      </aside>
      <div className={styles.barArea}>
        <ActionBar
          state={state}
          legal={
            modalChoice ||
            drafting ||
            combatResult ||
            pending?.kind === 'rearm' ||
            pending?.kind === 'upkeep'
              ? []
              : barLegal
          }
          steps={spot && !combatResult ? barSteps : undefined}
          onStep={step}
          onBack={spot ? back : undefined}
          token={
            view.token && faction && !modalChoice
              ? {
                  ...FACTIONS[faction].token,
                  on: view.token.on,
                  onToggle: () => setToken(!token),
                }
              : undefined
          }
          botTurn={botTurn}
          hint={
            combatResult
              ? 'Закройте итоги боя, чтобы продолжить'
              : spot
                ? path.length > 0
                  ? 'Кликните ещё одну цель или закончите выбор'
                  : `Кликните на поле ${SPOT_NAME[spot.split(':')[0] ?? ''] ?? 'место'}`
                : focus
                  ? 'Выберите вариант для этой цели'
                  : view.token?.on && faction
                    ? FACTIONS[faction].token.text
                    : pending?.kind === 'placement'
                      ? Object.values(slots).some((l) =>
                          l.some((a) => a.type === 'place' && a.displace),
                        )
                        ? 'Кликните гнездо. Красный крест — вытеснить: встанете наверх, а действие получите нижнее'
                        : 'Выберите рабочего на планшете или сразу кликните подсвеченное гнездо'
                      : pending?.kind === 'build'
                        ? 'Кликните подсвеченный участок'
                        : pending?.kind === 'executioner'
                          ? 'Палач: кликните рабочего, которого вытеснить, или откажитесь'
                          : pending?.kind === 'transfer'
                            ? 'Ратуша: кликните слот, куда перейти, или оставьте рабочего на месте'
                            : pending?.kind === 'spyMove'
                              ? 'Шпион: кликните подсвеченный слот, куда перейти, или оставьте его на месте'
                              : pending?.kind === 'draftPick'
                                ? 'Выберите карту в окне драфта'
                                : pending?.kind === 'upgrade'
                                  ? 'Выберите в окне, кого улучшить'
                                  : pending?.kind === 'combatToken'
                                    ? 'Выберите жетон боя в окне над полем'
                                    : pending?.kind === 'rearm'
                                      ? 'Отметьте жетоны боя, которые выкупаете'
                                      : null
          }
          error={error}
          onAct={play}
          onCancel={focus && !modalChoice ? cancel : undefined}
        />
      </div>
      {course && line && !motionBusy && (
        <Coach
          lesson={course}
          at={line.at}
          step={line.step}
          view={lessonView}
          nudge={nudge}
          onNext={nextLine}
          onQuit={() => setLesson(null)}
          onSide={(inSide) => {
            if (inSide || isNarrow()) setSideOpen(inSide);
          }}
        />
      )}
    </div>
  );
}

/** Что кликают на поле — по виду места (Spot). */
const SPOT_NAME: Record<string, string> = {
  region: 'регион',
  location: 'локацию',
  slot: 'слот',
  worker: 'рабочего',
};

/** ?autostart[=seed] — сразу начать партию «человек + 2 бота» (для проверки вида поля). */
function autostartSeed(): number | null {
  const v = new URLSearchParams(window.location.search).get('autostart');
  return v === null ? null : Number(v) || 1;
}

export function App() {
  const params = new URLSearchParams(window.location.search);
  const watch = params.get('watch');
  if (watch) return <Watch file={watch} />;
  return <Play />;
}

function Play() {
  const started = useGame((s) => s.state !== null);
  const invite = inviteFrom(window.location);
  useEffect(() => {
    // Ссылка не меняется без перезагрузки страницы — читаем её здесь же.
    const link = inviteFrom(window.location);
    if (link) {
      joinAsGuest(link.room, link.key);
      return;
    }
    const seed = autostartSeed();
    if (seed !== null && !useGame.getState().state) {
      // ?rule=draftSize=players — переключатели правил (можно несколько).
      const rules = Object.fromEntries(
        new URLSearchParams(window.location.search).getAll('rule').map((r) => r.split('=')),
      ) as Partial<RuleToggles>;
      useGame.getState().start(['human', 'heuristic', 'heuristic'], seed, rules);
    }
  }, []);
  return (
    <div className={styles.app} style={FRAME_VARS}>
      {started ? <Game /> : invite ? <Joining /> : <Home />}
    </div>
  );
}

/** Хост: ссылки-приглашения для кресел гостей и кто из них в сети. */
function InvitePanel({ room }: { room: HostRoom }) {
  const connected = useOnline((s) => s.connected);
  const busy = useOnline((s) => s.hostBusy);
  const [copied, setCopied] = useState<number | null>(null);
  if (busy) {
    return <span className={styles.invites}>Комнату держит другая вкладка этого браузера</span>;
  }
  return (
    <span className={styles.invites}>
      {room.invites.map(({ seat, key }) => (
        <button
          key={seat}
          title="Скопировать ссылку-приглашение"
          onClick={() => {
            void navigator.clipboard
              .writeText(inviteUrl(room.room, key))
              .then(() => setCopied(seat));
          }}
        >
          <span
            className={styles.dot}
            style={{
              background: PLAYER_COLORS[seat],
              opacity: connected.includes(seat) ? 1 : 0.35,
            }}
          />{' '}
          {playerName(seat)}: {connected.includes(seat) ? 'в сети' : 'не в сети'}
          {copied === seat ? ' — ссылка скопирована' : ' — пригласить'}
        </button>
      ))}
    </span>
  );
}

/** Тексты состояния связи гостя. */
const GUEST_LINK_TEXT = {
  connecting: 'Подключение к хосту… Хост должен держать партию открытой во вкладке.',
  slow:
    'Хост не отвечает. Проверьте, что партия у хоста открыта. Если открыта — ваши сети не пропускают ' +
    'прямое соединение (так бывает с мобильным интернетом и рабочими сетями): попробуйте другую сеть.',
  online: 'Онлайн: связь с хостом есть',
  reconnecting: 'Связь с хостом потеряна — переподключение…',
} as const;

/** Гость: состояние связи с хостом. */
function GuestStatus() {
  const { guestLink, rejectMessage } = useOnline();
  return <span className={styles.invites}>{rejectMessage ?? GUEST_LINK_TEXT[guestLink]}</span>;
}

/** Гость открыл ссылку: ждём первый снимок от хоста. */
function Joining() {
  const { guestLink, rejectMessage } = useOnline();
  return (
    <section className={styles.setup}>
      <h1>Bloodministration</h1>
      <p>{rejectMessage ?? GUEST_LINK_TEXT[guestLink]}</p>
      <button onClick={leavePage}>На экран настройки</button>
    </section>
  );
}

/** Гость уходит из комнаты: тот же адрес без приглашения. */
function leavePage(): void {
  window.location.href = window.location.pathname;
}
