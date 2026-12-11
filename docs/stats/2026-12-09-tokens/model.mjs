// Модель одного боя трёх игроков «в вакууме»: силы 0–4 у каждого, все жетоны в руке,
// жетоны кладутся закрыто и одновременно. Для каждой расстановки сил считаем:
//  - есть ли у игрока «100 % правильный» жетон (лучший ответ на любые жетоны соперников);
//  - бывает ли выбор жетона вообще не важен;
//  - равновесие смешанных стратегий (regret matching) — насколько оно «чистое».
// Запуск: node docs/stats/2026-12-09-tokens/model.mjs
//
// Полезность игрока за один бой (условные очки):
//  W — победа в бою (+1 влияние и +1 на выбор); A — бонус Засады / Доминации;
//  уход Отступлением — ALPHA за каждую единицу силы, которая пригодится в другом регионе;
//  Подкрепление ослабляет другой регион — BETA за каждого пришедшего рабочего.
const W = 2;
const A = Number(process.env.A ?? 1);
const ALPHA = Number(process.env.ALPHA ?? 0.5);
const BETA = Number(process.env.BETA ?? 0.5);
const MAX_S = 4;
const GAME_WORKERS = 3;
const TIE_UNDERDOG = process.env.TIE === 'underdog';
const ITER = 3000;
const SHOW = (process.env.SHOW ?? '').split(',');

// Жетон: str — к силе; retreat/reinforce — манёвр; ambush — отменяет манёвры соперников;
// defense — отменяет Резню соперников (+1, если отменил); domination — отменяет их Отступление, +A при победе.
// ambushPunishStr — сила жетона пропадает, если против него сыграна Засада (вариант).
const T = {
  decoy: { name: 'Приманка' },
  attack: { name: 'Атака', str: 1 },
  massacre: { name: 'Резня', str: 2 },
  defense: { name: 'Защита', defense: true },
  domination: { name: 'Доминация', domination: true },
  retreat: { name: 'Отступление', retreat: true },
  reinforce1: { name: 'Подкрепление+1', reinforce: 1 },
  reinforce2: { name: 'Подкрепление+2', reinforce: 2 },
  ambush: { name: 'Засада', ambush: true },
  // Вариант: Натиск +2, но «ловится» Засадой — тогда он не даёт силы.
  charge: { name: 'Натиск+2 (ловится Засадой)', str: 2, caughtByAmbush: true },
  charge3: { name: 'Натиск+3 (ловится Засадой)', str: 3, caughtByAmbush: true },
  underdog3: { name: 'Отчаяние+3 (только при отставании на 2+)', underdog: 3 },
  underdog3c: {
    name: 'Отчаяние+3 (при отставании 2+, ловится Засадой)',
    underdog: 3,
    caughtByAmbush: true,
  },
  underdogGap1: { name: 'Отчаяние: +(разрыв+1)', underdogScale: 1 },
  underdogGap1min2: {
    name: 'Отчаяние: +(разрыв+1) при разрыве 2+',
    underdogScale: 1,
    underdogMin: 2,
  },
  reinforceAll: { name: 'Подкрепление (все остальные рабочие)', reinforceAll: true },
  underdog2gap1: { name: 'Отчаяние +2 при разрыве 1+', underdog: 2, underdogFrom: 1 },
  attackUnderdog: { name: 'Атака (+2 отстающему, +1 остальным)', str: 1, underdogBonus: 1 },
  feint: { name: 'Финт', str: 1, feint: true },
  bribe: { name: 'Подкуп', bribe: 2 },
  ambushStrike: {
    name: 'Засада (поймал — +2 к силе, промах — не дерёшься)',
    ambush: true,
    sitsOut: true,
    hitStr: 2,
  },
  ambushTake: {
    name: 'Засада (поймал — сила пойманных твоя, промах — не дерёшься)',
    ambush: true,
    sitsOut: true,
    takeStr: true,
  },
  massacreMutual: { name: 'Резня +2 (отменяется другой Резнёй)', str: 2, mutual: true },
  massacreMutualCaught: {
    name: 'Резня +2 (отменяется Резнёй, ловится Засадой)',
    str: 2,
    mutual: true,
    caughtByAmbush: true,
  },
  ambushTakeMutual: {
    name: 'Засада (сила пойманных; две Засады срывают друг друга)',
    ambush: true,
    sitsOut: true,
    takeStr: true,
    mutualAmbush: true,
  },
  mirror: { name: 'Зеркало (копия жетона сильнейшего)' },
  feint0: { name: 'Финт (без силы)', feint: true },
  bribe3: { name: 'Подкуп −3', bribe: 3 },
  mercs: { name: 'Наёмники', str: 2, cost: 0.5 },
  ambushLight: { name: 'Засада (впустую — не дерёшься)', ambush: true, sitsOut: true },
  underdogGap0: { name: 'Отчаяние: +разрыв', underdogScale: 0 },
  underdog2: { name: 'Отчаяние+2 (только при отставании на 2+)', underdog: 2 },
  massacre3: { name: 'Резня+3 (без риска)', str: 3 },
  allIn3: { name: 'Ва-банк+3 (проиграл — −1 влияние)', str: 3, loseStake: -1 },
  allIn2: { name: 'Ва-банк+2 (проиграл — −1 влияние)', str: 2, loseStake: -1 },
  allIn3c: {
    name: 'Ва-банк+3 (проиграл — −1, ловится Засадой)',
    str: 3,
    loseStake: -1,
    caughtByAmbush: true,
  },
  attackCaught: { name: 'Атака+1 (ловится Засадой)', str: 1, caughtByAmbush: true },
  // Засада с ценой: если никого не поймала — засадник в бою не участвует (сидел в засаде).
  ambushCostly: { name: 'Засада (впустую — не дерёшься)', ambush: true, sitsOut: true },
  // Засада с ценой: если никого не поймала — бой для засадника идёт с силой −1.
  ambushPay: {
    name: 'Засада (впустую — −1 влияние, не дерёшься)',
    ambush: true,
    sitsOut: true,
    whiffPay: -1,
  },
  ambushPayFight: { name: 'Засада (впустую — −1 влияние)', ambush: true, whiffPay: -1 },
  ambushMinus: { name: 'Засада (впустую — сила −1)', ambush: true, whiffStr: -1 },
};

