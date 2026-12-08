import type {
  Action,
  BuildChoice,
  Building,
  CharacterChoice,
  Decision,
  GameEvent,
  GameState,
  LocationChoice,
  PlayerId,
  Worker,
} from './types';
import {
  BATTLE_CARDS,
  BUILDINGS,
  CITY_CARDS,
  CITY_SIDE_NAMES,
  DECREES,
  CHARACTERS,
  COMBAT_TOKENS,
  LOCATIONS,
  PLOTS,
  PROFESSIONS,
  REGIONS,
  REVERSE_TRACK,
  type BattleCriterion,
  type BattleReward,
  type DecreeId,
  type PresencePenalty,
  type ReconTrigger,
  type BuildingId,
  type LocationId,
  type RegionId,
  type Resources,
  CHARACTER_PARAMS,
  COMBAT_REWARD,
  DECREE_EFFECT,
} from '@vampire/data';
import { massRate } from './locationActions';
import { questCard } from './quests';

/**
 * Названия и подписи по-русски для интерфейсов (веб, консольная игра агента).
 * Принимают и состояние, и наблюдение игрока: нужны только рабочие и текущее решение.
 */
type View = {
  workers: readonly Worker[];
  pending: Decision | null;
  /** Для подписей эксперимента influenceModel=reverse (Шпиль, награды отметок). */
  config?: Pick<GameState['config'], 'rules'>;
  buildings?: readonly Building[];
};

const reverseView = (s?: Pick<View, 'config'>) => s?.config?.rules.influenceModel === 'reverse';

/** Название здания: в эксперименте influenceModel=reverse Цитадель называется Шпилем. */
export function buildingLabel(type: BuildingId, s?: Pick<View, 'config'>): string {
  return type === 'citadel' && reverseView(s) ? 'Шпиль' : BUILDINGS[type].name;
}

/** Награда отметки отрицательного трека — словами. */
function undergroundRewardLabel(at: number): string {
  const r = REVERSE_TRACK.marks.find((m) => m.at === at)?.reward;
  if (!r) return '';
  if (r.kind === 'ore') return `+${r.ore} руд`;
  if (r.kind === 'buildRight') return 'право стройки в регионе';
  if (r.kind === 'strength') return `+${r.strength} сила в боях региона навсегда`;
  return 'можно строить Обелиск';
}

export const regionName = (r: RegionId) => REGIONS.find((x) => x.id === r)?.name ?? r;
export const locName = (l: LocationId) => LOCATIONS[l].name;
/** Имена игроков текущей партии (config.playerNames) — задаёт интерфейс (setPlayerNames). */
let names: readonly string[] = [];

/** Имена из настроек партии: подписи «Игрок N» в журнале и интерфейсе заменяются ими. */
export function setPlayerNames(list: readonly string[]): void {
  names = list;
}

export const playerName = (p: number) => names[p] || `Игрок ${p + 1}`;

const RES_SHORT: Record<keyof Resources, string> = {
  gold: 'зол',
  blood: 'кр',
  ore: 'руд',
  compromat: 'комп',
};

export function resText(r: Partial<Resources>): string {
  const parts = (Object.keys(RES_SHORT) as (keyof Resources)[])
    .filter((k) => r[k])
    .map((k) => `${r[k]! > 0 ? '+' : ''}${r[k]} ${RES_SHORT[k]}`);
  return parts.join(', ') || '—';
}

/** Правило указа на весь раунд. */
export function decreeText(id: DecreeId): string {
  switch (id) {
    case 'cityToll':
      return `вход в Город +${DECREE_EFFECT.cityTollExtra}`;
    case 'buildTax':
      return `все здания +${DECREE_EFFECT.buildTaxGold} зол`;
    case 'curfew':
      return 'вытеснять нельзя';
    case 'mobilization':
      return `сила Правителя в Лесу и Долине +${DECREE_EFFECT.mobilizationStrength}`;
  }
}

/** Штраф там, где стоит Правитель. */
export function presenceText(p: PresencePenalty): string {
  switch (p.kind) {
    case 'toll':
      return `пошлина ${priceText(p.resources)} за каждого рабочего`;
    case 'noRecon':
      return 'разведка не копится';
    case 'rulerStrength':
      return `сила Правителя +${p.amount}`;
  }
}

