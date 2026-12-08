import { createGame, type Action } from '@vampire/core';
import { CITY_CARDS } from '@vampire/data';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChoiceModal } from './ChoiceModal';

describe('Окно выбора', () => {
  it('при выборе стороны в Городе показывает карту наград, силы сторон и правило ничьей', () => {
    const start = createGame({ playerCount: 3, rules: { conflictModel: 'ruler' } }, 1);
    const card = start.ruler?.cityCard;
    if (!card) throw new Error('нет карты Города');
    const state = { ...start, pending: { kind: 'citySide' as const, player: 0, workerId: 'p0w0' } };
    const actions: Action[] = [
      { type: 'citySide', side: 'gold' },
      { type: 'citySide', side: 'blue' },
    ];
    const html = renderToStaticMarkup(
      <ChoiceModal state={state} actions={actions} viewer={0} onPick={() => {}} />,
    );
    expect(html).toContain(`Карта «${CITY_CARDS[card].name}»`);
    expect(html).toContain('против');
    expect(html).toContain('Равенство сторон — победа Правителя');
  });
});
