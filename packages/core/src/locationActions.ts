import {
  LOCATIONS,
  LOCATION_ORDER,
  MASS_WEAK_BLOOD_TO_GOLD_PENALTY,
  REGION_ORDER,
  type CombatTokenId,
  type Resources,
  type SlotAction,
} from '@vampire/data';
import { getWorker } from './board';
import { canBuild } from './parts';
import { dropSeniority } from './factions';
import type { Ctx } from './context';
import { discardedTokens, moveToHand } from './arsenal';
import { upkeepTier } from './draft';
import { addBonusVp } from './prosperity';
import { poorMinesLess } from './ruler';
import {
  alchemyField,
  canAfford,
  changeResources,
  pay,
  payMaybeAlchemy,
  paymentVariants,
} from './economy';
import type {
  ChanceryConversion,
  GameState,
  GoldBlood,
  LocationActionContext,
  LocationChoice,
  PlayerId,
} from './types';

type SlotActionOf<K extends SlotAction['kind']> = Extract<SlotAction, { kind: K }>;

/**
 * Обработчик действия слота, зарегистрированный по `kind` из data.
 * options — все допустимые выборы, кроме «пропустить»; apply — выполнить выбор.
 */
interface SlotHandler<A extends SlotAction> {
  /** Бесплатное действие выполняется всегда, «пропустить» для него не предлагается. */
  mandatory: boolean;
  options(
    state: GameState,
    player: PlayerId,
    ctx: LocationActionContext,
    action: A,
  ): LocationChoice[];
  apply(
    c: Ctx,
    player: PlayerId,
    ctx: LocationActionContext,
    action: A,
    choice: LocationChoice,
  ): void;
}

type HandlerRegistry = { [K in SlotAction['kind']]: SlotHandler<SlotActionOf<K>> };

/** Все способы разложить total на золото и кровь. */
function goldBloodSplits(total: number): GoldBlood[] {
  const out: GoldBlood[] = [];
  for (let blood = 0; blood <= total; blood++) out.push({ gold: total - blood, blood });
  return out;
}

function res(state: GameState, player: PlayerId) {
  const p = state.players[player];
  if (!p) throw new Error(`Нет игрока ${player}`);
  return p.resources;
}

/**
 * Право стройки Канцелярии: сразу, в любом регионе, на любом свободном участке, по полной цене.
 */
/** Ресурсы игрока после изменения delta. */
function withResources(state: GameState, player: PlayerId, delta: Partial<Resources>): GameState {
  return {
    ...state,
    players: state.players.map((p, i) => {
      if (i !== player) return p;
      const r = { ...p.resources };
      for (const [k, v] of Object.entries(delta) as [keyof Resources, number][]) r[k] += v;
      return { ...p, resources: r };
    }),
  };
}

/**
 * Чем оплатить действие. Замену руды здесь даёт только Ростовщик (alchemyOre); Алхимик прежней
 * колоды действует лишь на стройку и продажу руды.
 */
function actionPayments(state: GameState, player: PlayerId, cost: Partial<Resources>) {
  const variants = paymentVariants(state, player, cost);
  return variants
    .filter((v) => v.alchemy === 0 || state.alchemyOre !== undefined)
    .map((v) => alchemyField(v.alchemy));
}

const negate = (cost: Partial<Resources>): Partial<Resources> =>
  Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, -(v ?? 0)]));

/**
 * Чем оплатить право стройки. OQ-29 (автор: нет): предлагается, только если на оставшееся после
 * оплаты есть что построить — с учётом потраченных замен руды (Ростовщик).
 */
function buildRightPayments(state: GameState, player: PlayerId, cost: Partial<Resources>) {
  return paymentVariants(state, player, cost)
    .filter((v) => v.alchemy === 0 || state.alchemyOre !== undefined)
    .filter((v) => {
      if (state.config.rules.buildRightWithoutOptions) return true;
      const after = withResources(state, player, negate(v.cost));
      const oreLeft = (state.alchemyOre ?? 0) - v.alchemy;
      const spent =
        v.alchemy === 0 ? {} : oreLeft > 0 ? { alchemyOre: oreLeft } : { alchemy: null };
      return canBuild({ ...after, ...spent }, player, { kind: 'chancery' });
    })
    .map((v) => alchemyField(v.alchemy));
}

