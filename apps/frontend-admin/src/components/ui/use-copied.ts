import { useCallback, useEffect, useRef, useState } from 'react';
import { notify } from '../../notify';

/**
 * Copia negli appunti con conferma visiva: `isCopied(chiave)` vale true per
 * `ms` dopo una copia riuscita (una chiave per bottone, se ce n'è più d'uno);
 * `onCopied` solo a copia riuscita, l'errore va in un avviso.
 */
export function useCopied(ms = 1500) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = useCallback((text: string, key = 'default', onCopied?: () => void) => {
    navigator.clipboard.writeText(text).then(
      () => {
        clearTimeout(timer.current);
        setCopiedKey(key);
        timer.current = setTimeout(() => setCopiedKey(null), ms);
        onCopied?.();
      },
      () => notify.error('Copia negli appunti non riuscita'),
    );
  }, [ms]);
  const isCopied = useCallback((key = 'default') => copiedKey === key, [copiedKey]);
  return { copy, isCopied };
}
