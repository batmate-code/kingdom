import { BATTLE_CARDS } from '@vampire/data';
import { resText } from '@vampire/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CombatResultModal } from './CombatResultModal';

describe('Итоги боя', () => {
  it('показывают награду каждого места с карты битвы и +ПО за присутствие Правителя', () => {
    const third = BATTLE_CARDS.slaughter.places[2]?.[0];
    if (third?.kind !== 'resources') throw new Error('ожидались ресурсы за 3-е место');
    const html = renderToStaticMarkup(
      <CombatResultModal
        report={{
          id: 1,
          round: 1,
          region: 'forest',
          plays: [],
          strengths: [
            { player: 0, strength: 7, workers: 2 },
            { player: 1, strength: 3, workers: 1 },
          ],
          winner: 0,
          battle: { card: 'slaughter', rulerStrength: 5, rulerWorkers: 1, places: [0, 'ruler', 1] },
          presenceVp: 1,
        }}
        earlier={[]}
        viewer={0}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('1-е · награда боя');
    // Правителю ресурсы за место не положены.
    expect(html).toContain('2-е<');
    expect(html).toContain(`3-е · ${resText(third.resources)}`);
    expect(html).toContain('Здесь стоит Правитель: Вы +1 ПО');
  });
});
