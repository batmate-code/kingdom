import { DECREE_ORDER, FACTIONS, type FactionId } from '@vampire/data';
import { expect, test } from 'vitest';
import { decreeArtUrl, factionArtUrl } from './cards';

test('у каждого указа есть своя сценка', () => {
  const urls = DECREE_ORDER.map(decreeArtUrl);
  expect(urls.every(Boolean)).toBe(true);
  expect(new Set(urls).size).toBe(DECREE_ORDER.length);
});

test('у каждой фракции есть портрет и сценка', () => {
  const urls = (Object.keys(FACTIONS) as FactionId[]).flatMap((id) => [
    factionArtUrl(id, 'face'),
    factionArtUrl(id, 'scene'),
  ]);
  expect(urls.every(Boolean)).toBe(true);
  expect(new Set(urls).size).toBe(urls.length);
});
