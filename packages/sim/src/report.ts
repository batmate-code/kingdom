import {
  BUILDINGS,
  COMBAT_TOKENS,
  COMBAT_TOKEN_ORDER,
  GAME,
  CHARACTERS,
  PLOTS,
  CHARACTER_ORDER,
  LOCATIONS,
  LOCATION_ORDER,
  REGION_ORDER,
  REGIONS,
  SENIORITY_ORDER,
  type CharacterId,
} from '@vampire/data';
import { renderBattleReport } from './battleStats';
import { renderFactionReport } from './factionStats';
import type { AggregateStats } from './stats';

type Res = 'gold' | 'blood' | 'ore' | 'compromat';
const RES: readonly Res[] = ['gold', 'blood', 'ore', 'compromat'];
const RES_NAME: Record<Res, string> = {
  gold: 'Золото',
  blood: 'Кровь',
  ore: 'Руда',
  compromat: 'Компромат',
};

/** Причины изменения ресурсов по-русски (для отчёта). */
export const REASON_NAME: Record<string, string> = {
  location: 'действие локации',
  lairStash: 'копилка Логова',
  lairExchange: 'Логово (кровь → руда)',
  mass: 'Месса',
  market: 'Рынок',
  chancery: 'Канцелярия',
  copy: 'Подполье (плата)',
  cityHall: 'Ратуша',
  cityEntry: 'вход в Город',
  displaced: 'компенсация за вытеснение',
  executioner: 'компенсация от Палача',
  severance: 'отступные',
  upkeep: 'содержание',
  build: 'стройка',
  abbey: 'Аббатство',
  shop: 'Торговая лавка',
  character: 'эффекты персонажей',
  snitch: 'Доносчик',
  oreBaron: 'Рудный барон',
  trackBoost: 'бонус трека',
  presenceToll: 'пошлина Правителя',
  buyVp: 'обмен на ПО',
  combatReward: 'награда за бой',
  deal: '«Сделка» Торговцев',
  bribe: 'откуп от Щита',
  swapToken: '«Подмена»',
  sale: '«Продажа»',
  treasury: '«Казна»',
};

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '—');
const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%` : '—');

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

/** Отчёт в Markdown: локации, персонажи, ресурсы. Доли — на партию или на игрока. */
export function renderReport(s: AggregateStats, title: string): string {
  const g = Math.max(1, s.games);
  const perPlayer = Math.max(1, s.playerSlots);
  /** Доля мест-победителей среди всех мест: «нормальная» доля побед. */
  const baseWin = s.winnerSlots / perPlayer;
  const out: string[] = [
    `# ${title}`,
    '',
    `Партий: ${s.games}. Ожидаемая доля побед игрока: ${pct(baseWin)}.`,
    '',
  ];

  // Локации
  const totalPlacements = LOCATION_ORDER.reduce(
    (sum, id) => sum + (s.locations[id]?.placements.reduce((a, b) => a + b, 0) ?? 0),
    0,
  );
  out.push('## Локации', '');
  out.push(
    'Размещений за партию по слотам, доля от всех размещений, доля размещений победителей (выше нормы — локация «выигрышная»), вытеснения и пропуски действия.',
    '',
  );
  out.push(
    table(
      [
        'Локация',
        'Слот 1 / партию',
        'Слот 2 / партию',
        'Доля размещений',
        'У победителей (норма ' + pct(baseWin) + ')',
        'Вытеснений / партию',
        'Пропуск действия',
        'Копий / партию',
      ],
      LOCATION_ORDER.map((id) => {
        const l = s.locations[id] ?? {
          placements: [0, 0],
          winnerPlacements: 0,
          displaced: 0,
          skipped: 0,
          copied: 0,
        };
        const placed = l.placements[0] + l.placements[1];
        return [
          LOCATIONS[id].name,
          f2(l.placements[0] / g),
          f2(l.placements[1] / g),
          pct(placed / Math.max(1, totalPlacements)),
          pct(l.winnerPlacements / Math.max(1, placed)),
          f2(l.displaced / g),
          pct(l.skipped / Math.max(1, placed)),
          f2(l.copied / g),
        ];
      }),
    ),
    '',
  );

  // Персонажи
  out.push('## Персонажи', '');
  out.push(
    'Как часто берут, когда выложен; доля побед у тех, кто держал персонажа к концу (норма ' +
      pct(baseWin) +
      '); средние ПО владельца; как часто сбрасывают на содержании после назначения.',
    '',
  );
  // Колода со стажем (п. 139) — свои карты.
  const deck: readonly CharacterId[] = SENIORITY_ORDER.some((id) => s.characters[id])
    ? SENIORITY_ORDER
    : CHARACTER_ORDER;
  const charRows = deck
    .map((id) => {
      const c = s.characters[id] ?? {
        offered: 0,
        drafted: 0,
        draftedByWinner: 0,
        assigned: 0,
        triggered: 0,
        discardedUpkeep: 0,
        discardedDraft: 0,
        replaced: 0,
        heldAtEnd: 0,
        heldAtEndByWinner: 0,
        heldAtEndVp: 0,
        played: 0,
        playedByWinner: 0,
        playedByFaction: {},
        draftedRoundSum: 0,
        draftedOrderSum: 0,
        draftedByRound: [],
      };
      // Побед ждали бы при тех же фракциях, если бы карта ничего не решала.
      const byFaction = Object.entries(c.playedByFaction).reduce((sum, [f, n]) => {
        const l = s.factions.lines[f];
        return sum + (l ? (n * l.wins) / l.games : 0);
      }, 0);
      const expected = byFaction > 0 ? byFaction / c.played : baseWin;
      return {
        id,
        winHeld: c.heldAtEndByWinner / Math.max(1, c.heldAtEnd),
        row: [
          `${CHARACTERS[id].name} (${CHARACTERS[id].upkeep})`,
          pct(c.drafted / Math.max(1, c.offered)),
          pct(c.draftedByWinner / Math.max(1, c.drafted)),
          f2(c.played / g),
          c.played ? pct(c.playedByWinner / c.played) : '—',
          c.played ? pct(expected) : '—',
          f2(c.heldAtEnd / g),
          c.heldAtEnd ? pct(c.heldAtEndByWinner / c.heldAtEnd) : '—',
          c.heldAtEnd ? f1(c.heldAtEndVp / c.heldAtEnd) : '—',
          pct(c.discardedUpkeep / Math.max(1, c.assigned)),
          f2(c.triggered / g),
          c.drafted ? f1(c.draftedRoundSum / c.drafted) : '—',
          c.drafted ? f1(c.draftedOrderSum / c.drafted) : '—',
          Array.from({ length: GAME.rounds }, (_, i) => c.draftedByRound[i] ?? 0).join(' / '),
        ],
      };
    })
    .sort((a, b) => b.winHeld - a.winHeld);
  out.push(
    table(
      [
        'Персонаж (содержание)',
        'Берут при выкладке',
        'Взят победителем',
        'Сыграли / партию',
        'Побед у сыгравшего',
        'Ожидалось по фракциям',
        'Держат к концу / партию',
        'Побед у держателя',
        'ПО держателя',
        'Сброс на содержании',
        'Срабатываний / партию',
        'Средний раунд пика',
        'Очерёдность пика в раунде',
        'Пиков по раундам 1–6',
      ],
      charRows.map((r) => r.row),
    ),
    '',
    `Пар сброшено на содержании: ${f2(s.upkeepDiscards / g)} за партию.`,
    '',
  );

  // Ресурсы
  out.push('## Ресурсы', '');
  out.push(
    'На игрока за партию: сколько получено и потрачено, сколько осталось неистраченным в конце.',
    '',
  );
  out.push(
    table(
      ['Ресурс', 'Получено', 'Потрачено', 'Осталось в конце', 'Осталось у победителя'],
      RES.map((r) => {
        const x = s.resources[r];
        const gained = Object.values(x.gained).reduce((a, b) => a + b, 0);
        const spent = Object.values(x.spent).reduce((a, b) => a + b, 0);
        return [
          RES_NAME[r],
          f1(gained / perPlayer),
          f1(spent / perPlayer),
          f1(x.leftAtEnd / perPlayer),
          f1(x.leftAtEndWinners / Math.max(1, s.winnerSlots)),
        ];
      }),
    ),
    '',
  );
  for (const r of RES) {
    const x = s.resources[r];
    const rows = (bucket: Record<string, number>) =>
      Object.entries(bucket)
        .sort((a, b) => b[1] - a[1])
        .map(([reason, v]) => `${REASON_NAME[reason] ?? reason} ${f2(v / perPlayer)}`)
        .join(', ') || '—';
    out.push(`**${RES_NAME[r]}.** Откуда: ${rows(x.gained)}. Куда: ${rows(x.spent)}.`, '');
  }
  out.push('Запас на игрока в конце раунда (в скобках — у победителя):', '');
  const rounds = Math.max(...RES.map((r) => s.stockByRound[r].length));
  out.push(
    table(
      ['Ресурс', ...Array.from({ length: rounds }, (_, i) => `Р${i + 1}`)],
      RES.map((r) => [
        RES_NAME[r],
        ...Array.from(
          { length: rounds },
          (_, i) =>
            `${f1((s.stockByRound[r][i] ?? 0) / perPlayer)} (${f1((s.stockByRoundWinners[r][i] ?? 0) / Math.max(1, s.winnerSlots))})`,
        ),
      ]),
    ),
    '',
  );
  out.push(
    `Рабочих в госпитале (максимум за раунд, на партию, все игроки): ${Array.from(
      { length: rounds },
      (_, i) => `Р${i + 1} ${f2((s.hospitalByRound[i] ?? 0) / g)}`,
    ).join(', ')}.`,
    '',
  );
  // Процветание (п. 126)
  const PROSPERITY_REASON: Record<string, string> = {
    build: 'стройка',
    displacement: 'вытеснение',
  };
  out.push('## Процветание', '');
  out.push(
    `За партию: итог трека, прирост по причинам, в скольких партиях регион дошёл до уровня и в каком раунде в среднем. ПО за 1-е место в бою на игрока: ${f2((s.bonusVp.battle ?? 0) / perPlayer)}, из Подполья: ${f2((s.bonusVp.underground ?? 0) / perPlayer)}, из Комиссариата: ${f2((s.bonusVp.commissariat ?? 0) / perPlayer)}.`,
    '',
  );
  out.push(
    table(
      ['Регион', 'Итог', 'Прирост', 'Уровень 2 (раунд)', 'Уровень 3 (раунд)'],
      REGION_ORDER.map((region) => {
        const x = s.prosperity[region];
        const name = REGIONS.find((r) => r.id === region)?.name ?? region;
        if (!x) return [name, '—', '—', '—', '—'];
        const gained = Object.entries(x.gained)
          .map(([k, v]) => `${PROSPERITY_REASON[k] ?? k} ${f2(v / g)}`)
          .join(', ');
        const level = (l: string) => {
          const n = x.levelReached[l] ?? 0;
          return n ? `${pct(n / g)} (${f1((x.levelRound[l] ?? 0) / n)})` : '0%';
        };
        return [name, f1(x.final / g), gained || '—', level('2'), level('3')];
      }),
    ),
    '',
  );
  // Победы за раунд: цель автора — не больше двух боёв из трёх у одного игрока.
  const rw = s.roundWins ?? { player: [], best: [] };
  const rwTotal = (xs: number[]) => xs.reduce((a, b) => a + (b ?? 0), 0);
  if (rwTotal(rw.best) > 0) {
    out.push('## Победы в боях за раунд', '');
    out.push(
      'Доля игроков-раундов (и раундов по лучшему игроку), где выиграно ровно k боёв из трёх.',
      '',
    );
    out.push(
      table(
        ['Побед за раунд', 'Игрок', 'Лучший игрок раунда'],
        [0, 1, 2, 3].map((k) => [
          String(k),
          pct((rw.player[k] ?? 0) / rwTotal(rw.player)),
          pct((rw.best[k] ?? 0) / rwTotal(rw.best)),
        ]),
      ),
      '',
    );
  }
  // Жетоны боя: частота и доля выигранных боёв у сыгравшего.
  const tokens = s.combatTokens ?? {};
  if (Object.keys(tokens).length > 0) {
    out.push('## Жетоны боя', '');
    out.push('Сколько раз сыгран за партию (все игроки), доля боёв, выигранных сыгравшим.', '');
    out.push(
      table(
        ['Жетон', 'Сыгран / партию', 'Бой выигран'],
        COMBAT_TOKEN_ORDER.filter((t) => tokens[t]).map((t) => {
          const c = tokens[t]!;
          return [COMBAT_TOKENS[t].name, f2(c.played / g), pct(c.won / Math.max(1, c.played))];
        }),
      ),
      '',
    );
  }

  if (s.battle) out.push(...renderBattleReport(s.battle, s.games));
  if (s.factions) out.push(...renderFactionReport(s.factions, s.games));

  out.push('## Участки', '');
  out.push(
    'Как часто участок застраивается за партию (не больше одного здания на участок), в каком раунде в среднем, доля построек у победителей и какие здания. Двойные участки — с доплатой.',
    '',
  );
  const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? id;
  const keys = PLOTS.map((p) => p.id);
  out.push(
    table(
      ['Участок', 'Тип', 'Застроен', 'Раунд', 'У победителей', 'Здания'],
      keys.map((key) => {
        const plot = PLOTS.find((p) => p.id === key);
        const kind = plot && plot.adjacent.length > 1 ? 'двойной' : 'одиночный';
        const name = plot
          ? `${regionName(plot.region)}: ${plot.adjacent.map((l) => LOCATIONS[l].name).join(' + ')}`
          : key;
        const x = s.plots[key];
        if (!x) return [name, kind, '0%', '—', '—', '—'];
        const buildings = Object.entries(x.buildings)
          .sort((a, b) => b[1] - a[1])
          .map(
            ([b, n]) => `${BUILDINGS[b as keyof typeof BUILDINGS]?.name ?? b} ${pct(n / x.built)}`,
          )
          .join(', ');
        return [
          name,
          kind,
          pct(x.built / g),
          f1(x.round / x.built),
          pct(x.byWinner / x.built),
          buildings,
        ];
      }),
    ),
    '',
    `Норма доли у победителей: ${pct(s.winnerSlots / Math.max(1, s.playerSlots))}.`,
    '',
  );
  const builtWhere = (pred: (key: string) => boolean) =>
    Object.entries(s.plots)
      .filter(([k]) => pred(k))
      .reduce((a, [, x]) => a + x.built, 0) / g;
  const adjacentCount = (k: string) => PLOTS.find((p) => p.id === k)?.adjacent.length ?? 0;
  out.push(
    `Построек за партию: одиночные участки ${f2(builtWhere((k) => adjacentCount(k) === 1))}, двойные ${f2(builtWhere((k) => adjacentCount(k) > 1))}.`,
    '',
  );
  return out.join('\n');
}
