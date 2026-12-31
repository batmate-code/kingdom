import { getScores, type GameEvent, type GameState, type PlayerId } from '@vampire/core';
import { FACTION_ORDER, FACTIONS, PLOTS, type FactionId } from '@vampire/data';

type Counts = Record<string, number>;

/** Сумма по партиям для одной фракции (вариант `factions`, п. 137). */
export interface FactionLine {
  games: number;
  /** Победы: Правитель проиграл, игрок первый (ничья — доля). */
  wins: number;
  /** Первое место по ПО, даже если победил Правитель. */
  firsts: number;
  vp: number;
  prestige: number;
  parts: number;
  buildings: number;
  /** Недостройки на конец партии и сгоревшие детали. */
  unfinished: number;
  burned: number;
  tokenUses: number;
  /** Открыто апгрейдов по видам и сумма раундов открытия. */
  upgrades: Counts;
  upgradeRounds: Counts;
  /** Сколько партий закончено с 0, 1, 2, 3 апгрейдами. */
  upgradeCount: Counts;
  /** Права стройки: использовано, отказ, сгорело без участка, сгорело без ресурсов и деталей. */
  rights: { used: number; declined: number; plots: number; resources: number };
  /** Использованные права по источникам. */
  usedBy: Counts;
}

export interface FactionStats {
  lines: Record<string, FactionLine>;
  /** Участков под зданиями и только под недостройками на конец партии. */
  builtPlots: number;
  sitePlots: number;
  swaps: number;
  bribes: number;
  banners: number;
}

export function emptyFactionStats(): FactionStats {
  return { lines: {}, builtPlots: 0, sitePlots: 0, swaps: 0, bribes: 0, banners: 0 };
}

const emptyLine = (): FactionLine => ({
  games: 0,
  wins: 0,
  firsts: 0,
  vp: 0,
  prestige: 0,
  parts: 0,
  buildings: 0,
  unfinished: 0,
  burned: 0,
  tokenUses: 0,
  upgrades: {},
  upgradeRounds: {},
  upgradeCount: {},
  rights: { used: 0, declined: 0, plots: 0, resources: 0 },
  usedBy: {},
});

const inc = (c: Counts, key: string, by = 1) => {
  c[key] = (c[key] ?? 0) + by;
};

export class FactionCollector {
  private readonly s = emptyFactionStats();

  private line(state: GameState, player: PlayerId): FactionLine | null {
    const id = state.players[player]?.faction?.id;
    return id ? (this.s.lines[id] ??= emptyLine()) : null;
  }

  onEvents(events: readonly GameEvent[], state: GameState): void {
    if (!state.config.rules.factions) return;
    for (const e of events) {
      if (e.type === 'tokenSwapped') this.s.swaps += 1;
      if (e.type === 'shieldBribed') this.s.bribes += 1;
      if (e.type === 'bannerDrawn') this.s.banners += 1;
      const l = 'player' in e && e.player !== null ? this.line(state, e.player) : null;
      if (!l) continue;
      if (e.type === 'partPlaced') {
        l.parts += 1;
        l.rights.used += 1;
        inc(l.usedBy, e.source);
      }
      if (e.type === 'buildDeclined') l.rights.declined += 1;
      if (e.type === 'buildSkipped') l.rights[e.reason ?? 'resources'] += 1;
      if (e.type === 'factionTokenUsed') l.tokenUses += 1;
      if (e.type === 'upgradeOpened') {
        inc(l.upgrades, e.upgrade);
        inc(l.upgradeRounds, e.upgrade, state.round);
      }
    }
  }

  finish(state: GameState): FactionStats {
    const scores = getScores(state);
    const firsts = scores.filter((x) => x.rank === 1).length;
    for (const x of scores) {
      const l = this.line(state, x.player);
      const f = state.players[x.player]?.faction;
      if (!l || !f) continue;
      l.games += 1;
      if (x.rank === 1) {
        l.firsts += 1 / firsts;
        if (!state.ruler?.won) l.wins += 1 / firsts;
      }
      l.vp += x.vp;
      l.prestige += state.players[x.player]?.prestige ?? 0;
      l.buildings += state.buildings.filter((b) => b.owner === x.player).length;
      l.unfinished += state.sites.filter((s) => s.owner === x.player).length;
      l.burned += f.burned;
      inc(l.upgradeCount, String(f.upgrades.length));
    }
    if (state.config.rules.factions) {
      this.s.builtPlots = state.buildings.length;
      this.s.sitePlots = new Set(state.sites.map((x) => x.plot)).size;
    }
    return this.s;
  }
}

