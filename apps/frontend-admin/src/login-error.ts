/** Messaggio da mostrare nella pagina di login quando `auth/login` risponde con un errore. */
export function loginErrorMessage(status: number, body: { message?: string; retryAfterSeconds?: number }): string {
  if (status === 429) {
    if (!body.retryAfterSeconds) return 'Troppi tentativi falliti. Riprova più tardi.';
    const minutes = Math.max(1, Math.ceil(body.retryAfterSeconds / 60));
    return `Troppi tentativi falliti. Riprova tra ${minutes} ${minutes === 1 ? 'minuto' : 'minuti'}.`;
  }
  return body.message || 'Credenziali non valide o servizio LDAP non disponibile.';
}
