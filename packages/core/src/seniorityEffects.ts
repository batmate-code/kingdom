import {
  LOCATIONS,
  LOCATION_ORDER,
  REGION_ORDER,
  SENIORITY_CHARACTERS,
  SENIORITY_PARAMS as P,
  type CharacterId,
  type SeniorityCharacterId,
  type SlotIndex,
} from '@vampire/data';
import { discardedTokens, moveToHand } from './arsenal';
import { busyWorkerIds, getWorker, regionOfWorker } from './board';
import type { Ctx } from './context';
import { canAfford, changeResources, pay } from './economy';
import {
  addPowerTokens,
  addSeniority,
  burnSeniority,
  changeProfession,
  clearCard,
  expect,
  newProfessions,
  ownBuildingsIn,
  putOnCard,
  subsets,
  workersInRegion,
  type CharacterEffect,
  type EffectCtx,
} from './effectKit';
import { canBuild } from './parts';
import { applyPlace, placementsFor } from './placement';
import { addPrestige } from './prestige';
import { isGuard } from './professions';
import { addBonusVp } from './prosperity';
import type { BurnDecision, CharacterChoice, GameState, Worker } from './types';

/**
 * Колода со стажем (п. 139). Стаж считается и тратится у рабочего `e.workerId`, поэтому Перевёртыш,
 * исполняя чужой эффект, пользуется стажем своей карты.
 */

type SeniorityChoice = Extract<CharacterChoice, { kind: 'seniority' }>;

const FINISH = { kind: 'finish' } as const;
const EXTRA_PART = { kind: 'extraPart' } as const;
const STARGAZER = { kind: 'stargazer', left: P.stargazer.parts } as const;

const seniorityOf = (state: GameState, e: EffectCtx) => getWorker(state, e.workerId).seniority ?? 0;

/** Сколько порогов «хранить» уже набрано. */
function kept(state: GameState, e: EffectCtx, thresholds: readonly number[]): number {
  return thresholds.filter((n) => seniorityOf(state, e) >= n).length;
}

const choice = (burn: number, targets: Omit<SeniorityChoice, 'kind' | 'burn'> = {}) =>
  ({ kind: 'seniority', burn, ...targets }) satisfies SeniorityChoice;

/** Эффект без целей: основной или со сбросом `count` стажа (если `useful`). */
function burnable(
  count: number,
  apply: (c: Ctx, e: EffectCtx, burned: boolean) => void,
  useful: (state: GameState, e: EffectCtx) => boolean = () => true,
): CharacterEffect {
  return {
    options: (state, e) => [
      choice(0),
      ...(seniorityOf(state, e) >= count && useful(state, e) ? [choice(count)] : []),
    ],
    apply(c, e, picked) {
      const { burn } = expect(picked, 'seniority');
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      apply(c, e, burn > 0);
    },
  };
}

/** Эффект с целями: `targets(count)` — все наборы из count целей; со сбросом — на `more` больше. */
function pickSome<T>(
  base: number,
  burn: number,
  more: number,
  pool: (state: GameState, e: EffectCtx) => T[],
  wrap: (items: T[]) => Omit<SeniorityChoice, 'kind' | 'burn'>,
  apply: (c: Ctx, e: EffectCtx, picked: SeniorityChoice) => void,
): CharacterEffect {
  return {
    options(state, e) {
      const all = subsets(pool(state, e));
      const sized = (n: number) => all.filter((s) => s.length === n);
      return [
        ...sized(base).map((s) => choice(0, wrap(s))),
        ...(seniorityOf(state, e) >= burn
          ? sized(base + more).map((s) => choice(burn, wrap(s)))
          : []),
      ];
    },
    apply(c, e, picked) {
      const p = expect(picked, 'seniority');
      burnSeniority(c, getWorker(c.draft, e.workerId), p.burn);
      apply(c, e, p);
    },
  };
}

const inHospital = (state: GameState) =>
  state.workers.filter((w) => w.position.kind === 'hospital').length;

const rivalsIn = (state: GameState, e: EffectCtx) =>
  state.workers.filter((w) => w.owner !== e.player && regionOfWorker(w) === e.region);

/** Свои рабочие на поле, кроме этого и тех, чей ход ещё не доигран (OQ-44). */
function otherPlaced(state: GameState, e: EffectCtx): Worker[] {
  const busy = busyWorkerIds(state);
  return state.workers.filter(
    (w) =>
      w.owner === e.player && w.id !== e.workerId && !busy.has(w.id) && regionOfWorker(w) !== null,
  );
}

