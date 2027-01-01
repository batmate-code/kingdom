/**
 * Консольная игра для агента (LLM или человека): партия хранится в JSON-файле, каждый вызов —
 * один ход. Агент видит только наблюдение своего игрока (getObservation), выбирает ход по номеру
 * и пишет обоснование. Рядом записывается ход, который выбрал бы эвристический бот, — по
 * расхождениям потом дорабатываем бота.
 *
 *   npm run agent -- new  --file g.json --seats agent,heuristic,heuristic [--seed N] [--rule k=v]
 *   npm run agent -- show --file g.json [--seat N]
 *   npm run agent -- wait --file g.json --seat N [--timeout 540]   (ждать своего хода)
 *   npm run agent -- act  --file g.json [--seat N] --choice 3 --expect "часть названия хода" --why "…"
 *   npm run agent -- log  --file g.json          (решения агента и расхождения с ботом)
 *
 * Ходы ботов и единственные допустимые ходы выполняются автоматически. Если агентов за столом
 * несколько, --seat (номер игрока, с 1) обязателен: без него show и act показали бы чужую руку.
 * --expect защищает от случайного хода: номер выполняется, только если его название содержит текст.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BOT_FACTORIES } from '@vampire/bots';
import {
  freeHand,
  actionLabel,
  applyAction,
  buildCost,
  buildLabel,
  combatStrengths,
  cityEntryPrice,
  createGame,
  decisionTitle,
  eventText,
  getLegalActions,
  getObservation,
  getScores,
  isTerminal,
  locName,
  playerName,
  priceText,
  regionName,
  workerLabel,
  decreeText,
  partCost,
  plotName,
  presenceText,
  battleRewardTexts,
  hiddenPerRegion,
  presenceWinVp,
  vpLine,
  type Action,
  type GameConfigInput,
  type GameState,
  type Observation,
  type RuleToggles,
  resolveConfig,
  rulerBag,
  rulerFightsIn,
  prosperityLevel,
} from '@vampire/core';
import {
  BUILDINGS,
  BUILDING_EFFECTS,
  CHARACTERS,
  COMBAT_TOKENS,
  LOCATIONS,
  COMBAT_TOKEN_ORDER,
  LOCATION_ORDER,
  PROFESSIONS,
  REGION_ORDER,
  PROSPERITY,
  PRESTIGE_TRACK,
  PHYSICAL_TOKENS,
  FORTIFY,
  FACTIONS,
  GRID_SIZE,
  PARTS,
  REARM,
  DECREES,
  RULER,
  type BuildingId,
  type CharacterId,
  type DecreeId,
} from '@vampire/data';
import { botSeed } from './index';

/** Бот-тень: его выбор записывается рядом с решением агента. */
const SHADOW_BOT = 'heuristic';

export interface AgentDecision {
  /** Номер действия в партии. */
  index: number;
  player: number;
  round: number;
  title: string;
  options: string[];
  choice: number;
  why: string;
  shadowChoice: number;
}

export interface AgentGame {
  config: GameConfigInput;
  seed: number;
  /** Кто в кресле: 'agent' или имя бота. */
  seats: string[];
  actions: Action[];
  decisions: AgentDecision[];
  /** События с прошлого решения каждого кресла (только открытые). */
  feed: string[][];
}

const AGENT = 'agent';

const PHASE_NAME: Record<string, string> = {
  draft: 'драфт',
  upgrade: 'улучшение',
  placement: 'размещение',
  combat: 'бои',
  upkeep: 'содержание',
  gameOver: 'конец партии',
};

function replay(g: AgentGame): GameState {
  let s = createGame(g.config, g.seed);
  for (const a of g.actions) s = applyAction(s, a, { validate: false }).state;
  return s;
}