type ChanceryAction = SlotActionOf<'chancery'>;

/** Изменение ресурсов от одного обмена Канцелярии. */
function conversionDelta(action: ChanceryAction, conv: ChanceryConversion): Partial<Resources> {
  const ex = action.exchanges[conv.exchange];
  if (!ex) throw new Error(`Нет обмена ${conv.exchange} в Канцелярии`);
  const delta: Partial<Resources> = { ...negate(ex.cost) };
  for (const [k, v] of Object.entries(ex.gain) as [keyof Resources, number][])
    delta[k] = (delta[k] ?? 0) + v;
  return delta;
}

/** Курс Мессы: сколько получаешь за единицу (кровь → золото ослаблена переключателем massBloodToGold). */
export function massRate(
  state: { config: Pick<GameState['config'], 'rules'> },
  baseRate: number,
  from: 'gold' | 'blood',
): number {
  const weak = from === 'blood' && state.config.rules.massBloodToGold === 'weak';
  return weak ? baseRate - MASS_WEAK_BLOOD_TO_GOLD_PENALTY : baseRate;
}

function mismatch(choice: LocationChoice): never {
  throw new Error(`Выбор ${choice.kind} не подходит к действию слота`);
}

const HANDLERS: HandlerRegistry = {
  gain: {
    mandatory: true,
    options: () => [{ kind: 'gain' }],
    apply(c, player, ctx, action, choice) {
      if (choice.kind !== 'gain') mismatch(choice);
      // «Скудные копи»: Рудник и Ведьмин круг дают меньше (OQ-68).
      const less = poorMinesLess(c.draft, ctx.location);
      const gain = Object.fromEntries(
        Object.entries(action.gain).map(([r, v]) => [r, Math.max(0, v - less)]),
      );
      changeResources(c, player, gain, 'location');
    },
  },

  // Копилка забирается всегда; дополнительно — обмен крови на руду (ответ автора, 22.11).
  lairStash: {
    mandatory: true,
    options(state, player, _ctx, action) {
      return Array.from({ length: action.maxExchanges + 1 }, (_, i) => i)
        .filter((n) => canAfford(state, player, { blood: n * action.bloodPerOre }))
        .map((exchanges) => ({ kind: 'lairStash', exchanges }));
    },
    apply(c, player, _ctx, action, choice) {
      if (choice.kind !== 'lairStash') mismatch(choice);
      const ore = c.draft.lair.stash;
      c.draft.lair.stash = 0;
      changeResources(c, player, { ore }, 'lairStash');
      if (choice.exchanges > 0) {
        changeResources(
          c,
          player,
          { blood: -action.bloodPerOre * choice.exchanges, ore: choice.exchanges },
          'lairExchange',
        );
      }
    },
  },

  mass: {
    mandatory: false,
    options(state, player, _ctx, action) {
      const out: LocationChoice[] = [];
      for (const from of ['gold', 'blood'] as const) {
        for (let times = 1; times <= action.maxTimes; times++) {
          if (canAfford(state, player, { [from]: times * action.unit }))
            out.push({ kind: 'mass', from, times });
        }
      }
      return out;
    },
    apply(c, player, _ctx, action, choice) {
      if (choice.kind !== 'mass') mismatch(choice);
      const to = choice.from === 'gold' ? 'blood' : 'gold';
      const rate = massRate(c.draft, action.rate, choice.from);
      changeResources(
        c,
        player,
        { [choice.from]: -action.unit * choice.times, [to]: rate * choice.times },
        'mass',
      );
    },
  },

  powerToken: {
    mandatory: false,
    options(state, player, _ctx, action) {
      return actionPayments(state, player, action.cost).flatMap((alchemy) =>
        REGION_ORDER.map((region): LocationChoice => ({ kind: 'powerToken', region, ...alchemy })),
      );
    },
    apply(c, player, _ctx, action, choice) {
      if (choice.kind !== 'powerToken') mismatch(choice);
      payMaybeAlchemy(c, player, action.cost, choice.alchemy, 'location');
      const t = c.draft.powerTokens.find((x) => x.owner === player && x.region === choice.region);
      if (t) t.count += action.count;
      else c.draft.powerTokens.push({ owner: player, region: choice.region, count: action.count });
    },
  },

  market: {
    mandatory: false,
    options(state, player, _ctx, action) {
      const out: LocationChoice[] = [];
      for (const pay of goldBloodSplits(action.buyCost)) {
        if (canAfford(state, player, pay)) out.push({ kind: 'marketBuy', pay });
      }
      const sellGain = action.sellGain;
      if (sellGain === null) return out;
      for (const v of paymentVariants(state, player, { ore: action.ore })) {
        for (const receive of goldBloodSplits(sellGain)) {
          out.push({ kind: 'marketSell', receive, ...alchemyField(v.alchemy) });
        }
      }
      return out;
    },
    apply(c, player, _ctx, action, choice) {
      if (choice.kind === 'marketBuy') {
        changeResources(
          c,
          player,
          { gold: -choice.pay.gold, blood: -choice.pay.blood, ore: action.ore },
          'market',
        );
      } else if (choice.kind === 'marketSell') {
        // Алхимик: вместо руды платится 1 золото (1 золото → 4 золота/крови — ответ автора).
        const cost = { ore: action.ore };
        payMaybeAlchemy(c, player, cost, choice.alchemy, 'market');
        changeResources(
          c,
          player,
          { gold: choice.receive.gold, blood: choice.receive.blood },
          'market',
        );
      } else {
        mismatch(choice);
      }
    },
  },

  chancery: {
    mandatory: false,
    // П. 126: до maxActions обменов, повторять и смешивать можно (OQ-47).
    options(state, player, _ctx, action) {
      const out: LocationChoice[] = [];
      // Мультимножества обменов размером 1..maxActions (индексы по неубыванию — без повторов).
      const build = (start: number, acc: ChanceryConversion[], after: GameState) => {
        if (acc.length > 0) out.push({ kind: 'chancery', conversions: [...acc] });
        if (acc.length === action.maxActions) return;
        action.exchanges.forEach((ex, exchange) => {
          if (exchange < start || !canAfford(after, player, ex.cost)) return;
          const conv = { exchange };
          build(
            exchange,
            [...acc, conv],
            withResources(after, player, conversionDelta(action, conv)),
          );
        });
      };
      build(0, [], state);
      return out;
    },
    apply(c, player, _ctx, action, choice) {
      if (choice.kind !== 'chancery') mismatch(choice);
      for (const conv of choice.conversions) {
        changeResources(c, player, conversionDelta(action, conv), 'chancery');
      }
    },
  },

  chanceryBuild: {
    mandatory: false,
    options: (state, player, _ctx, action) =>
      buildRightPayments(state, player, action.cost).map((alchemy) => ({
        kind: 'buildRight',
        ...alchemy,
      })),
    apply(c, player, _ctx, action, choice) {
      if (choice.kind !== 'buildRight') mismatch(choice);
      payMaybeAlchemy(c, player, action.cost, choice.alchemy, 'chancery');
      c.draft.tasks.unshift({ t: 'askBuild', player, source: { kind: 'chancery' } });
    },
  },

  copy: {
    mandatory: false,
    options(state, player, ctx, action) {
      if (res(state, player).gold < action.goldCost) return [];
      const usefulOnly = !state.config.rules.copyAllowsUselessTarget;
      // Состояние после оплаты копирования — чтобы понять, будет ли чем выполнить копию (OQ-6).
      const afterPay: GameState = usefulOnly
        ? {
            ...state,
            players: state.players.map((p, i) =>
              i === player
                ? { ...p, resources: { ...p.resources, gold: p.resources.gold - action.goldCost } }
                : p,
            ),
          }
        : state;
      const out: LocationChoice[] = [];
      for (const location of LOCATION_ORDER) {
        const def = LOCATIONS[location];
        if (!action.scope.includes(def.region)) continue;
        // «Кроме Подполья»: копирующую локацию скопировать нельзя.
        if (def.slots.some((s) => s.kind === 'copy')) continue;
        for (const slot of [1, 2] as const) {
          if (usefulOnly) {
            const target = { workerId: ctx.workerId, location, slot, copy: true };
            const targetAction = slotActionOf(target);
            if (
              handlerFor(targetAction).options(afterPay, player, target, targetAction).length === 0
            ) {
              continue;
            }
          }
          out.push({ kind: 'copy', location, slot });
        }
      }
      return out;
    },
    apply(c, player, ctx, action, choice) {
      if (choice.kind !== 'copy') mismatch(choice);
      pay(c, player, { gold: action.goldCost }, 'copy');
      c.draft.tasks.unshift({
        t: 'askLocationAction',
        player,
        context: {
          workerId: ctx.workerId,
          location: choice.location,
          slot: choice.slot,
          copy: true,
        },
      });
    },
  },

  // Взять жетон Комиссариата и выбрать регион: в бою там сила рабочих госпиталя идёт тебе.
  // Жетон один: взявший позже (в том числе копией через Подполье) забирает его.
  commissariatToken: {
    mandatory: true,
    options: () => REGION_ORDER.map((region) => ({ kind: 'commissariat', region })),
    apply(c, player, _ctx, _action, choice) {
      if (choice.kind !== 'commissariat') mismatch(choice);
      c.draft.commissariat = { owner: player, region: choice.region };
      c.events.push({ type: 'commissariatTaken', player, region: choice.region });
    },
  },

  // Замена пары на оставшуюся после драфта; старая пара возвращается в пул, за неё — отступные.
  // Рабочий без улучшения тоже берёт пару из пула (ответ автора, 22.11). Цена одна для всех (п. 169).
  // Новый персонаж в этом размещении не срабатывает: эффект персонажа уже прошёл.
  tavernSwap: {
    mandatory: false,
    options(state, player, _ctx, action) {
      const payments = actionPayments(state, player, action.cost);
      const out: LocationChoice[] = [];
      // Копии карт в пуле (колода добирается повторами) — один вариант на одинаковую пару.
      for (const character of new Set(state.offer.characters)) {
        for (const profession of new Set(state.offer.professions)) {
          for (const alchemy of payments) {
            out.push({ kind: 'tavernSwap', character, profession, ...alchemy });
          }
        }
      }
      return out;
    },
    apply(c, player, ctx, action, choice) {
      if (choice.kind !== 'tavernSwap') mismatch(choice);
      const worker = c.draft.workers.find((w) => w.id === ctx.workerId);
      if (!worker) throw new Error(`Нет рабочего ${ctx.workerId}`);
      const offer = c.draft.offer;
      const ci = offer.characters.indexOf(choice.character);
      const pi = offer.professions.indexOf(choice.profession);
      if (ci < 0 || pi < 0) throw new Error('Такой пары нет в пуле Таверны');
      payMaybeAlchemy(c, player, action.cost, choice.alchemy, 'location');
      if (worker.character !== null && worker.profession !== null) {
        offer.characters.splice(ci, 1, worker.character);
        offer.professions.splice(pi, 1, worker.profession);
        // Автор 23.11: за старую пару — отступные по её содержанию (пара уходит в пул Таверны).
        changeResources(c, player, upkeepTier(worker.character).severance, 'severance');
      } else {
        offer.characters.splice(ci, 1);
        offer.professions.splice(pi, 1);
      }
      dropSeniority(c, worker);
      worker.character = choice.character;
      delete worker.garrison;
      worker.profession = choice.profession;
      // Ресурсы с карты старого персонажа (Доносчик, Рудный барон) уходят в банк (OQ-40, автор).
      c.draft.cardStash = c.draft.cardStash.filter((s) => s.workerId !== worker.id);
      c.events.push({
        type: 'tavernSwapped',
        player,
        workerId: worker.id,
        character: choice.character,
        profession: choice.profession,
      });
    },
  },

  // «Лавки очков»: Подполье-2 — компромат (п. 126), Комиссариат-2 — руда (п. 132).
  buyVp: {
    mandatory: false,
    options: (state, player, _ctx, action) =>
      actionPayments(state, player, action.cost).map((alchemy) => ({ kind: 'buyVp', ...alchemy })),
    apply(c, player, ctx, action, choice) {
      if (choice.kind !== 'buyVp') mismatch(choice);
      payMaybeAlchemy(c, player, action.cost, choice.alchemy, 'buyVp');
      addBonusVp(
        c,
        player,
        action.vp,
        ctx.location === 'commissariat' ? 'commissariat' : 'underground',
      );
    },
  },

  // Ратуша-2 (п. 136): действие — переход после пасов (transfer.ts), при размещении ничего.
  transfer: {
    mandatory: false,
    options: () => [],
    apply: (_c, _p, _ctx, _a, choice) => mismatch(choice),
  },

  // П. 126: вернуть в руку до max своих сброшенных физических жетонов боя (Манёвр — один жетон).
  recallTokens: {
    mandatory: false,
    options(state, player, _ctx, action) {
      const p = state.players[player];
      if (!p) return [];
      const pile = discardedTokens(p);
      const out: LocationChoice[] = [];
      const pick = (start: number, acc: CombatTokenId[]) => {
        if (acc.length > 0) out.push({ kind: 'recallTokens', tokens: [...acc] });
        if (acc.length === action.max) return;
        for (let i = start; i < pile.length; i++) pick(i + 1, [...acc, pile[i]!]);
      };
      pick(0, []);
      return out;
    },
    apply(c, player, _ctx, action, choice) {
      if (choice.kind !== 'recallTokens' || choice.tokens.length > action.max) mismatch(choice);
      const p = c.draft.players[player];
      if (!p) throw new Error(`Нет игрока ${player}`);
      for (const t of choice.tokens) {
        if (!discardedTokens(p).includes(t)) throw new Error(`Жетона ${t} нет в сбросе`);
        moveToHand(p, t);
      }
      c.events.push({ type: 'tokensRecalled', player, tokens: [...choice.tokens] });
    },
  },
};