/** Другие свои карты, которым ещё есть куда копить стаж. */
const otherCards = (state: GameState, e: EffectCtx) =>
  state.workers.filter(
    (w) =>
      w.owner === e.player &&
      w.id !== e.workerId &&
      w.character !== null &&
      (w.seniority ?? 0) < state.config.factionSettings.seniorityMax,
  );

/** Набор «все сразу»: один вариант, а без целей — ни одного. */
const allOf = (workers: Worker[]): string[][] =>
  workers.length > 0 ? [workers.map((w) => w.id)] : [];

const MESSENGER_COST = { ore: P.messenger.ore };

/** Гонец: свои рабочие с поля в запас; плата одна, сколько бы их ни вернуть. */
const CALL_BACK = pickSome(
  P.messenger.workers,
  P.messenger.burn,
  P.messenger.more,
  (state, e) => otherPlaced(state, e).map((w) => w.id),
  (workerIds) => ({ workerIds }),
  (c, e, { workerIds = [] }) => {
    if (workerIds.length > 0) pay(c, e.player, MESSENGER_COST, 'character');
    for (const id of workerIds) sendWorker(c, e, id, 'reserve');
  },
);

/** Оружейник: жетоны боя из сброса в руку. */
const RECALL = pickSome(
  P.armsmith.tokens,
  P.armsmith.burn,
  P.armsmith.more,
  (state, e) => {
    const p = state.players[e.player];
    return p ? discardedTokens(p) : [];
  },
  (tokens) => ({ tokens }),
  (c, e, { tokens = [] }) => {
    const p = c.draft.players[e.player];
    if (!p) throw new Error(`Нет игрока ${e.player}`);
    for (const t of tokens) moveToHand(p, t);
    c.events.push({ type: 'tokensRecalled', player: e.player, tokens: [...tokens] });
  },
);

function sendWorker(c: Ctx, e: EffectCtx, workerId: string, to: 'reserve' | 'hospital'): void {
  const w = getWorker(c.draft, workerId);
  w.position = { kind: to };
  clearCard(c, workerId);
  c.events.push({ type: 'workerReturned', player: w.owner, workerId, to });
}

