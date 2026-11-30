import { describe, expect, it } from 'vitest';
import { resolveConfig } from './config';
import { playerName, setPlayerNames } from './labels';

describe('Имена игроков (автор 30.11)', () => {
  it('имя из настроек партии, пустое — «Игрок N»', () => {
    const config = resolveConfig({ playerCount: 3, playerNames: [' Аня ', '', 'Боря', 'лишний'] });
    expect(config.playerNames).toEqual(['Аня', '', 'Боря']);
    setPlayerNames(config.playerNames);
    expect([0, 1, 2].map(playerName)).toEqual(['Аня', 'Игрок 2', 'Боря']);
    setPlayerNames([]);
  });
});