/** Награды за места с карты битвы или Города: «1-е — награда боя; 2-е — +3 зол; 3-е — +1 зол». */
export function placeRewardsText(places: readonly (readonly BattleReward[])[]): string {
  return places
    .map(
      (list, i) =>
        `${i + 1}-е — ${list.map((r) => (r.kind === 'combatChoice' ? 'награда боя' : resText(r.resources))).join(', ')}`,
    )
    .join('; ');
}

/** Цена без знаков: «1 кр + 2 зол». */
export function priceText(r: Partial<Resources>): string {
  const parts = (Object.keys(RES_SHORT) as (keyof Resources)[])
    .filter((k) => r[k])
    .map((k) => `${r[k]} ${RES_SHORT[k]}`);
  return parts.join(' + ') || '0';
}

export function workerLabel(w: Worker | undefined): string {
  if (!w) return '?';
  const num = Number(w.id.split('w')[1] ?? 0) + 1;
  if (!w.character || !w.profession) return `рабочий ${num}`;
  return `${CHARACTERS[w.character].name} / ${PROFESSIONS[w.profession].name}`;
}

const workerOf = (s: View, id: string) => s.workers.find((w) => w.id === id);

function plotName(plot: string | null, region: RegionId): string {
  if (plot === null) return `звезда (${regionName(region)})`;
  const p = PLOTS.find((x) => x.id === plot);
  return p ? p.adjacent.map(locName).join('–') : plot;
}

export function buildLabel(b: BuildChoice, s?: Pick<View, 'config'>): string {
  const pay = b.surcharge ? ` (доплата ${resText(b.surcharge)})` : '';
  return `${buildingLabel(b.building, s)}: ${plotName(b.plot, b.region)}${pay}${b.alchemy ? ' (Алхимик)' : ''}`;
}

/** Обмен во втором слоте Логова: сколько крови за руду (из данных локации). */
const LAIR_BLOOD_PER_ORE = LOCATIONS.lair.slots.find((s) => s.kind === 'lairStash')?.bloodPerOre;

function locationChoiceLabel(s: View, c: LocationChoice): string {
  switch (c.kind) {
    case 'skip':
      return 'Пропустить действие';
    case 'gain':
      return 'Получить';
    case 'lairStash':
      return c.exchanges
        ? `Забрать копилку + ${c.exchanges}× ${LAIR_BLOOD_PER_ORE} крови → руда`
        : 'Забрать копилку';
    case 'mass': {
      // Реальный обмен (2 → 6), а не «1×»: агенты путались в числе раз.
      const slot = LOCATIONS.mass.slots.find((x) => x.kind === 'mass');
      const unit = slot?.kind === 'mass' ? slot.unit : 0;
      const rate =
        slot?.kind !== 'mass'
          ? 0
          : s.config
            ? massRate({ config: s.config }, slot.rate, c.from)
            : slot.rate;
      const to = c.from === 'gold' ? 'blood' : 'gold';
      return `Месса: ${priceText({ [c.from]: unit * c.times })} → ${priceText({ [to]: rate * c.times })}`;
    }
    case 'powerToken':
      return `Жетон силы → ${regionName(c.region)}`;
    case 'marketBuy':
      return `Купить руду за ${resText({ gold: -c.pay.gold, blood: -c.pay.blood })}`;
    case 'marketSell':
      return `Продать руду → ${resText({ gold: c.receive.gold, blood: c.receive.blood })}${c.alchemy ? ' (Алхимик)' : ''}`;
    case 'chancery':
      return `Канцелярия: ${c.conversions
        .map((x) =>
          x.to === 'ore'
            ? 'комп → руда + золото'
            : `1 комп → ${resText({ gold: x.gold, blood: x.blood })}`,
        )
        .join('; ')}${c.buildRight ? '; право стройки' : ''}`;
    case 'buildRight':
      return 'Купить право стройки';
    case 'cityHall':
      return `Ратуша: обмен ${c.offer + 1}, влияние в ${regionName(c.region)}${c.split ? ` и ${regionName(c.split)}` : ''}${c.alchemy ? ' (Алхимик)' : ''}`;
    case 'copy':
      return `Копировать: ${locName(c.location)}, слот ${c.slot}`;
    case 'revive':
      return `Вернуть из госпиталя${c.alchemy ? ' (Алхимик)' : ''}`;
    case 'commissariat':
      return `Жетон Комиссариата → ${regionName(c.region)}`;
    case 'tavernSwap':
      return `Заменить пару на ${CHARACTERS[c.character].name} / ${PROFESSIONS[c.profession].name}`;
  }
}

