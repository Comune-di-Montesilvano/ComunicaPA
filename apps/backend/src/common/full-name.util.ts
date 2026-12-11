/**
 * Nominativo su una riga: a capo reali e sequenze di escape letterali
 * (`\n`, `\r`, `\t` scritti come backslash + lettera, visti dal vivo nella
 * colonna "destinatario" dei tracciati Maggioli: "…COLLETTIVAMENTE\nAGLI
 * EREDI DI…") diventano uno spazio; spazi multipli ridotti a uno.
 */
export function cleanFullName(raw: string | null | undefined): string {
  return (raw ?? '')
    .replace(/\\[nrt]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
