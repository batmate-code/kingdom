import { describe, expect, it } from 'vitest';
import { resolveConfig } from './config';
import { actionLabel, playerName, setPlayerNames } from './labels';
import { createGame } from './engine';

describe('Имена игроков (автор 30.11)', () => {
  it('имя из настроек партии, пустое — «Игрок N»', () => {
    const config = resolveConfig({ playerCount: 3, playerNames: [' Аня ', '', 'Боря', 'лишний'] });
    expect(config.playerNames).toEqual(['Аня', '', 'Боря']);
    setPlayerNames(config.playerNames);
    expect([0, 1, 2].map(playerName)).toEqual(['Аня', 'Игрок 2', 'Боря']);
    setPlayerNames([]);
  });
});

describe('Подпись Мессы', () => {
  it('показывает реальный обмен (2 золота → 6 крови), а не «1×»', () => {
    const s = createGame({ playerCount: 3 }, 1);
    const label = actionLabel(s, {
      type: 'locationAction',
      choice: { kind: 'mass', from: 'gold', times: 1 },
    });
    expect(label).toBe('Месса: 2 зол → 6 кр');
  });
});
