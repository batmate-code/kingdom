import type {
  Action,
  AlchemyUse,
  BuildChoice,
  ChanceryConversion,
  CharacterChoice,
  Decision,
  GameEvent,
  GameState,
  LocationChoice,
  PartChoice,
  Worker,
} from './types';
import {
  BUILDINGS,
  BUILDING_EFFECTS,
  CHARACTERS,
  COMBAT_TOKENS,
  FORTIFY,
  LOCATIONS,
  PLOTS,
  PROFESSIONS,
  REGIONS,
  BATTLE_REWARD,
  PARTS_BATTLE_REWARD,
  type PartsBattleReward,
  FACTIONS,
  PARTS,
  GRID_SIZE,
  type UpgradeId,
  type BuildingId,
  type CombatTokenId,
  type LocationId,
  type RegionId,
  type Resources,
  CHARACTER_PARAMS,
  SENIORITY_PARAMS,
  type CharacterId,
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
  players?: GameState['players'];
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
  compromat: 'комп',
};

/** Количество без знака: «1 руд, 1 зол». */
function amountText(r: Partial<Resources>): string {
  return resText(r).replace(/\+/g, '');
}

const CHANCERY = LOCATIONS.chancery.slots.find((s) => s.kind === 'chancery');

/** Шаг Канцелярии: «1 комп → 3 зол». */
export function chanceryStepText(conv: ChanceryConversion): string {
  const ex = CHANCERY?.exchanges[conv.exchange];
  if (!ex) return '';
  return `${amountText(ex.cost)} → ${amountText(ex.gain)}`;
}

export function resText(r: Partial<Resources>): string {
  const parts = (Object.keys(RES_SHORT) as (keyof Resources)[])
    .filter((k) => r[k])
    .map((k) => `${r[k]! > 0 ? '+' : ''}${r[k]} ${RES_SHORT[k]}`);
  return parts.join(', ') || '—';
}

/** Награда за бой одной строкой (п. 133): «+2 кр», «1 ПО, +3 зол». */
export function battleRewardText(region: RegionId, r: PartsBattleReward | undefined): string {
  if (!r) return '—';
  const vp = r.vp > 0 ? `${r.vp} ПО` : '';
  const parts = [r.build === 'insteadOfVp' ? `${vp} или право стройки` : vp].filter(Boolean);
  if (r.amount > 0) parts.push(priceText({ [BATTLE_REWARD.resource[region]]: r.amount }));
  if (r.build === 'always') parts.push('право стройки');
  return parts.join(', ') || '—';
}

