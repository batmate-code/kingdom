import { CHARACTERS, type CharacterId, type DecreeId, type FactionId } from '@vampire/data';

/** Арты персонажей автора (1200 × 900, WebP) — по id персонажа. */
const ART_URLS = import.meta.glob('./assets/art/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** Сценки указов автора (1200 × 672, WebP) — по id указа; оригиналы в docs/images/decrees. */
const DECREE_URLS = import.meta.glob('./assets/decrees/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** Арты фракций автора: лицо главы (200 × 200) и сценка (1200 × 672); оригиналы в docs/images/factions. */
const FACTION_URLS = import.meta.glob('./assets/factions/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** Прежние карты-картинки: сейчас нужна только рубашка (_back). */
const CARD_URLS = import.meta.glob('../../../docs/images/cards/_back.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export function artUrl(id: CharacterId): string | undefined {
  return ART_URLS[`./assets/art/${CHARACTERS[id].art ?? id}.webp`];
}

export function decreeArtUrl(id: DecreeId): string | undefined {
  return DECREE_URLS[`./assets/decrees/${id}.webp`];
}

export function factionArtUrl(id: FactionId, kind: 'face' | 'scene'): string | undefined {
  return FACTION_URLS[`./assets/factions/${id}-${kind}.webp`];
}

/** Текст карты одной строкой для подсказок: эффект и эффекты стажа (п. 139). */
export function characterText(id: CharacterId): string {
  const { text, seniority = [] } = CHARACTERS[id];
  return [
    text,
    ...seniority.map(
      (l) => `${l.kind === 'keep' ? 'хранить' : 'сбросить'} ${l.count} стажа — ${l.text}`,
    ),
  ].join('; ');
}

/** Рубашка карты (рабочий без улучшения). */
export function backUrl(): string | undefined {
  return Object.values(CARD_URLS)[0];
}
