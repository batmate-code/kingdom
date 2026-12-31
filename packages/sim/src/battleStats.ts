import {
  getScores,
  regionName,
  type GameEvent,
  type GameState,
  type PlayerId,
} from '@vampire/core';
import {
  COMBAT_TOKEN_ORDER,
  COMBAT_TOKENS,
  DECREE_ORDER,
  DECREES,
  REGION_ORDER,
  type CombatTokenId,
  type DecreeId,
  type RegionId,
} from '@vampire/data';

type ByRegion = Record<string, number>;

/** Бои, жетоны и награды одного игрока (или суммы по группе игроков). */
export interface SeatBattle {
  games: number;
  /** Победил в партии. */
  wins: number;
  vp: number;
  vpParts: { prestige: number; bonus: number; presence: number };
  fought: number;
  /** 1-е место (победа в бою). */
  won: number;
  /** 2-е место (п. 119, в том числе ничья за 1-е). */
  second: number;
  /** Ничья за 1-е место. */
  tied: number;
  /** Бой, где 1-е место у Правителя. */
  lostToRuler: number;
  foughtByRegion: ByRegion;
  wonByRegion: ByRegion;
  secondByRegion: ByRegion;
  tokens: Record<string, number>;
  tokensWon: Record<string, number>;
  rearmed: Record<string, number>;
  rearmGold: number;
  builds: number;
  /** Постройки по праву из награды за 1-е место. */
  /** Награды за 2-е место: «gold2», «ore1», «compromat2»… */
  secondRewards: Record<string, number>;
}

export interface BattleStats {
  /** По креслам: «p0», «p1»… */
  seats: Record<string, SeatBattle>;
  /** Сумма по победителям партии и по всем игрокам. */
  winners: SeatBattle;
  all: SeatBattle;
  battles: {
    total: number;
    byRegion: Record<
      string,
      {
        fought: number;
        playerWon: number;
        rulerWon: number;
        /** Ни у кого 1-го места (ничья). */
        none: number;
        seconds: number;
        fighters: number;
      }
    >;
    /** Число игроков в бою: индекс — сколько игроков. */
    fighters: number[];
  };
  ruler: {
    games: number;
    won: number;
    vp: number;
    vpBattle: number;
    vpRound: number;
    wonRoundSum: number;
    battles: number;
    wins: number;
    /** Кто-то из игроков оказался сильнее Правителя. */
    beaten: number;
    strength: number;
    token: number;
    hidden: number;
    figure: number;
    byRegion: Record<string, { battles: number; wins: number }>;
    presence: ByRegion;
    decrees: Record<string, { drawn: number; battles: number; wins: number }>;
    /** Сумма очков Правителя на конец раунда (индекс — раунд − 1) и число партий, дошедших до него. */
    vpByRound: number[];
    gamesByRound: number[];
  };
  /** Бесплатные возвраты всех жетонов в руку (цикл или «Перемирие»). */
  freeRefresh: number;
}

function emptySeat(): SeatBattle {
  return {
    games: 0,
    wins: 0,
    vp: 0,
    vpParts: { prestige: 0, bonus: 0, presence: 0 },
    fought: 0,
    won: 0,
    second: 0,
    tied: 0,
    lostToRuler: 0,
    foughtByRegion: {},
    wonByRegion: {},
    secondByRegion: {},
    tokens: {},
    tokensWon: {},
    rearmed: {},
    rearmGold: 0,
    builds: 0,
    secondRewards: {},
  };
}

export function emptyBattleStats(): BattleStats {
  return {
    seats: {},
    winners: emptySeat(),
    all: emptySeat(),
    battles: { total: 0, byRegion: {}, fighters: [] },
    ruler: {
      games: 0,
      won: 0,
      vp: 0,
      vpBattle: 0,
      vpRound: 0,
      wonRoundSum: 0,
      battles: 0,
      wins: 0,
      beaten: 0,
      strength: 0,
      token: 0,
      hidden: 0,
      figure: 0,
      byRegion: {},
      presence: {},
      decrees: {},
      vpByRound: [],
      gamesByRound: [],
    },
    freeRefresh: 0,
  };
}

