import { createGame, getObservation, NEW_RULES, type GameState } from '@vampire/core';
import { FACTION_DEFAULTS, PLOTS } from '@vampire/data';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CombatModal } from './CombatModal';
import { tokenPerk } from './TokenPerk';

/** Бой в Лесу: у игрока 0 Страж в первом слоте и рабочий во втором, у игрока 1 — рабочий и залог. */
function battle(): GameState {
  const s = structuredClone(createGame({ rules: NEW_RULES }, 1));
  const put = (id: string, location: 'mine' | 'lair' | 'witchCircle', slot: 1 | 2) => {
    const w = s.workers.find((x) => x.id === id);
    if (!w) throw new Error(`Нет рабочего ${id}`);
    w.position = { kind: 'slot', location, slot };
    return w;
  };
  put('p0w0', 'mine', 1).profession = 'guard';
  put('p0w1', 'lair', 2);
  put('p1w0', 'witchCircle', 1);
  s.powerTokens = [{ owner: 1, region: 'forest', count: 3 }];
  const plot = PLOTS[0];
  if (!plot) throw new Error('Нет участков');
  s.sites = [{ plot: plot.id, region: plot.region, owner: 1, part: 'roof', pledge: 'shield' }];
  s.phase = 'combat';
  s.combat = { region: 'forest', plays: [], revealed: false, before: [] };
  s.pending = { kind: 'combatToken', player: 0, region: 'forest' };
  return s;
}

describe('Окно боя: из чего сила участников', () => {
  const state = battle();
  const html = renderToStaticMarkup(
    <CombatModal
      state={state}
      obs={getObservation(state, 0)}
      legal={[{ type: 'combatToken', token: 'decoy' }]}
      strengths={{
        forest: [
          { player: 0, strength: 2, workers: 0, crypts: 0, commissariat: 0 },
          { player: 1, strength: 4, workers: 0, crypts: 0, commissariat: 0 },
        ],
      }}
      viewer={0}
      onPick={() => undefined}
    />,
  );

  it('Рабочие названы по профессиям с силой, второй слот — без силы, жетоны силы посчитаны', () => {
    expect(html).toContain('Страж <b>2</b>');
    expect(html).toContain('Рабочий <b>0</b>');
    expect(html).toContain('Рабочий <b>1</b>');
    expect(html).toContain('×3');
  });

  it('Чужой залог виден, но какой жетон заложен — нет (п. 148)', () => {
    expect(html).toContain('🔒1');
    expect(html).not.toContain('Щит: в сбросе');
  });
});

describe('Особый жетон боя фракции (п. 137)', () => {
  const s = FACTION_DEFAULTS;
  it('Пустышка Знати, Манёвр Торговцев и Власти; у остальных жетонов и без фракций — ничего', () => {
    expect(tokenPerk('decoy', 'nobility', s)).toContain(`+${s.decoyPrestige} престиж`);
    expect(tokenPerk('reinforce', 'merchants', s)).toContain(`${s.bribeGold} золота`);
    expect(tokenPerk('reinforce', 'power', s)).toContain('Знамя');
    expect(tokenPerk('reinforce', 'nobility', s)).toBeNull();
    expect(tokenPerk('decoy', 'power', s)).toBeNull();
    expect(tokenPerk('reinforce', undefined, s)).toBeNull();
  });
});