function sameAction(a: Action, b: Action): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Ход бота в кресле: бот создаётся заново с seed от номера хода — партия воспроизводима. */
function botChoice(name: string, g: AgentGame, s: GameState, seat: number): Action {
  const factory = BOT_FACTORIES[name];
  if (!factory) throw new Error(`Неизвестный бот: ${name}`);
  const bot = factory(botSeed(g.seed + g.actions.length, seat));
  return bot.chooseAction(getObservation(s, seat), getLegalActions(s));
}

function apply(g: AgentGame, s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  g.actions.push(a);
  for (const e of r.events) {
    const text = eventText(r.state, e);
    if (text) g.feed.forEach((f) => f.push(text));
  }
  return r.state;
}

/** Играть за ботов и вынужденные ходы, пока не дойдёт до решения агента или конца партии. */
function advance(g: AgentGame): GameState {
  let s = replay(g);
  while (!isTerminal(s) && s.pending) {
    const seat = s.pending.player;
    const legal = getLegalActions(s);
    if (legal.length === 1) s = apply(g, s, legal[0]!);
    else if (g.seats[seat] === AGENT) break;
    else s = apply(g, s, botChoice(g.seats[seat]!, g, s, seat));
  }
  return s;
}

/** Закрытые жетоны Правителя: число видит только подсмотревший Фонарщиком. */
function hiddenText(hidden: number | null | undefined, count: number): string {
  if (hidden === undefined) return '';
  return typeof hidden === 'number'
    ? ` + закрытый жетон, вы его подсмотрели: ${hidden}`
    : ` + закрытых жетонов: ${count}`;
}

function characterLine(c: CharacterId): string {
  const d = CHARACTERS[c];
  const stage = (d.seniority ?? []).map(
    (l) => `${l.kind === 'keep' ? 'хранить' : 'сбросить'} ${l.count} стажа — ${l.text}`,
  );
  return `${d.name} (содержание ${d.upkeep}): ${[d.text, ...stage].join('; ')}`;
}

function where(o: Observation, id: string): string {
  const w = o.workers.find((x) => x.id === id);
  if (!w) return '?';
  const p = w.position;
  if (p.kind === 'reserve') return 'в запасе';
  if (p.kind === 'hospital') return 'в госпитале';
  if (p.kind === 'starSpot') return `у звезды ${regionName(p.region)}`;
  return `${locName(p.location)}, слот ${p.slot}`;
}