/** Награды за 1-е и 2-е место в регионе на уровне Процветания `level` (1–3). */
export function battleRewardTexts(
  region: RegionId,
  level: number,
  rules: Pick<GameState['config']['rules'], 'factions'>,
): { first: string; second: string } {
  const table = rules.factions ? PARTS_BATTLE_REWARD : BATTLE_REWARD;
  return {
    first: battleRewardText(region, table.first[level - 1]),
    second: battleRewardText(region, table.second[level - 1]),
  };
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

export function plotName(plot: string): string {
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
  return `${buildingLabel(b.building)}: ${plotName(b.plot)}${pay}${goldInsteadText(b.alchemy)}`;
}

/** Стройка из деталей (п. 137): что положить и что получится. */
export function partLabel(c: PartChoice): string {
  const extra = `${goldInsteadText(c.alchemy)}${c.fortify && c.building ? ` + ${fortifyLabel(c.building, c.fortify)}` : ''}`;
  return c.building
    ? `${PARTS[c.part].name} → достроить: ${buildingLabel(c.building)}, ${plotName(c.plot)}${extra}`
    : `${PARTS[c.part].name} на участок ${plotName(c.plot)}${extra}`;
}

/** Апгрейд фракции по id. */
export function upgradeDef(id: UpgradeId) {
  const def = Object.values(FACTIONS)
    .flatMap((f) => f.upgrades)
    .find((u) => u.id === id);
  if (!def) throw new Error(`Нет апгрейда ${id}`);
  return def;
}

const cellLabel = (i: number) =>
  `ряд ${Math.floor(i / GRID_SIZE) + 1}, место ${(i % GRID_SIZE) + 1}`;

/** Подпись жетона фракции в ходе размещения. */
function factionTokenLabel(s: View, workerId: string): string {
  const owner = workerOf(s, workerId)?.owner;
  const id = owner === undefined ? undefined : s.players?.[owner]?.faction?.id;
  return id ? ` + «${FACTIONS[id].token.name}»` : ' + жетон фракции';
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
const MASS_POWER_TOKENS = LOCATIONS.mass.slots.find((s) => s.kind === 'powerToken')?.count;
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
      return `${MASS_POWER_TOKENS} жет. силы → ${regionName(c.region)}${goldInsteadText(c.alchemy)}`;
    case 'marketBuy':
      return `Купить руду за ${resText({ gold: -c.pay.gold, blood: -c.pay.blood })}`;
    case 'marketSell':
      return `Продать руду → ${resText({ gold: c.receive.gold, blood: c.receive.blood })}${goldInsteadText(c.alchemy)}`;
    case 'chancery':
      return `Канцелярия: ${c.conversions.map(chanceryStepText).join('; ')}`;
    case 'buildRight':
      return `Купить право стройки${goldInsteadText(c.alchemy)}`;
    case 'buyVp':
      return `Купить ПО${goldInsteadText(c.alchemy)}`;
    case 'recallTokens':
      return `Вернуть в руку: ${c.tokens.map(tokenName).join(', ')}`;
    case 'copy':
      return `Копировать: ${locName(c.location)}, слот ${c.slot}`;
    case 'commissariat':
      return `Жетон Комиссариата → ${regionName(c.region)}`;
    case 'tavernSwap':
      return `Заменить пару на ${CHARACTERS[c.character].name} / ${PROFESSIONS[c.profession].name}${goldInsteadText(c.alchemy)}`;
  }
}

/** Приписка о замене руды золотом (Алхимик, Ростовщик). */
const goldInsteadText = (use: AlchemyUse | undefined): string =>
  use ? ` (золото вместо ${use === true ? '' : `${use} `}руды)` : '';

/** Выбор карты со стажем: цели и что даёт сброс (п. 139). */
function seniorityChoiceLabel(
  s: View,
  c: Extract<CharacterChoice, { kind: 'seniority' }>,
  character: CharacterId | null | undefined,
): string {
  const def = character ? CHARACTERS[character] : null;
  const burn = def?.seniority?.find((l) => l.kind === 'burn');
  const parts = [
    c.region ? `жетон Правителя, ${regionName(c.region)}` : '',
    c.locations?.map(locName).join(', '),
    // Повтор в списке — «ещё +1 на одну» у Наставника.
    c.workerIds
      ?.map((id, i, all) => `${all.indexOf(id) !== i ? 'ещё ' : ''}${workerLabel(workerOf(s, id))}`)
      .join(', '),
    c.players?.map(playerName).join(', '),
    c.tokens?.map(tokenName).join(', '),
    c.place
      ? `${workerLabel(workerOf(s, c.place.workerId))} → ${locName(c.place.location)}, слот ${c.place.slot}${c.place.displace ? ', вытеснить' : ''}`
      : '',
    c.workerIds?.length === 0 ? 'никого' : '',
    c.burn > 0 ? `сбросить стаж (${c.burn}) — ${burn?.text ?? ''}` : '',
  ].filter(Boolean);
  return `${def?.name ?? 'Персонаж'}: ${parts.join('; ') || 'не сбрасывать стаж'}`;
}

/** `character` — чей это эффект (для карт со стажем). */
function characterChoiceLabel(s: View, c: CharacterChoice, character?: CharacterId | null): string {
  switch (c.kind) {
    case 'seniority':
      return seniorityChoiceLabel(s, c, character);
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
      return `Перевёртыш → ${CHARACTERS[c.character].name}${c.inner ? `: ${characterChoiceLabel(s, c.inner, c.character)}` : ''}`;
  }
}

