import { useState } from 'react';

/**
 * Ultimo valore non nullo: una finestra che si chiude (dati a null) resta
 * disegnata con i dati di prima durante l'animazione di uscita.
 */
export function useLastNonNull<T>(value: T | null): T | null {
  const [last, setLast] = useState<T | null>(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