/** Текстовый вид позиции глазами игрока `seat`. */
export function renderView(g: AgentGame, s: GameState, seat: number): string {
  const o = getObservation(s, seat);
  const scores = getScores(s);
  const out: string[] = [];
  out.push(
    `=== Раунд ${o.round} из ${o.config.rounds}, фаза: ${PHASE_NAME[o.phase] ?? o.phase}. Вы — ${playerName(seat)}. Первым в раунде ходит ${playerName(o.firstPlayer)} ===`,
  );
  out.push('', 'ИГРОКИ');
  o.players.forEach((p, i) => {
    const sc = scores.find((x) => x.player === i);
    const free = freeHand(o, i);
    const hidden = o.sites.filter((x) => x.owner === i && x.pledge === null).length;
    const hand =
      COMBAT_TOKEN_ORDER.filter((t) => free[t] > 0)
        .map((t) => `${COMBAT_TOKENS[t].name}×${free[t]}`)
        .join(', ') + (hidden ? ` (из них ${hidden} в залоге, какие — закрыто)` : '');
    const pile = PHYSICAL_TOKENS.filter((t) => p.combatTokens.discard[t] > 0)
      .map((t) => (COMBAT_TOKENS[t].sharesWith ? 'Манёвр' : COMBAT_TOKENS[t].name))
      .join(', ');
    out.push(
      `${playerName(i)}${i === seat ? ' (вы)' : ''}: ПО сейчас ${sc?.vp ?? 0}, престиж ${p.prestige}; ` +
        `ресурсы ${p.resources.gold} зол, ${p.resources.blood} кр, ${p.resources.ore} руд, ${p.resources.compromat} комп` +
        `${p.passed ? '; спасовал' : ''}; жетоны боя в руке: ${hand || 'нет'}; в сбросе: ${pile || 'нет'}` +
        (p.draftPick.character || p.draftPick.profession
          ? `; взято на драфте: ${[p.draftPick.character && CHARACTERS[p.draftPick.character].name, p.draftPick.profession && PROFESSIONS[p.draftPick.profession].name].filter(Boolean).join(' + ')}`
          : ''),
    );
  });
  out.push('', 'РАБОЧИЕ');
  o.players.forEach((_, i) => {
    const ws = o.workers.filter((w) => w.owner === i);
    out.push(
      `${playerName(i)}: ${ws.map((w) => `${w.id} [${workerLabel(w)}] — ${where(o, w.id)}`).join('; ')}`,
    );
  });
  out.push('', 'ЛОКАЦИИ (слот 1 / слот 2)');
  for (const l of LOCATION_ORDER) {
    const at = (slot: 1 | 2) =>
      o.workers
        .filter(
          (w) =>
            w.position.kind === 'slot' && w.position.location === l && w.position.slot === slot,
        )
        .map((w) => `${playerName(w.owner)} ${workerLabel(w)}`)
        .join(' + ') || '—';
    const st = o.locations[l];
    const notes = [
      st.slot2Locked ? 'слот 2 закрыт' : '',
      st.professionTokens.length
        ? `профессии слота 2: ${st.professionTokens.map((p) => PROFESSIONS[p].name).join(', ')}`
        : '',
      o.blocks.some((b) => b.location === l) ? 'заблокирована' : '',
    ].filter(Boolean);
    out.push(
      `${locName(l)} [${regionName(LOCATIONS[l].region)}]: ${at(1)} / ${at(2)}${notes.length ? ` (${notes.join(', ')})` : ''}`,
    );
  }
  out.push(
    `Копилка Логова: ${o.lair.stash} (второй слот в этом раунде ${o.lair.slot2Taken ? 'занимали — не растёт' : 'не занимали'}). Вход в Город: ${priceText(cityEntryPrice(s))}.`,
  );
  out.push(
    `Процветание регионов (уровень): ${REGION_ORDER.map((r) => `${regionName(r)} ${o.prosperity[r]} (${prosperityLevel(o, r)})`).join(', ')}.`,
  );
  if (o.commissariat) {
    out.push(
      `Жетон Комиссариата: ${playerName(o.commissariat.owner)}, ${regionName(o.commissariat.region)}`,
    );
  }
  if (o.ruler) {
    const r = o.ruler;
    out.push(
      '',
      `ПРАВИТЕЛЬ (общий враг: дошёл до ${RULER.vpTarget} очков — проиграли все)`,
      `Очки: ${r.vp} из ${RULER.vpTarget} (+${RULER.vpPerRound} в конце каждого раунда, +${RULER.vpPerWin} за каждый выигранный им бой). Сила в боях этого раунда: ${REGION_ORDER.filter(
        (g) => rulerFightsIn(s, g),
      )
        .map(
          (g) =>
            `${regionName(g)} ${r.strength[g]}${hiddenText(r.hidden?.[g], hiddenPerRegion(r.decree))}`,
        )
        .join(
          ', ',
        )} (мешок: ${bagText(r.decree)}; на регион один жетон открыто и закрытые, они вскрываются в бою). ${o.config.rules.rulerRegions === 'all' || !r.presence ? 'Он дерётся в каждом регионе, где есть хоть один игрок' : 'Он дерётся только в регионе своей фигурки, если там есть хоть один игрок; в остальных регионах бьются только игроки'}; при равной силе побеждает тот, кто был слабее до вскрытия жетонов.`,
      r.decree
        ? `Указ раунда: ${DECREES[r.decree].name} — ${decreeText(r.decree)}.${r.presence ? ` Присутствие: ${regionName(r.presence)} — ${presenceText(DECREES[r.decree].presence)}${vpLine(presenceWinVp(DECREES[r.decree].presence))}.` : ''}`
        : 'Указа нет.',
    );
  }
  if (o.phase === 'placement' || o.phase === 'combat') {
    out.push('', 'СИЛА В БОЯХ РАУНДА (до жетонов: рабочие, жетоны силы, Склепы, Комиссариат)');
    for (const r of REGION_ORDER) {
      const st = combatStrengths(s, r);
      const ruler =
        o.ruler && st.length && rulerFightsIn(s, r)
          ? `; Правитель ${o.ruler.strength[r]}${o.ruler.hidden?.[r] !== undefined ? ' + закрытый' : ''}`
          : '';
      out.push(
        `  ${regionName(r)}: ${st.length ? st.map((x) => `${playerName(x.player)}${x.player === seat ? ' (вы)' : ''} ${x.strength}`).join(', ') : 'никого'}${ruler}`,
      );
    }
  }
  out.push('', 'ЗДАНИЯ');
  out.push(
    o.buildings.length
      ? o.buildings
          .map(
            (b) =>
              `${playerName(b.owner)}: ${buildLabel({ building: b.type, region: b.region, plot: b.plot })}${b.fortified ? ` (укреплено: эффект ×${FORTIFY.multiplier})` : ''}`,
          )
          .join('; ')
      : 'нет',
  );
  if (o.config.rules.factions) out.push(...factionLines(o, seat));
  if (o.offer.characters.length || o.offer.professions.length) {
    out.push('', 'ДРАФТ: на выбор');
    for (const c of o.offer.characters) out.push(`  ${characterLine(c)}`);
    out.push(
      `  Профессии: ${o.offer.professions.map((p) => PROFESSIONS[p].name).join(', ') || '—'}`,
    );
  }
  if (o.combat) {
    out.push(
      '',
      `БОЙ: ${regionName(o.combat.region)}, ${o.combat.revealed ? 'вскрыт' : 'жетоны закрыты'}: ` +
        o.combat.plays
          .map(
            (p) => `${playerName(p.player)} — ${p.token ? COMBAT_TOKENS[p.token].name : 'закрыт'}`,
          )
          .join(', ') +
        (typeof o.combat.aside === 'number'
          ? `; ${playerName(o.combat.aside)} уступает Правителю`
          : ''),
    );
  }
  const inPlay = new Set<CharacterId>();
  for (const w of o.workers) if (w.character) inPlay.add(w.character);
  for (const p of o.players) if (p.draftPick.character) inPlay.add(p.draftPick.character);
  if (inPlay.size) {
    out.push('', 'ПЕРСОНАЖИ В ИГРЕ');
    for (const c of inPlay) out.push(`  ${characterLine(c)}`);
  }
  const feed = g.feed[seat] ?? [];
  if (feed.length) {
    out.push('', 'ЧТО ПРОИЗОШЛО С ВАШЕГО ПРОШЛОГО РЕШЕНИЯ');
    out.push(...feed.slice(-60).map((t) => `  ${t}`));
  }
  if (isTerminal(s)) {
    out.push('', 'ПАРТИЯ ОКОНЧЕНА');
    for (const sc of [...scores].sort((a, b) => a.rank - b.rank)) {
      out.push(
        `  ${sc.rank}. ${playerName(sc.player)} (${g.seats[sc.player]}): ${sc.vp} ПО, престиж ${sc.prestige}`,
      );
    }
    return out.join('\n');
  }
  out.push('', 'ПОДСКАЗКИ', ...hints(s, o, seat).map((h) => `  ${h}`));
  if (!s.pending || s.pending.player !== seat) {
    out.push(
      '',
      `Сейчас ходит ${playerName(s.pending?.player ?? 0)} — ждите своего хода (команда wait).`,
    );
    return out.join('\n');
  }
  out.push('', `РЕШЕНИЕ: ${decisionTitle(o)}`);
  out.push(...optionLines(s, o, seat, getLegalActions(s)));
  return out.join('\n');
}

