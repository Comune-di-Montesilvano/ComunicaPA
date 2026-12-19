import { useState, type AnimationEvent } from 'react';

/**
 * Dissolvenza (`sk-in`) per il contenuto che sostituisce lo scheletro, solo se in questa
 * vista lo scheletro è stato davvero mostrato, e una volta sola: finita l'animazione la
 * classe si toglie, così filtri e rimontaggi non la rigiocano. Aggiornamenti in background,
 * polling o rientro con dati in cache non animano.
 * Uso: `<div className={handoff.className} onAnimationEnd={handoff.onAnimationEnd}>`.
 */
export function useSkeletonHandoff(loading: boolean): {
  className: string | undefined;
  onAnimationEnd: (e: AnimationEvent<HTMLElement>) => void;
} {
  const [shown, setShown] = useState(loading);
  const [done, setDone] = useState(false);
  if (loading && !shown) setShown(true);
  if (loading && done) setDone(false);
  return {
    className: shown && !loading && !done ? 'sk-in' : undefined,
    onAnimationEnd: (e) => {
      if (e.target === e.currentTarget && e.animationName === 'mo-fade-up') setDone(true);
    },
  };
}
