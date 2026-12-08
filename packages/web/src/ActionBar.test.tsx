import { applyAction, createGame, getLegalActions } from '@vampire/core';
import { describe, expect, it } from 'vitest';
import { effectText, previewEffect } from './ActionBar';

describe('Предпросмотр хода', () => {
  it('показывает прирост разведки, если ход срабатывает картой разведки', () => {
    let state = createGame({ playerCount: 3 }, 1);
    for (let step = 0; step < 500 && state.pending; step++) {
      const player = state.pending.player;
      const legal = getLegalActions(state);
      const hit = legal.find((a) =>
        applyAction(state, a).events.some((e) => e.type === 'reconGained' && e.player === player),
      );
      if (hit) {
        const effect = previewEffect(state, hit, player);
        expect(Object.values(effect?.recon ?? {}).some((n) => n > 0)).toBe(true);
        expect(effectText(effect)).toContain('разведки');
        return;
      }
      const next = legal[0];
      if (!next) break;
      state = applyAction(state, next).state;
    }
    throw new Error('за 500 ходов ни один ход не сработал картой разведки');
  });
});