const VARIANTS = {
  'V0 текущий v3': ['decoy', 'attack', 'massacre', 'defense', 'domination', 'retreat'],
  'V1 моё предложение': ['attack', 'massacre', 'retreat', 'reinforce1', 'ambush'],
  'V2 без Резни, Подкрепление +2': ['attack', 'retreat', 'reinforce2', 'ambush'],
  'V3 Натиск ловится Засадой': ['charge', 'retreat', 'reinforce1', 'ambush'],
  'V4 Атака и Натиск ловятся Засадой': [
    'attackCaught',
    'charge',
    'retreat',
    'reinforce2',
    'ambush',
  ],
  'V5 Засада впустую — не дерёшься, Подкр. +2': ['attack', 'retreat', 'reinforce2', 'ambushCostly'],
  'V6 Засада впустую — не дерёшься, Подкр. +1': ['attack', 'retreat', 'reinforce1', 'ambushCostly'],
  'V7 Засада впустую — сила −1, Подкр. +2': ['attack', 'retreat', 'reinforce2', 'ambushMinus'],
  'V8 V5 + Резня': ['attack', 'massacre', 'retreat', 'reinforce2', 'ambushCostly'],
  'V10 Засада впустую — −1 влияние и не дерёшься': ['attack', 'retreat', 'reinforce2', 'ambushPay'],
  'V11 Засада впустую — −1 влияние, дерёшься': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPayFight',
  ],
  'V12 V11 + Приманка': ['decoy', 'attack', 'retreat', 'reinforce2', 'ambushPayFight'],
  'V14 V10 + Натиск+2 (ловится Засадой)': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'charge',
  ],
  'V15 V10 + Натиск+3 (ловится Засадой)': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'charge3',
  ],
  'V16 V10 + Резня+3 без риска': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'massacre3'],
  'V17 V10 + Ва-банк+3': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'allIn3'],
  'V18 V10 + Ва-банк+2': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'allIn2'],
  'V19 V10 + Ва-банк+3 (ловится Засадой)': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'allIn3c',
  ],
  'V20 V10 + Отчаяние+3': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'underdog3'],
  'V21 V10 + Отчаяние+3 (ловится Засадой)': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'underdog3c',
  ],
  'V22 V10 + Отчаяние+2': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'underdog2'],
  'V23 V10 + Ва-банк+2 + Отчаяние+3': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'allIn2',
    'underdog3',
  ],
  'V24 V10 + Отчаяние +(разрыв+1)': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'underdogGap1',
  ],
  'V25 V10 + Отчаяние +разрыв': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'underdogGap0'],
  'V26 V10 + Отчаяние +(разрыв+1) при 2+': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'underdogGap1min2',
  ],
  'V27 Подкрепление без лимита': ['attack', 'retreat', 'reinforceAll', 'ambushPay'],
  'V28 V27 + Отчаяние +2 при разрыве 1+': [
    'attack',
    'retreat',
    'reinforceAll',
    'ambushPay',
    'underdog2gap1',
  ],
  'V29 Атака +2 отстающему': ['attackUnderdog', 'retreat', 'reinforce2', 'ambushPay'],
  'V30 V27 + Атака +2 отстающему': ['attackUnderdog', 'retreat', 'reinforceAll', 'ambushPay'],
  'V31 V10 + Отчаяние +2 при разрыве 1+': [
    'attack',
    'retreat',
    'reinforce2',
    'ambushPay',
    'underdog2gap1',
  ],
  'V32 Подкрепление без лимита + Отчаяние +разрыв': [
    'attack',
    'retreat',
    'reinforceAll',
    'ambushPay',
    'underdogGap0',
  ],
  'V33 Подкрепление без лимита + Отчаяние +(разрыв+1) при 2+': [
    'attack',
    'retreat',
    'reinforceAll',
    'ambushPay',
    'underdogGap1min2',
  ],
  'V34 Подкрепление (резерв) + Отчаяние +3 при 2+': [
    'attack',
    'retreat',
    'reinforceAll',
    'ambushPay',
    'underdog3',
  ],
  'V35 Подкрепление без лимита + Ва-банк+2': [
    'attack',
    'retreat',
    'reinforceAll',
    'ambushPay',
    'allIn2',
  ],
  'V36 Подкрепление без лимита + Ва-банк+3': [
    'attack',
    'retreat',
    'reinforceAll',
    'ambushPay',
    'allIn3',
  ],
  'V37 V35 без Атаки': ['retreat', 'reinforceAll', 'ambushPay', 'allIn2'],
  'V38 V18 + Отчаяние+3': ['attack', 'retreat', 'reinforce2', 'ambushPay', 'allIn2', 'underdog3'],
  'V39 V35 + Отчаяние+3': ['attack', 'retreat', 'reinforceAll', 'ambushPay', 'allIn2', 'underdog3'],
  'S1 Отступление, Призыв, Засада, Финт': ['retreat', 'reinforce2', 'ambushPay', 'feint'],
  'S1b S1, Засада впустую без штрафа': ['retreat', 'reinforce2', 'ambushLight', 'feint'],
  'S2 S1 + Подкуп': ['retreat', 'reinforce2', 'ambushPay', 'feint', 'bribe'],
  'S3 S1 + Наёмники': ['retreat', 'reinforce2', 'ambushPay', 'feint', 'mercs'],
  'S4 S1 + Подкуп + Наёмники': ['retreat', 'reinforce2', 'ambushPay', 'feint', 'bribe', 'mercs'],
  'S5 Призыв без лимита, Засада, Отступление, Финт, Подкуп': [
    'retreat',
    'reinforceAll',
    'ambushPay',
    'feint',
    'bribe',
  ],
  'S6 S2b: Засада без штрафа + Подкуп': ['retreat', 'reinforce2', 'ambushLight', 'feint', 'bribe'],
  'S7 S5, Финт без силы': ['retreat', 'reinforceAll', 'ambushPay', 'feint0', 'bribe'],
  'S8 S7 + Подкуп −3': ['retreat', 'reinforceAll', 'ambushPay', 'feint0', 'bribe3'],
  'S9 S5 + Подкуп −3': ['retreat', 'reinforceAll', 'ambushPay', 'feint', 'bribe3'],
  'S10 S7 Призыв +2': ['retreat', 'reinforce2', 'ambushPay', 'feint0', 'bribe'],
  'C1 Отступление, Призыв, Засада, Финт, Подкуп': [
    'retreat',
    'reinforceAll',
    'ambushLight',
    'feint0',
    'bribe3',
  ],
  'C2 C1 без Финта': ['retreat', 'reinforceAll', 'ambushLight', 'bribe3'],
  'C3 C1 без Подкупа': ['retreat', 'reinforceAll', 'ambushLight', 'feint0'],
  'C4 C1, Атака вместо Финта': ['retreat', 'reinforceAll', 'ambushLight', 'attack', 'bribe3'],
  'C5 C1 + Атака': ['retreat', 'reinforceAll', 'ambushLight', 'feint0', 'bribe3', 'attack'],
  'C6 C1, Призыв +2': ['retreat', 'reinforce2', 'ambushLight', 'feint0', 'bribe3'],
  'D1 Отступление, Призыв, Засада+2, Финт, Подкуп': [
    'retreat',
    'reinforceAll',
    'ambushStrike',
    'feint0',
    'bribe3',
  ],
  'D2 D1 без Финта': ['retreat', 'reinforceAll', 'ambushStrike', 'bribe3'],
  'D3 D1 без Подкупа': ['retreat', 'reinforceAll', 'ambushStrike', 'feint0'],
  'D4 Засада забирает силу пойманных': [
    'retreat',
    'reinforceAll',
    'ambushTake',
    'feint0',
    'bribe3',
  ],
  'D5 D4 без Финта': ['retreat', 'reinforceAll', 'ambushTake', 'bribe3'],
  'D6 только три: Отступление, Призыв, Засада+2': ['retreat', 'reinforceAll', 'ambushStrike'],
  'E1 автор: Засада (промах — не дерёшься), Отступление, Призыв, Атака, Резня': [
    'ambushLight',
    'retreat',
    'reinforceAll',
    'attack',
    'massacreMutual',
  ],
  'E2 автор, Засада забирает силу пойманных': [
    'ambushTake',
    'retreat',
    'reinforceAll',
    'attack',
    'massacreMutual',
  ],
  'E3 автор, Засада +2 при поимке': [
    'ambushStrike',
    'retreat',
    'reinforceAll',
    'attack',
    'massacreMutual',
  ],
  'E4 автор + Зеркало': [
    'ambushTake',
    'retreat',
    'reinforceAll',
    'attack',
    'massacreMutual',
    'mirror',
  ],
  'E5 автор, Зеркало вместо Атаки': [
    'ambushTake',
    'retreat',
    'reinforceAll',
    'massacreMutual',
    'mirror',
  ],
  'E6 автор, Резня ловится Засадой': [
    'ambushTake',
    'retreat',
    'reinforceAll',
    'attack',
    'massacreMutualCaught',
  ],
  'E7 E6 + Засады срывают друг друга': [
    'ambushTakeMutual',
    'retreat',
    'reinforceAll',
    'attack',
    'massacreMutualCaught',
  ],
  'F1 D4 + Атака': ['retreat', 'reinforceAll', 'ambushTake', 'feint0', 'bribe3', 'attack'],
  'F2 D4 + Резня (взаимная отмена)': [
    'retreat',
    'reinforceAll',
    'ambushTake',
    'feint0',
    'bribe3',
    'massacreMutual',
  ],
  'F3 D4 + Атака + Резня': [
    'retreat',
    'reinforceAll',
    'ambushTake',
    'feint0',
    'bribe3',
    'attack',
    'massacreMutual',
  ],
  'V13 V10 + Резня': ['attack', 'massacre', 'retreat', 'reinforce2', 'ambushPay'],
  'V9 V5 без Атаки': ['retreat', 'reinforce2', 'ambushCostly', 'decoy'],
};

