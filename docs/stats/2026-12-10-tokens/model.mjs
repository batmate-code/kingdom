// Модель жетонов боя на настоящих боях из партий ботов (10.12).
//
// Бои берутся из снимков collect.ts: кто в каком регионе стоит, с какой силой, сила Правителя.
// Раунд играется по регионам Лес → Долина → Город: Отступление и Подкрепление двигают рабочих,
// и это меняет следующие бои раунда. Жетоны одноразовые и возвращаются каждые 2 раунда (цикл),
// Пустышка возвращается сразу после боя.
//
// В каждом бою участники выбирают жетоны в равновесии (regret matching+). Выигрыш относительный:
// своя победа +1, победа соперника −1/(N−1), победа Правителя и ничья — 0. Будущие бои раунда
// оцениваются по силе (softmax с разбросом TAU). Цена жетона — сколько он в среднем ещё принесёт
// в оставшихся боях цикла (оптимальная остановка, учится за несколько проходов).
//
// Запуск: node model.mjs <situations.json> [начало имени набора ...]
// Ключи окружения: TAU (1), ITER (500), PASSES (3), LEARN (циклов в проходе обучения, 300),
// SEATS=1 — печатать ценность по креслам (для несимметричных наборов).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = process.argv[2];
const ONLY = process.argv.slice(3);
const TAU = Number(process.env.TAU ?? 1);
const ITER = Number(process.env.ITER ?? 500);
const PASSES = Number(process.env.PASSES ?? 3);
const LEARN = Number(process.env.LEARN ?? 300);
const SEATS = process.env.SEATS === '1';
// Правитель кладёт Засаду с этой вероятностью (вариант правил; 0 — Правитель без жетонов).
const RULER_AMB = Number(process.env.RULER_AMB ?? 0);
const M_MAX = 9;
const EPS = 0.003;
const REGION_NAME = ['Лес', 'Долина', 'Город'];

// ---------- Жетоны ----------
// move: манёвр (retreat — уйти, reinforce — призвать); from: откуда Подкрепление
//   fought — из регионов, где бой уже был; all — из всех других; best — на выбор после вскрытия;
// counter: какие манёвры соперников ловит; onCatch: stay — манёвр просто отменён,
//   hospital — пойманные рабочие уходят в госпиталь, take — и их сила идёт засаднику;
// whiff: out — никого не поймал → сам выходишь из боя;
// power — к силе; bribe — минус сильнейшему сопернику (по силе до жетонов), если он сильнее;
// feint — срывает Засаду соперника (засадник выходит из боя);
// нынешние: massacre (+2, отменяется Защитой), defense, domination.
const ALL_MOVES = ['retreat', 'reinforce'];
const TOKENS = {
  blank: { name: 'Пустышка' },
  none: { name: 'Без жетона' },
  retreat: { name: 'Отступление', move: 'retreat' },
  reinforce: { name: 'Подкрепление (из прошедших боёв)', move: 'reinforce', from: 'fought' },
  reinforceAll: { name: 'Подкрепление (из всех регионов)', move: 'reinforce', from: 'all' },
  reinforceBest: { name: 'Подкрепление (выбор после вскрытия)', move: 'reinforce', from: 'best' },
  ambush: { name: 'Засада', counter: ALL_MOVES, onCatch: 'stay', whiff: 'none' },
  ambushOut: { name: 'Засада', counter: ALL_MOVES, onCatch: 'stay', whiff: 'out' },
  ambushHospFree: { name: 'Засада', counter: ALL_MOVES, onCatch: 'hospital', whiff: 'none' },
  ambushHosp: { name: 'Засада', counter: ALL_MOVES, onCatch: 'hospital', whiff: 'out' },
  ambushTake: { name: 'Засада', counter: ALL_MOVES, onCatch: 'take', whiff: 'out' },
  // Уточнение автора 11.12: пойманное уходит с поля, засаднику ничего; промах −2.
  ambushGone2: {
    name: 'Засада',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
    whiffMinus: 2,
  },
  // Круг автора 11.12: Засада +1 к силе, пойманное уходит с поля, засаднику ничего, без промаха.
  ambushPlus1: {
    name: 'Засада +1',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
    power: 1,
  },
  // Усиление круга (11.12): Засада +1, а поймав манёвр — ещё catchBonus.
  ambushCatch3: {
    name: 'Засада +1 (поймала — ещё +2)',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
    power: 1,
    catchBonus: 2,
  },
  // +2, а отстающему до жетонов хотя бы на 1 — +3; гаснет от такого же жетона.
  p2under: {
    name: '+2 (отстающему +3)',
    power: 3,
    underdogGap: 1,
    leaderPower: 2,
    cancelledBy: 'p2under',
  },
  // Подкрепление ещё и +1 к силе, если не поймано.
  // Простая база (11.12, вечер): крупнее числа и чистый треугольник силы.
  p3same: { name: '+3', power: 3, cancelledBy: 'p3same' },
  ambushPlus2: {
    name: 'Засада +2',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
    power: 2,
  },
  thrust3: { name: 'Натиск +3', power: 3, cancelledBy: 'shield1' },
  lunge2: { name: 'Выпад +2', power: 2 },
  lunge2same: { name: 'Выпад +2 (гаснет от Выпада)', power: 2, cancelledBy: 'lunge2same' },
  shield1: { name: 'Щит +1 (гасит Натиск)', power: 1 },
  // 11.12, вопрос автора: Засада внутри Щита; Манёвр = Отступление или Подкрепление на выбор.
  thrustA1: { name: 'Натиск +3', power: 3, cancelledBy: 'shieldAmb1' },
  thrustA0: { name: 'Натиск +3', power: 3, cancelledBy: 'shieldAmb0' },
  shieldAmb1: {
    name: 'Щит +1 (гасит Натиск, ловит манёвры)',
    power: 1,
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
  },
  shieldAmb0: {
    name: 'Щит 0 (гасит Натиск, ловит манёвры)',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
  },
  // Щит: силы нет; +1, если погасил Натиск или поймал манёвр (один раз).
  thrustH: { name: 'Натиск +3', power: 3, cancelledBy: 'shieldHit' },
  shieldHit: {
    name: 'Щит (+1, если сломал)',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
    hitCancels: 'thrustH',
    hitBonus: 1,
  },
  maneuver: { name: 'Манёвр', alts: ['retreat', 'reinforceAll'] },
  reinforcePlus: { name: 'Подкрепление +1', move: 'reinforce', from: 'all', power: 1 },
  ambushGone1: {
    name: 'Засада',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'none',
    whiffMinus: 1,
  },
  // Промах: засадник остаётся в бою, но теряет whiffMinus силы (не ниже 0).
  ambushMinus2: {
    name: 'Засада',
    counter: ALL_MOVES,
    onCatch: 'take',
    whiff: 'none',
    whiffMinus: 2,
  },
  ambushMinus1: {
    name: 'Засада',
    counter: ALL_MOVES,
    onCatch: 'take',
    whiff: 'none',
    whiffMinus: 1,
  },
  ambushTakeFree: {
    name: 'Засада без промаха',
    counter: ALL_MOVES,
    onCatch: 'take',
    whiff: 'none',
  },
  ambushHospBack: {
    name: 'Засада',
    counter: ALL_MOVES,
    onCatch: 'hospital',
    whiff: 'out',
    refundOnWhiff: true,
  },
  ambushTakeBack: {
    name: 'Засада с возвратом',
    counter: ALL_MOVES,
    onCatch: 'take',
    whiff: 'out',
    refundOnWhiff: true,
  },
  ambushOutBack: {
    name: 'Засада',
    counter: ALL_MOVES,
    onCatch: 'stay',
    whiff: 'out',
    refundOnWhiff: true,
  },
  trap: { name: 'Капкан', counter: ['retreat'], onCatch: 'hospital', whiff: 'out' },
  trapTake: { name: 'Капкан', counter: ['retreat'], onCatch: 'take', whiff: 'out' },
  blockTake: { name: 'Заслон', counter: ['reinforce'], onCatch: 'take', whiff: 'out' },
  trapStay: { name: 'Капкан', counter: ['retreat'], onCatch: 'stay', whiff: 'none' },
  block: { name: 'Заслон', counter: ['reinforce'], onCatch: 'hospital', whiff: 'out' },
  blockStay: { name: 'Заслон', counter: ['reinforce'], onCatch: 'stay', whiff: 'none' },
  attack: { name: 'Атака', power: 1 },
  massacre2: { name: 'Натиск', power: 2 },
  // Схема автора 11.12: +1, +2, +3 с разными правилами риска.
  p1: { name: '+1', power: 1 },
  p2: { name: '+2', power: 2 },
  p3: { name: '+3', power: 3 },
  // Столкновение: жетон гаснет, если соперник выложил жетон силы не меньше burnAt.
  p2burn: { name: '+2', power: 2, burnAt: 2 },
  p3burn: { name: '+3', power: 3, burnAt: 1 },
  // Засада ловит жетон: его сила уходит засаднику.
  p2catch: { name: '+2', power: 2, catchable: true },
  p3catch: { name: '+3', power: 3, catchable: true },
  // +3 отстающего: полная сила, только если до жетонов ты отстаёшь от сильнейшего (с Правителем)
  // хотя бы на underdogGap; иначе даёт leaderPower (по умолчанию 0).
  u3: { name: '+3', power: 3, catchable: true, underdogGap: 1 },
  u3gap2: { name: '+3', power: 3, catchable: true, underdogGap: 2 },
  u3free: { name: '+3', power: 3, underdogGap: 1 },
  u3gap2free: { name: '+3', power: 3, underdogGap: 2 },
  // +2 гаснет только от другого +2 (как Резня 9.12).
  p2same: { name: '+2', power: 2, cancelledBy: 'p2same' },
  p2sameCatch: { name: '+2', power: 2, cancelledBy: 'p2sameCatch', catchable: true },
  // Подкрепление на один бой: сила всех твоих рабочих из других регионов, они остаются на месте.
  // Засада ловит его: эта сила уходит засаднику.
  reinforceTemp: { name: 'Подкрепление на бой', power: 1, fromReserve: true, catchable: true },
  // Контрзасада: если соперник выложил Засаду, +bonusIfCancel; иначе ничего. Засада её не ловит.
  counterAmb2: { name: 'Контрзасада', cancels: 'ambushTake', bonusIfCancel: 2 },
  counterAmb1: { name: 'Контрзасада', cancels: 'ambushTake', bonusIfCancel: 1 },
  u3lead1: { name: '+3', power: 3, catchable: true, underdogGap: 1, leaderPower: 1 },
  p2both: { name: '+2', power: 2, burnAt: 2, catchable: true },
  p3both: { name: '+3', power: 3, burnAt: 1, catchable: true },
  // Сгорание: не победил — жетон пропускает следующий возврат (штраф — его цена на цикл).
  p2lost: { name: '+2', power: 2, lostOnFail: true },
  p3lost: { name: '+3', power: 3, lostOnFail: true },
  massacreMutual: { name: 'Резня', power: 2, cancelledBy: 'massacreMutual' },
  bribe: { name: 'Подкуп', bribe: 3 },
  bribe2: { name: 'Подкуп', bribe: 2 },
  feint: { name: 'Финт', feint: true },
  // Несимметричные примеры (жетоны «фракций»).
  mist: { name: 'Туман', move: 'retreat', uncatchable: true },
  pack: { name: 'Стая', move: 'reinforce', from: 'fought', uncatchable: true },
  packAll: { name: 'Стая', move: 'reinforce', from: 'all', uncatchable: true },
  decoyMove: { name: 'Обманный манёвр', bait: true },
  // Нынешний набор «6 жетонов» (для сравнения).
  curRetreat: { name: 'Отступление', move: 'retreat' },
  curAttack: { name: 'Атака', power: 1 },
  curMassacre: { name: 'Резня', power: 2, cancelledBy: 'curDefense' },
  curDefense: { name: 'Защита', cancels: 'curMassacre', bonusIfCancel: 1 },
  curDomination: {
    name: 'Доминация',
    counter: ['retreat'],
    onCatch: 'stay',
    whiff: 'none',
    winBonus: 0.5,
    needsOpponent: true,
  },
};