/** Вариант `factions`: фракции, сетки деталей, апгрейды и недостройки. */
function factionLines(o: Observation, seat: number): string[] {
  const out = ['', 'ФРАКЦИИ'];
  o.players.forEach((p, i) => {
    const f = p.faction;
    if (!f) return;
    const def = FACTIONS[f.id];
    const open = f.upgrades.map((u) => def.upgrades.find((x) => x.id === u.id)?.name).join(', ');
    out.push(
      `${playerName(i)}${i === seat ? ' (вы)' : ''}: ${def.name}; апгрейды: ${open || 'нет'}; жетон «${def.token.name}» ${f.tokenUsed ? 'использован' : 'готов'}`,
    );
    for (let y = 0; y < GRID_SIZE; y++) {
      const row = f.grid.slice(y * GRID_SIZE, (y + 1) * GRID_SIZE);
      out.push(`    ${row.map((x) => (x ? PARTS[x].name : '·')).join(' | ')}`);
    }
    if (i !== seat) return;
    out.push(`  Жетон раз в раунд: ${def.token.text}. ${def.combatToken}.`);
    for (const u of def.upgrades) {
      out.push(`  ${u.name} [${u.constellation.join(' / ')}]: ${u.text}`);
    }
  });
  out.push(
    `Недостройки: ${o.sites.map((x) => `${playerName(x.owner)} — ${PARTS[x.part].name}, ${plotName(x.plot)}${x.pledge === undefined ? '' : ` (залог${x.pledge ? `: ${COMBAT_TOKENS[x.pledge].sharesWith ? 'Манёвр' : COMBAT_TOKENS[x.pledge].name}` : ''})`}`).join('; ') || 'нет'}`,
  );
  const senior = o.workers.filter((w) => w.seniority);
  if (senior.length) {
    out.push(`Стаж: ${senior.map((w) => `${w.id} — ${w.seniority}`).join(', ')}`);
  }
  return out;
}

