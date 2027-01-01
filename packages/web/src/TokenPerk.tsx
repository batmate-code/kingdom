import {
  BANNER_TOKENS,
  COMBAT_TOKENS,
  type CombatTokenId,
  type FactionId,
  type FactionSettings,
} from '@vampire/data';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './TokenPerk.module.css';

/** Особенность жетона боя у фракции (п. 137): Пустышка Знати, Манёвр Торговцев и Власти; иначе null. */
export function tokenPerk(
  token: CombatTokenId,
  faction: FactionId | undefined,
  s: FactionSettings,
): string | null {
  if (faction === 'nobility')
    return token === 'decoy' ? `Победа с Пустышкой даёт +${s.decoyPrestige} престиж` : null;
  if (!faction || !COMBAT_TOKENS[token].sharesWith) return null;
  return faction === 'merchants'
    ? `Поймал Щит — откуп ${s.bribeGold} золота, и Манёвр всё равно сработает`
    : `Или «Знамя» — прибавить к силе ${BANNER_TOKENS} жетона из мешка Правителя`;
}

const MARK: Record<FactionId, ReactNode> = {
  nobility: <Icon name="prestige" />,
  merchants: <Icon name="gold" />,
  power: '♜',
};

/** Значок особого жетона: чем платят или что получают. */
export function PerkMark({ faction, corner }: { faction: FactionId; corner?: boolean }) {
  return <span className={corner ? styles.corner : styles.inline}>{MARK[faction]}</span>;
}