const SOURCE_NAME: Record<string, string> = {
  battle: 'бой',
  chancery: 'Канцелярия',
  architect: 'Архитектор',
  renegade: 'Ренегат',
  contractor: 'Подрядчик',
  finish: 'Подрядчик (достройка)',
  extraPart: 'Подрядчик (стаж)',
  stargazer: 'Звездочёт',
};

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '—');
const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%` : '—');

function table(header: string[], rows: string[][]): string {
  return [header, header.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

/** Раздел отчёта; без варианта `factions` — пусто. */
export function renderFactionReport(s: FactionStats, games: number): string[] {
  const rows = FACTION_ORDER.flatMap((id): [FactionId, FactionLine][] => {
    const l = s.lines[id];
    return l ? [[id, l]] : [];
  });
  if (rows.length === 0) return [];
  const g = Math.max(1, games);
  return [
    '',
    '## Фракции (п. 137)',
    '',
    'Средние на партию. «Победы» — партии, где Правитель проиграл; «первый по ПО» — все партии.',
    '',
    table(
      [
        'Фракция',
        'Победы',
        'Первый по ПО',
        'ПО',
        'Престиж',
        'Деталей',
        'Зданий',
        'Недостроек в конце',
        'Сгорело деталей',
        'Жетон раунда',
      ],
      rows.map(([id, l]) => [
        FACTIONS[id].name,
        pct(l.wins / l.games),
        pct(l.firsts / l.games),
        ...[l.vp, l.prestige, l.parts, l.buildings, l.unfinished, l.burned, l.tokenUses].map((x) =>
          f1(x / l.games),
        ),
      ]),
    ),
    '',
    '### Апгрейды',
    '',
    table(
      ['Фракция', 'Апгрейд', 'Открыт, доля партий', 'Раунд'],
      rows.flatMap(([id, l]) =>
        FACTIONS[id].upgrades.map((u) => {
          const n = l.upgrades[u.id] ?? 0;
          return [
            FACTIONS[id].name,
            u.name,
            pct(n / l.games),
            f1((l.upgradeRounds[u.id] ?? 0) / n),
          ];
        }),
      ),
    ),
    '',
    table(
      ['Фракция', '0 апгрейдов', '1', '2', '3'],
      rows.map(([id, l]) => [
        FACTIONS[id].name,
        ...['0', '1', '2', '3'].map((n) => pct((l.upgradeCount[n] ?? 0) / l.games)),
      ]),
    ),
    '',
    '### Права стройки и участки',
    '',
    table(
      [
        'Фракция',
        'Получено',
        'Использовано',
        'Отказ',
        'Сгорело: нет участка',
        'Сгорело: нет ресурсов или деталей',
        'Откуда использованные',
      ],
      rows.map(([id, l]) => {
        const { used, declined, plots, resources } = l.rights;
        return [
          FACTIONS[id].name,
          ...[used + declined + plots + resources, used, declined, plots, resources].map((x) =>
            f1(x / l.games),
          ),
          Object.entries(l.usedBy)
            .sort((a, b) => b[1] - a[1])
            .map(([k, n]) => `${SOURCE_NAME[k] ?? k} ${f1(n / l.games)}`)
            .join(', '),
        ];
      }),
    ),
    '',
    `В конце партии из ${PLOTS.length} участков под зданиями ${f1(s.builtPlots / g)}, только под недостройками ${f1(s.sitePlots / g)}.`,
    '',
    `За партию: «Подмена» ${f2(s.swaps / g)}, откуп от Щита ${f2(s.bribes / g)}, «Знамя» ${f2(s.banners / g)}.`,
    '',
  ];
}
