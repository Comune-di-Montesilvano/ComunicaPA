import { useCallback, useEffect, useState } from 'react';
import { pageDirection, type PageDirection } from './page-direction';

const CLEAR_MS = 800;
/** Un cambio pagina il cui caricamento non arriva entro questo tempo non anima più. */
const PENDING_MS = 8000;
/** Righe animate in cascata (le successive entrano insieme all'ultima). */
export const ROWS_STAGGER_MAX = 12;

/** Stile della riga `index` per la cascata (variabile CSS `--i`, vedi `.rows-next`/`.rows-prev`). */
export function rowStagger(index: number): { ['--i']: number } {
  return { '--i': Math.min(index, ROWS_STAGGER_MAX - 1) };
}

/**
 * Animazione delle righe di una tabella al cambio pagina. Si attiva SOLO se un pulsante di
 * paginazione ha chiamato `trigger(paginaCorrente, paginaNuova)` E poi arrivano i dati della
 * nuova pagina (`data` cambia identità): filtri, ordinamento, ricerche e polling non animano.
 * `className` e `key` vanno sul `<tbody>` (la chiave rimonta le righe e riavvia l'animazione).
 */
export function useRowsAnimation(data: unknown): {
  className: string | undefined;
  key: number;
  trigger: (from: number, to: number) => void;
} {
  const [pending, setPending] = useState<PageDirection | null>(null);
  const [seen, setSeen] = useState(data);
  const [active, setActive] = useState<{ dir: PageDirection | null; n: number }>({ dir: null, n: 0 });

  // Arrivati i dati dopo un cambio pagina esplicito: parte l'animazione (aggiornamento durante il render)
  if (data !== seen) {
    setSeen(data);
    if (pending) {
      setActive((s) => ({ dir: pending, n: s.n + 1 }));
      setPending(null);
    }
  }

  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setPending(null), PENDING_MS);
    return () => clearTimeout(t);
  }, [pending]);
  useEffect(() => {
    if (!active.dir) return;
    // Tolta la classe, un'eventuale riga nuova da polling non rianima
    const t = setTimeout(() => setActive((s) => ({ ...s, dir: null })), CLEAR_MS);
    return () => clearTimeout(t);
  }, [active]);

  const trigger = useCallback((from: number, to: number) => {
    const dir = pageDirection(from, to);
    if (dir) setPending(dir);
  }, []);
  return { className: active.dir ? `rows-${active.dir}` : undefined, key: active.n, trigger };
}