export const SENIORITY_EFFECTS: Record<SeniorityCharacterId, CharacterEffect> = {
  // Содержание 0
  lamplighter: {
    // OQ-90: при двух закрытых жетонах смотрят (и сбрасывают) оба — сила хранится суммой.
    options: (state) =>
      REGION_ORDER.filter((r) => state.ruler?.hidden?.[r] !== undefined).map((region) =>
        choice(0, { region }),
      ),
    apply(c, e, picked) {
      const { region } = expect(picked, 'seniority');
      const ruler = c.draft.ruler;
      if (!region || !ruler) throw new Error('Нет закрытого жетона Правителя');
      const seen = ((ruler.peeked ??= {})[region] ??= []);
      if (!seen.includes(e.player)) seen.push(e.player);
      c.events.push({ type: 'rulerTokenPeeked', player: e.player, region });
      if (seniorityOf(c.draft, e) < P.lamplighter.burn) return;
      const { player, workerId } = e;
      c.draft.tasks.unshift({
        t: 'askBurn',
        decision: { kind: 'burnSeniority', player, workerId, effect: 'lamplighter', region },
      });
    },
  },
  bloodsucker2: {
    apply(c, e) {
      const { blood, more, keep } = P.bloodsucker2;
      const total = blood + more * kept(c.draft, e, keep);
      changeResources(c, e.player, { blood: total }, 'character');
    },
  },
  guardsman: {
    options: (state, e) => (state.ruler?.presence === e.region ? [choice(0)] : []),
    apply(c, e) {
      const { powerTokens, more, keep } = P.guardsman;
      addPowerTokens(c, e.player, e.region, powerTokens + more * kept(c.draft, e, keep));
    },
  },
  treasurer2: {
    apply(c, e) {
      const { gold, more, keep } = P.treasurer2;
      const total = gold + more * kept(c.draft, e, keep);
      changeResources(c, e.player, { gold: total }, 'character');
    },
  },
  confessor: burnable(P.confessor.burn, (c, e, burned) => {
    const compromat =
      inHospital(c.draft) * P.confessor.perHospitalWorker + (burned ? P.confessor.more : 0);
    changeResources(c, e.player, { compromat }, 'character');
  }),
  gatekeeper: pickSome(
    1,
    P.gatekeeper.burn,
    1,
    (state, e) =>
      LOCATION_ORDER.filter((l) => l !== e.location && !state.blocks.some((b) => b.location === l)),
    (locations) => ({ locations }),
    (c, e, { locations }) => {
      for (const location of locations ?? []) {
        c.draft.blocks.push({ location, owner: e.player });
        c.events.push({ type: 'locationBlocked', player: e.player, location });
      }
    },
  ),

  // Содержание 1
  veteran: {
    // OQ-91: сначала +1 себе, потом сброс — поэтому сбросить можно уже с двумя жетонами.
    options(state, e) {
      const { gain, burn } = P.veteran;
      const after = Math.min(
        state.config.factionSettings.seniorityMax,
        seniorityOf(state, e) + gain,
      );
      return [
        choice(0),
        ...(after >= burn
          ? allOf(otherCards(state, e)).map((workerIds) => choice(burn, { workerIds }))
          : []),
      ];
    },
    apply(c, e, picked) {
      const { burn, workerIds } = expect(picked, 'seniority');
      const self = getWorker(c.draft, e.workerId);
      changeResources(c, e.player, { gold: P.veteran.gold }, 'character');
      addSeniority(c, self, P.veteran.gain);
      burnSeniority(c, self, burn);
      for (const id of workerIds ?? []) addSeniority(c, getWorker(c.draft, id), P.veteran.other);
    },
  },
  moneylender: {
    apply(c, e) {
      const { gold, ore, more, keep } = P.moneylender;
      changeResources(c, e.player, { gold }, 'character');
      c.draft.alchemy = e.player;
      c.draft.alchemyOre = ore + more * kept(c.draft, e, keep);
    },
  },
  pickpocket2: burnable(
    P.pickpocket2.burn,
    (c, e, burned) => {
      const { goldPerOpponent, more } = P.pickpocket2;
      for (const other of new Set(rivalsIn(c.draft, e).map((w) => w.owner))) {
        const have = c.draft.players[other]?.resources.gold ?? 0;
        const gold = Math.min(have, goldPerOpponent + (burned ? more : 0));
        if (gold === 0) continue;
        changeResources(c, other, { gold: -gold }, 'character');
        changeResources(c, e.player, { gold }, 'character');
      }
    },
    (state, e) =>
      rivalsIn(state, e).some(
        (w) => (state.players[w.owner]?.resources.gold ?? 0) > P.pickpocket2.goldPerOpponent,
      ),
  ),
  oreMiner2: burnable(P.oreMiner2.burn, (c, e, burned) => {
    const ore = P.oreMiner2.ore + (burned ? P.oreMiner2.more : 0);
    changeResources(c, e.player, { ore }, 'character');
  }),
  troublemaker2: burnable(P.troublemaker2.burn, (c, e, burned) => {
    const { powerTokens, more } = P.troublemaker2;
    addPowerTokens(c, e.player, e.region, powerTokens + (burned ? more : 0));
  }),
  barber: burnable(
    P.barber.burn,
    (c, e, burned) => {
      const { bloodPerHospitalWorker, more } = P.barber;
      const blood = inHospital(c.draft) * (bloodPerHospitalWorker + (burned ? more : 0));
      changeResources(c, e.player, { blood }, 'character');
    },
    (state) => inHospital(state) > 0,
  ),
  mason2: {
    options: (state, e) => [
      choice(0),
      ...(seniorityOf(state, e) >= P.mason2.burn && ownBuildingsIn(state, e.player, e.region) > 0
        ? [choice(P.mason2.burn)]
        : []),
    ],
    apply(c, e, picked) {
      const { burn } = expect(picked, 'seniority');
      const { goldPerBuilding, max, keepMax, keep, more, moreMax } = P.mason2;
      const buildings = ownBuildingsIn(c.draft, e.player, e.region);
      // Предел «хранить» считается до сброса.
      const cap = kept(c.draft, e, keep) > 0 ? keepMax : max;
      const extra = burn > 0 ? Math.min(moreMax, more * buildings) : 0;
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      const gold = Math.min(cap, goldPerBuilding * buildings) + extra;
      changeResources(c, e.player, { gold }, 'character');
    },
  },
  mentor: {
    options(state, e) {
      const [all] = allOf(otherCards(state, e));
      if (!all) return [];
      // «Ещё +1 на одну»: её id в списке повторяется; карту у самого предела не предлагаем.
      const { gain, more, keep } = P.mentor;
      const twice =
        kept(state, e, keep) > 0
          ? all.filter(
              (id) =>
                seniorityOf(state, { ...e, workerId: id }) + gain + more <=
                state.config.factionSettings.seniorityMax,
            )
          : [];
      return twice.length > 0
        ? twice.map((id) => choice(0, { workerIds: [...all, id] }))
        : [choice(0, { workerIds: all })];
    },
    apply(c, _e, picked) {
      const { workerIds = [] } = expect(picked, 'seniority');
      workerIds.forEach((id, i) => {
        const again = workerIds.indexOf(id) !== i;
        addSeniority(c, getWorker(c.draft, id), again ? P.mentor.more : P.mentor.gain);
      });
    },
  },
  hypocrite2: {
    // Смена до выставления — отдельные варианты размещения (placement.ts).
    options(state, e) {
      const w = getWorker(state, e.workerId);
      const options = newProfessions(state, w).map((profession): CharacterChoice => ({
        kind: 'hypocrite',
        workerId: w.id,
        profession,
      }));
      const skip: CharacterChoice = { kind: 'hypocrite', workerId: w.id, profession: null };
      return options.length > 0 ? [...options, skip] : [];
    },
    apply(c, e, picked) {
      const { profession } = expect(picked, 'hypocrite');
      if (profession) changeProfession(c, e.player, getWorker(c.draft, e.workerId), profession);
    },
  },

  // Содержание 2
  contractor2: {
    // OQ-92: своя недостройка — в любом регионе.
    options(state, e) {
      const more =
        seniorityOf(state, e) >= P.contractor2.burn && canBuild(state, e.player, EXTRA_PART);
      if (!more && !canBuild(state, e.player, FINISH)) return [];
      return [choice(0), ...(more ? [choice(P.contractor2.burn)] : [])];
    },
    apply(c, e, picked) {
      const { burn } = expect(picked, 'seniority');
      const { player } = e;
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      if (burn > 0) c.draft.tasks.unshift({ t: 'askBuild', player, source: EXTRA_PART });
      if (canBuild(c.draft, player, FINISH)) {
        c.draft.tasks.unshift({ t: 'askBuild', player, source: FINISH });
      }
    },
  },
  oreBaron2: {
    apply: (c, e) =>
      putOnCard(c, {
        workerId: e.workerId,
        owner: e.player,
        character: 'oreBaron2',
        amount: P.oreBaron2.ore,
        region: e.region,
      }),
  },
  shapeshifter2: {
    options(state, e) {
      const seen = new Set<CharacterId>();
      const out: CharacterChoice[] = [];
      for (const { owner, character } of state.workers) {
        if (owner === e.player || character === null || seen.has(character)) continue;
        seen.add(character);
        if (character === 'shapeshifter2' || !hasSeniorityEffect(character)) continue;
        const inner = SENIORITY_EFFECTS[character].options;
        if (!inner) out.push({ kind: 'shapeshifter', character });
        else
          for (const o of inner(state, e)) out.push({ kind: 'shapeshifter', character, inner: o });
      }
      return out;
    },
    apply(c, e, picked) {
      const { character, inner } = expect(picked, 'shapeshifter');
      if (!hasSeniorityEffect(character)) throw new Error(`Нельзя повторить ${character}`);
      SENIORITY_EFFECTS[character].apply(c, e, inner ?? null);
    },
  },
  bonesetter: {
    options(state, e) {
      const own = state.workers.filter(
        (w) => w.owner === e.player && w.position.kind === 'hospital',
      );
      const plain = placementsFor(state, e.player, own);
      const more =
        seniorityOf(state, e) >= P.bonesetter.burn
          ? placementsFor(state, e.player, own, false, true).filter(
              (p) =>
                p.displace &&
                !plain.some(
                  (x) => x.displace && x.workerId === p.workerId && x.location === p.location,
                ),
            )
          : [];
      return [
        ...plain.map((place) => choice(0, { place })),
        ...more.map((place) => choice(P.bonesetter.burn, { place })),
      ];
    },
    apply(c, e, picked) {
      const { burn, place } = expect(picked, 'seniority');
      if (!place) throw new Error('Не выбрано место рабочего');
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      applyPlace(c, e.player, place, { nested: true });
    },
  },
  extortionist: burnable(P.extortionist.burn, (c, e, burned) => {
    const { orePerWorker, max, more } = P.extortionist;
    const ore = Math.min(max, orePerWorker * rivalsIn(c.draft, e).length) + (burned ? more : 0);
    changeResources(c, e.player, { ore }, 'character');
  }),
  chronicler2: {
    apply(c, e) {
      const { prestige, more, keep } = P.chronicler2;
      addPrestige(c, e.player, prestige + more * kept(c.draft, e, keep), 'effect');
    },
  },
  armsmith: {
    // Сброс пуст — остаётся жетон силы (п. 142).
    options(state, e) {
      const recall = RECALL.options?.(state, e) ?? [];
      return recall.length > 0 ? recall : [choice(0)];
    },
    apply(c, e, picked) {
      addPowerTokens(c, e.player, e.region, P.armsmith.powerTokens);
      if (expect(picked, 'seniority').tokens) RECALL.apply(c, e, picked);
    },
  },
  saboteur2: burnable(
    P.saboteur2.burn,
    (c, e, burned) => {
      addPowerTokens(c, e.player, e.region, P.saboteur2.powerTokens);
      const foreign = foreignTokens(c.draft, e);
      const count = foreign.reduce((sum, t) => sum + t.count, 0);
      c.draft.powerTokens = c.draft.powerTokens.filter((t) => !foreign.includes(t));
      changeResources(c, e.player, { gold: count * P.saboteur2.goldPerToken }, 'character');
      if (burned) addPowerTokens(c, e.player, e.region, count);
    },
    (state, e) => foreignTokens(state, e).length > 0,
  ),
  stargazer: {
    options(state, e) {
      const more =
        seniorityOf(state, e) >= P.stargazer.burn && canBuild(state, e.player, STARGAZER);
      return [choice(0), ...(more ? [choice(P.stargazer.burn)] : [])];
    },
    apply(c, e, picked) {
      const { burn } = expect(picked, 'seniority');
      const { player } = e;
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      changeResources(c, player, { gold: P.stargazer.gold }, 'character');
      if (burn > 0) c.draft.tasks.unshift({ t: 'askBuild', player, source: STARGAZER });
      // Сначала рисунок на сетке, потом детали.
      c.draft.tasks.unshift({ t: 'askMovePart', player });
    },
  },
  slanderer: {
    options(state, e) {
      const prestige = (p: number) => state.players[p]?.prestige ?? 0;
      const rivals = [...new Set(rivalsIn(state, e).map((w) => w.owner))].filter(
        (p) => prestige(p) > 0,
      );
      const pairs =
        seniorityOf(state, e) >= P.slanderer.burn
          ? rivals.flatMap((a, i) =>
              rivals
                .slice(i)
                .filter((b) => a !== b || prestige(a) > P.slanderer.prestige)
                .map((b) => choice(P.slanderer.burn, { players: [a, b] })),
            )
          : [];
      return [...rivals.map((a) => choice(0, { players: [a] })), ...pairs];
    },
    apply(c, e, picked) {
      const { burn, players = [] } = expect(picked, 'seniority');
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      players.forEach((target, i) => {
        // У соперника меньше — забирает, сколько есть.
        const have = c.draft.players[target]?.prestige ?? 0;
        const amount = Math.min(have, i === 0 ? P.slanderer.prestige : P.slanderer.more);
        addPrestige(c, target, -amount, 'slander');
        addPrestige(c, e.player, amount, 'slander');
      });
    },
  },

  // Содержание 3
  armorer2: burnable(P.armorer2.burn, (c, e, burned) => {
    const d = c.draft;
    const w = getWorker(d, e.workerId);
    // Действие этого размещения: ещё в очереди или уже разыграно (свободный порядок).
    const step = d.tasks.find(
      (t) =>
        (t.t === 'askLocationAction' && t.context.workerId === w.id) ||
        (t.t === 'chooseEffect' && t.workerId === w.id),
    );
    if (step?.t !== 'askLocationAction' && step?.t !== 'chooseEffect') return;
    const context = { ...step.context };
    if (!burned) {
      d.tasks.unshift({ t: 'askLocationAction', player: e.player, context });
      return;
    }
    // Всего три действия (п. 167): своё дважды, затем другого слота. Своё могло уже быть разыграно.
    const pending = step.t === 'askLocationAction' || step.remaining.includes('location');
    if (step.t === 'askLocationAction') d.tasks.splice(d.tasks.indexOf(step), 1);
    else step.remaining = step.remaining.filter((x) => x !== 'location');
    const slot: SlotIndex = context.slot === 1 ? 2 : 1;
    // Ратуша-2 — право перехода, а не действие сразу.
    if (LOCATIONS[context.location].slots[slot - 1]?.kind === 'transfer') w.transfer = true;
    else {
      d.tasks.unshift({
        t: 'askLocationAction',
        player: e.player,
        context: { ...context, slot, copy: true },
      });
    }
    for (let i = 0; i < (pending ? 2 : 1); i++)
      d.tasks.unshift({ t: 'askLocationAction', player: e.player, context });
  }),
  messenger: {
    // Эффект платный (п. 168): без руды его нет, с рудой можно отказаться.
    options(state, e) {
      if (!canAfford(state, e.player, MESSENGER_COST)) return [];
      const picks = CALL_BACK.options?.(state, e) ?? [];
      return picks.length > 0 ? [choice(0, { workerIds: [] }), ...picks] : [];
    },
    apply: CALL_BACK.apply,
  },
  gravedigger2: {
    options(state, e) {
      const others = otherPlaced(state, e).filter((w) => regionOfWorker(w) === e.region);
      if (others.length === 0) return [];
      return subsets(others.map((w) => w.id)).flatMap((workerIds) => [
        choice(0, { workerIds }),
        ...(workerIds.length > 0 && seniorityOf(state, e) >= P.gravedigger2.burn
          ? [choice(P.gravedigger2.burn, { workerIds })]
          : []),
      ]);
    },
    apply(c, e, picked) {
      const { burn, workerIds = [] } = expect(picked, 'seniority');
      const { orePerWorker, powerTokensPerWorker, more } = P.gravedigger2;
      burnSeniority(c, getWorker(c.draft, e.workerId), burn);
      for (const id of workerIds) sendWorker(c, e, id, 'hospital');
      if (workerIds.length === 0) return;
      const ore = workerIds.length * (orePerWorker + (burn > 0 ? more : 0));
      changeResources(c, e.player, { ore }, 'character');
      addPowerTokens(c, e.player, e.region, workerIds.length * powerTokensPerWorker);
    },
  },
  officer2: burnable(P.officer2.burn, (c, e, burned) => {
    const { powerTokensPerWorker, more } = P.officer2;
    const own = workersInRegion(c.draft, e.player, e.region).length;
    addPowerTokens(c, e.player, e.region, own * powerTokensPerWorker + (burned ? more : 0));
  }),
  renegade2: burnable(
    P.renegade2.burn,
    (c, e, burned) => {
      const { ore, powerTokens } = P.renegade2;
      changeResources(c, e.player, { ore }, 'character');
      addPowerTokens(c, e.player, e.region, powerTokens);
      if (!burned) return;
      // П. 151: это не вытеснение — ни компромата, ни Процветания, ни крови Аббатства.
      for (const w of blastTargets(c.draft, e)) sendWorker(c, e, w.id, 'hospital');
    },
    (state, e) => blastTargets(state, e).length > 0,
  ),
};