const inc = (o: Record<string, number>, k: string, by = 1) => {
  o[k] = (o[k] ?? 0) + by;
};

/** Ключ награды за 2-е место: «blood1+gold1». */
function rewardKey(delta: Record<string, number | undefined>): string {
  return Object.entries(delta)
    .filter(([, v]) => v)
    .sort()
    .map(([k, v]) => `${k}${v}`)
    .join('+');
}

/** Собирает BattleStats одной партии по событиям. */
export class BattleCollector {
  private readonly s = emptyBattleStats();
  private seats: SeatBattle[] = [];
  private decree: DecreeId | null = null;
  private plays: { player: PlayerId; token: CombatTokenId }[] = [];

  private seat(p: PlayerId): SeatBattle {
    return (this.seats[p] ??= emptySeat());
  }

  onEvents(events: readonly GameEvent[], state: GameState): void {
    const r = this.s.ruler;
    for (const e of events) {
      switch (e.type) {
        case 'decreeRevealed':
          this.decree = e.decree;
          if (e.decree) {
            const d = (r.decrees[e.decree] ??= { drawn: 0, battles: 0, wins: 0 });
            d.drawn += 1;
          }
          if (e.presence) inc(r.presence, e.presence);
          break;
        case 'combatTokensRevealed':
          this.plays = e.plays.map((p) => ({ player: p.player, token: p.token }));
          for (const p of e.plays) inc(this.seat(p.player).tokens, p.token);
          break;
        case 'combatResolved': {
          if (e.strengths.length === 0) break;
          const b = this.s.battles;
          b.total += 1;
          const reg = (b.byRegion[e.region] ??= {
            fought: 0,
            playerWon: 0,
            rulerWon: 0,
            none: 0,
            seconds: 0,
            fighters: 0,
          });
          reg.fought += 1;
          reg.fighters += e.strengths.length;
          b.fighters[e.strengths.length] = (b.fighters[e.strengths.length] ?? 0) + 1;
          const second = e.second ?? [];
          reg.seconds += second.length;
          if (e.winner !== null) reg.playerWon += 1;
          else if (e.ruler?.wins) reg.rulerWon += 1;
          else reg.none += 1;
          for (const x of e.strengths) {
            const st = this.seat(x.player);
            st.fought += 1;
            inc(st.foughtByRegion, e.region);
            if (e.ruler?.wins) st.lostToRuler += 1;
          }
          if (e.winner !== null) {
            const st = this.seat(e.winner);
            st.won += 1;
            inc(st.wonByRegion, e.region);
          }
          for (const p of second) {
            const st = this.seat(p);
            st.second += 1;
            inc(st.secondByRegion, e.region);
            if (e.winner === null && !e.ruler?.wins) st.tied += 1;
          }
          for (const p of this.plays) {
            if (p.player === e.winner) inc(this.seat(p.player).tokensWon, p.token);
          }
          this.plays = [];
          if (e.ruler) {
            r.battles += 1;
            if (e.ruler.wins) r.wins += 1;
            if (e.strengths.some((x) => x.strength > (e.ruler?.strength ?? 0))) r.beaten += 1;
            r.strength += e.ruler.strength;
            r.token += e.ruler.token ?? 0;
            r.hidden += e.ruler.hidden ?? 0;
            r.figure += (e.ruler.open ?? 0) - (e.ruler.token ?? 0);
            const rr = (r.byRegion[e.region] ??= { battles: 0, wins: 0 });
            rr.battles += 1;
            if (e.ruler.wins) rr.wins += 1;
            if (this.decree) {
              const d = (r.decrees[this.decree] ??= { drawn: 0, battles: 0, wins: 0 });
              d.battles += 1;
              if (e.ruler.wins) d.wins += 1;
            }
          }
          break;
        }
        case 'resourcesChanged':
          if (e.reason === 'combatReward')
            inc(this.seat(e.player).secondRewards, rewardKey(e.delta));
          break;
        case 'tokensRearmed': {
          const st = this.seat(e.player);
          for (const t of e.tokens) inc(st.rearmed, t);
          st.rearmGold += e.cost;
          break;
        }
        case 'buildingBuilt': {
          const st = this.seat(e.player);
          st.builds += 1;
          break;
        }
        case 'combatTokensRefreshed':
          this.s.freeRefresh += 1;
          break;
        case 'rulerVp':
          r.vp += e.vp;
          if (e.reason === 'battle') r.vpBattle += e.vp;
          else r.vpRound += e.vp;
          break;
        case 'roundEnded':
          if (state.ruler) {
            r.vpByRound[e.round - 1] = state.ruler.vp;
            r.gamesByRound[e.round - 1] = 1;
          }
          break;
        default:
          break;
      }
    }
  }