function resolve(s, acts0) {
  const n = s.length;
  // Зеркало (как «Морф» в Cosmic Encounter): копирует жетон сильнейшего соперника (по силе до жетонов).
  const acts = acts0.map((a, i) => {
    if (a !== 'mirror') return a;
    let best = -1;
    let pick = 'decoy';
    for (let j = 0; j < n; j++)
      if (j !== i && s[j] > best && acts0[j] !== 'mirror') {
        best = s[j];
        pick = acts0[j];
      }
    return pick;
  });
  const tok = acts.map((a) => T[a]);
  const pay = new Array(n).fill(0);
  const str = s.slice();
  const inBattle = new Array(n).fill(true);
  const others = (i) => [...Array(n).keys()].filter((j) => j !== i);

  // Засада: отменяет манёвры соперников; если что-то отменила — бонус.
  const moveCancelled = new Array(n).fill(false);
  const strCaught = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (!tok[i].ambush) continue;
    if (tok[i].mutualAmbush && others(i).some((j) => tok[j].ambush)) {
      if (tok[i].sitsOut) inBattle[i] = false;
      continue;
    }
    const feinters = others(i).filter((j) => tok[j].feint);
    if (feinters.length) {
      // Засада наткнулась на Финт: сорвана, засадник как промахнулся, финтующие +A.
      feinters.forEach((j) => (pay[j] += A));
      if (tok[i].whiffPay) pay[i] += tok[i].whiffPay;
      if (tok[i].sitsOut) inBattle[i] = false;
      continue;
    }
    let hit = false;
    for (const j of others(i)) {
      if (tok[j].retreat || tok[j].reinforce || tok[j].reinforceAll) {
        moveCancelled[j] = true;
        hit = true;
      }
      if (tok[j].caughtByAmbush) {
        strCaught[j] = true;
        hit = true;
      }
    }
    if (hit) {
      pay[i] += A;
      if (tok[i].hitStr) str[i] += tok[i].hitStr;
      if (tok[i].takeStr)
        for (const j of others(i))
          if (moveCancelled[j])
            str[i] += tok[j].reinforceAll ? (RES ? RES[j] : 0) : (tok[j].reinforce ?? s[j]);
    } else {
      if (tok[i].whiffPay) pay[i] += tok[i].whiffPay;
      if (tok[i].sitsOut) inBattle[i] = false;
      if (tok[i].whiffStr) str[i] += tok[i].whiffStr;
    }
  }
  // Доминация отменяет Отступление соперников (те остаются в бою).
  const retreatBlocked = new Array(n).fill(false);
  for (let i = 0; i < n; i++)
    if (tok[i].domination) for (const j of others(i)) if (tok[j].retreat) retreatBlocked[j] = true;
  // Защита отменяет Резню соперников.
  const massacreCancelled = new Array(n).fill(false);
  const bribed = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (!tok[i].defense) continue;
    let hit = false;
    for (const j of others(i))
      if (acts[j] === 'massacre') {
        massacreCancelled[j] = true;
        hit = true;
      }
    if (hit) str[i] += 1;
  }

  for (let i = 0; i < n; i++) {
    const t = tok[i];
    const mutualHit = t.mutual && others(i).some((j) => tok[j].mutual);
    if (t.str && !massacreCancelled[i] && !strCaught[i] && !mutualHit) str[i] += t.str;
    // Отчаяние: работает, только если до жетонов кто-то сильнее тебя на 2+.
    if (t.underdogScale !== undefined) {
      const gap = Math.max(...others(i).map((j) => s[j])) - s[i];
      if (gap >= (t.underdogMin ?? 1)) str[i] += gap + t.underdogScale;
    }
    if (t.underdog && !strCaught[i] && Math.max(...others(i).map((j) => s[j])) - s[i] >= 2)
      str[i] += t.underdog;
    if (t.retreat) {
      if (moveCancelled[i]) {
        inBattle[i] = false; // пойман Засадой: рабочие в госпиталь, ничего не дают
      } else if (!retreatBlocked[i]) {
        inBattle[i] = false;
        pay[i] += ALPHA * s[i];
      }
    }
    if (t.cost) pay[i] -= t.cost;
    if (t.bribe) {
      const top = Math.max(...others(i).map((j) => s[j]));
      if (top > s[i]) for (const j of others(i)) if (s[j] === top) bribed[j] += t.bribe;
    }
    if (t.reinforceAll) {
      // Рабочих у игрока 3; сколько стоит здесь — по силе (не больше 3), остальные приходят.
      // Сила вне боя (резерв): из распределения автора, если задан RESERVE, иначе 3 минус рабочие здесь.
      const extra = RES ? RES[i] : GAME_WORKERS - Math.min(s[i], GAME_WORKERS);
      pay[i] -= BETA * extra;
      if (!moveCancelled[i]) str[i] += extra;
    }
    if (t.reinforce) {
      pay[i] -= BETA * t.reinforce; // другой регион ослаблен в любом случае
      if (!moveCancelled[i]) str[i] += t.reinforce;
    }
  }

  for (let i = 0; i < n; i++) str[i] = Math.max(0, str[i] - bribed[i]);
  let best = -1;
  let winners = [];
  for (let i = 0; i < n; i++) {
    if (!inBattle[i]) continue;
    if (str[i] > best) {
      best = str[i];
      winners = [i];
    } else if (str[i] === best) winners.push(i);
  }
  if (winners.length === 1) {
    const w = winners[0];
    pay[w] += W + (tok[w].domination ? A : 0);
  }
  // Вариант: при равенстве сил побеждает тот, кто до жетонов был слабее (если такой один).
  if (TIE_UNDERDOG && winners.length > 1) {
    const minBase = Math.min(...winners.map((i) => s[i]));
    const low = winners.filter((i) => s[i] === minBase);
    if (low.length === 1) {
      winners = low;
      pay[low[0]] += W + (tok[low[0]].domination ? A : 0);
    }
  }
  const winner = winners.length === 1 ? winners[0] : -1;
  for (let i = 0; i < n; i++)
    if (tok[i].loseStake && inBattle[i] && i !== winner) pay[i] += tok[i].loseStake;
  pay.winner = winner;
  return pay;
}