/** Подпись кнопки хода. */
export function actionLabel(s: View, a: Action): string {
  switch (a.type) {
    case 'place':
      return `${workerLabel(workerOf(s, a.workerId))} → ${locName(a.location)}, слот ${a.slot}${a.displace ? ' (вытеснить)' : ''}${a.profession ? `, сбросить стаж и стать: ${PROFESSIONS[a.profession].name}` : ''}${a.token ? factionTokenLabel(s, a.workerId) : ''}`;
    case 'pass':
      return 'Пас';
    case 'locationAction':
      return locationChoiceLabel(s, a.choice);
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
    case 'transfer':
      return a.to
        ? `Перейти → ${locName(a.to.location)}, слот ${a.to.slot}${a.to.displace ? ' (вытеснить)' : ''}`
        : 'Остаться в Ратуше';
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
        ? `Выкупить ${a.tokens.map((t) => COMBAT_TOKENS[t].name).join(', ')}`
        : 'Ничего не выкупать';
    case 'build':
      return a.choice ? `Построить ${buildLabel(a.choice)}` : 'Не строить';
    case 'part':
      return partLabel(a.choice);
    case 'takePart':
      return `Взять деталь: ${cellLabel(a.cell)}`;
    case 'movePart':
      return a.move
        ? `Передвинуть деталь: ${cellLabel(a.move.from)} → ${cellLabel(a.move.to)}`
        : 'Не передвигать деталь';
    case 'pledge':
      return a.token ? `Заложить: ${tokenName(a.token)}` : 'Не закладывать жетон';
    case 'constellation': {
      const { name, text } = upgradeDef(a.upgrade);
      return `${name} (${a.cells.map(cellLabel).join('; ')}): ${text}`;
    }
    case 'battleReward':
      return a.take === 'vp' ? 'Взять ПО' : 'Взять право стройки';
    case 'swapToken':
      return a.token
        ? `Подмена: ${COMBAT_TOKENS[a.token].name} вместо Пустышки`
        : 'Не подменять Пустышку';
    case 'ownPeople':
      return a.aside
        ? 'Уступить Правителю: победит он — награда за 1-е место ваша'
        : 'Драться с Правителем';
    case 'bribe':
      return a.pay ? 'Откупиться: Манёвр срабатывает' : 'Не откупаться';
    case 'character':
      return characterChoiceLabel(
        s,
        a.choice,
        s.pending?.kind === 'character' ? workerOf(s, s.pending.workerId)?.character : null,
      );
    case 'burnSeniority': {
      const effect = s.pending?.kind === 'burnSeniority' ? s.pending.effect : null;
      if (effect === 'oreBaron2') {
        const { ore, vp } = SENIORITY_PARAMS.oreBaron2;
        return a.burn ? `Сбросить стаж: ${vp} ПО` : `Взять руду: ${priceText({ ore })}`;
      }
      return a.burn ? 'Сбросить стаж и убрать жетон Правителя' : 'Оставить жетон Правителя';
    }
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
    case 'transfer':
      return `${who}: переход из Ратуши`;
    case 'combatToken':
      return `${who}: жетон боя (${regionName(p.region)})`;
    case 'retreat':
      return `${who}: куда отступить`;
    case 'garrison':
      return `${who}: жетоны Наёмника (${regionName(p.region)})`;
    case 'rearm':
      return `${who}: выкуп жетонов боя`;
    case 'build':
      return `${who}: стройка`;
    case 'takePart':
      return `${who}: откуда взять деталь — ${PARTS[p.part].name}`;
    case 'movePart':
      return `${who}: Звездочёт — какую деталь передвинуть`;
    case 'pledge':
      return `${who}: залог под деталь — ${plotName(p.plot)}. Соперники сюда не построят, вторая деталь бесплатно, жетон занят до достройки`;
    case 'constellation':
      return `${who}: какое созвездие закрыть`;
    case 'battleReward':
      return `${who}: награда за бой — ${p.vp} ПО или право стройки (${regionName(p.region)})`;
    case 'swapToken':
      return `${who}: «Подмена» (${regionName(p.region)})`;
    case 'ownPeople':
      return `${who}: «Свои люди» — уступить Правителю? (${regionName(p.region)})`;
    case 'bribe':
      return `${who}: Щит поймал Манёвр — откупиться? (${regionName(p.region)})`;
    case 'burnSeniority':
      return p.effect === 'oreBaron2'
        ? `${who}: Рудный барон победил — руда или ПО (${regionName(p.region)})`
        : `${who}: Фонарщик — жетон Правителя (${regionName(p.region)})`;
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
      return `вход в Город +${DECREE_EFFECT.cityTollExtra} зол до конца партии`;
    case 'buildTax':
      return `все здания +${DECREE_EFFECT.buildTaxGold} зол`;
    case 'garrison':
      return `+${DECREE_EFFECT.garrisonHidden} закрытый жетон Правителя в каждом регионе`;
    case 'truce':
      return 'в конце раунда все жетоны боя бесплатно возвращаются в руку';
    case 'openGates':
      return 'вход в Город бесплатный';
    case 'disarm':
      return `сила Стражей и Шпионов в бою — ${DECREE_EFFECT.disarmedStrength}`;
    case 'poorMines':
      return `Рудник даёт на ${DECREE_EFFECT.poorMinesLess} зол меньше, Ведьмин круг — на ${DECREE_EFFECT.poorMinesLess} кр`;
    case 'militia':
    case 'veterans':
      return `в мешок силы Правителя добавлены жетоны ${(DECREES[id].bagExtra ?? []).join(', ')}`;
  }
}

