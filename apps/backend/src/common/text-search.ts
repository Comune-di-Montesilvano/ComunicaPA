/**
 * Ricerca per sotto-stringa nei campi di testo libero (nome destinatario,
 * nome campagna, registro attività): accenti e maiuscole non contano
 * (estensione Postgres `unaccent`, migration EnableUnaccent).
 */

/** Pattern LIKE "contiene": `%`, `_` e `\` scritti dall'operatore valgono letterali. */
export function containsPattern(text: string): string {
  return `%${text.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Condizione SQL che confronta `columnSql` col parametro `:param` senza accenti né maiuscole. */
export function foldedLikeSql(columnSql: string, param: string): string {
  return `unaccent(lower(${columnSql})) LIKE unaccent(lower(:${param}))`;
}
