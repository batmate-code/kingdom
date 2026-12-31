import {
  actionLabel,
  buildPlaceLabel,
  chanceryStepText,
  fortifyLabel,
  fortifyTokens,
  locName,
  type Action,
  type GameState,
} from '@vampire/core';
import { COMBAT_TOKENS } from '@vampire/data';

/**
 * Окно выбора (автор 24.11): вложенный выбор раскладывается на шаги. Каждый ход — путь из
 * подписей шагов; на каждом шаге окно показывает различные подписи среди подходящих ходов.
 * Канцелярия «2 обмена» — два шага, возврат жетонов — по жетону на шаг.
 */
export function choiceSteps(state: GameState, a: Action): string[] {
  if (a.type === 'locationAction') {
    const c = a.choice;
    if (c.kind === 'chancery') return c.conversions.map(chanceryStepText);
    // Ратуша-1: жетоны по одному (п. 126).
    if (c.kind === 'recallTokens') return c.tokens.map((t) => COMBAT_TOKENS[t].name);
  }
  // Привратник, сбросивший стаж: две локации по одной (п. 139), иначе в окне под сотню кнопок.
  if (a.type === 'character' && a.choice.kind === 'seniority' && a.choice.burn > 0) {
    const { burn, locations } = a.choice;
    if (locations) return [`Сбросить стаж (${burn}): две локации`, ...locations.map(locName)];
  }
  // «Арсенал» (Т1): постройка, затем шаг «укрепить жетоном / без укрепления».
  if (a.type === 'build' && a.choice && state.pending?.kind === 'build') {
    const c = a.choice;
    if (fortifyTokens(state, state.pending.player, c.building).length > 0) {
      const fort = c.fortify ? fortifyLabel(c.building, c.fortify) : null;
      return [
        `Построить ${buildPlaceLabel(c)}`,
        fort ? fort[0]?.toUpperCase() + fort.slice(1) : NO_FORTIFY,
      ];
    }
  }
  return [actionLabel(state, a)];
}

export const NO_FORTIFY = 'Без укрепления';

/** Подпись «закончить на этом шаге»: ход, путь которого кончается здесь. */
export const DONE = 'Готово';

export interface StepOption {
  label: string;
  /** Ход, если выбор на этом шаге последний. */
  action: Action | null;
}

/**
 * Сколько первых шагов идут по порядку; остальные — набор, который можно выбрать в любой
 * последовательности (Канцелярия, возврат жетонов, локации Привратника).
 */
function orderedSteps(a: Action): number {
  if (a.type === 'locationAction') {
    return a.choice.kind === 'chancery' || a.choice.kind === 'recallTokens' ? 0 : Infinity;
  }
  return a.type === 'character' && a.choice.kind === 'seniority' && a.choice.locations
    ? 1
    : Infinity;
}

/**
 * Совпадает ли путь `path` с началом шагов хода: первые `ordered` — по порядку, дальше путь должен
 * входить в набор шагов. Возвращает оставшиеся шаги или null.
 */
function rest(steps: readonly string[], path: readonly string[], ordered: number): string[] | null {
  const left = [...steps];
  for (const [i, p] of path.entries()) {
    const at = i < ordered ? (left[0] === p ? 0 : -1) : left.indexOf(p);
    if (at < 0) return null;
    left.splice(at, 1);
  }
  return left;
}

/** Варианты очередного шага после выбранного пути `path`. */
export function stepOptions(
  state: GameState,
  actions: readonly Action[],
  path: readonly string[],
): StepOption[] {
  const out: StepOption[] = [];
  const index = new Map<string, number>();
  for (const a of actions) {
    const ordered = orderedSteps(a);
    const left = rest(choiceSteps(state, a), path, ordered);
    const anyOrder = path.length >= ordered;
    if (left === null) continue;
    // Упорядоченный выбор (Ратуша: обмен → регион) — только следующий шаг; набор (Канцелярия) — любой.
    const labels = left.length === 0 ? [DONE] : anyOrder ? [...new Set(left)] : [left[0] as string];
    for (const label of labels) {
      const leaf = left.length <= 1;
      const at = index.get(label);
      if (at === undefined) {
        index.set(label, out.length);
        out.push({ label, action: leaf ? a : null });
      } else if (!leaf) {
        // У этого шага есть продолжение — это не последний выбор.
        (out[at] as StepOption).action = null;
      }
    }
  }
  return out;
}
