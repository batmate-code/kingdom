import type { CharacterId, SeniorityLine } from '@vampire/data';
import styles from './Seniority.module.css';
import { RichText } from './Icon';

/** Шеврон стажа; `burn` — перечёркнутый (жетон сбрасывают). */
export function Chevron({ burn }: { burn?: boolean }) {
  return (
    <svg viewBox="0 0 20 22" className={styles.chevron} aria-hidden>
      <path d="M0 0H20V14L10 22L0 14Z" fill="#17120f" />
      <path d="M1 12L10 5L19 12V8L10 1L1 8Z" fill="#f0c468" />
      {burn && <path d="M2 3L18 19M18 3L2 19" stroke="#e8391d" strokeWidth={4} />}
    </svg>
  );
}

/** Места жетонов на арте (центр, em карты): лицо персонажа и содержание слева сверху свободны. */
const SPOTS = [
  [12.4, 3.3],
  [3.7, 8.7],
  [12.2, 8.5],
  [8, 9.2],
] as const;

const hash = (s: string) =>
  [...s].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0;

/**
 * Накопленный стаж — крупные жетоны вразброс поверх карты (автор 31.12). Разброс зависит только от
 * персонажа и номера жетона: на панели и в лупе они лежат одинаково и не прыгают при перерисовке.
 */
export function SeniorityTokens({ id, count }: { id: CharacterId; count: number }) {
  if (count <= 0) return null;
  const first = hash(id) % SPOTS.length;
  return (
    <div className={styles.tokens} role="img" aria-label={`Стаж: ${count}`}>
      {Array.from({ length: count }, (_, i) => {
        const [x, y] = SPOTS[(first + i) % SPOTS.length] ?? SPOTS[0];
        /** Отклонение от −1 до 1. */
        const off = (axis: string) => (hash(`${axis}${i}${id}`) % 201) / 100 - 1;
        return (
          <svg
            key={i}
            viewBox="0 0 48 48"
            className={styles.token}
            style={{
              left: `${x + off('x') * 0.7}em`,
              top: `${y + off('y') * 0.5}em`,
              rotate: `${off('r') * 32}deg`,
            }}
          >
            <circle cx={24} cy={24} r={22} fill="#17120f" stroke="#f0c468" strokeWidth={3} />
            <circle cx={24} cy={24} r={17.5} fill="none" stroke="#f0c468" strokeOpacity={0.4} />
            <path d="M11 33L24 22L37 33V25L24 14L11 25Z" fill="#f0c468" />
          </svg>
        );
      })}
    </div>
  );
}

/**
 * Эффекты стажа на карте (п. 139): шевроны — сколько жетонов хранить или сбросить. `have` — стаж
 * рабочего: доступные сейчас строки подсвечены.
 */
export function SeniorityLines({
  lines,
  have,
}: {
  lines: readonly SeniorityLine[];
  have?: number | undefined;
}) {
  return (
    <ul className={styles.lines} data-tour="seniority">
      {lines.map((l) => (
        <li
          key={`${l.kind}${l.count}`}
          className={have !== undefined && have >= l.count ? styles.ready : ''}
          title={`${l.kind === 'burn' ? 'Сбросить' : 'Хранить'} стажа: ${l.count}`}
        >
          <span
            className={styles.cost}
            role="img"
            aria-label={`${l.kind === 'burn' ? 'сбросить' : 'хранить'} ${l.count}`}
          >
            {Array.from({ length: l.count }, (_, i) => (
              <Chevron key={i} burn={l.kind === 'burn'} />
            ))}
          </span>
          <span>
            <RichText text={l.text} />
          </span>
        </li>
      ))}
    </ul>
  );
}
