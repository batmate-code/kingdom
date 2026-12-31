import { ERRAND_PRESTIGE } from '@vampire/data';
import { createGame } from '@vampire/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CombatResultModal } from './CombatResultModal';
import type { CombatReport } from './store';

const report: CombatReport = {
  id: 1,
  round: 1,
  region: 'forest',
  plays: [],
  strengths: [{ player: 0, strength: 2, workers: 1 }],
  winner: 0,
  ruler: null,
  second: [],
  level: 1,
};

const html = (r: CombatReport) =>
  renderToStaticMarkup(
    <CombatResultModal
      report={r}
      rules={createGame({ rules: { factions: true } }, 1).config.rules}
      earlier={[]}
      viewer={0}
      onClose={() => undefined}
    />,
  );

describe('Итоги боя: «Высочайшее поручение» (пп. 145–146)', () => {
  it('Престиж за поручение назван отдельно и только когда оно выполнено', () => {
    expect(html({ ...report, errand: { player: 0, prestige: ERRAND_PRESTIGE } })).toContain(
      `Высочайшее поручение: Вы +${ERRAND_PRESTIGE} престижа`,
    );
    expect(html(report)).not.toContain('Высочайшее поручение');
  });
});
