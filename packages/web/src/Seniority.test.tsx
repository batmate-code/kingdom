import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CharacterCard } from './CharacterCard';

const tokens = (seniority?: number) =>
  renderToStaticMarkup(<CharacterCard id="renegade2" size="sm" seniority={seniority} />).match(
    /<svg[^>]*rotate[^>]*>/g,
  ) ?? [];

describe('Жетоны стажа на карте', () => {
  it('жетонов столько же, сколько стажа; без стажа их нет', () => {
    expect(tokens()).toHaveLength(0);
    expect(tokens(0)).toHaveLength(0);
    expect(tokens(4)).toHaveLength(4);
  });

  it('новый жетон не сдвигает уже лежащие', () => {
    expect(tokens(3)).toEqual(tokens(4).slice(0, 3));
    expect(new Set(tokens(4)).size).toBe(4);
  });
});