function characterChoiceLabel(s: View, c: CharacterChoice): string {
  switch (c.kind) {
    case 'manipulator':
      return `Манипулятор: +${CHARACTER_PARAMS.manipulator.influenceGain} влияния в ${regionName(c.to)}`;
    case 'renegade':
      return c.gain === 'ore' ? 'Ренегат: руда' : 'Ренегат: право стройки';
    case 'mercenary':
      return c.deploy ? 'Наёмник: выложить жетоны сюда' : 'Наёмник: копить жетоны на карте';
    case 'blackmailer':
      return `Шантажист: забрать влияние у ${playerName(c.target)}`;
    case 'hypocrite':
      return c.profession
        ? `Лицемер: ${workerLabel(workerOf(s, c.workerId))} → ${PROFESSIONS[c.profession].name}`
        : 'Лицемер: не менять профессию';
    case 'intriguer':
      return `Интриган: заблокировать ${locName(c.location)}`;
    case 'madman':
      return c.location
        ? `Безумец: действие ${locName(c.location)}, слот 1`
        : 'Безумец: не использовать (своё действие)';
    case 'commissar':
      return `Комиссар: ${workerLabel(workerOf(s, c.workerId))} → ${locName(c.location)}, слот ${c.slot}${c.displace ? ', вытеснить' : ''}`;
    case 'gravedigger':
      return c.workerIds.length
        ? `Могильщик: в госпиталь ${c.workerIds.map((id) => workerLabel(workerOf(s, id))).join(', ')}`
        : 'Могильщик: никого';
    case 'tactician':
      return `Тактик: вернуть ${workerLabel(workerOf(s, c.workerId))}`;
    case 'shapeshifter':
      return `Перевёртыш → ${CHARACTERS[c.character].name}${c.inner ? `: ${characterChoiceLabel(s, c.inner)}` : ''}`;
  }
}

/** Текст карты квеста для подписи: первый уровень. */
function questText(id: string): string {
  return questCard(id).tiers[0].text;
}