/** Состав мешка силы Правителя: «7×1, 9×2, 3×3». */
function bagText(decree: DecreeId | undefined): string {
  const counts = new Map<number, number>();
  for (const t of rulerBag(decree)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([t, n]) => `${n}×${t}`).join(', ');
}

/** Эффект здания без укрепления. */
function buildingEffect(b: BuildingId): string {
  const e = BUILDING_EFFECTS;
  switch (b) {
    case 'crypt':
      return `+${e.cryptStrength} к силе в бою за каждого своего рабочего в соседней локации`;
    case 'abbey':
      return `+${e.abbeyBloodPerDisplacement} кр за каждое вытеснение из соседней локации`;
    case 'shop':
      return `+${e.shopGoldPerVisit} зол, когда чужой рабочий приходит в соседнюю локацию`;
  }
}

/**
 * Варианты решения с номерами. Размещение — сгруппировано по рабочему и региону (иначе 40 строк);
 * стройка — с ценой, приростом престижа и эффектом здания.
 */
function optionLines(s: GameState, o: Observation, seat: number, legal: Action[]): string[] {
  const out: string[] = [];
  const placeGroups = new Map<string, string[]>();
  legal.forEach((a, i) => {
    const n = i + 1;
    if (a.type === 'place') {
      const w = o.workers.find((x) => x.id === a.workerId);
      const key = `${workerLabel(w)} [${a.workerId}] | ${regionName(LOCATIONS[a.location].region)}`;
      const list = placeGroups.get(key) ?? [];
      list.push(
        `${n}=${locName(a.location)} ${a.slot}${a.displace ? ' (вытеснить)' : ''}${a.token ? ' + жетон фракции' : ''}`,
      );
      placeGroups.set(key, list);
      return;
    }
    if (a.type === 'build' && a.choice && s.pending?.kind === 'build') {
      const c = a.choice;
      const cost = buildCost(s, c);
      const owned = o.buildings.filter((b) => b.owner === seat && b.type === c.building).length;
      const prestige = BUILDINGS[c.building].prestige[owned] ?? 0;
      // У укрепления эффект уже в подписи хода.
      const effect = c.fortify ? '' : `; эффект: ${buildingEffect(c.building)}`;
      out.push(
        `  ${n}. ${actionLabel(o, a)} — цена ${priceText(cost)}, престиж +${prestige}${effect}`,
      );
      return;
    }
    if (a.type === 'part') {
      out.push(`  ${n}. ${actionLabel(o, a)} — цена ${priceText(partCost(s, a.choice))}`);
      return;
    }
    out.push(`  ${n}. ${actionLabel(o, a)}`);
  });
  if (!placeGroups.size) return out;
  const groups = ['  Размещение: номер=локация слот (--expect "Рудник, слот 1").'];
  let last = '';
  for (const [key, list] of placeGroups) {
    const [worker = '', region = ''] = key.split(' | ');
    if (worker !== last) groups.push(`  ${worker}:`);
    last = worker;
    groups.push(`    ${region}: ${list.join(' · ')}`);
  }
  return [...groups, ...out];
}

