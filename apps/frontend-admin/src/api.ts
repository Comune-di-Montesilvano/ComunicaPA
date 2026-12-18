// Accesso alle API del backend: base dalla config runtime (/config.js) e
// fetch autenticato degli operatori (Bearer; 401 = sessione scaduta).

declare global {
  interface Window {
    __COMUNICAPA_CONFIG__?: { apiBase?: string; sentryDsn?: string; sentryEnvironment?: string };
  }
}

// `typeof window`: il modulo è importato anche dai test (ambiente node).
const runtimeConfig = typeof window !== 'undefined' ? window.__COMUNICAPA_CONFIG__ : undefined;

export const API_BASE = runtimeConfig?.apiBase ?? 'http://localhost:8080';
export const ADMIN_API_BASE = `${API_BASE}/admin`;

export class ApiAuthError extends Error {
  constructor() {
    super('Sessione scaduta. Effettua nuovamente il login.');
    this.name = 'ApiAuthError';
  }
}

export type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

/** `path` relativo ad ADMIN_API_BASE. Su 401 chiama `onUnauthorized()` e lancia ApiAuthError. */
export function createApiFetch(getToken: () => string | null, onUnauthorized: () => void): ApiFetch {
  return async (path, init = {}) => {
    const headers = new Headers(init.headers);
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(`${ADMIN_API_BASE}${path}`, { ...init, headers });
    if (res.status === 401) {
      onUnauthorized();
      throw new ApiAuthError();
    }
    return res;
  };
}

/** Token illeggibile o con `exp` passato: la sessione va chiusa senza chiamare il backend. */
export function isJwtExpired(tokenStr: string): boolean {
  try {
    const payloadBase64 = tokenStr.split('.')[1];
    if (!payloadBase64) return true;
    const json = JSON.parse(atob(payloadBase64));
    if (!json.exp) return false;
    return Date.now() >= json.exp * 1000;
  } catch {
    return true;
  }
}
