import styles from './holiday.module.css';

type SantaHatProps = {
  className?: string;
};

/**
 * A small Santa hat drawn to sit on the Gladiator sun.
 * Hidden unless the holiday season is on (see utils/holidaySeason).
 */
export function SantaHat({ className }: SantaHatProps) {
  return (
    <svg
      aria-hidden="true"
      className={`${styles.hat} ${className ?? ''}`}
      focusable="false"
      viewBox="0 0 64 56"
    >
      <path
        d="M9 43C10 26 20 9 37 6c11-2 19 5 22 16-4-4-10-6-15-4 4 8 8 16 10 25Z"
        fill="#d62e2e"
      />
      <path
        d="M44 18c4 8 8 16 10 25H40c1-9 2-17 4-25Zm15 4c-4-4-10-6-15-4 4-3 9-4 15 4Z"
        fill="#a91f22"
      />
      <path
        d="M14 34c4-14 12-22 22-25-7 6-13 14-16 25Z"
        fill="#ff6b5e"
        opacity="0.45"
      />
      <rect fill="#ffffff" height="13" rx="6.5" width="58" x="3" y="38" />
      <path
        d="M9.5 46.5h45a6.5 6.5 0 0 0 6.2-4.5 6.5 6.5 0 0 1-6.2 9h-45a6.5 6.5 0 0 1-6.2-9 6.5 6.5 0 0 0 6.2 4.5Z"
        fill="#dfe7ee"
      />
      <circle cx="58" cy="25" fill="#ffffff" r="6" />
      <circle cx="59.5" cy="27" fill="#dfe7ee" r="3.4" />
    </svg>
  );
}

const FLAKES = Array.from({ length: 28 }, (_, index) => {
  // Deterministic spread so server and client render the same flakes.
  const left = (index * 37.3) % 100;
  const size = 0.3 + ((index * 7) % 5) * 0.12;
  const duration = 11 + ((index * 13) % 9);
  const delay = -((index * 5.7) % duration);
  const drift = (index % 2 === 0 ? 1 : -1) * (2 + (index % 4));

  return { left, size, duration, delay, drift };
});

/** Light snowfall for dark hero areas. Hidden outside the season. */
export function Snowfall() {
  return (
    <div aria-hidden="true" className={styles.snow}>
      {FLAKES.map((flake, index) => (
        <span
          key={index}
          style={
            {
              left: `${flake.left}%`,
              width: `${flake.size}rem`,
              height: `${flake.size}rem`,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              '--snow-drift': `${flake.drift}rem`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Shows its children only during the holiday season. */
export function HolidayOnly({ children }: { children: React.ReactNode }) {
  return <span className={styles.holidayOnly}>{children}</span>;
}

/** Shows its children only outside the holiday season. */
export function DefaultOnly({ children }: { children: React.ReactNode }) {
  return <span className={styles.defaultOnly}>{children}</span>;
}