/** Подсказки игроку: отметки ПО, Процветание, вход в Город, кровь на содержание. */
function hints(s: GameState, o: Observation, seat: number): string[] {
  const p = o.players[seat]!;
  const out: string[] = [];
  out.push(
    `Процветание региона (общий трек, только растёт): +${PROSPERITY.perBuilding} за каждую постройку в регионе, +${PROSPERITY.perDisplacement} за каждое вытеснение там (и Палачом), +${PROSPERITY.perRuler}, когда в регион приходит Правитель из другого региона (в начале раунда или по «Высочайшему поручению»). Уровни 1/2/3 — с отметок ${PROSPERITY.levels.join(', ')}.`,
  );
  const nextPrestige = PRESTIGE_TRACK.vpMarks.find((m) => m > p.prestige);
  out.push(
    `Престиж ${p.prestige}: по 1 ПО на отметках ${PRESTIGE_TRACK.vpMarks.join(', ')}` +
      (nextPrestige !== undefined ? `, до следующей ${nextPrestige - p.prestige}.` : '.'),
  );
  out.push(
    `Награда за бой — по текущему уровню Процветания региона: ${REGION_ORDER.map((g) => {
      const lvl = prosperityLevel(o, g);
      const t = battleRewardTexts(g, lvl, o.config.rules);
      return `${regionName(g)} (уровень ${lvl}): 1-е — ${t.first}, 2-е — ${t.second}`;
    }).join(
      '; ',
    )}. Ничья за 1-е — всем награда за 2-е. Если 1-е место у Правителя, 2-е место всё равно награждается.`,
  );
  const rules = o.config.rules;
  if (rules.tokenLoss === 'winner') {
    out.push(
      'Жетоны боя: сыгранный жетон теряет только победитель боя; проигравшие (и все, если победил Правитель или победителя нет) забирают Натиск, Выпад и Щит обратно в руку. Манёвр уходит в сброс всегда.',
    );
  }
  if (rules.tokenRefresh === 'buy') {
    const d = PHYSICAL_TOKENS.filter((t) => p.combatTokens.discard[t] > 0).length;
    const price = d > 0 ? REARM.byDiscard[Math.min(d, REARM.byDiscard.length) - 1] : null;
    out.push(
      'Бесплатного возврата жетонов нет. В конце раунда (кроме последнего), после содержания, можно выкупить жетоны из своего сброса: цена каждого — по числу жетонов в сбросе на момент выкупа: ' +
        REARM.byDiscard.map((g, i) => `${i + 1} → ${g > 0 ? `${g} зол` : 'бесплатно'}`).join(', ') +
        '. Выкупать можно любую часть.' +
        (price !== null ? ` У вас в сбросе ${d}: сейчас по ${price} зол за жетон.` : ''),
    );
  }
  if (rules.pledge) {
    out.push(
      'Залог: под первую деталь на участке без чужих деталей можно закрыто положить жетон боя из руки (не Пустышку). Пока он там, соперники не кладут детали на этот участок, а в бою этого жетона у вас нет. Вторая деталь — бесплатно; после достройки жетон уходит в сброс.',
    );
  }
  if (rules.fortify) {
    out.push(
      rules.fortifyTokens === 'match'
        ? 'Укрепление: при постройке можно вложить в здание «свой» жетон из руки (Склеп — Натиск, Аббатство — Щит, Лавка — Выпад). Эффект здания умножается на ' +
            FORTIFY.multiplier +
            ' до конца игры, жетон уходит в ' +
            (rules.fortifyMode === 'discard' ? 'сброс (его можно выкупить).' : 'из игры.')
        : `Укрепление: при постройке можно вложить в здание жетон из руки: эффект здания ×${FORTIFY.multiplier}.`,
    );
  }
  const aristocrat = o.workers.some((w) => w.owner === seat && w.profession === 'aristocrat');
  out.push(
    `Вход в Город сейчас ${priceText(cityEntryPrice(s))}` +
      (aristocrat ? '; ваш Аристократ входит бесплатно.' : '.'),
  );
  const upkeep = o.workers
    .filter((w) => w.owner === seat && w.character)
    .reduce((sum, w) => sum + CHARACTERS[w.character!].upkeep, 0);
  if (upkeep > 0) {
    out.push(
      `Содержание ваших персонажей в конце раунда: ${upkeep} кр (без скидок), у вас ${p.resources.blood} кр.` +
        (p.resources.blood < upkeep
          ? ' Не хватает — придётся сбросить пару или добыть кровь.'
          : ''),
    );
  }
  return out;
}

