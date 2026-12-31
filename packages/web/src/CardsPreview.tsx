import { CHARACTER_ORDER, CHARACTERS, SENIORITY_ORDER, type CharacterId } from '@vampire/data';
import { CharacterCard, type CardSize } from './CharacterCard';

/** Страница проверки карт (?cards): все персонажи в трёх размерах. */
const SIZES: { size: CardSize; width: number; title: string }[] = [
  { size: 'lg', width: 260, title: 'Большой — драфт и лупа' },
  { size: 'md', width: 180, title: 'Средний — окно улучшения' },
  { size: 'sm', width: 110, title: 'Маленький — панель игрока' },
];

/** Карты по стоимости содержания (0 → 3), внутри уровня — порядок колоды. */
const byUpkeep = (ids: readonly CharacterId[]) =>
  [...ids].sort((a, b) => CHARACTERS[a].upkeep - CHARACTERS[b].upkeep);

const DECKS = [
  { title: 'Колода со стажем', ids: byUpkeep(SENIORITY_ORDER) },
  { title: 'Прежняя колода', ids: byUpkeep(CHARACTER_ORDER) },
];

export function CardsPreview() {
  return (
    <div style={{ padding: 24, color: '#ece6f2', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontFamily: "'Cormorant SC', serif", margin: '0 0 4px' }}>Карты персонажей</h1>
      {DECKS.map((deck) =>
        SIZES.map(({ size, width, title }) => (
          <section key={deck.title + size} style={{ margin: '24px 0 36px' }}>
            <h2 style={{ fontFamily: "'Cormorant SC', serif", margin: '0 0 12px' }}>
              {deck.title}. {title}
            </h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
              {deck.ids.map((id) => (
                <div key={id} style={{ width }}>
                  <CharacterCard id={id} size={size} />
                </div>
              ))}
            </div>
          </section>
        )),
      )}
    </div>
  );
}