export function slotActionOf(ctx: LocationActionContext): SlotAction {
  return LOCATIONS[ctx.location].slots[ctx.slot - 1] as SlotAction;
}

function handlerFor(action: SlotAction): SlotHandler<SlotAction> {
  return HANDLERS[action.kind] as SlotHandler<SlotAction>;
}

/** Допустимые выборы для действия слота. */
export function locationChoices(
  state: GameState,
  player: PlayerId,
  ctx: LocationActionContext,
): LocationChoice[] {
  const action = slotActionOf(ctx);
  const handler = handlerFor(action);
  const options = handler.options(state, player, ctx, action);
  if (options.length === 0) return [{ kind: 'skip' }];
  if (handler.mandatory || !state.config.rules.locationActionOptional) return options;
  return [...options, { kind: 'skip' }];
}

export function applyLocationChoice(
  c: Ctx,
  player: PlayerId,
  ctx: LocationActionContext,
  choice: LocationChoice,
): void {
  // Рабочий должен существовать (проверка целостности контекста).
  getWorker(c.draft, ctx.workerId);
  c.events.push({
    type: 'locationActionResolved',
    player,
    location: ctx.location,
    slot: ctx.slot,
    copy: ctx.copy,
    choice,
  });
  if (choice.kind === 'skip') return;
  const action = slotActionOf(ctx);
  handlerFor(action).apply(c, player, ctx, action, choice);
}
