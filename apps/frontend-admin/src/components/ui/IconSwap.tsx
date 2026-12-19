import type { ReactNode } from 'react';

/**
 * Due icone sovrapposte che si scambiano con dissolvenza, sfocatura e scala
 * (es. copia → copiato). Stile `.icon-swap` in motion.css.
 */
export function IconSwap({ swapped, from, to }: { swapped: boolean; from: ReactNode; to: ReactNode }) {
  return (
    <span className={`icon-swap${swapped ? ' is-swapped' : ''}`} aria-hidden="true">
      <span>{from}</span>
      <span>{to}</span>
    </span>
  );
}
