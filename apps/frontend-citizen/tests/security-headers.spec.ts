import { afterEach, describe, expect, it } from 'vitest';

// tsconfig dei test senza tipi Node: import dinamici tipizzati a mano (come theme.spec dell'admin)
const { execFileSync } = (await import('node:child_process' as string)) as {
  execFileSync: (file: string, args: string[], opts: { env: Record<string, string> }) => unknown;
};
const { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } = (await import('node:fs' as string)) as {
  mkdtempSync: (prefix: string) => string;
  readdirSync: (dir: string) => string[];
  readFileSync: (path: string, encoding: 'utf8') => string;
  rmSync: (path: string, opts: { recursive: boolean }) => void;
  statSync: (path: string) => { isDirectory(): boolean };
};
const { tmpdir } = (await import('node:os' as string)) as { tmpdir: () => string };
const { join } = (await import('node:path' as string)) as { join: (...parts: string[]) => string };
const { fileURLToPath } = (await import('node:url' as string)) as { fileURLToPath: (url: URL) => string };
const { env: processEnv } = (await import('node:process' as string)) as { env: Record<string, string | undefined> };

const APP = fileURLToPath(new URL('..', import.meta.url));
const INCLUDE = 'include /tmp/runtime-config/security-headers.conf;';
const dirs: string[] = [];

/** Esegue lo script di avvio del container e restituisce security-headers.conf. */
function generate(env: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-config-'));
  dirs.push(dir);
  execFileSync('sh', [join(APP, 'nginx/20-runtime-config.sh')], {
    env: { PATH: processEnv['PATH'] ?? '', RUNTIME_CONFIG_DIR: dir, ...env },
  });
  return readFileSync(join(dir, 'security-headers.conf'), 'utf8');
}

function directive(conf: string, name: string): string | undefined {
  const csp = /^add_header Content-Security-Policy "([^"]*)" always;$/m.exec(conf)?.[1] ?? '';
  const found = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  return found?.slice(name.length + 1);
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(css|html|tsx?)$/.test(name) ? [path] : [];
  });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

describe('header di sicurezza generati all\'avvio', () => {
  it('senza DSN: connect-src solo self', () => {
    expect(directive(generate(), 'connect-src')).toBe("'self'");
  });

  it('DSN con chiave: solo l\'origine', () => {
    const conf = generate({ SENTRY_DSN: 'https://abc123@glitchtip.ente.it/4' });
    expect(directive(conf, 'connect-src')).toBe("'self' https://glitchtip.ente.it");
    expect(conf).not.toContain('abc123');
  });

  it('DSN con porta: la porta resta', () => {
    expect(directive(generate({ SENTRY_DSN: 'http://k@glitchtip.ente.it:8000/4' }), 'connect-src'))
      .toBe("'self' http://glitchtip.ente.it:8000");
  });

  it('API_BASE assoluta → la sua origine in connect-src', () => {
    expect(directive(generate({ API_BASE: 'https://api.ente.it/v1' }), 'connect-src')).toBe("'self' https://api.ente.it");
  });

  it('API_BASE=/api → nessuna origine in più', () => {
    expect(directive(generate({ API_BASE: '/api' }), 'connect-src')).toBe("'self'");
  });

  it('script solo dal portale, niente inline', () => {
    const conf = generate();
    expect(directive(conf, 'default-src')).toBe("'self'");
    expect(directive(conf, 'script-src')).toBe("'self'");
    expect(directive(conf, 'frame-ancestors')).toBe("'self'");
  });

  it('i sei header, tutti con always', () => {
    const lines = generate().trim().split('\n');
    expect(lines.map((l) => l.split(' ')[1])).toEqual([
      'X-Content-Type-Options',
      'X-Frame-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'Strict-Transport-Security',
      'Content-Security-Policy',
    ]);
    for (const line of lines) expect(line).toMatch(/^add_header \S+ .+ always;$/);
  });
});

describe('nginx/default.conf', () => {
  const conf = readFileSync(join(APP, 'nginx/default.conf'), 'utf8');

  it('ogni location con add_header include gli header di sicurezza', () => {
    // In nginx un add_header nella location annulla tutti quelli ereditati dal server.
    const locations = [...conf.matchAll(/^ {4}location [\s\S]*?^ {4}\}/gm)].map((m) => m[0]);
    const withHeaders = locations.filter((l) => l.includes('add_header'));
    expect(withHeaders.length).toBeGreaterThan(0);
    for (const location of withHeaders) expect(location).toContain(INCLUDE);
  });

  it('il blocco server li include per le altre location', () => {
    expect(conf).toMatch(new RegExp(`^ {4}${INCLUDE.replace(/[.]/g, '\\.')}`, 'm'));
  });
});

it('nessun font o stile da terze parti', () => {
  for (const path of [join(APP, 'index.html'), ...sources(join(APP, 'src'))]) {
    expect(readFileSync(path, 'utf8'), path).not.toMatch(/googleapis|gstatic|cdnjs/);
  }
});

it('nessuna immagine da terze parti', () => {
  for (const path of sources(join(APP, 'src'))) {
    expect(readFileSync(path, 'utf8'), path).not.toMatch(/src=["']https?:/);
  }
});