/** Штраф там, где стоит Правитель. */
/** Приписка «; 1-е место там +N ПО» — пусто, если присутствие ПО не даёт. */
export function vpLine(vp: number): string {
  return vp > 0 ? `; 1-е место там +${vp} ПО` : '';
}

export function presenceText(p: PresencePenalty): string {
  switch (p.kind) {
    case 'toll':
      return `пошлина ${priceText(p.resources)} за каждого рабочего`;
    case 'rulerStrength':
      return `сила Правителя ${p.amount > 0 ? '+' : '−'}${Math.abs(p.amount)}`;
    case 'favorVp':
      return `+${p.vp} ПО за 1-е место`;
    case 'beatRuler':
      return 'все, кто сильнее Правителя, получают награду за 1-е место';
    case 'noSecond':
      return 'награды за 2-е место нет';
    case 'none':
      return 'штрафа нет';
  }
}

export function eventText(s: View, e: GameEvent): string | null {
  switch (e.type) {
    case 'roundStarted':
      return `— Раунд ${e.round}, первый ходит ${playerName(e.firstPlayer)} —`;
    case 'workerPlaced':
      return `${playerName(e.player)}: ${workerLabel(workerOf(s, e.workerId))} → ${locName(e.location)}, слот ${e.slot}`;
    case 'workerDisplaced':
      return `${playerName(e.by)} вытесняет ${workerLabel(workerOf(s, e.workerId))} (${playerName(e.owner)}) из ${locName(e.location)}${{ slot2: '', executioner: ' Палачом', renegade: ' взрывом Ренегата' }[e.method]}`;
    case 'passed':
      return `${playerName(e.player)} пасует`;
    case 'resourcesChanged':
      return `${playerName(e.player)}: ${resText(e.delta)}`;
    case 'prosperityRaised':
      return `Процветание ${regionName(e.region)}: ${e.from} → ${e.to} (${{ build: 'стройка', displacement: 'вытеснение', ruler: 'пришёл Правитель' }[e.reason]})`;
    case 'vpGained':
      return `${playerName(e.player)}: +${e.vp} ПО (${{ battle: 'победа в бою', underground: 'Подполье', commissariat: 'Комиссариат', oreBaron: 'Рудный барон' }[e.reason]})`;
    case 'buildSkipped':
      return `${playerName(e.player)}: стройки нет — некуда или не на что строить`;
    case 'buildDeclined':
      return `${playerName(e.player)} отказывается от стройки`;
    case 'partPlaced':
      return `${playerName(e.player)} кладёт деталь: ${PARTS[e.part].name}, ${plotName(e.plot)}`;
    case 'partBurned':
      return `${playerName(e.player)}: деталь сгорела — ${PARTS[e.part].name}, ${plotName(e.plot)}`;
    case 'partMoved':
      return `${playerName(e.player)} передвигает деталь: ${PARTS[e.part].name}, ${cellLabel(e.from)} → ${cellLabel(e.to)}`;
    case 'pledged':
      return `${playerName(e.player)} закладывает жетон боя под деталь: ${plotName(e.plot)}`;
    case 'pledgeSpent':
      return `${playerName(e.player)}: залог сыграл, ${tokenName(e.token)} уходит в сброс (${plotName(e.plot)})`;
    case 'upgradeOpened':
      return `${playerName(e.player)} открывает апгрейд «${upgradeDef(e.upgrade).name}»: ${upgradeDef(e.upgrade).text}`;
    case 'factionTokenUsed':
      return `${playerName(e.player)}: «${FACTIONS[e.faction].token.name}» (${regionName(e.region)})`;
    case 'tokenSwapped':
      return `${playerName(e.player)}: «Подмена» — ${COMBAT_TOKENS[e.token].name} вместо Пустышки за ${e.cost} зол`;
    case 'shieldBribed':
      return `${playerName(e.player)} откупается от Щита ${playerName(e.target)}: ${e.gold} зол, Манёвр срабатывает`;
    case 'ownPeopleChosen':
      return `${playerName(e.player)}: ${e.aside ? '«Свои люди» — уступает Правителю' : 'дерётся с Правителем'} (${regionName(e.region)})`;
    case 'bannerDrawn':
      return `${playerName(e.player)}: «Знамя» — жетоны Правителя, +${e.strength} к силе`;
    case 'seniorityChanged':
      return `${playerName(e.player)}: стаж ${workerLabel(workerOf(s, e.workerId))} ${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta)}`;
    case 'rulerTokenPeeked':
      return `${playerName(e.player)} смотрит закрытый жетон Правителя (${regionName(e.region)})`;
    case 'rulerTokenDropped':
      return `${playerName(e.player)} сбрасывает закрытый жетон Правителя (${regionName(e.region)})`;
    case 'tokensRecalled':
      return `${playerName(e.player)}: жетоны боя из сброса в руку — ${e.tokens.map(tokenName).join(', ')}`;
    case 'prestigeChanged':
      return `${playerName(e.player)}: престиж ${e.from} → ${e.to}`;
    case 'combatTokensRevealed':
      return `Бой ${regionName(e.region)}: ${e.plays.map((p) => `${playerName(p.player)} — ${COMBAT_TOKENS[p.token].name}`).join(', ')}`;
    case 'combatResolved':
      return `Бой ${regionName(e.region)}: ${[...e.strengths.map((x) => `${playerName(x.player)} ${x.strength}`), ...(e.ruler ? [`Правитель ${e.ruler.strength}`] : [])].join(', ') || 'никого'} → ${e.ruler?.wins ? 'побеждает Правитель' : e.winner === null ? 'победителя нет' : `побеждает ${playerName(e.winner)}`}`;
    case 'decreeRevealed':
      return `Указ раунда: ${e.decree ? `«${DECREES[e.decree].name}» — ${decreeText(e.decree)}` : 'нет'}${e.presence ? `; Правитель в регионе ${regionName(e.presence)}${e.decree ? ` — ${presenceText(DECREES[e.decree].presence)}` : ''}` : ''}`;
    case 'presenceVp':
      return `${playerName(e.player)}: +${e.vp} ПО — первое место там, где стоит Правитель (${regionName(e.region)})`;
    case 'rulerVp':
      return `Правитель: +${e.vp} (${e.reason === 'round' ? 'конец раунда' : 'победа в бою'}), всего ${e.total}`;
    case 'rulerWon':
      return `Правитель набрал ${e.vp} очков — все игроки проиграли`;
    case 'workerMoved':
      return `${playerName(e.player)}: ${workerLabel(workerOf(s, e.workerId))} → ${regionName(e.to)} (${{ spy: 'Шпион', retreat: 'Отступление', reinforce: 'Подкрепление', transfer: 'переход из Ратуши' }[e.method]})`;
    case 'ambushCaught':
      return `Щит ${playerName(e.player)} ловит ${COMBAT_TOKENS[e.token].name} ${playerName(e.target)}: рабочие уходят с поля до конца раунда`;
    case 'tokensRearmed':
      return `${playerName(e.player)}: выкуп жетонов боя — ${e.tokens.map((t) => COMBAT_TOKENS[t].name).join(', ')} за ${e.cost} зол`;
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
