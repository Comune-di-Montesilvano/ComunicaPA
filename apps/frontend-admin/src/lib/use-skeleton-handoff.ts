import { useState } from 'react';

/**
 * Classe di dissolvenza (`sk-in`) per il contenuto che sostituisce lo scheletro, solo se
 * in questa vista lo scheletro è stato davvero mostrato: aggiornamenti in background,
 * polling o rientro con dati già in cache non animano.
 */
export function useSkeletonHandoff(loading: boolean): string | undefined {
  const [shown, setShown] = useState(loading);
  if (loading && !shown) setShown(true);
  return shown && !loading ? 'sk-in' : undefined;
}
