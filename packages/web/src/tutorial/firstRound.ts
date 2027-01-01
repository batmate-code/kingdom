import {
  battleRewardTexts,
  cityEntryCost,
  combatStrengths,
  decreeText,
  getObservation,
  NEW_RULES,
  playerName,
  priceText,
  prosperityLevel,
  type Action,
} from '@vampire/core';
import {
  BASE_WORKER_STRENGTH,
  BUILDINGS,
  CHARACTERS,
  COMBAT_TOKENS,
  DECREES,
  DISPLACEMENT,
  FACTIONS,
  GAME,
  LOCATIONS,
  PARTS,
  PARTS_BUILDING_PRESTIGE,
  PRESTIGE_TRACK,
  PROFESSIONS,
  PROSPERITY,
  RULER,
} from '@vampire/data';
import { rulerPower, rulerTokens } from '../labels';
import type { Lesson, LessonView } from './lesson';

/**
 * Урок «Первый раунд»: драфт → рабочие → деталь → бой → достройка → содержание, потом короткие
 * подсказки 2-го раунда. Ученик — Игрок 1. Числа в текстах — из правил, а не словами.
 */

const DIALOG = '[role="dialog"]';
const PLOT = 'forest-mine';
const CARD = '[data-tour="card:oreMiner2"]';

const withPair = (a: Action, { state }: LessonView) =>
  a.type === 'place' &&
  state.workers.some((w) => w.id === a.workerId && w.character !== null && w.profession !== null);

const isDisplace = (a: Action): a is Extract<Action, { type: 'place' }> =>
  a.type === 'place' && a.displace;

const upkeep = CHARACTERS.oreMiner2.upkeep;
/** Локации Леса, кроме Рудника: куда достал бы Палач. */
const forestRest = Object.values(LOCATIONS)
  .filter((l) => l.region === 'forest' && l.id !== 'mine')
  .map((l) => `«${l.name}»`)
  .join(' или ');

