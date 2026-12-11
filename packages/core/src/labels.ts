import type {
  Action,
  BuildChoice,
  CharacterChoice,
  Decision,
  GameEvent,
  GameState,
  LocationChoice,
  Worker,
} from './types';
import {
  BUILDINGS,
  BUILDING_EFFECTS,
  LOCATION_PARAMS,
  CHARACTERS,
  COMBAT_TOKENS,
  FORTIFY,
  LOCATIONS,
  PLOTS,
  PROFESSIONS,
  REGIONS,
  type BuildingId,
  type CombatTokenId,
  type LocationId,
  type RegionId,
  type Resources,
  CHARACTER_PARAMS,
  COMBAT_REWARD,
  DECREES,
  DECREE_EFFECT,
  type DecreeId,
  type PresencePenalty,
} from '@vampire/data';
import { massRate } from './locationActions';

/**
 * Названия и подписи по-русски для интерфейсов (веб, консольная игра агента).
 * Принимают и состояние, и наблюдение игрока: нужны только рабочие и текущее решение.
 */
type View = {
  workers: readonly Worker[];
  pending: Decision | null;
  config?: Pick<GameState['config'], 'rules'>;
};

/** Название здания. */
export function buildingLabel(type: BuildingId): string {
  return BUILDINGS[type].name;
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
};

