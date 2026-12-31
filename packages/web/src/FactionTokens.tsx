import {
  BANNER_TOKENS,
  COMBAT_TOKENS,
  ERRAND_PRESTIGE,
  type FactionId,
  type FactionSettings,
} from '@vampire/data';
import type { ReactNode } from 'react';
import { TOKEN_IMG } from './CombatModal';
import styles from './FactionTokens.module.css';
import { Icon, RichText } from './Icon';
import { Chevron } from './Seniority';

/** Жетоны фракции картинками: что отдаёте → что получаете, под ними — правило словами. */
interface TokenCard {
  name: string;
  formula: ReactNode;
  text: string;
}

const Arrow = () => <span className={styles.arrow}>→</span>;
const Rook = () => <span className={styles.rook}>♜</span>;
const Token = ({ id, off }: { id: 'decoy' | 'reinforce' | 'shield'; off?: boolean }) => (
  <span className={`${styles.token} ${off ? styles.off : ''}`}>
    <img src={TOKEN_IMG[id]} alt="" />
  </span>
);

/** Слот, где рядом с чужим рабочим встал ваш. */
const SharedSlot = () => (
  <svg className={styles.slot} viewBox="0 0 44 28" aria-hidden>
    <rect x="1.5" y="1.5" width="41" height="25" rx="8" fill="none" stroke="#c9a24a" />
    <circle cx="15" cy="14" r="8" fill="#7d7488" />
    <circle cx="28" cy="14" r="8" fill="#7be0e0" stroke="#1b1620" strokeWidth="2" />
  </svg>
);

const CARDS: Record<FactionId, (s: FactionSettings) => { token: TokenCard; combat: TokenCard }> = {
  nobility: (s) => ({
    token: {
      name: '«Стаж в бой»',
      formula: (
        <>
          <Chevron />
          <Chevron />
          <Arrow />
          <Icon name="strengthToken" />
          <Icon name="strengthToken" />
        </>
      ),
      text: 'Сначала срабатывает карта рабочего, потом весь её оставшийся стаж превращается в жетоны силы в этом регионе, 1 к 1',
    },
    combat: {
      name: 'Пустышка',
      formula: (
        <>
          <Token id="decoy" />
          <span>+ 1-е место</span>
          <Arrow />
          <RichText text={`+${s.decoyPrestige} престиж`} />
        </>
      ),
      text: 'Победили в бою, выложив Пустышку, — получаете престиж. У соперников она ничего не даёт',
    },
  }),
  merchants: (s) => ({
    token: {
      name: '«Сделка»',
      formula: (
        <>
          <RichText text={`${s.dealGold} золота`} />
          <Arrow />
          <SharedSlot />
        </>
      ),
      text: 'Встаньте в слот, занятый соперником, и сделайте его действие. Золото — владельцу слота, его рабочий остаётся на месте',
    },
    combat: {
      name: 'Манёвр',
      formula: (
        <>
          <Token id="shield" off />
          <RichText text={`+ ${s.bribeGold} золота`} />
          <Arrow />
          <Token id="reinforce" />
          <span className={styles.ok}>✓</span>
        </>
      ),
      text: `Щит поймал ваш Манёвр — заплатите владельцу Щита. Манёвр сработает, а Щит не получит за него +${COMBAT_TOKENS.shield.strength} к силе`,
    },
  }),
  power: () => ({
    token: {
      name: '«Высочайшее поручение»',
      formula: (
        <>
          <Rook />
          <span>+ 1-е место</span>
          <Arrow />
          <RichText text={`+${ERRAND_PRESTIGE} престижа`} />
        </>
      ),
      text: 'Правитель переходит в регион, куда вы ставите рабочего. Получили там награду за 1-е место — ещё и престиж',
    },
    combat: {
      name: 'Манёвр: режим «Знамя»',
      formula: (
        <>
          <Token id="reinforce" />
          <Arrow />
          {Array.from({ length: BANNER_TOKENS }, (_, i) => (
            <Rook key={i} />
          ))}
          <span>к силе</span>
        </>
      ),
      text: `Третий режим Манёвра: тянете ${BANNER_TOKENS} жетона из мешка Правителя и добавляете их силу к своей. Щит его ловит, как любой Манёвр`,
    },
  }),
};

export function FactionTokens({ id, settings }: { id: FactionId; settings: FactionSettings }) {
  const { token, combat } = CARDS[id](settings);
  return (
    <div className={styles.cards}>
      {(
        [
          ['Раз в раунд, когда ставите рабочего', token],
          ['Ваш особый жетон боя', combat],
        ] as const
      ).map(([when, card]) => (
        <section key={when} className={styles.card}>
          <span className={styles.when}>{when}</span>
          <b className={styles.name}>{card.name}</b>
          <span className={styles.formula}>{card.formula}</span>
          <span className={styles.text}>{card.text}</span>
        </section>
      ))}
    </div>
  );
}