/** Подпись кнопки хода. */
export function actionLabel(s: View, a: Action): string {
  switch (a.type) {
    case 'questDiscard':
      return `Сбросить карту: ${questText(a.card)}`;
    case 'questScoring':
      return a.op === 'done'
        ? 'Закончить раскладку квестов'
        : a.op === 'quest'
          ? `Квест: ${questText(a.card)}`
          : a.op === 'remove'
            ? `Убрать квест ${a.quest + 1} (карты вернутся в руку)`
            : `Улучшить квест ${a.quest + 1} картой «${questText(a.card)}»`;
    case 'place':
      return `${workerLabel(workerOf(s, a.workerId))} → ${locName(a.location)}, слот ${a.slot}${a.displace ? ' (вытеснить)' : ''}`;
    case 'pass':
      return 'Пас';
    case 'peek':
      return `Разведка: посмотреть карту битвы (${regionName(a.region)})`;
    case 'citySide':
      return `Сторона в Городе: ${CITY_SIDE_NAMES[a.side]}`;
    case 'cityIntrigue':
      return a.count === 0
        ? 'Не ставить компромат'
        : `Компромат за ${CITY_SIDE_NAMES[a.side]}: ${a.count}`;
    case 'locationAction':
      return locationChoiceLabel(s, a.choice);
    case 'combatReward': {
      if (a.choice === 'vp')
        return `Награда: ${REVERSE_TRACK.spireVp} ПО навсегда (вместо влияния)`;
      // Владелец Шпиля выбирает награду целиком — подписываем её полностью.
      const p = s.pending;
      const spire =
        reverseView(s) &&
        p?.kind === 'combatReward' &&
        (s.buildings ?? []).some(
          (b) => b.type === 'citadel' && b.owner === p.player && b.region === p.region,
        );
      if (spire) {
        return a.choice === 'influence'
          ? `Награда: +${COMBAT_REWARD.influence + COMBAT_REWARD.bonusInfluence} влияние`
          : `Награда: +${COMBAT_REWARD.influence} влияние и право стройки`;
      }
      return a.choice === 'influence'
        ? `Награда: +${COMBAT_REWARD.bonusInfluence} влияние`
        : 'Награда: право стройки';
    }
    case 'draftPick':
      return a.pick.kind === 'character'
        ? `Взять персонажа: ${CHARACTERS[a.pick.character].name} (содержание ${CHARACTERS[a.pick.character].upkeep})`
        : `Взять профессию: ${PROFESSIONS[a.pick.profession].name}`;
    case 'upgrade':
      return a.choice.kind === 'discard'
        ? 'Сбросить пару за отступные'
        : workerOf(s, a.choice.workerId)?.character
          ? `Заменить пару ${workerLabel(workerOf(s, a.choice.workerId))} новой (старая — за отступные)`
          : `Улучшить: ${workerLabel(workerOf(s, a.choice.workerId))}`;
    case 'upkeep':
      return a.choice === 'pay' ? 'Оплатить содержание' : 'Сбросить за отступные';
    case 'executioner':
      return a.target ? `Палач: вытеснить ${workerLabel(workerOf(s, a.target))}` : 'Палач: никого';
    case 'spyMove':
      return a.region
        ? `Шпион → ${a.location ? `${locName(a.location)}, слот ${a.slot ?? 1} (${regionName(a.region)})` : regionName(a.region)}`
        : 'Шпион остаётся';
    case 'combatToken':
      return a.influenceLoss === undefined
        ? `Жетон боя: ${COMBAT_TOKENS[a.token].name}`
        : `Жетон боя: ${COMBAT_TOKENS[a.token].name}${a.influenceLoss > 0 ? ` (−${a.influenceLoss} влияние)` : ' (влияние не терять)'}`;
    case 'retreat':
      return `Отступить в ${regionName(a.to)}`;
    case 'garrison':
      return a.deploy ? 'Наёмник: выложить жетоны силы в бой' : 'Наёмник: придержать жетоны';
    case 'build':
      return a.choice ? `Построить ${buildLabel(a.choice, s)}` : 'Не строить';
    case 'character':
      return characterChoiceLabel(s, a.choice);
    case 'effectOrder':
      return {
        character: 'Сначала персонаж',
        location: 'Сначала локация',
        profession: 'Сначала профессия',
      }[a.effect];
  }
}

/** Что сейчас решается — заголовок панели хода. */
export function decisionTitle(s: View): string {
  const p = s.pending;
  if (!p) return 'Партия окончена';
  const who = playerName(p.player);
  switch (p.kind) {
    case 'questDiscard':
      return `${who}: какую карту компромата сбросить`;
    case 'questScoring':
      return `${who}: квесты компромата`;
    case 'placement':
      return `${who}: размещение`;
    case 'locationAction':
      return `${who}: действие — ${locName(p.context.location)}, слот ${p.context.slot}${p.context.copy ? ' (копия)' : ''}`;
    case 'combatReward':
      return `${who}: награда за бой (${regionName(p.region)})`;
    case 'draftPick':
      return `${who}: драфт, круг ${p.circle}`;
    case 'upgrade':
      return `${who}: улучшение`;
    case 'upkeep':
      return `${who}: содержание — ${workerLabel(workerOf(s, p.workerId))}`;
    case 'executioner':
      return `${who}: Палач`;
    case 'spyMove':
      return `${who}: перемещение Шпиона`;
    case 'combatToken':
      return `${who}: жетон боя (${regionName(p.region)})`;
    case 'citySide':
      return `${who}: на чьей стороне ${workerLabel(workerOf(s, p.workerId))} в Городе`;
    case 'cityIntrigue':
      return `${who}: тайная ставка компромата в Городе`;
    case 'retreat':
      return `${who}: куда отступить`;
    case 'garrison':
      return `${who}: жетоны Наёмника (${regionName(p.region)})`;
    case 'build':
      return `${who}: стройка`;
    case 'character':
      return `${who}: эффект — ${workerLabel(workerOf(s, p.workerId))}`;
    case 'effectOrder':
      return `${who}: порядок эффектов`;
  }
}

