import { describe, expect, it } from 'vitest';
import { CHARACTERS } from './characters';
import { ALCHEMY, CHARACTER_PARAMS } from './effects';
import { SENIORITY_PARAMS } from './seniorityDeck';

/** Все числа в объекте параметров (вложенность — один уровень). */
const numbers = (o: object): number[] =>
  Object.values(o)
    .flat()
    .flatMap((v) => (typeof v === 'number' ? [v] : []));

describe('Тексты карт берут числа из параметров', () => {
  it('Персонажи: каждое число в тексте — один из параметров карты (кроме «нельзя при 0»)', () => {
    for (const [id, def] of Object.entries(CHARACTERS)) {
      const all: Record<string, object> = { ...CHARACTER_PARAMS, ...SENIORITY_PARAMS };
      const params = all[id] ?? {};
      const allowed = new Set([
        0,
        ...numbers(params),
        ...(id === 'alchemist' ? numbers(ALCHEMY) : []),
      ]);
      const text = [def.text, ...(def.seniority ?? []).map((l) => l.text)].join(' ');
      for (const n of text.match(/\d+/g) ?? []) {
        expect(allowed.has(Number(n)), `${id}: «${n}» в тексте «${text}» нет в параметрах`).toBe(
          true,
        );
      }
    }
  });
});