// Сила вне боя, которую может привести Подкрепление (автор 10.12): предел 5, высокое 4, среднее 2–3.
const RESERVE_DIST = [
  [1, 0.1],
  [2, 0.3],
  [3, 0.3],
  [4, 0.2],
  [5, 0.1],
];
let RES = null;
let seed = 12345;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const drawReserve = () => {
  let x = rnd();
  for (const [v, p] of RESERVE_DIST) {
    if (x < p) return v;
    x -= p;
  }
  return RESERVE_DIST[RESERVE_DIST.length - 1][0];
};
const CASES = [];
if (process.env.RESERVE) {
  // Каждая расстановка сил 0–4 × 3 случайных набора резервов.
  for (let a = 0; a <= MAX_S; a++)
    for (let b = 0; b <= MAX_S; b++)
      for (let c = 0; c <= MAX_S; c++)
        for (let k = 0; k < 3; k++)
          CASES.push({ s: [a, b, c], r: [drawReserve(), drawReserve(), drawReserve()] });
} else {
  for (let a = 0; a <= MAX_S; a++)
    for (let b = 0; b <= MAX_S; b++)
      for (let c = 0; c <= MAX_S; c++) CASES.push({ s: [a, b, c], r: null });
}

function analyse(name, actions) {
  const k = actions.length;
  let dominant = 0;
  let irrelevant = 0;
  let pureEq = 0;
  let closeCases = 0;
  let comebackSum = 0;
  const byGap = {};
  let comebackCount = 0;
  let closePure = 0;
  // Метрики тактики: ценность чтения соперника, цена ошибки, число реальных вариантов.
  let voiSum = 0;
  let stakesSum = 0;
  let optionsSum = 0;
  let closeVoi = 0;
  let closeStakes = 0;
  let closeOptions = 0;
  let cases = 0;
  const usage = new Array(k).fill(0);
  const neverBest = new Array(k).fill(true);
  const examples = [];

  for (const { s, r } of CASES) {
    RES = r;
    // Таблица выигрышей: pay[x][y][z] = [p0, p1, p2].
    const P = [];
    for (let x = 0; x < k; x++) {
      P.push([]);
      for (let y = 0; y < k; y++) {
        P[x].push([]);
        for (let z = 0; z < k; z++) P[x][y].push(resolve(s, [actions[x], actions[y], actions[z]]));
      }
    }
    const u = (i, ai, aj, ak) => {
      // i — игрок, ai — его жетон; aj, ak — жетоны двух других по порядку.
      const idx = [0, 0, 0];
      const o = [0, 1, 2].filter((p) => p !== i);
      idx[i] = ai;
      idx[o[0]] = aj;
      idx[o[1]] = ak;
      return P[idx[0]][idx[1]][idx[2]][i];
    };

    // Доминирование и безразличие для каждого игрока.
    for (let i = 0; i < 3; i++) {
      let allSame = true;
      const bestEverywhere = new Array(k).fill(true);
      for (let aj = 0; aj < k; aj++)
        for (let ak = 0; ak < k; ak++) {
          const v = [...Array(k).keys()].map((x) => u(i, x, aj, ak));
          const m = Math.max(...v);
          if (Math.min(...v) !== m) allSame = false;
          v.forEach((val, x) => {
            if (val < m - 1e-9) bestEverywhere[x] = false;
            else neverBest[x] = false;
          });
        }
      cases++;
      if (allSame) irrelevant++;
      else if (bestEverywhere.some(Boolean)) {
        dominant++;
        if (examples.length < 6)
          examples.push(
            `силы ${s.join('/')}, игрок ${i + 1}: всегда «${T[actions[bestEverywhere.indexOf(true)]].name}»`,
          );
      }
    }

    // Равновесие: regret matching, усреднённые стратегии.
    const reg = [0, 1, 2].map(() => new Array(k).fill(0));
    const sum = [0, 1, 2].map(() => new Array(k).fill(0));
    for (let t = 0; t < ITER; t++) {
      const strat = reg.map((r) => {
        const pos = r.map((x) => Math.max(x, 0));
        const tot = pos.reduce((p, q) => p + q, 0);
        return tot > 0 ? pos.map((x) => x / tot) : new Array(k).fill(1 / k);
      });
      for (let i = 0; i < 3; i++) {
        const o = [0, 1, 2].filter((p) => p !== i);
        const ev = new Array(k).fill(0);
        for (let x = 0; x < k; x++)
          for (let aj = 0; aj < k; aj++)
            for (let ak = 0; ak < k; ak++)
              ev[x] += strat[o[0]][aj] * strat[o[1]][ak] * u(i, x, aj, ak);
        const cur = ev.reduce((p, q, x) => p + q * strat[i][x], 0);
        for (let x = 0; x < k; x++) {
          reg[i][x] += ev[x] - cur;
          sum[i][x] += strat[i][x];
        }
      }
    }
    const avgs = sum.map((row) => {
      const t = row.reduce((p, q) => p + q, 0);
      return row.map((x) => x / t);
    });
    const winP = [0, 0, 0];
    for (let x = 0; x < k; x++)
      for (let y = 0; y < k; y++)
        for (let z = 0; z < k; z++) {
          const w = P[x][y][z].winner;
          if (w >= 0) winP[w] += avgs[0][x] * avgs[1][y] * avgs[2][z];
        }
    for (let i = 0; i < 3; i++) {
      const top = Math.max(...s.filter((_, j) => j !== i));
      const g = top - s[i];
      if (g >= 0) {
        byGap[g] ??= [0, 0];
        byGap[g][0] += winP[i];
        byGap[g][1]++;
      }
      if (top - s[i] >= 2) {
        comebackSum += winP[i];
        comebackCount++;
      }
    }
    for (let i = 0; i < 3; i++) {
      const tot = sum[i].reduce((p, q) => p + q, 0);
      const avg = sum[i].map((x) => x / tot);
      if (Math.max(...avg) > 0.9) pureEq++;
      // Против равновесных стратегий соперников.
      const o = [0, 1, 2].filter((p) => p !== i);
      const ev = new Array(k).fill(0);
      let informed = 0;
      for (let aj = 0; aj < k; aj++)
        for (let ak = 0; ak < k; ak++) {
          const pr = avgs[o[0]][aj] * avgs[o[1]][ak];
          let best = -Infinity;
          for (let x = 0; x < k; x++) {
            const v = u(i, x, aj, ak);
            ev[x] += pr * v;
            if (v > best) best = v;
          }
          informed += pr * best;
        }
      const voi = informed - Math.max(...ev);
      const stakes = Math.max(...ev) - Math.min(...ev);
      // «Реальные варианты»: 2^энтропия стратегии.
      const ent = -avg.reduce((acc, p) => acc + (p > 1e-9 ? p * Math.log2(p) : 0), 0);
      const options = 2 ** ent;
      voiSum += voi;
      stakesSum += stakes;
      optionsSum += options;
      const sortedS = s.slice().sort((p, q) => q - p);
      if (sortedS[0] - sortedS[1] <= 2) {
        closeVoi += voi;
        closeStakes += stakes;
        closeOptions += options;
      }
      if (SHOW.includes(s.join('/')))
        console.log(
          `  ${s.join('/')} игрок ${i + 1}: ${avg
            .map((p, x) =>
              p > 0.02 ? `${T[actions[x]].name.split(' ')[0]} ${(100 * p).toFixed(0)}%` : '',
            )
            .filter(Boolean)
            .join(', ')}`,
        );
      const sorted = s.slice().sort((p, q) => q - p);
      if (sorted[0] - sorted[1] <= 2) {
        closeCases++;
        if (Math.max(...avg) > 0.9) closePure++;
      }
      avg.forEach((p, x) => (usage[x] += p));
    }
  }

  const pct = (x) => `${((100 * x) / cases).toFixed(0)} %`;
  console.log(`\n## ${name}`);
  console.log(`Жетоны: ${actions.map((x) => T[x].name).join(', ')}`);
  console.log(`Есть «100 % правильный» жетон: ${pct(dominant)}`);
  console.log(
    `ТАКТИКА — ценность чтения соперника: ${(voiSum / cases).toFixed(2)} (близкие ${(closeVoi / closeCases).toFixed(2)}); цена ошибки: ${(stakesSum / cases).toFixed(2)} (близкие ${(closeStakes / closeCases).toFixed(2)}); реальных вариантов: ${(optionsSum / cases).toFixed(2)} (близкие ${(closeOptions / closeCases).toFixed(2)})`,
  );
  console.log(`Выбор жетона не важен совсем: ${pct(irrelevant)}`);
  console.log(`Равновесие почти чистое (один жетон > 90 %): ${pct(pureEq)}`);
  console.log(
    `В близких боях (разрыв ≤ 2) равновесие почти чистое: ${((100 * closePure) / closeCases).toFixed(0)} %`,
  );
  console.log(
    `Побед по разрыву с лидером: ${Object.entries(byGap)
      .map(([g, [w, c]]) => `${g}: ${((100 * w) / c).toFixed(0)} %`)
      .join(', ')}`,
  );
  console.log(
    `Отстающий на 2+ выигрывает бой: ${((100 * comebackSum) / comebackCount).toFixed(0)} %`,
  );
  console.log(
    `Доля жетонов в равновесии: ${actions.map((x, i) => `${T[x].name} ${((100 * usage[i]) / cases).toFixed(0)} %`).join(', ')}`,
  );
  const dead = actions.filter((_, i) => neverBest[i]).map((x) => T[x].name);
  if (dead.length) console.log(`Никогда не лучший ответ: ${dead.join(', ')}`);
  examples.forEach((e) => console.log(`  пример: ${e}`));
}

const only = process.argv[2];
for (const [name, acts] of Object.entries(VARIANTS))
  if (!only || name.startsWith(only)) analyse(name, acts);