/** Условие победы карты битвы (v2). */
export function battleCriterionText(c: BattleCriterion): string {
  switch (c.kind) {
    case 'maxStrength':
      return 'больше всех силы';
    case 'minStrength':
      return 'меньше всех силы';
    case 'closest':
      return `сила ближе всех к ${c.target}`;
    case 'maxWorkers':
      return 'больше всех рабочих';
  }
}

/** Что продвигает трек разведки по карте (v2, этап 2). */
export function reconTriggerText(t: ReconTrigger): string {
  switch (t) {
    case 'place':
      return 'выставить рабочего в регион';
    case 'displace':
      return 'вытеснить в регионе';
    case 'build':
      return 'построить в регионе';
    case 'secondSlot':
      return 'занять второй слот в регионе';
    case 'secondWorker':
      return 'выставить второго своего рабочего в регион';
  }
}

/** Место на карте битвы: игрок, Правитель или «ничья». */
function placeName(p: PlayerId | 'ruler' | null | undefined): string {
  if (p === 'ruler') return 'Правитель';
  return p === null || p === undefined ? 'ничья' : playerName(p);
}

/** Событие журнала по-русски (null — не показывать). */
export function eventText(s: View, e: GameEvent): string | null {
  switch (e.type) {
    case 'roundStarted':
      return `— Раунд ${e.round}, первый ходит ${playerName(e.firstPlayer)} —`;
    case 'workerPlaced':
      return `${playerName(e.player)}: ${workerLabel(workerOf(s, e.workerId))} → ${locName(e.location)}, слот ${e.slot}`;
    case 'workerDisplaced':
      return `${playerName(e.by)} вытесняет ${workerLabel(workerOf(s, e.workerId))} (${playerName(e.owner)}) из ${locName(e.location)}${e.method === 'executioner' ? ' Палачом' : ''}`;
    case 'passed':
      return `${playerName(e.player)} пасует`;
    case 'resourcesChanged':
      return `${playerName(e.player)}: ${resText(e.delta)}`;
    case 'influenceChanged':
      return `${playerName(e.player)}: влияние ${regionName(e.region)} ${e.from} → ${e.to}`;
    case 'prestigeChanged':
      return `${playerName(e.player)}: престиж ${e.from} → ${e.to}`;
    case 'combatTokensRevealed':
      return `Бой ${regionName(e.region)}: ${e.plays.map((p) => `${playerName(p.player)} — ${COMBAT_TOKENS[p.token].name}`).join(', ')}`;
    case 'combatResolved':
      // v2: исход конфликта с картой битвы описывает battleResolved (там и Правитель).
      if (s.config?.rules.conflictModel === 'ruler' && e.region !== 'city') return null;
      return `Бой ${regionName(e.region)}: ${e.strengths.map((x) => `${playerName(x.player)} ${x.strength}`).join(', ') || 'никого'} → ${e.winner === null ? 'победителя нет' : `побеждает ${playerName(e.winner)}`}`;
    case 'battleResolved': {
      const card = BATTLE_CARDS[e.card];
      return `Карта битвы ${regionName(e.region)}: «${card.name}» — ${battleCriterionText(card.criterion)}. Правитель ${e.rulerStrength}; 1-е место — ${placeName(e.places[0])}, 2-е — ${placeName(e.places[1])}`;
    }
    case 'citySideChosen':
      return `${playerName(e.player)}: ${workerLabel(workerOf(s, e.workerId))} — за ${CITY_SIDE_NAMES[e.side]}`;
    case 'decreeRevealed':
      return `Указ раунда: ${e.decree ? `«${DECREES[e.decree].name}» — ${decreeText(e.decree)}` : 'нет'}${e.presence ? `; Правитель в регионе ${regionName(e.presence)}${e.decree ? ` — ${presenceText(DECREES[e.decree].presence)}` : ''}` : ''}`;
    case 'presenceVp':
      return `${playerName(e.player)}: +${e.vp} ПО — первое место там, где стоит Правитель (${regionName(e.region)})`;
    case 'cityIntriguePlayed':
      return `${playerName(e.player)} делает ставку компроматом`;
    case 'cityResolved': {
      const sides = e.sides
        .map(
          (x) =>
            `${CITY_SIDE_NAMES[x.side]} ${x.total} (рабочие ${x.strength}, компромат ${x.intrigue}, Правитель ${x.ruler})`,
        )
        .join(' — ');
      const result =
        e.winner === 'ruler'
          ? 'равенство — побеждает Правитель'
          : `побеждают ${CITY_SIDE_NAMES[e.winner]}; ${e.places.map((p, i) => `${i + 1}-е — ${placeName(p)}`).join(', ') || 'мест нет'}`;
      return `Город, «${CITY_CARDS[e.card].name}»: ${sides}; ${result}`;
    }
    case 'rulerVp':
      return `Правитель: +${e.vp} (${e.reason === 'round' ? 'конец раунда' : 'победа в конфликте'}), всего ${e.total}`;
    case 'reconGained':
      return `${playerName(e.player)}: разведка +${e.gain} (${regionName(e.region)}), трек ${e.total}`;
    case 'battlePeeked':
      return `${playerName(e.player)} смотрит карту битвы: ${regionName(e.region)}`;
    case 'rulerWon':
      return `Правитель набрал ${e.vp} очков — все игроки проиграли`;
    case 'workerMoved':
      return `${playerName(e.player)}: ${workerLabel(workerOf(s, e.workerId))} → ${regionName(e.to)} (${e.method === 'spy' ? 'Шпион' : 'Отступление'})`;
    case 'buildingBuilt':
      return `${playerName(e.player)} строит ${buildingLabel(e.building, s)}: ${plotName(e.plot, e.region)}`;
    case 'undergroundMark':
      return `${playerName(e.player)}: отметка ${e.at} (${regionName(e.region)}) — ${undergroundRewardLabel(e.at)}`;
    case 'spireVp':
      return `${playerName(e.player)}: Шпиль (${regionName(e.region)}) — +${e.vp} ПО навсегда`;
    case 'draftPicked':
      return `${playerName(e.player)} берёт ${e.pick.kind === 'character' ? CHARACTERS[e.pick.character].name : PROFESSIONS[e.pick.profession].name}`;
    case 'workerUpgraded':
      return `${playerName(e.player)}: улучшение — ${CHARACTERS[e.character].name} / ${PROFESSIONS[e.profession].name}`;
    case 'pairDiscarded':
      return `${playerName(e.player)} сбрасывает ${CHARACTERS[e.character].name}`;
    case 'characterTriggered':
      return `${playerName(e.player)}: срабатывает ${CHARACTERS[e.character].name}`;
    case 'locationBlocked':
      return `${playerName(e.player)} блокирует ${locName(e.location)}`;
    case 'commissariatTaken':
      return `${playerName(e.player)} берёт жетон Комиссариата → ${regionName(e.region)}`;
    case 'roundEnded':
      return `— Конец раунда ${e.round} —`;
    case 'questScored': {
      // Раскладка в конце открыта: какой квест, на каком уровне выполнен и что дал.
      const r = [
        e.reward.prestige ? `${e.reward.prestige} престижа` : '',
        e.reward.vp ? `${e.reward.vp} ПО` : '',
      ].filter(Boolean);
      const tier = ['не выполнен', 'I', 'II', 'III'][e.tier];
      return `${playerName(e.player)}: квест «${questText(e.quest)}» (вложено до уровня ${['', 'I', 'II', 'III'][e.level]}) — ${tier}${r.length ? ` → ${r.join(' + ')}` : ''}`;
    }
    case 'gameOver':
      return '— Партия окончена —';
    default:
      return null;
  }
}