/** Взрыв Ренегата: все в регионе, и свои, кроме Стражей и недоигравших свой ход (OQ-42, OQ-94). */
function blastTargets(state: GameState, e: EffectCtx): Worker[] {
  const busy = busyWorkerIds(state);
  return state.workers.filter(
    (w) => w.id !== e.workerId && regionOfWorker(w) === e.region && !isGuard(w) && !busy.has(w.id),
  );
}

function foreignTokens(state: GameState, e: EffectCtx) {
  return state.powerTokens.filter((t) => t.owner !== e.player && t.region === e.region);
}

function hasSeniorityEffect(id: CharacterId): id is SeniorityCharacterId {
  return id in SENIORITY_CHARACTERS;
}

/** Решение о сбросе стажа после эффекта: Фонарщик — жетон Правителя, Рудный барон — ПО. */
export function applyBurn(c: Ctx, d: BurnDecision, burn: boolean): void {
  const w = getWorker(c.draft, d.workerId);
  if (burn) burnSeniority(c, w, P[d.effect].burn);
  if (d.effect === 'lamplighter') {
    if (!burn) return;
    delete c.draft.ruler?.hidden?.[d.region];
    c.events.push({ type: 'rulerTokenDropped', player: d.player, region: d.region });
    return;
  }
  if (burn) addBonusVp(c, d.player, P.oreBaron2.vp, 'oreBaron');
  else changeResources(c, d.player, { ore: P.oreBaron2.ore }, 'oreBaron');
}