function load(file: string): AgentGame {
  return JSON.parse(readFileSync(file, 'utf8')) as AgentGame;
}

/** Запись через временный файл: читатель (wait, веб) не увидит наполовину записанный JSON. */
function save(file: string, g: AgentGame): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(g));
  renameSync(tmp, file);
}

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** Чьими глазами смотреть: --seat (с 1) или единственный агент за столом. */
function viewerSeat(g: AgentGame, argv: string[]): number {
  const raw = arg(argv, '--seat');
  const agents = g.seats.flatMap((x, i) => (x === AGENT ? [i] : []));
  if (raw !== undefined) {
    const seat = Number(raw) - 1;
    if (g.seats[seat] !== AGENT) throw new Error(`Игрок ${raw} — не агент`);
    return seat;
  }
  if (agents.length !== 1) throw new Error('Агентов за столом несколько — укажите --seat N');
  return agents[0]!;
}

function show(g: AgentGame, s: GameState, seat: number): string {
  return renderView(g, s, seat);
}

export function main(argv: string[]): string {
  const [cmd] = argv;
  const raw = arg(argv, '--file');
  if (!raw) throw new Error('Нужен --file');
  // npm запускает скрипт из каталога пакета; путь считаем от каталога, где вызвали npm.
  const file = resolve(process.env.INIT_CWD ?? process.cwd(), raw);
  if (cmd === 'new') {
    const seats = (arg(argv, '--seats') ?? 'agent,heuristic,heuristic').split(',');
    const rules: Partial<RuleToggles> = {};
    argv.forEach((x, i) => {
      if (x !== '--rule') return;
      const [k, v] = (argv[i + 1] ?? '').split('=');
      (rules as Record<string, unknown>)[k!] = v === 'true' ? true : v === 'false' ? false : v;
    });
    // Полный набор правил на момент создания: смена значений по умолчанию не ломает запись партии.
    const full = resolveConfig({ playerCount: seats.length, rules }).rules;
    const g: AgentGame = {
      config: { playerCount: seats.length, rules: full },
      seed: Number(arg(argv, '--seed') ?? Date.now() % 100000),
      seats,
      actions: [],
      decisions: [],
      feed: seats.map(() => []),
    };
    const s = advance(g);
    save(file, g);
    const agents = seats.flatMap((x, i) => (x === AGENT ? [i] : []));
    return agents.length === 1
      ? show(g, s, agents[0]!)
      : `Партия создана: ${file}. Агенты: ${agents.map((i) => playerName(i)).join(', ')}.`;
  }
  const g = load(file);
  if (cmd === 'show') return show(g, replay(g), viewerSeat(g, argv));
  if (cmd === 'wait') {
    const seat = viewerSeat(g, argv);
    const deadline = Date.now() + Number(arg(argv, '--timeout') ?? 540) * 1000;
    for (;;) {
      const cur = load(file);
      const s = replay(cur);
      if (isTerminal(s) || s.pending?.player === seat) return show(cur, s, seat);
      if (Date.now() > deadline) {
        return `Ещё не ваш ход: сейчас ходит ${playerName(s.pending?.player ?? 0)}. Вызовите wait снова.`;
      }
      sleepMs(1000);
    }
  }
  if (cmd === 'act') {
    const seat = viewerSeat(g, argv);
    let s = replay(g);
    if (isTerminal(s) || !s.pending) return show(g, s, seat);
    if (s.pending.player !== seat) {
      throw new Error(
        `Сейчас ходит ${playerName(s.pending.player)}, не вы. Дождитесь хода: wait --seat ${seat + 1}`,
      );
    }
    const legal = getLegalActions(s);
    const n = Number(arg(argv, '--choice'));
    const action = legal[n - 1];
    if (!action) throw new Error(`Нет хода с номером ${n}; допустимо 1…${legal.length}`);
    const o = getObservation(s, seat);
    const expected = arg(argv, '--expect');
    const label = actionLabel(o, action);
    if (!expected) {
      throw new Error(`Нужен --expect: часть названия хода ${n} («${label}»). Ход не выполнен.`);
    }
    // В списке размещений короче: «Таверна 2 (вытеснить)» вместо «Таверна, слот 2 (вытеснить)».
    const plain = (t: string) => t.toLowerCase().replaceAll(', слот', '');
    if (!plain(label).includes(plain(expected))) {
      throw new Error(
        `Ход ${n} — «${label}», в нём нет «${expected}». Ход не выполнен; проверьте номер.`,
      );
    }
    const shadow = botChoice(SHADOW_BOT, g, s, seat);
    g.decisions.push({
      index: g.actions.length,
      player: seat,
      round: s.round,
      title: decisionTitle(o),
      options: legal.map((a) => actionLabel(o, a)),
      choice: n,
      why: arg(argv, '--why') ?? '',
      shadowChoice: legal.findIndex((a) => sameAction(a, shadow)) + 1,
    });
    g.feed[seat] = [];
    s = apply(g, s, action);
    s = advance(g);
    save(file, g);
    return show(g, s, seat);
  }
  if (cmd === 'log') {
    const lines = g.decisions.map((d) => {
      const differs = d.shadowChoice !== d.choice;
      return [
        `#${d.index} Р${d.round} ${d.title}${differs ? '  ← РАСХОЖДЕНИЕ С БОТОМ' : ''}`,
        `  агент: ${d.options[d.choice - 1]} — ${d.why}`,
        ...(differs ? [`  бот:   ${d.options[d.shadowChoice - 1] ?? '?'}`] : []),
      ].join('\n');
    });
    const diff = g.decisions.filter((d) => d.shadowChoice !== d.choice).length;
    return `${lines.join('\n')}\n\nРешений агента: ${g.decisions.length}, расхождений с ботом: ${diff}`;
  }
  throw new Error(`Неизвестная команда: ${cmd}. Есть: new, show, wait, act, log`);
}

try {
  console.log(main(process.argv.slice(2)));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
