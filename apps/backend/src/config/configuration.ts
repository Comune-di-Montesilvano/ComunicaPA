export interface AppConfiguration {
  port: number;
  nodeEnv: string;
  database: {
    url: string;
  };
  redis: {
    url: string;
  };
  jwt: {
    secret: string;
    expiresIn: string;
  };
  ldap: {
    host: string;
    baseDn: string;
    userDnTemplate: string;
    tlsSkipVerify: boolean;
    startTls: boolean;
    bindDn: string;
    bindPassword: string;
    requiredGroup: string;
    adminGroup: string;
    adminUsernames: string[];
  };
  login: {
    /** Login falliti per utente prima del blocco di 15 minuti. */
    maxFailedAttempts: number;
    /** Proxy davanti al backend (nginx compreso); null = sconosciuto, limite per IP spento. */
    trustProxyHops: number | null;
  };
  downloadLink: {
    secret: string;
  };
  pdfExtractor: {
    url: string;
  };
}

/** Intero >= 1 da env; null se assente o vuota (il compose passa '' per le variabili non impostate). */
function positiveInt(name: string): number | null {
  const raw = (process.env[name] ?? '').trim();
  if (raw === '') return null;
  if (!/^[1-9]\d*$/.test(raw)) throw new Error(`${name} deve essere un intero maggiore o uguale a 1 (valore: "${raw}")`);
  return Number(raw);
}

export default (): AppConfiguration => ({
  port: parseInt(process.env['PORT'] ?? '8080', 10),
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  database: {
    url: process.env['DATABASE_URL'] ?? '',
  },
  redis: {
    url: process.env['REDIS_URL'] ?? '',
  },
  jwt: {
    secret: process.env['JWT_SECRET'] ?? 'change-me-in-production',
    expiresIn: process.env['JWT_EXPIRES_IN'] ?? '8h',
  },
  ldap: {
    host: process.env['LDAP_HOST'] ?? '',
    baseDn: process.env['LDAP_BASE_DN'] ?? '',
    userDnTemplate: process.env['LDAP_USER_DN_TEMPLATE'] ?? '%s',
    tlsSkipVerify: process.env['LDAP_TLS_SKIP_VERIFY'] === 'true',
    startTls: process.env['LDAP_STARTTLS'] === 'true',
    bindDn: process.env['LDAP_BIND_DN'] ?? '',
    bindPassword: process.env['LDAP_BIND_PASSWORD'] ?? '',
    requiredGroup: process.env['LDAP_REQUIRED_GROUP'] ?? 'COMUNICAPA_USERS',
    adminGroup: process.env['LDAP_ADMIN_GROUP'] ?? 'COMUNICAPA_ADMINS',
    adminUsernames: (process.env['LDAP_ADMIN_USERNAMES'] ?? '')
      .split(',')
      .map((u) => u.trim().toLowerCase())
      .filter((u) => u.length > 0),
  },
  login: {
    maxFailedAttempts: positiveInt('LOGIN_MAX_FAILED_ATTEMPTS') ?? 10,
    trustProxyHops: positiveInt('TRUST_PROXY_HOPS'),
  },
  downloadLink: {
    secret: process.env['DOWNLOAD_LINK_SECRET'] ?? 'change-me-in-production',
  },
  pdfExtractor: {
    url: process.env['PDF_EXTRACTOR_URL'] ?? 'http://pdf-extractor:8000',
  },
});
