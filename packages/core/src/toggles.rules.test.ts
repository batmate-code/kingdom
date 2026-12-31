import { describe, expect, it } from 'vitest';
import { getObservation } from './engine';
import { edit, locationOptions, newGame, place, setResources, setWorker, turnTo } from './testing';

describe('Переключатели спорных правил (вариант B)', () => {
  it('OQ-6: Подполье предлагает только те копии, которые есть чем выполнить', () => {
    let s = turnTo(newGame({ rules: { copyAllowsUselessTarget: false } }), 0);
    s = setResources(s, 0, { gold: 1, blood: 0, ore: 0 });
    s = place(s, 'underground', 1);
    const targets = locationOptions(s).flatMap((o) =>
      o.kind === 'copy' ? [`${o.location}/${o.slot}`] : [],
    );
    // После входа (1) золота 0, копия бесплатна (автор 23.11): Месса и Рынок-1 бесполезны (нет руды);
    // Город копировать нельзя (автор 24.11).
    expect(targets).toEqual([
      'mine/1',
      'mine/2',
      'witchCircle/1',
      'witchCircle/2',
      'lair/1',
      'lair/2',
      'market/2',
      'tavern/2',
    ]);
  });
});

describe('Скрытая информация', () => {
  it('Состояния, различающиеся только скрытым, дают одинаковое наблюдение', () => {
    const a = setWorker(newGame({}, 9), 'p0w0', {});
    const b = edit(a, (d) => {
      d.rng = d.rng + 12345;
      // Порядок колоды — скрытый.
      d.deck = [...d.deck].reverse();
    });
    expect(getObservation(b, 1)).toEqual(getObservation(a, 1));
  });
});
