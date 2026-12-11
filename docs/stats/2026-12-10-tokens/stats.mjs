// Статистика боёв из партий ботов (данные collect.ts): как бои выглядят сейчас.
// Запуск: node docs/stats/2026-12-10-tokens/stats.mjs <situations.json>
import { readFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const N = data.players;
const REG = ['forest', 'valley', 'city'];
const NAME = { forest: 'Лес', valley: 'Долина', city: 'Город' };
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)} %` : '—');
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const hist = (xs) => {
  const h = {};
  for (const x of xs) h[x] = (h[x] ?? 0) + 1;
  return Object.keys(h)
    .sort((a, b) => a - b)
    .map((k) => `${k}: ${pct(h[k], xs.length)}`)
    .join(', ');
};
const body = (part) => part.ws.reduce((a, [s]) => a + s, 0);

console.log(`# ${N} игрока: ${data.games} партий, ${data.rounds.length} раундов`);

// 1. Участники боя по регионам (снимок перед первым боем раунда).
const partsBy = { forest: [], valley: [], city: [] };
for (const r of data.rounds) for (const reg of REG) partsBy[reg].push(r.regions[reg].parts.length);
console.log('\n## Сколько игроков в бою (0 — боя нет)');
for (const reg of REG) console.log(`${NAME[reg]}: ${hist(partsBy[reg])}`);
const all = REG.flatMap((reg) => partsBy[reg]).filter((k) => k > 0);
console.log(
  `Всего боёв: ${all.length} (${(all.length / data.rounds.length).toFixed(2)} за раунд); в одиночку против Правителя ${pct(all.filter((k) => k === 1).length, all.length)}, двое и больше ${pct(all.filter((k) => k >= 2).length, all.length)}`,
);

// 2. Сколько боёв у игрока за цикл в 2 раунда (жетоны возвращаются каждые 2 раунда).
const perCycle = new Map();
for (const r of data.rounds) {
  for (let p = 0; p < N; p++) {
    const key = `${r.seed}:${Math.floor((r.round - 1) / 2)}:${p}`;
    const n = REG.filter((reg) => r.regions[reg].parts.some((x) => x.p === p)).length;
    perCycle.set(key, (perCycle.get(key) ?? 0) + n);
  }
}
const pc = [...perCycle.values()];
console.log(`\n## Боёв у игрока за цикл (2 раунда): в среднем ${mean(pc).toFixed(2)}; ${hist(pc)}`);

// 3. Разрыв сил и Правитель.
const gaps = [];
const rulerTop = [];
const strengths = [];
for (const r of data.rounds)
  for (const reg of REG) {
    const { ruler, parts } = r.regions[reg];
    if (parts.length === 0) continue;
    const best = Math.max(...parts.map((x) => x.s));
    rulerTop.push(ruler > best ? 1 : ruler === best ? 0.5 : 0);
    for (const x of parts) {
      strengths.push(Math.min(x.s, 8));
      const opp = Math.max(ruler, ...parts.filter((y) => y !== x).map((y) => y.s));
      gaps.push(Math.max(-3, Math.min(5, opp - x.s)));
    }
  }
console.log(`\n## Сила участника до жетонов: ${hist(strengths)}`);
console.log(`Разрыв до сильнейшего соперника или Правителя (+ — ты слабее): ${hist(gaps)}`);
console.log(
  `Правитель сильнее всех игроков в бою: ${pct(rulerTop.filter((x) => x === 1).length, rulerTop.length)}, вровень с лучшим: ${pct(rulerTop.filter((x) => x === 0.5).length, rulerTop.length)}`,
);

