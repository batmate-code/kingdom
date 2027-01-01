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

const html = (r: CombatReport, veto: number | null = null) =>
  renderToStaticMarkup(
    <CombatResultModal
      report={r}
      rules={createGame({ rules: { factions: true } }, 1).config.rules}
      earlier={[]}
      viewer={0}
      veto={veto}
      factions={[]}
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

describe('Итоги боя: ничья (п. 164)', () => {
  const tie: CombatReport = {
    ...report,
    strengths: [0, 1].map((player) => ({ player, strength: 2, workers: 1 })),
  };

  it('Равные силы: первого нет, названа награда за 2-е место', () => {
    const text = html({ ...tie, winner: null, second: [0, 1] });
    expect(text).toContain('Ничья за 1-е место');
    expect(text).toContain('Награда за 2-е место: Вы, ');
  });

  it('Победу при равных силах объясняет «Право вето», и только если оно у победителя', () => {
    expect(html({ ...tie, second: [1] }, 0)).toContain('Право вето');
    expect(html({ ...tie, second: [1] })).not.toContain('Право вето');
    expect(html(report, 0)).not.toContain('Право вето');
  });
});
