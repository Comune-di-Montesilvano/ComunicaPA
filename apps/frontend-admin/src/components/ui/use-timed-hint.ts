// Un suggerimento che compare quando cambia il suo testo (o su richiesta) e sparisce
// da solo dopo `ms`. Testo vuoto = nascosto subito.

import { useCallback, useEffect, useRef, useState } from 'react';

export const HINT_TIMEOUT_MS = 10_000;

export function useTimedHint(text: string, ms: number = HINT_TIMEOUT_MS): { visible: boolean; show: () => void } {
  const [visible, setVisible] = useState(text !== '');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback(() => {
    clearTimeout(timer.current);
    setVisible(true);
    timer.current = setTimeout(() => setVisible(false), ms);
  }, [ms]);
  useEffect(() => {
    if (text === '') { clearTimeout(timer.current); setVisible(false); return; }
    show();
  }, [text, show]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { visible: visible && text !== '', show };
}
