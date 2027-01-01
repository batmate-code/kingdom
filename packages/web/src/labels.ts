import { hiddenPerRegion, presencePenalty, rulerRange, type Observation } from '@vampire/core';
import type { RegionId } from '@vampire/data';

/** Подписи по-русски живут в ядре (общие для веба и консольной игры агента). */
export {
  actionLabel,
  buildLabel,
  decisionTitle,
  eventText,
  locName,
  playerName,
  regionName,
  resText,
  workerLabel,
} from '@vampire/core';

/** Подпись кресла соперника: бот или гость по ссылке (онлайн); у людей за этим экраном — пусто. */
export function seatLabel(seat: string | undefined): string {
  if (seat === undefined || seat === 'human' || seat === 'remote') return '';
  return seat === 'guest' ? ' · гость' : ' · бот';
}

/** Сила Правителя в бою региона: «3–5», пока есть закрытые жетоны, потом — число (автор 01.01). */
export function rulerPower(obs: Pick<Observation, 'ruler'>, region: RegionId): string {
  const { min, max } = rulerRange(obs, region);
  return min === max ? String(min) : `${min}–${max}`;
}

/** Жетоны силы Правителя в регионе (п. 117): открытый, закрытые и прибавка указа. */
export function rulerTokens(
  obs: Pick<Observation, 'ruler'>,
  region: RegionId,
): { kind: 'open' | 'hidden' | 'bonus'; text: string }[] {
  const ruler = obs.ruler;
  const open = ruler?.token?.[region];
  if (!ruler || open === undefined) return [];
  const penalty = presencePenalty(obs, region);
  const bonus = penalty?.kind === 'rulerStrength' ? penalty.amount : 0;
  const hidden = ruler.hidden?.[region];
  // Вскрытые закрытые жетоны уже внутри силы; сумма их известна, отдельные числа — нет.
  const shown = hidden ?? ruler.strength[region] - open - bonus;
  return [
    { kind: 'open', text: String(open) },
    ...(hidden === null
      ? Array.from({ length: hiddenPerRegion(ruler.decree) }, () => ({
          kind: 'hidden' as const,
          text: '?',
        }))
      : shown > 0
        ? [{ kind: 'open' as const, text: String(shown) }]
        : []),
    ...(bonus > 0 ? [{ kind: 'bonus' as const, text: `+${bonus}` }] : []),
  ];
}