// Наборы: список особых жетонов (по одному, повтор — две копии); blanks — сколько Пустышек
// (по умолчанию бесконечно: возвращается сразу). seats — особые наборы отдельных кресел.
const SETS = {
  'B0 Сейчас: 6 жетонов (Отступление, Атака, Резня, Защита, Доминация, 2 Приманки)': {
    tokens: ['curRetreat', 'curAttack', 'curMassacre', 'curDefense', 'curDomination'],
    blanks: 2,
  },
  'A1 Отступление, Подкрепление, Засада (просто отменяет)': {
    tokens: ['retreat', 'reinforce', 'ambush'],
  },
  'A2 … Засада: промах — выходишь из боя': { tokens: ['retreat', 'reinforce', 'ambushOut'] },
  'A3 … Засада: пойманные — в госпиталь': { tokens: ['retreat', 'reinforce', 'ambushHospFree'] },
  'A4 … Засада: пойманные — в госпиталь, промах — выходишь': {
    tokens: ['retreat', 'reinforce', 'ambushHosp'],
  },
  'A5 … Засада: сила пойманных — тебе, промах — выходишь': {
    tokens: ['retreat', 'reinforce', 'ambushTake'],
  },
  'A6 … Засада: сила пойманных — тебе': { tokens: ['retreat', 'reinforce', 'ambushTakeFree'] },
  'A7 … Засада: госпиталь, промах — выходишь, но жетон возвращается в руку': {
    tokens: ['retreat', 'reinforce', 'ambushHospBack'],
  },
  'A8 … Засада: просто отменяет, промах — выходишь, жетон возвращается': {
    tokens: ['retreat', 'reinforce', 'ambushOutBack'],
  },
  'R1 Подкрепление из всех регионов + Засада (госпиталь, промах)': {
    tokens: ['retreat', 'reinforceAll', 'ambushHosp'],
  },
  'R2 Подкрепление на выбор после вскрытия + Засада (госпиталь, промах)': {
    tokens: ['retreat', 'reinforceBest', 'ambushHosp'],
  },
  'C1 Две контры: Капкан (на Отступление) и Заслон (на Подкрепление)': {
    tokens: ['retreat', 'reinforce', 'trap', 'block'],
  },
  'C2 Две контры без наказаний (просто отменяют)': {
    tokens: ['retreat', 'reinforce', 'trapStay', 'blockStay'],
  },
  'B1 Сейчас, но Пустышка возвращается сразу': {
    tokens: ['curRetreat', 'curAttack', 'curMassacre', 'curDefense', 'curDomination'],
  },
  'E1 Список автора 10.12: Засада, Отступление, Призыв (из всех), Атака, Резня (взаимная отмена)': {
    tokens: ['retreat', 'reinforceAll', 'ambushOut', 'attack', 'massacreMutual'],
  },
  'R3 Подкрепление из всех + Засада: сила пойманных — тебе, промах — выходишь': {
    tokens: ['retreat', 'reinforceAll', 'ambushTake'],
  },
  'R4 Подкрепление из всех + Засада: просто отменяет, промах — выходишь': {
    tokens: ['retreat', 'reinforceAll', 'ambushOut'],
  },
  'R5 Подкрепление из всех + две контры (Капкан, Заслон)': {
    tokens: ['retreat', 'reinforceAll', 'trap', 'block'],
  },
  'R6 R1 + Атака': { tokens: ['retreat', 'reinforceAll', 'ambushHosp', 'attack'] },
  'R7 R1, но Засада-промах возвращается в руку': {
    tokens: ['retreat', 'reinforceAll', 'ambushHospBack'],
  },
  'R8 R1 + Подкуп': { tokens: ['retreat', 'reinforceAll', 'ambushHosp', 'bribe'] },
  'R9 R1 + Финт': { tokens: ['retreat', 'reinforceAll', 'ambushHosp', 'feint'] },
  'RA R1 + две Засады': { tokens: ['retreat', 'reinforceAll', 'ambushHosp', 'ambushHosp'] },
  'RB R1 + Атака + Подкуп': {
    tokens: ['retreat', 'reinforceAll', 'ambushHosp', 'attack', 'bribe'],
  },
  'RC Подкрепление из всех + Засада без наказаний (просто отменяет)': {
    tokens: ['retreat', 'reinforceAll', 'ambush'],
  },
  'T1 R3 + вторая Засада': { tokens: ['retreat', 'reinforceAll', 'ambushTake', 'ambushTake'] },
  'T2 R3 + Атака': { tokens: ['retreat', 'reinforceAll', 'ambushTake', 'attack'] },
  'T3 R3 + Финт': { tokens: ['retreat', 'reinforceAll', 'ambushTake', 'feint'] },
  'T4 R3, но Засада-промах возвращается в руку': {
    tokens: ['retreat', 'reinforceAll', 'ambushTakeBack'],
  },
  'T5 R3 + Подкуп': { tokens: ['retreat', 'reinforceAll', 'ambushTake', 'bribe'] },
  'T6 R3, Подкрепление на выбор после вскрытия': {
    tokens: ['retreat', 'reinforceBest', 'ambushTake'],
  },
  'T7 R3, Подкрепление только из регионов, где бой был': {
    tokens: ['retreat', 'reinforce', 'ambushTake'],
  },
  'T8 R3 + второе Подкрепление': {
    tokens: ['retreat', 'reinforceAll', 'reinforceAll', 'ambushTake'],
  },
  'T9 R3 + второе Отступление': {
    tokens: ['retreat', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'U1 T2 + вторая Засада': {
    tokens: ['retreat', 'reinforceAll', 'ambushTake', 'ambushTake', 'attack'],
  },
  'U2 T2, но Атака +2': { tokens: ['retreat', 'reinforceAll', 'ambushTake', 'massacre2'] },
  'P0 Схема 11.12 без риска': {
    tokens: ['p1', 'p2', 'p3', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P1 Схема 11.12: столкновение': {
    tokens: ['p1', 'p2burn', 'p3burn', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P2 Схема 11.12: Засада ловит +2 и +3': {
    tokens: ['p1', 'p2catch', 'p3catch', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P3 Схема 11.12: +2 — столкновение, +3 ловит Засада': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P4 Схема 11.12: столкновение и Засада': {
    tokens: ['p1', 'p2both', 'p3both', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P5 Схема 11.12: сгорание': {
    tokens: ['p1', 'p2lost', 'p3lost', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'W1 +2 гаснет от +2, +3 отстающего на 2+, ловит Засада': {
    tokens: ['p1', 'p2same', 'u3gap2', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'W2 +2 гаснет от +2, +3 отстающего на 2+, Засада не ловит': {
    tokens: ['p1', 'p2same', 'u3gap2free', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'M1 без +3, Подкрепление на один бой': {
    tokens: ['p1', 'p2same', 'retreat', 'reinforceTemp', 'ambushMinus2'],
  },
  'N1 без +3, Засада ничего не забирает (как в движке)': {
    tokens: ['p1', 'p2same', 'retreat', 'reinforceAll', 'ambushGone2'],
  },
  'N3 без +3, Засада ничего не забирает, промах −1': {
    tokens: ['p1', 'p2same', 'retreat', 'reinforceAll', 'ambushGone1'],
  },
  'N4 без +3, Засада ничего не забирает, без штрафа': {
    tokens: ['p1', 'p2same', 'retreat', 'reinforceAll', 'ambushHospFree'],
  },
  'T1 круг: без +1, Засада +1 (как в движке)': {
    tokens: ['p2same', 'retreat', 'reinforceAll', 'ambushPlus1'],
  },
  'G1 круг: Засада поймала — ещё +2': {
    tokens: ['p2same', 'retreat', 'reinforceAll', 'ambushCatch3'],
  },
  'G2 круг: +2, отстающему +3': { tokens: ['p2under', 'retreat', 'reinforceAll', 'ambushPlus1'] },
  'G3 круг: Подкрепление +1': { tokens: ['p2same', 'retreat', 'reinforcePlus', 'ambushPlus1'] },
  'G4 круг: G1 + G2': { tokens: ['p2under', 'retreat', 'reinforceAll', 'ambushCatch3'] },
  'G5 круг: G1 + G3': { tokens: ['p2same', 'retreat', 'reinforcePlus', 'ambushCatch3'] },
  'G6 круг: G1 + G2 + G3': { tokens: ['p2under', 'retreat', 'reinforcePlus', 'ambushCatch3'] },
  'H2 крупнее: +3 (гаснет от +3), Засада +2': {
    tokens: ['p3same', 'retreat', 'reinforceAll', 'ambushPlus2'],
  },
  'H3 треугольник: Натиск +3, Выпад +2, Щит +1 (гасит Натиск), Отступление': {
    tokens: ['thrust3', 'lunge2', 'shield1', 'retreat'],
  },
  'W0 треугольник, Выпад гаснет от Выпада': {
    tokens: ['thrust3', 'lunge2same', 'shield1', 'retreat'],
  },
  'W1 W0 + Подкрепление и Засада +1': {
    tokens: ['thrust3', 'lunge2same', 'shield1', 'retreat', 'reinforceAll', 'ambushPlus1'],
  },
  'W2 W0 + Подкрепление и Засада без силы': {
    tokens: ['thrust3', 'lunge2same', 'shield1', 'retreat', 'reinforceAll', 'ambushHospFree'],
  },
  'Z1 Y1, Засада внутри Щита +1': {
    tokens: ['thrustA1', 'lunge2', 'shieldAmb1', 'retreat', 'reinforceAll'],
  },
  'Z2 Y1, Засада внутри Щита без силы': {
    tokens: ['thrustA0', 'lunge2', 'shieldAmb0', 'retreat', 'reinforceAll'],
  },
  'Z3 Y1, Отступление+Подкрепление = Манёвр': {
    tokens: ['thrust3', 'lunge2', 'shield1', 'maneuver', 'ambushHospFree'],
  },
  'Z4 Z1 + Манёвр': { tokens: ['thrustA1', 'lunge2', 'shieldAmb1', 'maneuver'] },
  'Z5 Z2 + Манёвр': { tokens: ['thrustA0', 'lunge2', 'shieldAmb0', 'maneuver'] },
  'Z6 Щит +1 только если сломал': {
    tokens: ['thrustH', 'lunge2', 'shieldHit', 'retreat', 'reinforceAll'],
  },
  'Z7 Z6 + Манёвр': { tokens: ['thrustH', 'lunge2', 'shieldHit', 'maneuver'] },
  'Z8 Z7, Выпад гаснет от Выпада': { tokens: ['thrustH', 'lunge2same', 'shieldHit', 'maneuver'] },
  'Z9 Z6, Выпад гаснет от Выпада': {
    tokens: ['thrustH', 'lunge2same', 'shieldHit', 'retreat', 'reinforceAll'],
  },
  'Y1 база 11.12: Натиск +3, Выпад +2, Щит +1 (гасит Натиск), Отступление, Подкрепление, Засада': {
    tokens: ['thrust3', 'lunge2', 'shield1', 'retreat', 'reinforceAll', 'ambushHospFree'],
  },
  'N2 с +3, Засада ничего не забирает': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'reinforceAll', 'ambushGone2'],
  },
  'K1 без +3: +2 гаснет от +2, промах Засады −2': {
    tokens: ['p1', 'p2same', 'retreat', 'reinforceAll', 'ambushMinus2'],
  },
  'K2 без +3: +2 гаснет от +2 и ловится Засадой, промах −2': {
    tokens: ['p1', 'p2sameCatch', 'retreat', 'reinforceAll', 'ambushMinus2'],
  },
  'Q1 P3, промах Засады −2': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'reinforceAll', 'ambushMinus2'],
  },
  'Q2 P3, промах Засады −1': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'reinforceAll', 'ambushMinus1'],
  },
  'Z1 P3, Засада не ловит Подкрепление': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'packAll', 'ambushTake'],
  },
  'Z2 P3 + Контрзасада +2': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'reinforceAll', 'ambushTake', 'counterAmb2'],
  },
  'Z3 P3 + Контрзасада +1': {
    tokens: ['p1', 'p2burn', 'p3catch', 'retreat', 'reinforceAll', 'ambushTake', 'counterAmb1'],
  },
  'Y1 +2 гаснет от +2, +3 всем, ловит Засада': {
    tokens: ['p1', 'p2same', 'p3catch', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'V1 +3 отстающего (хоть на 1), ловит Засада': {
    tokens: ['p1', 'p2burn', 'u3', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'V2 +3 отстающего на 2+, ловит Засада': {
    tokens: ['p1', 'p2burn', 'u3gap2', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'V3 +3 отстающего (хоть на 1), Засада не ловит': {
    tokens: ['p1', 'p2burn', 'u3free', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'V4 +3 отстающему, лидеру +1, ловит Засада': {
    tokens: ['p1', 'p2burn', 'u3lead1', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P6 Схема 11.12: +2 ловит Засада, +3 — столкновение': {
    tokens: ['p1', 'p2catch', 'p3burn', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'P7 Схема 11.12: +2 ловит Засада, +3 — столкновение и Засада': {
    tokens: ['p1', 'p2catch', 'p3both', 'retreat', 'reinforceAll', 'ambushTake'],
  },
  'X1 A4 + Атака': { tokens: ['retreat', 'reinforce', 'ambushHosp', 'attack'] },
  'X2 A4 + Подкуп −3': { tokens: ['retreat', 'reinforce', 'ambushHosp', 'bribe'] },
  'X3 A4 + Финт': { tokens: ['retreat', 'reinforce', 'ambushHosp', 'feint'] },
  'X4 A4 + две Засады': { tokens: ['retreat', 'reinforce', 'ambushHosp', 'ambushHosp'] },
  'X5 A4 + Натиск +2': { tokens: ['retreat', 'reinforce', 'ambushHosp', 'massacre2'] },
  'X6 A4 + Атака + Подкуп': { tokens: ['retreat', 'reinforce', 'ambushHosp', 'attack', 'bribe'] },
};

// Несимметричные наборы: у особого кресла (SEAT, по умолчанию первое) свой набор, остальные — BASE.
const BASE = (process.env.BASE ?? 'retreat,reinforce,ambushHosp').split(',');
const SEAT = Number(process.env.SEAT ?? 0);
const RBAG = process.env.RBAG ? process.env.RBAG.split(',').map(Number) : null;
const seat0 = (tokens) => ({ tokens: BASE, seats: { [SEAT]: tokens } });
const swap = (from, to) => BASE.map((t) => (t.startsWith(from) ? to : t));
Object.assign(SETS, {
  'S0 Все одинаковые (база для сравнения кресел)': { tokens: BASE },
  'S1 Особое кресло: Туман (Отступление, которое не ловится) вместо Отступления': seat0(
    BASE.map((t) => (t === 'retreat' ? 'mist' : t)),
  ),
  'S2 Особое кресло: Стая (Подкрепление, которое не ловится) вместо Подкрепления': seat0(
    BASE.map((t) => (t === 'reinforceAll' ? 'packAll' : t.startsWith('reinforce') ? 'pack' : t)),
  ),
  'S3 Особое кресло: + Атака': seat0([...BASE, 'attack']),
  'S4 Особое кресло: + Финт (Засада против него — засадник выходит из боя)': seat0([
    ...BASE,
    'feint',
  ]),
  'S5 Особое кресло: + вторая Засада': seat0([
    ...BASE,
    BASE.find((t) => t.startsWith('ambush')) ?? 'ambushHosp',
  ]),
  'S6 Особое кресло: Капкан (только на Отступление) вместо Засады': seat0(
    swap('ambush', BASE.includes('ambushTake') ? 'trapTake' : 'trap'),
  ),
  'S7 Особое кресло: + Подкуп': seat0([...BASE, 'bribe']),
  'S8 Особое кресло: Стая вместо Подкрепления и Капкан вместо Засады': seat0(
    swap('ambush', 'trapTake').map((t) => (t.startsWith('reinforce') ? 'packAll' : t)),
  ),
  'S9 Особое кресло: Атака вместо Отступления': seat0(swap('retreat', 'attack')),
  'SA Особое кресло: Атака вместо Засады': seat0(swap('ambush', 'attack')),
  'SB Особое кресло: Засада без наказания за промах': seat0(swap('ambush', 'ambushTakeFree')),
  'SC Особое кресло: Засада-промах возвращается в руку': seat0(swap('ambush', 'ambushTakeBack')),
  'SD Особое кресло: Подкрепление — регионы на выбор после вскрытия': seat0(
    swap('reinforce', 'reinforceBest'),
  ),
  'SE Особое кресло: Стая вместо Подкрепления, без Отступления': seat0(
    BASE.filter((t) => t !== 'retreat').map((t) => (t.startsWith('reinforce') ? 'packAll' : t)),
  ),
  'SF Особое кресло: Заслон (только на Подкрепление) вместо Засады': seat0(
    swap('ambush', 'blockTake'),
  ),
  'SG Особое кресло: Туман вместо Отступления и Заслон вместо Засады': seat0(
    swap('ambush', 'blockTake').map((t) => (t === 'retreat' ? 'mist' : t)),
  ),
  'SH Особое кресло: Подкрепление только из регионов, где бой уже был': seat0(
    swap('reinforce', 'reinforce'),
  ),
});

// ---------- Данные ----------
const data = JSON.parse(readFileSync(FILE, 'utf8'));
const N = data.players;
const REL = N > 1 ? 1 / (N - 1) : 0;
const groups = new Map();
for (const r of data.rounds) {
  const key = `${r.seed}:${Math.floor((r.round - 1) / 2)}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}
const CYCLES = [...groups.values()].map((rs) => rs.sort((a, b) => a.round - b.round));
const REGIONS = ['forest', 'valley', 'city'];

let rngState = Number(process.env.RSEED ?? 1);
const rnd = () => {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------- Поле раунда ----------
function initBoard(snap) {
  const W = [];
  const extra = [];
  const ghost = [];
  for (let p = 0; p < N; p++) {
    W.push([[], [], []]);
    extra.push([0, 0, 0]);
    ghost.push([false, false, false]);
  }
  REGIONS.forEach((reg, r) => {
    for (const part of snap.regions[reg].parts) {
      const ws = part.ws.map(([s, c]) => ({ s, c: c === 1 }));
      W[part.p][r] = ws;
      const cnt = ws.reduce((a, w) => a + (w.c ? w.s : 0), 0);
      extra[part.p][r] = Math.max(0, part.s - cnt);
      ghost[part.p][r] = ws.length === 0;
    }
  });
  const start = Math.max(0, REGIONS.indexOf(snap.at));
  let ruler = REGIONS.map((reg) => snap.regions[reg].ruler);
  // RBAG: мешок силы Правителя вместо силы из партии; три жетона без повторов, как dealRuler в core.
  if (RBAG) {
    const bag = RBAG.slice();
    ruler = REGIONS.map(() => bag.splice(Math.floor(rnd() * bag.length), 1)[0]);
  }
  return { W, extra, ghost, ruler, start };
}
const present = (B, p, r) => B.W[p][r].length > 0 || B.ghost[p][r];
const cntOf = (B, p, r) => B.W[p][r].reduce((a, w) => a + (w.c ? w.s : 0), 0);
const bodyOf = (B, p, r) => B.W[p][r].reduce((a, w) => a + w.s, 0);
const strengthOf = (B, p, r) => (present(B, p, r) ? B.extra[p][r] + cntOf(B, p, r) : 0);

/** Оценка будущего боя: v[p] = P(победы p) − среднее P соперников; P — softmax сил с Правителем. */
function regionValue(str, pres, rulerS) {
  const v = new Array(N).fill(0);
  if (!pres.some(Boolean)) return v;
  const e = str.map((s, p) => (pres[p] ? Math.exp(s / TAU) : 0));
  const z = e.reduce((a, b) => a + b, Math.exp(rulerS / TAU));
  const tot = e.reduce((a, b) => a + b, 0) / z;
  for (let p = 0; p < N; p++) v[p] = e[p] / z - (tot - e[p] / z) * REL;
  return v;
}

function makeCtx(B, r, parts) {
  const later = [];
  for (let R = r + 1; R < 3; R++) later.push(R);
  const baseStr = [];
  const basePres = [];
  const baseVal = [];
  for (const R of later) {
    baseStr[R] = Array.from({ length: N }, (_, p) => strengthOf(B, p, R));
    basePres[R] = Array.from({ length: N }, (_, p) => present(B, p, R));
    baseVal[R] = regionValue(baseStr[R], basePres[R], B.ruler[R]);
  }
  const ctx = {
    B,
    r,
    parts,
    k: parts.length,
    later,
    baseStr,
    basePres,
    baseVal,
    here: parts.map((p) => strengthOf(B, p, r)),
    bodyHere: parts.map((p) => bodyOf(B, p, r)),
    fought: parts.map((p) => {
      let s = 0;
      for (let R = 0; R < r; R++) s += bodyOf(B, p, R);
      return s;
    }),
    ahead: parts.map((p) => later.map((R) => bodyOf(B, p, R))),
    rulerS: B.ruler[r],
  };
  // Куда выгоднее отступить (решает сам отступающий после вскрытия).
  ctx.dest = parts.map((p, i) => {
    let best = -1;
    let gain = -Infinity;
    for (const R of later) {
      const s = baseStr[R].slice();
      const pr = basePres[R].slice();
      s[p] = B.extra[p][R] + cntOf(B, p, R) + ctx.bodyHere[i];
      pr[p] = true;
      const g = regionValue(s, pr, B.ruler[R])[p] - baseVal[R][p];
      if (g > gain) {
        gain = g;
        best = R;
      }
    }
    return best;
  });
  return ctx;
}

// ---------- Исход боя при данных жетонах ----------
function evalProfile(ctx, acts, masks, rulerAmb) {
  const { k, parts, B } = ctx;
  const T = acts.map((a) => TOKENS[a]);
  const out = new Array(k).fill(false);
  const caught = new Array(k).fill(-1);
  const whiffed = new Array(k).fill(false);
  for (let a = 0; a < k; a++) {
    const t = T[a];
    if (!t.counter) continue;
    if (T.some((o, j) => j !== a && o.feint)) {
      out[a] = true;
      continue;
    }
    let any = false;
    for (let j = 0; j < k; j++) {
      if (j === a) continue;
      const m = T[j].move;
      // Жетоны силы ловит только полная Засада (на оба манёвра).
      const power = T[j].catchable === true && t.counter === ALL_MOVES;
      if (T[j].bait || power || (m && t.counter.includes(m) && !T[j].uncatchable)) {
        any = true;
        if ((m || power) && caught[j] < 0) caught[j] = a;
      }
    }
    if (!any) {
      whiffed[a] = true;
      if (t.whiff === 'out') out[a] = true;
    }
  }
  // Засада Правителя ловит манёвры всех игроков (пойманные — в госпиталь); индекс k.
  if (rulerAmb) {
    for (let j = 0; j < k; j++) if (T[j].move && !T[j].uncatchable && caught[j] < 0) caught[j] = k;
  }
  const how = caught.map((c) => (c < 0 ? null : c === k ? 'hospital' : T[c].onCatch));
  const str = ctx.here.slice();
  const take = new Array(k).fill(0);
  const arrive = new Map();
  const gone = new Map();
  const used = new Array(k).fill(0);
  for (let i = 0; i < k; i++) {
    const t = T[i];
    if (!t.move) continue;
    const p = parts[i];
    const c = caught[i];
    const hw = how[i];
    if (t.move === 'retreat') {
      if (c < 0) {
        out[i] = true;
        const R = ctx.dest[i];
        if (R >= 0) arrive.set(R * 10 + p, ctx.bodyHere[i]);
      } else if (hw !== 'stay') {
        out[i] = true;
        if (hw === 'take') take[c] += ctx.bodyHere[i];
      }
    } else {
      const mask = masks[i];
      let amount = ctx.fought[i];
      ctx.later.forEach((R, x) => {
        if (mask & (1 << x)) amount += ctx.ahead[i][x];
      });
      if (c < 0 || hw !== 'stay') {
        ctx.later.forEach((R, x) => {
          if (mask & (1 << x)) gone.set(R * 10 + p, true);
        });
      }
      if (c < 0) str[i] += amount;
      else if (hw === 'take') take[c] += amount;
      used[i] = amount;
    }
  }
  const effective = acts.map((a, i) => {
    const t = TOKENS[a];
    if (t.cancelledBy && acts.some((o, j) => j !== i && o === t.cancelledBy)) return false;
    return !(t.burnAt && T.some((o, j) => j !== i && (o.power ?? 0) >= t.burnAt));
  });
  const powerOf = (i) => {
    const t = T[i];
    if (t.fromReserve) {
      let sum = 0;
      for (let R = 0; R < 3; R++) if (R !== ctx.r) sum += cntOf(B, parts[i], R);
      return sum;
    }
    if (t.underdogGap === undefined) return t.power;
    let top = ctx.rulerS;
    for (let j = 0; j < k; j++) if (j !== i) top = Math.max(top, ctx.here[j]);
    return top - ctx.here[i] >= t.underdogGap ? t.power : (t.leaderPower ?? 0);
  };
  for (let i = 0; i < k; i++) {
    const t = T[i];
    if (t.power && effective[i]) {
      const c = caught[i];
      if (c < 0) str[i] += powerOf(i);
      else if (c < k && T[c].onCatch === 'take') take[c] += powerOf(i);
    }
    if (t.cancels && acts.some((o, j) => j !== i && o === t.cancels)) str[i] += t.bonusIfCancel;
    if (t.whiffMinus && whiffed[i]) str[i] = Math.max(0, str[i] - t.whiffMinus);
    if (t.catchBonus && caught.some((c) => c === i)) str[i] += t.catchBonus;
    if (
      t.hitBonus &&
      (caught.some((c) => c === i) || acts.some((o, j) => j !== i && o === t.hitCancels))
    )
      str[i] += t.hitBonus;
  }
  for (let i = 0; i < k; i++) {
    if (!T[i].bribe) continue;
    let top = -1;
    for (let j = 0; j < k; j++) if (j !== i && !out[j]) top = Math.max(top, ctx.here[j]);
    if (top <= ctx.here[i]) continue;
    for (let j = 0; j < k; j++)
      if (j !== i && !out[j] && ctx.here[j] === top) str[j] = Math.max(0, str[j] - T[i].bribe);
  }
  for (let i = 0; i < k; i++) str[i] += take[i];
  let best = ctx.rulerS;
  let who = -1;
  let tie = false;
  for (let i = 0; i < k; i++) {
    if (out[i]) continue;
    if (str[i] > best) {
      best = str[i];
      who = i;
      tie = false;
    } else if (str[i] === best) tie = true;
  }
  let winner = tie ? -2 : who;
  // TIE=under: при равенстве побеждает тот, кто был слабее до жетонов (Правитель — по своей силе).
  // TIE=underR: то же, но в ничьей с Правителем побеждает Правитель.
  if (tie && process.env.TIE === 'underR' && ctx.rulerS === best) winner = -1;
  else if (tie && process.env.TIE?.startsWith('under')) {
    const top = [];
    if (ctx.rulerS === best) top.push([-1, ctx.rulerS]);
    for (let i = 0; i < k; i++) if (!out[i] && str[i] === best) top.push([i, ctx.here[i]]);
    const low = Math.min(...top.map((t) => t[1]));
    const lows = top.filter((t) => t[1] === low);
    winner = lows.length === 1 ? lows[0][0] : -2;
  }
  const u = new Array(k).fill(0);
  if (winner >= 0) {
    for (let i = 0; i < k; i++) u[i] = i === winner ? 1 + (T[i].winBonus ?? 0) : -REL;
  }
  for (const R of ctx.later) {
    let changed = false;
    const s = ctx.baseStr[R].slice();
    const pr = ctx.basePres[R].slice();
    for (let p = 0; p < N; p++) {
      const g = gone.get(R * 10 + p) === true;
      const add = arrive.get(R * 10 + p) ?? 0;
      if (!g && add === 0) continue;
      changed = true;
      const keep = g ? 0 : cntOf(B, p, R);
      const has = (!g && B.W[p][R].length > 0) || add > 0 || B.ghost[p][R];
      pr[p] = has;
      s[p] = has ? B.extra[p][R] + keep + add : 0;
    }
    if (!changed) continue;
    const v = regionValue(s, pr, B.ruler[R]);
    for (let i = 0; i < k; i++) u[i] += v[parts[i]] - ctx.baseVal[R][parts[i]];
  }
  // Жетон остаётся в руке: Засада-промах с refundOnWhiff.
  const kept = T.map((t, i) => t.refundOnWhiff === true && whiffed[i]);
  return { u, winner, out, caught, how, used, kept };
}

/** Подкрепление «на выбор»: каждый призывающий берёт лучшую для себя маску регионов впереди. */
function resolve(ctx, acts, rulerAmb = false) {
  const masks = acts.map((a) => {
    const t = TOKENS[a];
    if (t.move !== 'reinforce') return 0;
    return t.from === 'all' ? (1 << ctx.later.length) - 1 : 0;
  });
  let res = evalProfile(ctx, acts, masks, rulerAmb);
  for (let i = 0; i < ctx.k; i++) {
    const t = TOKENS[acts[i]];
    if (t.move !== 'reinforce' || t.from !== 'best') continue;
    for (let m = 1; m < 1 << ctx.later.length; m++) {
      const trial = masks.slice();
      trial[i] = m;
      const r2 = evalProfile(ctx, acts, trial, rulerAmb);
      if (r2.u[i] > res.u[i] + 1e-12) {
        masks[i] = m;
        res = r2;
      }
    }
  }
  res.masks = masks;
  return res;
}

// ---------- Равновесие ----------
function solve(ctx, sets, costs, iters = ITER) {
  const k = ctx.k;
  const sizes = sets.map((s) => s.length);
  let total = 1;
  for (const s of sizes) total *= s;
  const stride = new Array(k);
  let acc = 1;
  for (let i = k - 1; i >= 0; i--) {
    stride[i] = acc;
    acc *= sizes[i];
  }
  const prof = new Int32Array(total * k);
  const U = new Float64Array(total * k);
  const Unc = new Float64Array(total * k);
  const win = new Int8Array(total);
  const win1 = new Int8Array(total);
  for (let x = 0; x < total; x++) {
    const acts = new Array(k);
    for (let i = 0; i < k; i++) {
      const a = Math.floor(x / stride[i]) % sizes[i];
      prof[x * k + i] = a;
      acts[i] = sets[i][a];
    }
    const res = resolve(ctx, acts);
    const res1 = RULER_AMB > 0 ? resolve(ctx, acts, true) : res;
    win[x] = res.winner;
    win1[x] = res1.winner;
    for (let i = 0; i < k; i++) {
      const u = (1 - RULER_AMB) * res.u[i] + RULER_AMB * res1.u[i];
      Unc[x * k + i] = u;
      U[x * k + i] = u - (res.kept[i] ? 0 : costs[i][prof[x * k + i]]);
      // Сгорание: не победил — жетон пропускает возврат, теряешь его цену на целый цикл.
      if (TOKENS[acts[i]].lostOnFail && res.winner !== i) U[x * k + i] -= LOST_H[acts[i]]?.[4] ?? 0;
    }
  }
  const sigma = sizes.map((n) => new Float64Array(n).fill(1 / n));
  if (k === 1) {
    sigma[0].fill(0);
    let b = 0;
    for (let a = 1; a < sizes[0]; a++) if (U[a] > U[b] + 1e-12) b = a;
    sigma[0][b] = 1;
  } else {
    const R = sizes.map((n) => new Float64Array(n));
    const S = sizes.map((n) => new Float64Array(n));
    const cur = sizes.map((n) => new Float64Array(n).fill(1 / n));
    const ev = sizes.map((n) => new Float64Array(n));
    for (let it = 1; it <= iters; it++) {
      for (let i = 0; i < k; i++) {
        let tot = 0;
        for (let a = 0; a < sizes[i]; a++) tot += R[i][a];
        for (let a = 0; a < sizes[i]; a++) cur[i][a] = tot > 0 ? R[i][a] / tot : 1 / sizes[i];
        ev[i].fill(0);
      }
      for (let x = 0; x < total; x++) {
        for (let i = 0; i < k; i++) {
          let pr = 1;
          for (let j = 0; j < k; j++) if (j !== i) pr *= cur[j][prof[x * k + j]];
          if (pr !== 0) ev[i][prof[x * k + i]] += pr * U[x * k + i];
        }
      }
      for (let i = 0; i < k; i++) {
        let v = 0;
        for (let a = 0; a < sizes[i]; a++) v += cur[i][a] * ev[i][a];
        for (let a = 0; a < sizes[i]; a++) {
          R[i][a] = Math.max(0, R[i][a] + ev[i][a] - v);
          S[i][a] += it * cur[i][a];
        }
      }
    }
    for (let i = 0; i < k; i++) {
      const tot = S[i].reduce((a, b) => a + b, 0);
      for (let a = 0; a < sizes[i]; a++) sigma[i][a] = S[i][a] / tot;
    }
  }
  const value = new Array(k).fill(0);
  for (let x = 0; x < total; x++) {
    let pr = 1;
    for (let j = 0; j < k; j++) pr *= sigma[j][prof[x * k + j]];
    if (pr === 0) continue;
    for (let i = 0; i < k; i++) value[i] += pr * U[x * k + i];
  }
  return { k, sizes, stride, total, prof, U, Unc, win, win1, sigma, value };
}

/** Метрики выбора одного участника против равновесных стратегий соперников. */
function playerMetrics(sol, i) {
  const { k, sizes, stride, total, prof, U, Unc, sigma } = sol;
  const n = sizes[i];
  const ev = new Array(n).fill(0);
  let informed = 0;
  const alwaysBest = new Array(n).fill(true);
  let relevant = false;
  for (let x = 0; x < total; x++) {
    if (prof[x * k + i] !== 0) continue;
    let pr = 1;
    for (let j = 0; j < k; j++) if (j !== i) pr *= sigma[j][prof[x * k + j]];
    let best = -Infinity;
    let lo = Infinity;
    let hi = -Infinity;
    for (let a = 0; a < n; a++) {
      const y = x + a * stride[i];
      const v = U[y * k + i];
      if (v > best) best = v;
      const nc = Unc[y * k + i];
      if (nc < lo) lo = nc;
      if (nc > hi) hi = nc;
      ev[a] += pr * v;
    }
    if (hi - lo > 1e-9) relevant = true;
    for (let a = 0; a < n; a++)
      if (U[(x + a * stride[i]) * k + i] < best - 1e-9) alwaysBest[a] = false;
    informed += pr * best;
  }
  const top = Math.max(...ev);
  const ent = -sigma[i].reduce((s, p) => s + (p > 1e-9 ? p * Math.log2(p) : 0), 0);
  const dom = alwaysBest.indexOf(true);
  return {
    voi: informed - top,
    // Выгода от лучшего отклонения: близко к 0 — найдено равновесие.
    regret: top - sol.value[i],
    stakes: top - Math.min(...ev),
    options: 2 ** ent,
    relevant,
    dominant: dom,
  };
}

// ---------- Цикл: 2 раунда, жетоны одноразовые ----------
function schedule(cyc) {
  // Статический список боёв цикла по снимкам: [раунд, регион, участники].
  const list = [];
  cyc.forEach((snap, ri) => {
    const start = Math.max(0, REGIONS.indexOf(snap.at));
    REGIONS.forEach((reg, r) => {
      if (r < start) return;
      const ps = snap.regions[reg].parts.map((x) => x.p);
      if (ps.length) list.push({ ri, r, ps });
    });
  });
  return list;
}

let LOST_H = {};
// Жетон с alts (Манёвр) занимает одно место в руке: сыгранный вариант списывает его.
const SLOT = {};
for (const [id, t] of Object.entries(TOKENS)) for (const a of t.alts ?? []) SLOT[a] = id;
let CUR_SEAT = [];
const slotOf = (t) => (SLOT[t] && CUR_SEAT.includes(SLOT[t]) ? SLOT[t] : t);
function runCycle(cyc, setup, H, mode, acc) {
  LOST_H = H;
  CUR_SEAT = setup.seat.flat();
  const hands = [];
  for (let p = 0; p < N; p++) {
    const h = new Map();
    for (const t of setup.seat[p]) h.set(t, (h.get(t) ?? 0) + 1);
    h.set('blank', setup.blanks);
    hands.push(h);
  }
  const plan = schedule(cyc);
  let idx = 0;
  cyc.forEach((snap, ri) => {
    const B = initBoard(snap);
    for (let r = B.start; r < 3; r++) {
      const parts = [];
      for (let p = 0; p < N; p++) if (present(B, p, r)) parts.push(p);
      while (idx < plan.length && (plan[idx].ri < ri || (plan[idx].ri === ri && plan[idx].r <= r)))
        idx++;
      if (parts.length === 0) continue;
      // Сколько ещё боёв у игрока в цикле после этого (по статическому плану).
      const m = parts.map((p) => {
        let c = 0;
        for (let x = idx; x < plan.length; x++) if (plan[x].ps.includes(p)) c++;
        return Math.min(c, M_MAX - 1);
      });
      const ctx = makeCtx(B, r, parts);
      const sets = parts.map((p) => {
        const s = [];
        for (const [t0, c] of hands[p])
          for (const t of TOKENS[t0].alts ?? [t0]) {
            if (c <= 0 || s.includes(t)) continue;
            if (TOKENS[t].needsOpponent && parts.length < 2) continue;
            s.push(t);
          }
        // Без жетонов в руке игрок сражается без жетона (правила).
        if (s.length === 0) s.push('none');
        return s.sort((a, b) => (a === 'blank' ? -1 : b === 'blank' ? 1 : 0));
      });
      const costs = parts.map((p, i) =>
        // EPS: при равной пользе игрок бережёт особый жетон.
        sets[i].map((t) =>
          t === 'none' || (t === 'blank' && setup.blanks === Infinity)
            ? 0
            : EPS + (H[slotOf(t)]?.[m[i]] ?? 0),
        ),
      );
      const sol = solve(ctx, sets, costs);
      if (mode === 'learn' && rnd() < 0.5) {
        parts.forEach((p, i) => {
          for (const t of new Set(sets[i].map(slotOf))) {
            if (t === 'none' || (t === 'blank' && setup.blanks === Infinity)) continue;
            const s2 = sets.map((s, j) => (j === i ? s.filter((x) => slotOf(x) !== t) : s));
            if (s2[i].length === 0) continue;
            const c2 = costs.map((c, j) =>
              j === i ? c.filter((_, a) => slotOf(sets[i][a]) !== t) : c,
            );
            const v2 = solve(ctx, s2, c2).value[i];
            const d = sol.value[i] - v2;
            acc.learn[t] ??= { sum: new Array(M_MAX).fill(0), cnt: new Array(M_MAX).fill(0) };
            acc.learn[t].sum[m[i]] += d;
            acc.learn[t].cnt[m[i]] += 1;
          }
        });
      }
      if (mode === 'eval') record(acc, ctx, sets, sol, parts, B, r);
      // Реальный ход: жетоны по равновесию.
      const acts = parts.map((p, i) => {
        let x = rnd();
        const sg = sol.sigma[i];
        for (let a = 0; a < sg.length; a++) {
          x -= sg[a];
          if (x <= 0) return sets[i][a];
        }
        return sets[i][sg.length - 1];
      });
      const res = resolve(ctx, acts, RULER_AMB > 0 && rnd() < RULER_AMB);
      parts.forEach((p, i) => {
        const t = acts[i];
        if (t !== 'none' && (t !== 'blank' || setup.blanks !== Infinity) && !res.kept[i])
          hands[p].set(slotOf(t), hands[p].get(slotOf(t)) - 1);
        if (mode === 'eval') {
          acc.usedCycle[p][t] = (acc.usedCycle[p][t] ?? 0) + 1;
          acc.seatValue[p] += res.winner === i ? 1 : res.winner >= 0 ? -REL : 0;
        }
      });
      applyMoves(B, ctx, acts, res);
    }
  });
}

/** Сыгранный бой меняет поле раунда: рабочие уходят, приходят и попадают в госпиталь. */
function applyMoves(B, ctx, acts, res) {
  const { r, parts } = ctx;
  parts.forEach((p, i) => {
    const t = TOKENS[acts[i]];
    if (!t.move) return;
    const c = res.caught[i];
    const how = res.how[i];
    if (t.move === 'retreat') {
      if (c < 0) {
        const R = ctx.dest[i];
        if (R >= 0) {
          B.W[p][R].push(...B.W[p][r].map((w) => ({ s: w.s, c: true })));
          B.W[p][r] = [];
        }
      } else if (how !== 'stay') B.W[p][r] = [];
    } else {
      if (c >= 0 && how === 'stay') return;
      const sources = [];
      for (let R = 0; R < r; R++) sources.push(R);
      ctx.later.forEach((R, x) => {
        if (res.masks[i] & (1 << x)) sources.push(R);
      });
      for (const R of sources) {
        if (c < 0) B.W[p][r].push(...B.W[p][R].map((w) => ({ s: w.s, c: true })));
        B.W[p][R] = [];
      }
    }
  });
}

// ---------- Сбор метрик ----------
function newAcc() {
  return {
    learn: {},
    battles: 0,
    solo: 0,
    contested: 0,
    choosers: 0,
    domSpecial: 0,
    domBlank: 0,
    irrelevant: 0,
    voi: 0,
    stakes: 0,
    options: 0,
    changed: 0,
    rulerWins: 0,
    rulerSolo: 0,
    noWinner: 0,
    soloSpecial: 0,
    soloRelevant: 0,
    gap: {},
    useByRegion: [{}, {}, {}],
    useContested: {},
    usedCycle: Array.from({ length: N }, () => ({})),
    seatValue: new Array(N).fill(0),
    seatWins: new Array(N).fill(0),
    realVoi: 0,
    emptyHand: 0,
    examples: [],
    realOptions: 0,
    cycles: 0,
  };
}

function record(acc, ctx, sets, sol, parts, B, r) {
  acc.battles++;
  if (process.env.DEBUG) {
    console.log(
      `бой ${REGION_NAME[r]}: игроки ${parts.join(',')}, сила ${ctx.here.join('/')}, Правитель ${ctx.rulerS}`,
    );
    for (let x = 0; x < sol.total; x++) {
      const acts = parts.map((_, i) => sets[i][sol.prof[x * ctx.k + i]]);
      const u = parts.map((_, i) => f2(sol.Unc[x * ctx.k + i]));
      void u;
      console.log(`  ${acts.join(' + ')} → победитель ${sol.win[x]}, выигрыш ${u.join(' / ')}`);
    }
    console.log(
      `  равновесие: ${sol.sigma.map((sg, i) => sets[i].map((t, a) => `${t} ${f2(sg[a])}`).join(', ')).join(' | ')}`,
    );
  }
  const k = ctx.k;
  const prob = (x) => {
    let pr = 1;
    for (let j = 0; j < k; j++) pr *= sol.sigma[j][sol.prof[x * k + j]];
    return pr;
  };
  // Победитель при одних Пустышках (профиль 0) и вероятности исходов.
  let changed = 0;
  let ruler = 0;
  let none = 0;
  const pw = new Array(k).fill(0);
  for (let x = 0; x < sol.total; x++) {
    const pr = prob(x);
    if (pr === 0) continue;
    for (const [w, plain, q] of [
      [sol.win[x], sol.win[0], 1 - RULER_AMB],
      [sol.win1[x], sol.win1[0], RULER_AMB],
    ]) {
      if (q === 0) continue;
      if (w !== plain) changed += pr * q;
      if (w === -1) ruler += pr * q;
      else if (w === -2) none += pr * q;
      else if (w >= 0) pw[w] += pr * q;
    }
  }
  acc.rulerWins += ruler;
  acc.noWinner += none;
  if (k === 1) acc.rulerSolo += ruler;
  for (let i = 0; i < k; i++) acc.seatWins[parts[i]] += pw[i];
  for (let i = 0; i < k; i++) {
    const opp = Math.max(ctx.rulerS, ...ctx.here.filter((_, j) => j !== i));
    const g = Math.max(-2, Math.min(4, opp - ctx.here[i]));
    acc.gap[g] ??= [0, 0];
    acc.gap[g][0] += pw[i];
    acc.gap[g][1]++;
    sets[i].forEach((t, a) => {
      acc.useByRegion[r][t] = (acc.useByRegion[r][t] ?? 0) + sol.sigma[i][a];
      if (k >= 2) acc.useContested[t] = (acc.useContested[t] ?? 0) + sol.sigma[i][a];
    });
  }
  if (k === 1) {
    acc.solo++;
    const m = playerMetrics(sol, 0);
    if (m.relevant) acc.soloRelevant++;
    if (sets[0][sol.sigma[0].indexOf(1)] !== 'blank') acc.soloSpecial++;
    return;
  }
  acc.contested++;
  acc.changed += changed;
  if (process.env.EXAMPLES && k === 2) {
    // Пример для документа: силы, запас, рука и смесь жетонов в равновесии.
    const ms = [0, 1].map((i) => playerMetrics(sol, i));
    const voi = ms[0].voi + ms[1].voi;
    const who = (i) =>
      `сила ${ctx.here[i]}, сила рабочих в других регионах ${ctx.fought[i] + ctx.ahead[i].reduce((a, b) => a + b, 0)}`;
    const mix = (i) =>
      sets[i]
        .map((t, a) => [TOKENS[t].name, sol.sigma[i][a]])
        .filter(([, q]) => q > 0.04)
        .map(([n, q]) => `${n} ${(100 * q).toFixed(0)} %`)
        .join(', ');
    acc.examples.push({
      voi,
      text: `${REGION_NAME[r]}, Правитель ${ctx.rulerS}. Игрок А: ${who(0)} → ${mix(0)}. Игрок Б: ${who(1)} → ${mix(1)}. Победа: А ${(100 * pw[0]).toFixed(0)} %, Б ${(100 * pw[1]).toFixed(0)} %, Правитель ${(100 * ruler).toFixed(0)} %`,
    });
  }
  if (sets.some((s) => s.length === 1)) acc.emptyHand++;
  for (let i = 0; i < k; i++) {
    if (sets[i].length < 2) continue;
    const m = playerMetrics(sol, i);
    acc.choosers++;
    if (!m.relevant) acc.irrelevant++;
    else if (m.dominant >= 0) {
      if (sets[i][m.dominant] === 'blank') acc.domBlank++;
      else acc.domSpecial++;
    }
    acc.voi += m.voi;
    acc.stakes += m.stakes;
    acc.options += m.options;
    if (m.relevant && m.dominant < 0) {
      acc.realVoi += m.voi;
      acc.realOptions += m.options;
    }
  }
}

// ---------- Прогон набора ----------
function makeSetup(def) {
  const seat = Array.from({ length: N }, (_, p) => def.seats?.[p] ?? def.tokens);
  return { seat, blanks: def.blanks ?? Infinity };
}

function learnH(setup) {
  let H = {};
  const cycles = CYCLES.slice();
  for (let pass = 0; pass < PASSES; pass++) {
    rngState = 1000 + pass;
    const acc = newAcc();
    const sample = [];
    for (let c = 0; c < Math.min(LEARN, cycles.length); c++)
      sample.push(cycles[Math.floor(rnd() * cycles.length)]);
    for (const cyc of sample) runCycle(cyc, setup, H, 'learn', acc);
    const next = {};
    for (const [t, st] of Object.entries(acc.learn)) {
      next[t] = new Array(M_MAX).fill(0);
      for (let m = 1; m < M_MAX; m++) {
        const d = st.cnt[m - 1] >= 5 ? st.sum[m - 1] / st.cnt[m - 1] : 0;
        next[t][m] = next[t][m - 1] + Math.max(0, d);
      }
      if (H[t]) next[t] = next[t].map((v, m) => 0.5 * v + 0.5 * H[t][m]);
    }
    H = next;
  }
  return H;
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)} %` : '—');
const f2 = (x) => x.toFixed(2);

function run(name, def) {
  const setup = makeSetup(def);
  // HDIR: кэш выученных цен жетонов, чтобы перепроверять раскладки без обучения.
  const hFile = process.env.HDIR ? `${process.env.HDIR}/${name.split(' ')[0]}.json` : '';
  const H = hFile && existsSync(hFile) ? JSON.parse(readFileSync(hFile, 'utf8')) : learnH(setup);
  if (hFile) {
    mkdirSync(process.env.HDIR, { recursive: true });
    writeFileSync(hFile, JSON.stringify(H));
  }
  if (process.env.ONLYLAYOUTS) {
    console.log(`
## ${name}`);
    layouts(setup, H);
    return newAcc();
  }
  rngState = 777;
  const acc = newAcc();
  for (const cyc of CYCLES) {
    runCycle(cyc, setup, H, 'eval', acc);
    acc.cycles++;
  }
  const c = acc.choosers || 1;
  console.log(`\n## ${name}`);
  console.log(
    `Боёв: ${acc.battles}; с соперниками ${pct(acc.contested, acc.battles)}, один против Правителя ${pct(acc.solo, acc.battles)}. Правитель побеждает: ${pct(acc.rulerWins, acc.battles)} (в боях один на один — ${pct(acc.rulerSolo, acc.solo)}); без победителя: ${pct(acc.noWinner, acc.battles)}`,
  );
  const real = c - acc.domSpecial - acc.domBlank - acc.irrelevant;
  console.log(
    `Бои с соперниками, на игрока с выбором: НАСТОЯЩИЙ ВЫБОР ${pct(real, c)} (${f2(real / (acc.cycles * N))} за цикл); «100 % правильный» особый жетон ${pct(acc.domSpecial, c)}, очевидно копить ${pct(acc.domBlank, c)}, жетон ни на что не влияет ${pct(acc.irrelevant, c)}`,
  );
  console.log(
    `ТАКТИКА: ценность чтения соперника ${f2(acc.voi / c)}; цена ошибки ${f2(acc.stakes / c)}; реальных вариантов ${f2(acc.options / c)}; жетоны меняют исход боя в ${pct(acc.changed, acc.contested)}`,
  );
  console.log(
    `  когда выбор настоящий: ценность чтения ${f2(acc.realVoi / Math.max(1, real))}, вариантов ${f2(acc.realOptions / Math.max(1, real))}; у кого-то из участников рука пуста (только Пустышка) в ${pct(acc.emptyHand, acc.contested)} боёв`,
  );
  console.log(
    `Один против Правителя: жетон что-то решает в ${pct(acc.soloRelevant, acc.solo)}, особый жетон кладут в ${pct(acc.soloSpecial, acc.solo)}`,
  );
  const gaps = Object.keys(acc.gap)
    .map(Number)
    .sort((a, b) => a - b)
    .map((g) => `${g}: ${pct(acc.gap[g][0], acc.gap[g][1])}`);
  console.log(`Победы по разрыву до сильнейшего (с Правителем): ${gaps.join(', ')}`);
  const totalUse = {};
  for (const seat of acc.usedCycle)
    for (const [t, n] of Object.entries(seat)) totalUse[t] = (totalUse[t] ?? 0) + n;
  const perCycle = Object.entries(totalUse)
    .filter(([t]) => t !== 'blank')
    .map(([t, n]) => `${TOKENS[t].name} ${f2(n / (acc.cycles * N))}`)
    .join(', ');
  console.log(`Особых жетонов за цикл на игрока: ${perCycle}`);
  const share = (obj) => {
    const tot = Object.values(obj).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(obj)
      .sort((a, b) => b[1] - a[1])
      .map(([t, n]) => `${TOKENS[t].name} ${pct(n, tot)}`)
      .join(', ');
  };
  console.log(`Доли жетонов в боях с соперниками: ${share(acc.useContested)}`);
  acc.useByRegion.forEach((u, r) => console.log(`  ${REGION_NAME[r]}: ${share(u)}`));
  const val = Object.entries(H)
    .map(([t, h]) => `${TOKENS[t].name} ${f2(h[4])}`)
    .join(', ');
  console.log(`Ценность жетона в начале цикла (≈ побед за цикл при 4 боях впереди): ${val}`);
  if (process.env.EXAMPLES) {
    const seen = new Set();
    const top = acc.examples.sort((a, b) => b.voi - a.voi);
    let shown = 0;
    for (const e of top) {
      const key = e.text.slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      console.log(`  пример (чтение ${f2(e.voi)}): ${e.text}`);
      if (++shown >= Number(process.env.EXAMPLES)) break;
    }
  }
  if (process.env.LAYOUTS) layouts(setup, H);
  if (SEATS) {
    const w = acc.seatWins.map((x) => x / acc.cycles);
    const tot = w.reduce((a, b) => a + b, 0);
    const rel = w.map((x) => x - (tot - x) * REL);
    console.log(
      `По креслам за цикл: побед ${w.map(f2).join(' / ')}; перевес над соперниками ${rel.map(f2).join(' / ')}`,
    );
  }
  return acc;
}

// ---------- Раскладки автора 11.12: бой троих с заданными силами ----------
// Запас у каждого — по 1 силы в двух других регионах. Правителя в этом бою нет (LRULER),
// в других регионах у него 2. Цена жетона — его ценность при LM боях впереди в цикле.
const LAYOUTS = [
  [3, 1, 2],
  [2, 2, 2],
  [4, 0, 2],
  [3, 0, 1],
  [2, 1, 2],
  [3, 1, 4],
];
const LAYOUT_M = Number(process.env.LM ?? 2);
const LITER = Number(process.env.LITER ?? 30000);

function layoutBoard(sts, r) {
  const W = [];
  const extra = [];
  const ghost = [];
  for (let p = 0; p < N; p++) {
    W.push([[], [], []]);
    extra.push([0, 0, 0]);
    ghost.push([false, false, false]);
    W[p][r] = Array.from({ length: sts[p] }, () => ({ s: 1, c: true }));
    ghost[p][r] = sts[p] === 0;
    // LRES: рабочих силы 1 у каждого игрока в каждом из двух других регионов (запас Подкрепления — вдвое больше).
    const res = Number(process.env.LRES ?? 1);
    for (let R = 0; R < 3; R++)
      if (R !== r) {
        W[p][R] = Array.from({ length: res }, () => ({ s: 1, c: true }));
        ghost[p][R] = res === 0;
      }
  }
  const ruler = [2, 2, 2];
  ruler[r] = Number(process.env.LRULER ?? 0);
  return { W, extra, ghost, ruler, start: r };
}

function layouts(setup, H) {
  if (N !== 3) return;
  LOST_H = H;
  CUR_SEAT = setup.seat.flat();
  for (const [r, label] of [
    [0, 'Лес'],
    [2, 'Город'],
  ]) {
    console.log(`### Раскладки, ${label}; жетонам осталось боёв в цикле: ${LAYOUT_M}`);
    const sum = { n: 0, dom: 0, blank: 0, irr: 0, voi: 0, options: 0, regret: 0, pure: 0 };
    for (const sts of LAYOUTS) {
      const parts = [0, 1, 2];
      const ctx = makeCtx(layoutBoard(sts, r), r, parts);
      const sets = parts.map((p) => [
        'blank',
        ...new Set(
          setup.seat[p]
            .flatMap((t) => TOKENS[t].alts ?? [t])
            .filter((t) => !(r === 2 && TOKENS[t].move === 'retreat')),
        ),
      ]);
      const costs = sets.map((st) =>
        st.map((t) => (t === 'blank' ? 0 : EPS + (H[slotOf(t)]?.[LAYOUT_M] ?? 0))),
      );
      const sol = solve(ctx, sets, costs, LITER);
      const pw = [0, 0, 0];
      let none = 0;
      for (let x = 0; x < sol.total; x++) {
        let pr = 1;
        for (let j = 0; j < 3; j++) pr *= sol.sigma[j][sol.prof[x * 3 + j]];
        if (sol.win[x] >= 0) pw[sol.win[x]] += pr;
        else none += pr;
      }
      const cells = parts.map((i) => {
        const m = playerMetrics(sol, i);
        sum.n++;
        sum.voi += m.voi;
        sum.options += m.options;
        sum.regret = Math.max(sum.regret, m.regret);
        if (Math.max(...sol.sigma[i]) >= 0.9) sum.pure++;
        let tag = '';
        if (!m.relevant) {
          sum.irr++;
          tag = ' [не влияет]';
        } else if (m.dominant === 0) {
          sum.blank++;
          tag = ' [копить]';
        } else if (m.dominant > 0) {
          sum.dom++;
          tag = ' [100 %]';
        }
        const mix = sets[i]
          .map((t, a) => [TOKENS[t].name, sol.sigma[i][a]])
          .filter(([, q]) => q >= 0.05)
          .sort((a, b) => b[1] - a[1])
          .map(([n, q]) => `${n} ${(100 * q).toFixed(0)}`)
          .join(', ');
        if (m.regret > 0.02) tag += ` [отклонение +${m.regret.toFixed(2)}]`;
        return `(${sts[i]}) ${mix} → ${(100 * pw[i]).toFixed(0)} %${tag}`;
      });
      console.log(
        `  ${sts.join('-')}: ${cells.join(' | ')} | нет победителя ${(100 * none).toFixed(0)} %`,
      );
    }
    const real = sum.n - sum.dom - sum.blank - sum.irr;
    console.log(
      `  ИТОГ ${label}: настоящий выбор ${real} из ${sum.n}; «100 % правильный» ${sum.dom}, копить ${sum.blank}, не влияет ${sum.irr}; ценность чтения ${f2(sum.voi / sum.n)}, вариантов ${f2(sum.options / sum.n)}; один жетон ≥ 90 % у ${sum.pure}; выгода отклонения до ${sum.regret.toFixed(3)}`,
    );
  }
}

// Самопроверка правил схемы 11.12 (CHECK=1): раскладка 3-1-2 в Городе, −2 — нет победителя.
if (process.env.CHECK && N === 3) {
  const ctx = makeCtx(layoutBoard([3, 1, 2], 2), 2, [0, 1, 2]);
  const cases = [
    [['p3burn', 'blank', 'p1'], -2], // +3 гаснет от чужого +1: 3–1–3
    [['p3burn', 'blank', 'blank'], 0], // +3 работает: 6–1–2
    [['p2burn', 'blank', 'p2burn'], 0], // два +2 гасят друг друга: 3–1–2
    [['p3catch', 'ambushTake', 'blank'], 1], // Засада забирает +3: 3–4–2
    [['p1', 'ambushTake', 'blank'], 0], // +1 не ловится, Засада промахнулась и выбыла
    [['p3both', 'ambushTake', 'p1'], -2], // +3 сгорел, забирать нечего: 3–1–3
    [['reinforceAll', 'ambushTake', 'p2catch'], 1], // Засада ловит и Подкрепление, и +2: 3–5–2
    [['u3', 'blank', 'blank'], 0], // лидеру +3 отстающего не даёт ничего: 3–1–2
    [['blank', 'u3', 'blank'], 1], // отстающий: 3–4–2
    [['u3lead1', 'blank', 'p2'], -2], // лидеру +1: 4–1–4
    [['blank', 'blank', 'u3gap2'], 0], // отстаёт на 1, а нужно 2: 3–1–2
    [['blank', 'u3', 'ambushTake'], 2], // Засада забирает +3 отстающего: 3–1–5
    [['p2same', 'blank', 'p2same'], 0], // два +2 гасят друг друга: 3–1–2
    [['ambushTake', 'packAll', 'blank'], 1], // Засада не ловит такое Подкрепление и выбывает: —, 3, 2
    [['ambushMinus2', 'blank', 'blank'], 2], // промах −2: 1–1–2, побеждает третий
    [['blank', 'reinforceAll', 'ambushGone2'], 0], // поймал: 3–1–2, засаднику ничего (с передачей было бы 3–1–4)
    [['blank', 'reinforceTemp', 'blank'], -2], // запас 2 на бой: 3–3–2
    [['blank', 'reinforceTemp', 'ambushMinus2'], 2], // Засада забирает его: 3–1–4
    [['ambushTake', 'counterAmb2', 'blank'], 1], // Контрзасада: засадник выбыл, 1 + 2 = 3 против 2
    [['p2same', 'u3gap2free', 'blank'], 0], // +3 не гасит +2: 5–4–2
    [['blank', 'reinforceAll', 'ambushCatch3'], 2], // поймала: 3–1–5
    [['blank', 'blank', 'ambushCatch3'], -2], // ловить некого, только +1: 3–1–3, ничья
    [['blank', 'p2under', 'blank'], 1], // отстающему +3: 3–4–2
    [['p2under', 'blank', 'blank'], 0], // лидеру +2: 5–1–2
    [['p2under', 'p2under', 'blank'], 0], // гасят друг друга: 3–1–2
    [['blank', 'u3gap2free', 'p2same'], -2], // отстающий на 2: 3–4–4
  ];
  for (const [acts, want] of cases) {
    const got = evalProfile(ctx, acts, [0, 0, 0]).winner;
    if (got !== want) throw new Error(`${acts.join(' + ')}: победитель ${got}, ждали ${want}`);
  }
  console.log(`самопроверка: ${cases.length} случаев верны`);
}

const names = Object.keys(SETS).filter(
  (n) => ONLY.length === 0 || ONLY.some((o) => n.startsWith(o)),
);
console.log(`# Данные: ${N} игрока, ${CYCLES.length} циклов по 2 раунда; TAU=${TAU}`);
for (const n of names) run(n, SETS[n]);