export function resText(r: Partial<Resources>): string {
  const parts = (Object.keys(RES_SHORT) as (keyof Resources)[])
    .filter((k) => r[k])
    .map((k) => `${r[k]! > 0 ? '+' : ''}${r[k]} ${RES_SHORT[k]}`);
  return parts.join(', ') || '—';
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

function plotName(plot: string): string {
  const p = PLOTS.find((x) => x.id === plot);
  return p ? p.adjacent.map(locName).join('–') : plot;
}

export function buildLabel(b: BuildChoice): string {
  const fort = b.fortify ? ` + ${fortifyLabel(b.building, b.fortify)}` : '';
  return `${buildPlaceLabel(b)}${fort}`;
}

/** Постройка без укрепления: здание, участок, доплата, Алхимик. */
export function buildPlaceLabel(b: BuildChoice): string {
  const pay = b.surcharge ? ` (доплата ${resText(b.surcharge)})` : '';
  return `${buildingLabel(b.building)}: ${plotName(b.plot)}${pay}${b.alchemy ? ' (Алхимик)' : ''}`;
}

/** Т1: имя жетона для укрепления (Манёвр — одним жетоном). */
function tokenName(t: CombatTokenId): string {
  return COMBAT_TOKENS[t].sharesWith ? 'Манёвр' : COMBAT_TOKENS[t].name;
}

/** Т1: что даёт укреплённое здание — эффект обычного и укреплённого. */
export function fortifyEffect(building: BuildingId): string {
  const m = FORTIFY.multiplier;
  const e = BUILDING_EFFECTS;
  switch (building) {
    case 'crypt':
      return `+${e.cryptStrength * m} к силе в бою вместо +${e.cryptStrength}`;
    case 'abbey':
      return `+${e.abbeyBloodPerDisplacement * m} крови за вытеснение рядом вместо +${e.abbeyBloodPerDisplacement}`;
    case 'shop':
      return `+${e.shopGoldPerVisit * m} золота за чужой визит рядом вместо +${e.shopGoldPerVisit}`;
  }
}

/** Т1: подпись укрепления: жетон и конкретный эффект. */
export function fortifyLabel(building: BuildingId, t: CombatTokenId): string {
  return `укрепить жетоном «${tokenName(t)}»: ${fortifyEffect(building)}`;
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
            ? `${LOCATION_PARAMS.chanceryActionGold} зол → ${resText(LOCATION_PARAMS.chanceryOreGain)}`
            : `${LOCATION_PARAMS.chanceryActionGold} зол → ${resText({ blood: LOCATION_PARAMS.chanceryBlood })}`,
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

/** Подпись кнопки хода. */
export function actionLabel(s: View, a: Action): string {
  switch (a.type) {
    case 'place':
      return `${workerLabel(workerOf(s, a.workerId))} → ${locName(a.location)}, слот ${a.slot}${a.displace ? ' (вытеснить)' : ''}`;
    case 'pass':
      return 'Пас';
    case 'locationAction':
      return locationChoiceLabel(s, a.choice);
    case 'combatReward':
      return a.choice === 'influence'
        ? `Награда: +${COMBAT_REWARD.bonusInfluence} влияние`
        : 'Награда: право стройки';
    case 'draftPick':
      return a.pick.kind === 'character'
        ? `Взять персонажа: ${CHARACTERS[a.pick.character].name} (содержание ${CHARACTERS[a.pick.character].upkeep})`
        : `Взять профессию: ${PROFESSIONS[a.pick.profession].name}`;
    case 'upgrade':
      return a.choice.kind === 'discard'
        ? 'Сбросить пару за отступные'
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
      return `Жетон боя: ${COMBAT_TOKENS[a.token].name}`;
    case 'retreat':
      return `Отступить в ${regionName(a.to)}`;
    case 'garrison':
      return a.deploy ? 'Наёмник: выложить жетоны силы в бой' : 'Наёмник: придержать жетоны';
    case 'rearm':
      return a.tokens.length
        ? `Арсенал: выкупить ${a.tokens.map((t) => COMBAT_TOKENS[t].name).join(', ')}`
        : 'Арсенал: ничего не выкупать';
    case 'build':
      return a.choice ? `Построить ${buildLabel(a.choice)}` : 'Не строить';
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
    case 'retreat':
      return `${who}: куда отступить`;
    case 'garrison':
      return `${who}: жетоны Наёмника (${regionName(p.region)})`;
    case 'rearm':
      return `${who}: арсенал`;
    case 'build':
      return `${who}: стройка`;
    case 'character':
      return `${who}: эффект — ${workerLabel(workerOf(s, p.workerId))}`;
    case 'effectOrder':
      return `${who}: порядок эффектов`;
  }
}

/** Событие журнала по-русски (null — не показывать). */
/** Правило указа на весь раунд. */
export function decreeText(id: DecreeId): string {
  switch (id) {
    case 'cityToll':
      return `вход в Город +${DECREE_EFFECT.cityTollExtra}`;
    case 'buildTax':
      return `все здания +${DECREE_EFFECT.buildTaxGold} зол, право стройки из награды за бой +${DECREE_EFFECT.buildTaxRewardGold} зол`;
    case 'curfew':
      return 'вытеснять нельзя';
    case 'mobilization':
      return `сила Правителя во всех регионах +${DECREE_EFFECT.mobilizationStrength}`;
    case 'confiscation':
      return `лидер по руде (один, от ${DECREE_EFFECT.confiscationMinOre}) отдаёт ${DECREE_EFFECT.confiscationOre} руду`;
    case 'royalFavor':
      return `один отстающий по ПО получает ${DECREE_EFFECT.royalFavorGold} зол`;
    case 'poorMines':
      return `Рудник и Ведьмин круг дают на ${DECREE_EFFECT.poorMinesLess} меньше`;
    case 'unrest':
      return 'Правитель не получает очко в конце раунда';
    case 'witchHunt':
      return 'Ведьмин круг закрыт (и для Подполья)';
    case 'suspicion':
      return `лидер по ПО (один) платит +${DECREE_EFFECT.suspicionGold} зол за вход в Город и за здания`;
  }
}

/** Штраф там, где стоит Правитель. */
export function presenceText(p: PresencePenalty): string {
  switch (p.kind) {
    case 'toll':
      return `пошлина ${priceText(p.resources)} за каждого рабочего`;
    case 'rulerStrength':
      return `сила Правителя ${p.amount > 0 ? '+' : '−'}${Math.abs(p.amount)}`;
    case 'favorVp':
      return `+${p.vp} ПО за 1-е место`;
    case 'leaderToll':
      return `лидер платит ${priceText(p.resources)} за каждого рабочего`;
  }
}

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
      return `Бой ${regionName(e.region)}: ${[...e.strengths.map((x) => `${playerName(x.player)} ${x.strength}`), ...(e.ruler ? [`Правитель ${e.ruler.strength}`] : [])].join(', ') || 'никого'} → ${e.ruler?.wins ? 'побеждает Правитель' : e.winner === null ? 'победителя нет' : `побеждает ${playerName(e.winner)}`}`;
    case 'decreeRevealed':
      return `Указ раунда: ${e.decree ? `«${DECREES[e.decree].name}» — ${decreeText(e.decree)}` : 'нет'}${e.presence ? `; Правитель в регионе ${regionName(e.presence)}${e.decree ? ` — ${presenceText(DECREES[e.decree].presence)}` : ''}` : ''}${e.target === null ? '' : `; цель указа: ${playerName(e.target)}`}`;
    case 'presenceVp':
      return `${playerName(e.player)}: +${e.vp} ПО — первое место там, где стоит Правитель (${regionName(e.region)})`;
    case 'rulerVp':
      return `Правитель: +${e.vp} (${e.reason === 'round' ? 'конец раунда' : 'победа в бою'}), всего ${e.total}`;
    case 'rulerWon':
      return `Правитель набрал ${e.vp} очков — все игроки проиграли`;
    case 'workerMoved':
      return `${playerName(e.player)}: ${workerLabel(workerOf(s, e.workerId))} → ${regionName(e.to)} (${{ spy: 'Шпион', retreat: 'Отступление', reinforce: 'Подкрепление' }[e.method]})`;
    case 'ambushCaught':
      return `Щит ${playerName(e.player)} ловит ${COMBAT_TOKENS[e.token].name} ${playerName(e.target)}: рабочие уходят с поля до конца раунда`;
    case 'buildingBuilt':
      return `${playerName(e.player)} строит ${buildingLabel(e.building)}: ${plotName(e.plot)}${e.fortify ? ` и укрепляет его жетоном «${tokenName(e.fortify)}»` : ''}`;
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
    case 'gameOver':
      return '— Партия окончена —';
    default:
      return null;
  }
}