// 4. Запас для Подкрепления: рабочие (полная сила профессий) в регионах, где бой уже был / ещё будет.
console.log('\n## Запас для Подкрепления у участника боя (сила своих рабочих в других регионах)');
for (const [i, reg] of REG.entries()) {
  const fought = [];
  const ahead = [];
  for (const r of data.rounds) {
    for (const x of r.regions[reg].parts) {
      let f = 0;
      let a = 0;
      for (const [j, other] of REG.entries()) {
        if (j === i) continue;
        const mine = r.regions[other].parts.find((y) => y.p === x.p);
        if (!mine) continue;
        if (j < i) f += body(mine);
        else a += body(mine);
      }
      fought.push(Math.min(f, 6));
      ahead.push(Math.min(a, 6));
    }
  }
  console.log(
    `${NAME[reg]}: из регионов, где бой уже был — среднее ${mean(fought).toFixed(2)} (${hist(fought)}); из регионов впереди — ${mean(ahead).toFixed(2)}`,
  );
}
const here = [];
for (const r of data.rounds)
  for (const reg of REG) for (const x of r.regions[reg].parts) here.push(Math.min(body(x), 6));
console.log(`Сила своих рабочих в регионе боя (уходят Отступлением): ${hist(here)}`);

// 5. Как боты играют текущим набором (6 жетонов, возврат каждые 2 раунда).
const B = data.battles;
const use = {};
let plays = 0;
let rulerWins = 0;
let none = 0;
let strongestWins = 0;
let contested = 0;
for (const b of B) {
  for (const p of b.plays ?? []) {
    use[p.token] = (use[p.token] ?? 0) + 1;
    plays++;
  }
  if (b.ruler?.wins) rulerWins++;
  else if (b.winner === null) none++;
}
console.log(`\n## Боты сейчас (набор «6 жетонов»): ${B.length} боёв`);
console.log(
  `Жетоны: ${Object.entries(use)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${t} ${pct(n, plays)}`)
    .join(', ')}`,
);
console.log(
  `Правитель побеждает: ${pct(rulerWins, B.length)}; без победителя: ${pct(none, B.length)}`,
);

// Сильнейший до жетонов (по снимку Леса — до любых отступлений) побеждает?
const snap = new Map(data.rounds.map((r) => [`${r.seed}:${r.round}`, r]));
for (const b of B) {
  if (b.region !== 'forest') continue;
  const r = snap.get(`${b.seed}:${b.round}`);
  const parts = r?.regions.forest.parts ?? [];
  if (parts.length < 2) continue;
  contested++;
  const best = Math.max(...parts.map((x) => x.s));
  const top = parts.filter((x) => x.s === best);
  if (top.length === 1 && b.winner === top[0].p) strongestWins++;
}
console.log(
  `Лес, бои двоих и больше: сильнейший до жетонов побеждает в ${pct(strongestWins, contested)}`,
);

// 6. Калибровка: насколько предсказуем исход по силе до жетонов (softmax с разбросом τ).
const forest = B.filter((b) => b.region === 'forest')
  .map((b) => ({ b, r: snap.get(`${b.seed}:${b.round}`) }))
  .filter(({ r }) => r && r.regions.forest.parts.length > 0);
let bestTau = 0;
let bestLl = -Infinity;
for (const tau of [0.3, 0.5, 0.7, 1, 1.3, 1.6, 2, 3]) {
  let ll = 0;
  for (const { b, r } of forest) {
    const { ruler, parts } = r.regions.forest;
    const z = Math.exp(ruler / tau) + parts.reduce((a, x) => a + Math.exp(x.s / tau), 0);
    // «Без победителя» считаем долей поровну между всеми — грубо, но одинаково для всех τ.
    const who = b.ruler?.wins ? 'ruler' : b.winner;
    let p;
    if (who === 'ruler') p = Math.exp(ruler / tau) / z;
    else if (who === null) p = 1 / (parts.length + 1);
    else p = Math.exp((parts.find((x) => x.p === who)?.s ?? 0) / tau) / z;
    ll += Math.log(Math.max(p, 1e-6));
  }
  if (ll > bestLl) {
    bestLl = ll;
    bestTau = tau;
  }
}
console.log(`Разброс исхода по силе до жетонов (лучшее τ для оценки будущих боёв): ${bestTau}`);