  finish(state: GameState, winners: readonly PlayerId[]): BattleStats {
    const s = this.s;
    const scores = getScores(state);
    state.players.forEach((p, i) => {
      const st = this.seat(i);
      const sc = scores.find((x) => x.player === i);
      st.games = 1;
      st.wins = winners.includes(i) ? 1 : 0;
      st.vp = sc?.vp ?? 0;
      st.vpParts = {
        prestige: sc?.prestigeVp ?? 0,
        bonus: sc?.bonusVp ?? 0,
        presence: sc?.presenceVp ?? 0,
      };
    });
    this.seats.forEach((st, i) => {
      s.seats[`p${i}`] = st;
      addInto(s.all, st);
      if (winners.includes(i)) addInto(s.winners, st);
    });
    if (state.ruler) {
      s.ruler.games = 1;
      s.ruler.won = state.ruler.won ? 1 : 0;
      if (state.ruler.won) s.ruler.wonRoundSum = state.round;
    }
    return s;
  }
}

/** Сложить числа `from` в `into` (вложенные записи и массивы). */
export function addInto<T extends object>(into: T, from: T): void {
  for (const [k, v] of Object.entries(from)) {
    const cur = (into as Record<string, unknown>)[k];
    if (typeof v === 'number') (into as Record<string, number>)[k] = ((cur as number) ?? 0) + v;
    else if (Array.isArray(v)) {
      const arr = (Array.isArray(cur) ? cur : []) as number[];
      v.forEach((x: number, i: number) => (arr[i] = (arr[i] ?? 0) + (x ?? 0)));
      (into as Record<string, unknown>)[k] = arr;
    } else if (v && typeof v === 'object') {
      const obj = (cur && typeof cur === 'object' ? cur : {}) as object;
      addInto(obj, v as object);
      (into as Record<string, unknown>)[k] = obj;
    }
  }
}

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '—');
const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%` : '—');
const div = (a: number, b: number) => a / Math.max(1, b);

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

const REWARD_NAMES: Record<string, string> = {
  blood2: '2 крови',
  gold2: '2 золота',
  ore1: '1 руда',
  compromat2: '2 компромата',
};

/** Разделы отчёта: бои, жетоны, награды, Правитель и указы. */
export function renderBattleReport(s: BattleStats, games: number): string[] {
  const out: string[] = [];
  const g = Math.max(1, games);
  const groups: [string, SeatBattle][] = [
    ...Object.entries(s.seats)
      .sort()
      .map(([k, v]): [string, SeatBattle] => [`Кресло ${Number(k.slice(1)) + 1}`, v]),
    ['Победители', s.winners],
    ['Все игроки', s.all],
  ];
  const perGame = (st: SeatBattle, x: number) => f2(div(x, st.games));

  out.push('## Итоги по креслам', '');
  out.push(
    'ПО — в среднем за партию; доли ПО — из чего они сложились (отметки престижа, ПО за бои по Процветанию и из Подполья, ПО присутствия).',
    '',
  );
  out.push(
    table(
      ['', 'Партий', 'Побед', 'ПО', 'Престиж', 'Бои и Подполье', 'Присутствие'],
      groups.map(([name, st]) => [
        name,
        String(st.games),
        pct(div(st.wins, st.games)),
        f1(div(st.vp, st.games)),
        f2(div(st.vpParts.prestige, st.games)),
        f2(div(st.vpParts.bonus, st.games)),
        f2(div(st.vpParts.presence, st.games)),
      ]),
    ),
    '',
  );

  out.push('## Бои игроков', '');
  out.push(
    'На игрока за партию. «1-е» — победа в бою, «2-е» — награда за 2-е место (с ничьими за 1-е), «Правителю» — бой, где 1-е место у Правителя. Доля — от боёв, где игрок участвовал.',
    '',
  );
  out.push(
    table(
      ['', 'Боёв', '1-е', '2-е', 'Ничья за 1-е', 'Правителю', 'Доля 1-х', 'Доля 2-х'],
      groups.map(([name, st]) => [
        name,
        perGame(st, st.fought),
        perGame(st, st.won),
        perGame(st, st.second),
        perGame(st, st.tied),
        perGame(st, st.lostToRuler),
        pct(div(st.won, st.fought)),
        pct(div(st.second, st.fought)),
      ]),
    ),
    '',
  );
  out.push('Победы в боях по регионам (на игрока за партию, 1-е / 2-е место):', '');
  out.push(
    table(
      ['', ...REGION_ORDER.map((r) => regionName(r))],
      groups.map(([name, st]) => [
        name,
        ...REGION_ORDER.map(
          (r) =>
            `${perGame(st, st.wonByRegion[r] ?? 0)} / ${perGame(st, st.secondByRegion[r] ?? 0)}`,
        ),
      ]),
    ),
    '',
  );

  out.push('## Бои по регионам', '');
  out.push(
    table(
      [
        'Регион',
        'Боёв / партию',
        '1-е у игрока',
        '1-е у Правителя',
        'Без 1-го места',
        'Игроков в бою',
        '2-х мест на бой',
      ],
      REGION_ORDER.map((r) => {
        const b = s.battles.byRegion[r] ?? {
          fought: 0,
          playerWon: 0,
          rulerWon: 0,
          none: 0,
          seconds: 0,
          fighters: 0,
        };
        return [
          regionName(r),
          f2(b.fought / g),
          pct(div(b.playerWon, b.fought)),
          pct(div(b.rulerWon, b.fought)),
          pct(div(b.none, b.fought)),
          f2(div(b.fighters, b.fought)),
          f2(div(b.seconds, b.fought)),
        ];
      }),
    ),
    '',
  );
  const fTotal = s.battles.fighters.reduce((a, b) => a + (b ?? 0), 0);
  out.push(
    `Игроков в бою: ${s.battles.fighters
      .map((n, k) => (n ? `${k} — ${pct(div(n, fTotal))}` : ''))
      .filter(Boolean)
      .join(', ')}.`,
    '',
  );

  out.push('## Жетоны боя по игрокам', '');
  out.push(
    `Сыграно на игрока за партию (доля боёв, выигранных с этим жетоном). Бесплатных возвратов руки за партию: ${f2(s.freeRefresh / g)}.`,
    '',
  );
  const tokenIds = COMBAT_TOKEN_ORDER.filter(
    (t) => (s.all.tokens[t] ?? 0) > 0 && !COMBAT_TOKENS[t].sharesWith,
  ) as CombatTokenId[];
  const maneuver = COMBAT_TOKEN_ORDER.filter((t) => COMBAT_TOKENS[t].sharesWith);
  const tokCols = [...tokenIds, ...maneuver.filter((t) => (s.all.tokens[t] ?? 0) > 0)];
  out.push(
    table(
      ['', ...tokCols.map((t) => COMBAT_TOKENS[t].name)],
      groups.map(([name, st]) => [
        name,
        ...tokCols.map(
          (t) =>
            `${perGame(st, st.tokens[t] ?? 0)} (${pct(div(st.tokensWon[t] ?? 0, st.tokens[t] ?? 0))})`,
        ),
      ]),
    ),
    '',
  );
  const rearmTotal = Object.values(s.all.rearmed).reduce((a, b) => a + b, 0);
  if (rearmTotal > 0) {
    out.push('Выкуп жетонов («Арсенал»), на игрока за партию:', '');
    const rearmCols = COMBAT_TOKEN_ORDER.filter((t) => (s.all.rearmed[t] ?? 0) > 0);
    out.push(
      table(
        ['', ...rearmCols.map((t) => COMBAT_TOKENS[t].name), 'Золота'],
        groups.map(([name, st]) => [
          name,
          ...rearmCols.map((t) => perGame(st, st.rearmed[t] ?? 0)),
          perGame(st, st.rearmGold),
        ]),
      ),
      '',
    );
  } else
    out.push('Выкупа жетонов нет: при этих правилах жетоны возвращаются в руку бесплатно.', '');

  out.push('## Награды за бой', '');
  const rewardKeys = [...new Set(Object.keys(s.all.secondRewards))].sort();
  out.push(
    table(
      ['', 'Всего построено', ...rewardKeys.map((k) => `2-е: ${REWARD_NAMES[k] ?? k}`)],
      groups.map(([name, st]) => [
        name,
        perGame(st, st.builds),
        ...rewardKeys.map((k) => perGame(st, st.secondRewards[k] ?? 0)),
      ]),
    ),
    '',
  );

  const r = s.ruler;
  if (r.games > 0) {
    out.push('## Правитель', '');
    out.push(
      table(
        ['Показатель', 'Значение'],
        [
          [
            'Выиграл партию',
            `${pct(div(r.won, r.games))} (в среднем в ${f1(div(r.wonRoundSum, r.won))}-м раунде)`,
          ],
          ['Очков в конце партии', f1(div(r.vp, r.games))],
          [
            'Очки за бои / за раунды',
            `${f1(div(r.vpBattle, r.games))} / ${f1(div(r.vpRound, r.games))}`,
          ],
          ['Боёв за партию', f2(div(r.battles, r.games))],
          ['1-е место в бою', pct(div(r.wins, r.battles))],
          ['Кто-то из игроков сильнее Правителя', pct(div(r.beaten, r.battles))],
          [
            'Сила в бою: итог (открытый жетон + закрытые + указ)',
            `${f2(div(r.strength, r.battles))} (${f2(div(r.token, r.battles))} + ${f2(div(r.hidden, r.battles))} + ${f2(div(r.figure, r.battles))})`,
          ],
        ],
      ),
      '',
    );
    out.push('По регионам:', '');
    out.push(
      table(
        ['Регион', 'Боёв / партию', '1-е место', 'Фигурка стояла (раундов / партию)'],
        REGION_ORDER.map((reg: RegionId) => {
          const x = r.byRegion[reg] ?? { battles: 0, wins: 0 };
          return [
            regionName(reg),
            f2(div(x.battles, r.games)),
            pct(div(x.wins, x.battles)),
            f2(div(r.presence[reg] ?? 0, r.games)),
          ];
        }),
      ),
      '',
    );
    out.push('Очки Правителя к концу раунда (среднее по партиям, дошедшим до раунда):', '');
    out.push(
      table(
        ['Раунд', ...r.vpByRound.map((_, i) => String(i + 1))],
        [['Очки', ...r.vpByRound.map((v, i) => f1(div(v ?? 0, r.gamesByRound[i] ?? 0)))]],
      ),
      '',
    );
    out.push('## Указы', '');
    out.push('Сколько раз выпадал за партию и как Правитель бился в раунды этого указа.', '');
    out.push(
      table(
        ['Указ', 'Копий', 'Выпал / партию', 'Боёв Правителя', '1-е место Правителя'],
        DECREE_ORDER.map((id) => {
          const d = r.decrees[id] ?? { drawn: 0, battles: 0, wins: 0 };
          return [
            DECREES[id].name,
            String(DECREES[id].copies),
            f2(div(d.drawn, r.games)),
            String(d.battles),
            pct(div(d.wins, d.battles)),
          ];
        }),
      ),
      '',
    );
  }
  return out;
}