export const firstRound: Lesson = {
  id: 'first-round',
  name: 'Первый раунд',
  seats: ['human', 'heuristic', 'heuristic'],
  rules: NEW_RULES,
  seed: 97,
  deal: (s) =>
    s.players[0]?.faction?.id === 'merchants' &&
    s.ruler?.presence === 'city' &&
    s.ruler.decree === 'cityToll' &&
    (['oreMiner2', 'bonesetter', 'extortionist'] as const).every((c) =>
      s.offer.characters.includes(c),
    ),
  // В 1-м раунде соперники не мешают: в Лесу слабый бой, участок у Рудника свободен.
  rivals: {
    1: [
      { type: 'draftPick', pick: { character: 'extortionist' } },
      { type: 'draftPick', pick: { profession: 'guard' } },
      { type: 'place', location: 'mass', slot: 1 },
      { type: 'place', location: 'market', slot: 1 },
      { type: 'place', location: 'tavern', slot: 2 },
      { type: 'combatToken', token: 'decoy' },
    ],
    2: [
      { type: 'draftPick', pick: { character: 'bonesetter' } },
      { type: 'draftPick', pick: { profession: 'aristocrat' } },
      { type: 'place', location: 'lair', slot: 1 },
      { type: 'place', location: 'witchCircle', slot: 2 },
      { type: 'place', location: 'commissariat', slot: 1 },
      { type: 'locationAction', choice: { kind: 'commissariat', region: 'city' } },
      { type: 'combatToken', token: 'decoy' },
    ],
  },
  scenes: [
    {
      when: { window: 'faction' },
      steps: [
        {
          title: 'Добро пожаловать',
          text: `Вы — глава вампирского клана. За ${GAME.rounds} раундов наберите больше ПО, чем соперники. Первый раунд пройдём вместе.`,
          center: true,
        },
        {
          title: 'Ваша фракция',
          text: ({ state }) =>
            `У каждого клана свои сильные стороны. Ваш — ${FACTIONS[state.players[0]?.faction?.id ?? 'merchants'].name}. Запоминать ничего не нужно: всё это есть на панели справа.`,
          show: DIALOG,
        },
      ],
    },
    {
      when: { round: 1, window: 'round' },
      steps: [
        {
          title: 'Указ раунда',
          text: ({ state }) =>
            state.ruler?.decree
              ? `Каждый раунд начинается с указа, он меняет правила для всех. Сейчас «${DECREES[state.ruler.decree].name}»: ${decreeText(state.ruler.decree)}.`
              : 'Каждый раунд начинается с указа, он меняет правила для всех.',
          show: DIALOG,
        },
        {
          title: 'Правитель — общий враг',
          text: `Он получает ${RULER.vpPerRound} ПО за раунд и ещё ${RULER.vpPerWin} за победу в бою. Если наберёт ${RULER.vpTarget} ПО, проиграют все.`,
          show: DIALOG,
        },
      ],
    },
    {
      when: { round: 1, pending: 'draftPick' },
      steps: [
        {
          title: 'Драфт',
          text: `Так начинается каждый раунд: на стол выкладывают ${GAME.draftCharacters} персонажей и ${GAME.draftProfessions} профессий, и игроки по очереди их разбирают. Каждому нужна пара — один персонаж и одна профессия. Этой парой вы улучшите одного из своих рабочих.`,
          show: DIALOG,
        },
        {
          title: 'Кто выбирает первым',
          text: 'За раз берут одну карту. Первым выбирает тот, кто ходит в раунде последним, а за второй картой идут в обратном порядке. Соперники уже взяли по персонажу: карты с их именами серые. Вы ходите первым, поэтому сейчас возьмёте две карты подряд. Что никто не взял, попадёт в Таверну на поле.',
          show: ['card:bonesetter', DIALOG],
        },
        {
          title: 'Что делает персонаж',
          text: 'Сразу под именем — эффект персонажа. Он срабатывает каждый раз, когда рабочий с этой картой встаёт в локацию.',
          show: `${CARD} [data-tour="effect"]`,
        },
        {
          title: 'Эффект за стаж',
          text: 'Строка с нашивками — добавка к основному эффекту. Жетон стажа карта получает за каждый раунд, который проведёт у вас. Сколько нашивок, столько жетонов нужно. Перечёркнутые нашивки — жетоны тратятся.',
          show: `${CARD} [data-tour="seniority"]`,
        },
        {
          title: 'Сколько стоит персонаж',
          text: 'Капли в углу — содержание: столько крови карта просит в конце каждого раунда. «Сброс» внизу — что вы получите, если расстанетесь с ней. «В конце» — престиж, если карта доживёт до конца партии.',
          show: 'card:oreMiner2',
        },
        {
          title: 'Профессии',
          text: 'Профессия — вторая карта рабочего. Вот что она даёт:',
          professions: {
            guard: `В бою даёт силу ${PROFESSIONS.guard.combatStrength}, обычный рабочий — ${BASE_WORKER_STRENGTH}. Соперник не может выгнать его с места.`,
            executioner:
              'Когда встаёт на поле, может выгнать чужого рабочего из другой локации того же региона.',
            architect:
              'Когда встаёт на поле, можно сразу купить деталь здания и положить её рядом.',
            aristocrat: 'Встаёт в локации Города бесплатно. За остальных там платят золотом.',
            spy: `В бою даёт силу ${PROFESSIONS.spy.combatStrength}. Перед боями может перейти на другое свободное место.`,
          },
          show: ['professions', 'card:guard'],
        },
        {
          title: 'Персонаж',
          text: `Возьмите персонажа «${CHARACTERS.oreMiner2.name}»: он приносит руду каждый раз, когда выходит на поле.`,
          show: 'card:oreMiner2',
          move: { type: 'draftPick', pick: { character: 'oreMiner2' } },
        },
        {
          title: 'Профессия',
          text: `Теперь профессия «${PROFESSIONS.architect.name}»: с ним первое здание появится уже в этом раунде.`,
          show: 'card:architect',
          move: { type: 'draftPick', pick: { profession: 'architect' } },
        },
      ],
    },
    {
      when: { round: 1, pending: 'upgrade' },
      steps: [
        {
          title: 'Улучшите рабочего',
          text: 'Персонаж и профессия вместе улучшают одного рабочего. Все трое пока одинаковые, выберите любого.',
          show: 'assign',
          move: { type: 'upgrade', choice: { kind: 'assign' } },
        },
      ],
    },
    // Рассказ о поле: до первого хода, по одному месту за раз.
    {
      when: { round: 1, phase: 'placement' },
      steps: [
        {
          title: 'Поле',
          text: 'Перед вами три региона: Лес, Долина и Город. Игроки по очереди ставят рабочих в локации, а когда все встали, за каждый регион идёт бой.',
        },
        {
          title: 'Локация',
          text: 'У локации два места. Рабочий сразу получает то, что написано рядом. Верхнее место ещё и даёт силу в бою за регион, нижнее — только действие.',
          show: 'mine',
        },
        {
          title: 'Вытеснение',
          text: ({ state }) =>
            `Кольцо нижнего места — две профессии, здесь это ${state.locations.mine.professionTokens.map((t) => `«${PROFESSIONS[t].name}»`).join(' и ')}. Если верхнее место занято, рабочий с такой профессией встаёт вниз, делает нижнее действие и выталкивает верхнего. Сражаться за регион теперь будет он.`,
          show: 'mine:2',
        },
        {
          title: 'Госпиталь',
          text: `Сюда уходит вытесненный. До конца раунда он не сражается, но своё действие уже сделал, а владелец получает ${DISPLACEMENT.compensation} компромат. «${PROFESSIONS.guard.name}» вытеснить нельзя.`,
          show: 'hospital',
        },
        {
          title: 'Процветание',
          text: ({ state }) => {
            const prize = (level: number) =>
              battleRewardTexts('forest', level, state.config.rules).first;
            return `У региона ${PROSPERITY.levels.length} уровня Процветания. Чем выше уровень, тем богаче награда за первое место в бою. В Лесу сейчас: ${prize(1)}. На последнем уровне: ${prize(PROSPERITY.levels.length)}.`;
          },
          show: 'track:forest',
        },
        {
          title: 'Как растёт Процветание',
          text: `Каждое здание и каждое вытеснение в регионе дают ему +${PROSPERITY.perBuilding} Процветания, приход Правителя — +${PROSPERITY.perRuler}. Уровень общий для всех. Памятка — на свитке под треком, он открывается и закрывается нажатием на край.`,
          show: 'track:forest',
          openScroll: 'forest',
        },
        {
          title: 'Правитель на поле',
          text: 'Он дерётся только там, где стоит, а каждый раунд может перейти в другой регион. Число — его возможная сила: один её жетон открыт, остальное вскроется в бою.',
          show: 'ruler',
        },
        {
          title: 'Сила Правителя',
          text: ({ state }) => {
            const seen = getObservation(state, 0);
            const at = state.ruler?.presence ?? 'city';
            const open = rulerTokens(seen, at)[0]?.text ?? '';
            return `Ладья — это Правитель, табличка висит под регионом, где он стоит. ${open} — открытый жетон его силы, «?» — закрытый, его вскроют в бою. Вместе будет ${rulerPower(seen, at)}. Чтобы занять здесь первое место, нужно набрать больше.`;
          },
          show: 'ruler-plate',
        },
        {
          title: 'Вход в Город',
          text: ({ state }) =>
            `Выставляя рабочего в Город, игрок платит за вход — сейчас ${priceText({ gold: cityEntryCost(state) })} за каждого рабочего. Зато там меняют ресурсы на ПО и получают право стройки.`,
          show: 'entry',
        },
        {
          title: 'Участки',
          text: 'На шестиугольниках между локациями строят здания. Здание даёт престиж, повышает Процветание региона и приносит бонус, когда что-то происходит в соседних локациях.',
          show: `plot:${PLOT}`,
        },
        {
          title: 'Откуда берутся ПО',
          text: 'Вымпелы на треке превращают престиж в ПО. Престиж дают здания и персонажи, которых вы удержите до конца. Ещё ПО приносят бои и обмены в Городе.',
          show: 'prestige',
        },
      ],
    },
    // Планшет: отсеки сверху вниз, как на панели.
    {
      when: { round: 1, phase: 'placement' },
      steps: [
        {
          title: 'Ваш планшет: запасы',
          text: 'Здесь всё ваше. Сначала запасы: золото, кровь, руда и компромат. Строкой выше — ПО и престиж.',
          show: 'resources',
        },
        {
          title: 'Здания',
          text: 'Три здания и их рецепты. В каждой строке: из каких двух деталей оно собирается, какой бонус даёт и сколько приносит престижа.',
          show: 'recipes',
        },
        {
          title: 'Рабочие',
          text: 'Ваши трое рабочих. У одного уже есть персонаж и профессия, остальные пока с рубашкой. Здесь же выбирают, кого поставить на поле.',
          show: 'workers',
        },
        {
          title: 'Детали',
          text: 'Сетка с крышами, корпусами и фундаментами — из неё вы строите. Взять можно любую деталь, её клетка опустеет. Под сеткой — цены.',
          show: 'parts',
        },
        {
          title: 'Апгрейды фракции',
          text: ({ state }) =>
            `Каждый откроется, когда пустые клетки сетки повторят его узор, и будет работать до конца партии. Рядом — «${FACTIONS[state.players[0]?.faction?.id ?? 'merchants'].token.name}», особый ход фракции раз в раунд.`,
          show: 'upgrades',
        },
        {
          title: 'Жетоны боя',
          text: 'Они решают бои: в каждом вы тайно играете один. Сыгранный (кроме Пустышки) уходит в сброс и здесь тускнеет, вернуть его можно за золото в конце раунда.',
          show: 'tokens',
        },
        {
          title: 'Соперники',
          text: 'Вкладки открывают планшеты соперников: их рабочих, детали и жетоны боя. Запасы и ПО видно и без нажатия.',
          show: 'tabs',
        },
      ],
    },
    {
      when: { round: 1, phase: 'placement' },
      steps: [
        {
          title: 'Профессия в деле',
          text: `Когда рабочий встаёт на место, всё срабатывает по порядку: персонаж, локация, профессия. Ваш «${CHARACTERS.oreMiner2.name}» принесёт руду, Рудник — золото, а потом сработает профессия:`,
          professions: {
            architect:
              'Разрешает сразу положить деталь здания на участок рядом с локацией. За деталь вы платите.',
          },
          show: 'mine',
        },
        {
          title: 'Поставьте рабочего',
          text: 'Нажмите на подсвеченное верхнее место Рудника.',
          show: 'mine:1',
          move: (a, view) =>
            withPair(a, view) && a.type === 'place' && a.location === 'mine' && a.slot === 1,
        },
        {
          title: 'Положите фундамент',
          text: `Руда и золото уже у вас, очередь профессии: «${PROFESSIONS.architect.name}» разрешает стройку. Здание собирают из двух деталей. Нажмите на участок, потом на фундамент в своей сетке. Он стоит ${priceText(PARTS.base.cost)}.`,
          show: [DIALOG, `plot:${PLOT}`],
          move: { type: 'part', choice: { part: 'base', plot: PLOT } },
        },
        {
          title: 'Залог',
          text: 'Участок можно запереть жетоном боя, чтобы соперник не достроил первым. Вам жетоны сейчас нужнее в бою: нажмите «Не закладывать жетон».',
          show: ['[data-tour="no-pledge"]', DIALOG],
          move: { type: 'pledge', token: null },
        },
        {
          title: 'Остальные профессии',
          text: `Памятка о них — внизу планшета. Вот что было бы, встань в Рудник не «${PROFESSIONS.architect.name}»:`,
          professions: {
            guard: `Дал бы в бою за Лес силу ${PROFESSIONS.guard.combatStrength} вместо ${BASE_WORKER_STRENGTH}. И до конца раунда его не вытеснить.`,
            executioner: `Сразу мог бы отправить в госпиталь чужого рабочего из другой локации Леса: ${forestRest}.`,
            aristocrat: 'В Руднике — ничего. Его ставят в Город: за вход он не платит.',
            spy: `Дал бы силу ${PROFESSIONS.spy.combatStrength}, а перед боями мог бы уйти на любое свободное место поля. Действие там он не делает.`,
          },
          show: 'profession-legend',
        },
        {
          title: 'Ходят соперники',
          text: 'Игроки ставят рабочих по одному, по кругу. Посмотрите, куда встанут остальные.',
        },
        {
          title: 'Кровь',
          text: 'Кровью платят персонажам в конце раунда. Поставьте второго рабочего в Ведьмин круг. Это ещё и сила в бою за Лес.',
          show: 'witchCircle:1',
          move: { type: 'place', location: 'witchCircle', slot: 1 },
        },
        {
          title: 'Кто сильнее в регионе',
          text: ({ state }) =>
            `Значки с мечами — сила рабочих в этом регионе, цвет показывает, чьих. Считаются только верхние места. В Лесу сейчас: ${combatStrengths(
              state,
              'forest',
            )
              .map(
                (s) => `${s.player === 0 ? 'вы' : playerName(s.player)}\u00a0—\u00a0${s.strength}`,
              )
              .join(', ')}. Прибавки от жетонов силы и зданий появятся рядом, со знаком «+».`,
          show: 'strength:forest',
        },
        {
          title: 'Третий рабочий',
          text: 'Встаньте на нижнее место Рынка. Силы в бою оно не даст, зато принесёт золото и компромат.',
          show: 'market:2',
          move: { type: 'place', location: 'market', slot: 2 },
        },
      ],
    },
    {
      when: { round: 1, pending: 'combatToken', region: 'forest' },
      steps: [
        {
          title: 'Бой за Лес',
          text: ({ state }) =>
            `Рабочие на местах, теперь в каждом регионе бой. Сила — рабочие на верхних местах. У вас в Лесу ${combatStrengths(state, 'forest').find((s) => s.player === 0)?.strength ?? 0}.`,
          show: DIALOG,
        },
        {
          title: 'Жетон боя',
          text: `Каждый тайно кладёт один жетон. Сыграйте «${COMBAT_TOKENS.thrust.name}»: он даёт больше всего силы. Остановить его может только «${COMBAT_TOKENS.shield.name}».`,
          show: 'token:thrust',
          move: { type: 'combatToken', token: 'thrust' },
        },
      ],
    },
    {
      when: { round: 1, window: 'fight', region: 'forest' },
      steps: [
        {
          title: 'Итоги боя',
          text: ({ state }) =>
            `Награда растёт вместе с Процветанием региона. Сейчас за первое место: ${battleRewardTexts('forest', prosperityLevel(state, 'forest'), state.config.rules).first}.`,
          show: DIALOG,
        },
      ],
    },
    {
      when: { round: 1, pending: 'build', region: 'forest' },
      steps: [
        {
          title: 'Достройте здание',
          text: `Фундамент и корпус вместе — ${BUILDINGS.shop.name}. Нажмите на тот же участок и выберите корпус. Он стоит ${priceText(PARTS.body.cost)}.`,
          show: [DIALOG, `plot:${PLOT}`],
          move: { type: 'part', choice: { part: 'body', plot: PLOT } },
        },
      ],
    },
    {
      when: ({ round, window }, { state }) =>
        round === 1 && window === null && state.buildings.some((b) => b.owner === 0),
      steps: [
        {
          title: 'Первое здание!',
          text: `Каждое здание приносит ${PARTS_BUILDING_PRESTIGE} престижа. Первый вымпел стоит на ${PRESTIGE_TRACK.vpMarks[0]}, следующий на ${PRESTIGE_TRACK.vpMarks[1]}.`,
          show: 'prestige',
        },
        {
          title: 'Апгрейды',
          text: 'Две клетки сетки опустели — это начало узора. Сравните их с узорами рядом: следующие детали берите так, чтобы открыть апгрейд.',
          show: 'grid',
        },
      ],
    },
    {
      when: { round: 1, pending: 'combatToken', region: 'valley' },
      steps: [
        {
          title: 'Бой за Долину',
          text: `Здесь ваш рабочий стоит внизу и силы не даёт. Решайте сами: «${COMBAT_TOKENS.decoy.name}» после боя вернётся в руку, остальные жетоны уходят в сброс.`,
          show: DIALOG,
          move: { type: 'combatToken' },
        },
      ],
    },
    {
      when: { round: 1, pending: 'upkeep' },
      steps: [
        {
          title: 'Содержание',
          text: `В конце раунда персонажу платят кровью: «${CHARACTERS.oreMiner2.name}» просит ${upkeep}. Если не заплатить, карта уйдёт. Нажмите «Заплатить».`,
          show: DIALOG,
          move: { type: 'upkeep', choice: 'pay' },
        },
      ],
    },
    {
      when: { round: 1, pending: 'rearm' },
      optional: true,
      steps: [
        {
          title: 'Выкуп жетонов',
          text: 'Сыгранный жетон ушёл в сброс, его можно выкупить за золото. Решайте сами: чем больше жетонов в сбросе, тем дешевле каждый.',
          show: DIALOG,
          move: { type: 'rearm' },
        },
      ],
    },
    {
      when: { round: 2, window: 'round' },
      steps: [
        {
          title: 'Второй раунд',
          text: 'Каждый раунд идёт одинаково: указ, драфт, рабочие, бои, содержание. Первым теперь ходит следующий игрок. Дальше решаете вы, а я подскажу про новое.',
          show: DIALOG,
        },
      ],
    },
    {
      when: { round: 2, phase: 'draft' },
      steps: [
        {
          title: 'Стаж',
          text: 'Персонаж, которого вы оставили, получил жетон стажа. Когда их наберётся достаточно, сработает и строка с нашивками на карте.',
          show: 'workers',
        },
      ],
    },
    {
      when: ({ round }, { legal }) => round === 2 && legal.some(isDisplace),
      optional: true,
      steps: [
        {
          title: 'Вытеснение',
          text: 'Профессия вашего рабочего совпала с кольцом нижнего места, а верхнее занято. Сейчас вы можете вытеснить того, кто там стоит: такие места отмечены красным крестом. Вы встанете наверх, но действие получите нижнее.',
          show: ({ legal }) => legal.flatMap((a) => (isDisplace(a) ? a.location : []))[0] ?? 'mine',
        },
      ],
    },
    {
      when: ({ round }, { legal }) =>
        round === 2 && legal.some((a) => a.type === 'place' && a.token),
      optional: true,
      steps: [
        {
          title: 'Жетон фракции',
          text: ({ state }) =>
            `Раз в раунд торговцы могут встать даже в занятое место. Это «Сделка»: ${priceText({ gold: state.config.factionSettings.dealGold })} получит тот, кто там стоит. Нажмите «Сделка» внизу, потом место на поле.`,
          show: 'faction-token',
        },
      ],
    },
    {
      when: { round: 2, phase: 'upkeep' },
      steps: [
        {
          title: 'Урок окончен',
          text: 'ПО дают здания, бои и персонажи, которых вы удержите до конца. Доиграйте партию: если забыли значок, задержите на нём курсор или палец.',
        },
      ],
    },
  ],
};
