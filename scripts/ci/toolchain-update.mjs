// Aggiornamento delle versioni fissate che Dependabot non vede: pnpm (packageManager di
// package.json, con hash), corepack (ADD --checksum nei Dockerfile di apps/*/), Playwright
// (@playwright/test in e2e/package.json + PW_IMAGE in e2e/run.sh, tenuti allineati) e la major
// di postgres (solo segnalazione: serve una migrazione dei dati, vedi --tool postgres). Usato da toolchain-version-check.yml:
// sceglie la versione, verifica il tarball contro l'integrity del registry npm, riscrive i
// file e scrive su $GITHUB_OUTPUT cosa ha fatto; branch, commit e PR li fa il workflow.
// Regola come Dependabot: stessa major = auto-merge, major nuova = PR a revisione manuale;
// solo versioni stabili pubblicate da almeno `cooldown` giorni (`major-cooldown` per una major nuova).
// Playwright: mai auto-merge (gli e2e girano solo in release.yml, dopo il merge).
// Uso: node scripts/ci/toolchain-update.mjs --tool pnpm|corepack|playwright|postgres [--cooldown-days 30] [--major-cooldown-days 60] [--root .]
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const STABLE = /^\d+\.\d+\.\d+$/;

export function cmpVersion(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/**
 * Versione da proporre: la più alta della stessa major (automerge), altrimenti la più alta in
 * assoluto (major nuova, revisione manuale). Solo stabili, più recenti del fissato, pubblicate
 * da almeno `cooldownDays` (`majorCooldownDays` per una major diversa). null = niente da fare.
 */
export function pickTarget({ pinned, versions, time, now, cooldownDays, majorCooldownDays = cooldownDays }) {
  const major = pinned.split('.')[0];
  const days = (v) => (v.split('.')[0] === major ? cooldownDays : majorCooldownDays);
  const ok = versions
    .filter((v) => STABLE.test(v) && cmpVersion(v, pinned) > 0)
    .filter((v) => time[v] && now - Date.parse(time[v]) >= days(v) * 86400_000)
    .sort(cmpVersion);
  const same = ok.filter((v) => v.split('.')[0] === major);
  if (same.length) return { target: same.at(-1), automerge: true };
  if (ok.length) return { target: ok.at(-1), automerge: false };
  return null;
}

/**
 * Dati del registry (rete, non fidati) prima di finire in file o in $GITHUB_OUTPUT: solo la
 * forma attesa, mai a capo (un "\n" in $GITHUB_OUTPUT aggiungerebbe output falsi, es. automerge).
 */
const SAFE = {
  version: STABLE,
  sha256: /^[0-9a-f]{64}$/,
  sha512hex: /^[0-9a-f]{128}$/,
  major: /^\d{1,3}$/,
  published: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
};
export function safe(kind, value) {
  const v = String(value ?? '');
  if (!SAFE[kind].test(v)) throw new Error(`${kind} inatteso dal registry: ${JSON.stringify(v).slice(0, 80)}`);
  return v;
}

/** Tarball solo dal registry npm (dist.tarball è un dato del registry stesso). */
export function tarballUrl(pkg, version, url) {
  const base = pkg.split('/').at(-1); // @playwright/test → test-X.Y.Z.tgz
  const expected = `https://registry.npmjs.org/${pkg}/-/${base}-${safe('version', version)}.tgz`;
  if (url !== expected) throw new Error(`dist.tarball inatteso: ${url} (atteso ${expected})`);
  return expected;
}

/** "sha512-<base64>" → hex (formato di packageManager `pnpm@X+sha512.<hex>`). */
export function integrityHex(integrity) {
  const m = /^sha512-([A-Za-z0-9+/=]+)$/.exec(integrity ?? '');
  if (!m) throw new Error(`integrity non sha512: ${integrity}`);
  return safe('sha512hex', Buffer.from(m[1], 'base64').toString('hex'));
}

/** Tarball scaricato coerente con dist.integrity del registry; ritorna lo sha256 hex. */
export function verifyTarball(buf, integrity) {
  const got = `sha512-${createHash('sha512').update(buf).digest('base64')}`;
  if (got !== integrity) throw new Error(`integrity del tarball diversa dal registry: ${got} != ${integrity}`);
  return safe('sha256', createHash('sha256').update(buf).digest('hex'));
}

/** Mai un calo di fiducia: se il fissato aveva l'attestazione di provenienza npm, serve anche sul nuovo. */
export function checkTrust(meta, pinned, target) {
  const had = !!meta.versions?.[pinned]?.dist?.attestations;
  const has = !!meta.versions?.[target]?.dist?.attestations;
  if (had && !has) throw new Error(`${target} senza attestazione di provenienza, ${pinned} l'aveva`);
}

function only(values, what) {
  const u = [...new Set(values)];
  if (u.length !== 1) throw new Error(`${what} incoerenti o assenti: ${u.join(' ') || '(nessuno)'}`);
  return u[0];
}

function dockerfiles(root) {
  const out = [];
  for (const app of readdirSync(join(root, 'apps'), { withFileTypes: true })) {
    if (!app.isDirectory()) continue;
    for (const f of readdirSync(join(root, 'apps', app.name))) {
      // Percorsi con `/` anche su Windows: finiscono in --allow di gh-commit.mjs.
      if (/^Dockerfile(\..+)?$/.test(f)) out.push(`apps/${app.name}/${f}`);
    }
  }
  return out.sort();
}

/** Pacchetto npm da cui leggere le versioni. */
export const NPM_PACKAGE = { pnpm: 'pnpm', corepack: 'corepack', playwright: '@playwright/test' };

const PW_IMAGE_RE = /^PW_IMAGE="mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-noble@sha256:[0-9a-f]{64}"$/m;

/** Versione fissata (e file da riscrivere) per lo strumento. */
export function readPinned(tool, root) {
  if (tool === 'playwright') {
    const pkg = JSON.parse(readFileSync(join(root, 'e2e/package.json'), 'utf8')).devDependencies?.['@playwright/test'] ?? '';
    if (!STABLE.test(pkg)) throw new Error(`@playwright/test in e2e/package.json non è una versione esatta: ${pkg}`);
    const img = PW_IMAGE_RE.exec(readFileSync(join(root, 'e2e/run.sh'), 'utf8'))?.[1];
    if (img !== pkg) throw new Error(`@playwright/test (${pkg}) e PW_IMAGE (${img}) non allineati`);
    return { pinned: pkg };
  }
  if (tool === 'postgres') {
    const m = /image: postgres:(\d+)-alpine@sha256:/.exec(readFileSync(join(root, 'docker-compose.yml'), 'utf8'));
    if (!m) throw new Error('docker-compose.yml: image postgres:<major>-alpine@sha256 non trovata');
    return { pinned: m[1] };
  }
  if (tool === 'pnpm') {
    const pm = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).packageManager ?? '';
    const m = /^pnpm@(\d+\.\d+\.\d+)(\+.*)?$/.exec(pm);
    if (!m) throw new Error(`packageManager inatteso: ${pm}`);
    return { pinned: m[1] };
  }
  const files = dockerfiles(root).filter((f) => readFileSync(join(root, f), 'utf8').includes('corepack-'));
  const texts = files.map((f) => readFileSync(join(root, f), 'utf8'));
  const pinned = only(texts.flatMap((t) => [...t.matchAll(/corepack-(\d+\.\d+\.\d+)\.tgz/g)].map((m) => m[1])), 'versioni corepack');
  const checksum = only(texts.flatMap((t) => [...t.matchAll(/--checksum=sha256:([0-9a-f]{64})/g)].map((m) => m[1])), 'checksum corepack');
  return { pinned, checksum, files };
}

function replaceAll(text, from, to, file) {
  if (!text.includes(from)) throw new Error(`${file}: "${from}" non trovato`);
  return text.split(from).join(to);
}

/** Major postgres più alta tra i tag `<N>-alpine` del registry (null se nessuna più nuova). */
export function newerPostgresMajor(pinned, tags) {
  const majors = tags.map((t) => /^(\d+)-alpine$/.exec(t)?.[1]).filter(Boolean).map(Number);
  const top = Math.max(...majors, Number(pinned));
  return top > Number(pinned) ? String(top) : null;
}

/** Riscrive i file; ritorna i percorsi toccati (per l'allowlist del commit). */
export function applyUpdate({ tool, root, pinned, target: rawTarget, sha256, integrity, checksum, files, imageDigest }) {
  const target = safe('version', rawTarget);
  if (tool === 'playwright') {
    const pj = join(root, 'e2e/package.json');
    writeFileSync(pj, replaceAll(readFileSync(pj, 'utf8'), `"@playwright/test": "${pinned}"`, `"@playwright/test": "${target}"`, 'e2e/package.json'));
    const sh = join(root, 'e2e/run.sh');
    const text = readFileSync(sh, 'utf8');
    if (!PW_IMAGE_RE.test(text)) throw new Error('e2e/run.sh: PW_IMAGE non trovato');
    writeFileSync(sh, text.replace(PW_IMAGE_RE,
      `PW_IMAGE="mcr.microsoft.com/playwright:v${target}-noble@sha256:${safe('sha256', imageDigest)}"`));
    return ['e2e/package.json', 'e2e/run.sh'];
  }
  if (tool === 'pnpm') {
    const p = join(root, 'package.json');
    const text = readFileSync(p, 'utf8');
    const re = /"packageManager":\s*"pnpm@[^"]+"/;
    if (!re.test(text)) throw new Error('package.json: packageManager non trovato');
    writeFileSync(p, text.replace(re, `"packageManager": "pnpm@${target}+sha512.${integrityHex(integrity)}"`));
    return ['package.json'];
  }
  for (const f of files) {
    let text = readFileSync(join(root, f), 'utf8');
    text = replaceAll(text, `corepack-${pinned}.tgz`, `corepack-${target}.tgz`, f);
    text = replaceAll(text, `--checksum=sha256:${checksum}`, `--checksum=sha256:${safe('sha256', sha256)}`, f);
    writeFileSync(join(root, f), text);
  }
  const touched = [...files];
  // Comando documentato per rigenerare il lockfile senza Node sull'host.
  const doc = join(root, 'CLAUDE.md');
  try {
    const text = readFileSync(doc, 'utf8');
    if (text.includes(`corepack@${pinned}`)) {
      writeFileSync(doc, text.split(`corepack@${pinned}`).join(`corepack@${target}`));
      touched.push('CLAUDE.md');
    }
  } catch { /* CLAUDE.md assente: niente da allineare */ }
  return touched;
}

async function main() {
  const { values: a } = parseArgs({ options: {
    tool: { type: 'string' }, 'cooldown-days': { type: 'string', default: '30' },
    'major-cooldown-days': { type: 'string', default: '60' }, root: { type: 'string', default: '.' },
  } });
  if (!['pnpm', 'corepack', 'playwright', 'postgres'].includes(a.tool)) throw new Error('--tool pnpm|corepack|playwright|postgres');
  const root = a.root;
  const pin = readPinned(a.tool, root);
  const out = (k, v) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
  if (a.tool === 'postgres') {
    // Solo segnalazione (issue): una major di postgres richiede dump/restore, mai un bump.
    const res = await fetch('https://hub.docker.com/v2/namespaces/library/repositories/postgres/tags?page_size=100&name=-alpine');
    if (!res.ok) throw new Error(`Docker Hub: HTTP ${res.status}`);
    const major = newerPostgresMajor(pin.pinned, ((await res.json()).results ?? []).map((t) => String(t.name)));
    if (!major) { console.log(`postgres ${pin.pinned}: nessuna major più nuova`); return; }
    console.log(`postgres ${pin.pinned} → ${major}: solo segnalazione`);
    out('pinned', pin.pinned); out('target', safe('major', major)); out('mode', 'issue');
    return;
  }
  const pkg = NPM_PACKAGE[a.tool];
  const meta = await (await fetch(`https://registry.npmjs.org/${pkg}`)).json();
  const pick = pickTarget({
    pinned: pin.pinned, versions: Object.keys(meta.versions ?? {}), time: meta.time ?? {},
    now: Date.now(), cooldownDays: Number(a['cooldown-days']), majorCooldownDays: Number(a['major-cooldown-days']),
  });
  if (!pick) { console.log(`${a.tool} ${pin.pinned}: niente da aggiornare`); return; }
  const target = safe('version', pick.target);
  // Playwright: gli e2e girano solo dopo il merge (release.yml), quindi revisione manuale.
  const automerge = pick.automerge === true && a.tool !== 'playwright';
  const published = safe('published', meta.time[target]);
  checkTrust(meta, pin.pinned, target);
  const dist = meta.versions[target].dist;
  const url = tarballUrl(pkg, target, dist.tarball);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${url}: HTTP ${res.status}`);
  const sha256 = verifyTarball(Buffer.from(await res.arrayBuffer()), dist.integrity);
  let imageDigest;
  if (a.tool === 'playwright') {
    // Immagine ufficiale della stessa versione: digest dal registry MCR (manifest list).
    const res = await fetch(`https://mcr.microsoft.com/v2/playwright/manifests/v${target}-noble`, { method: 'HEAD', headers: {
      Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' } });
    if (res.status === 404) { console.log(`playwright ${target}: immagine MCR v${target}-noble non ancora pubblicata, attendo`); return; }
    if (!res.ok) throw new Error(`MCR: HTTP ${res.status}`);
    imageDigest = safe('sha256', (res.headers.get('docker-content-digest') ?? '').replace(/^sha256:/, ''));
  }
  const touched = applyUpdate({ tool: a.tool, root, ...pin, target, sha256, integrity: dist.integrity, imageDigest });
  console.log(`${a.tool} ${pin.pinned} → ${target} (automerge=${automerge}): ${touched.join(' ')}`);
  out('pinned', pin.pinned); out('target', target); out('published', published);
  out('automerge', String(automerge)); out('files', touched.join(' '));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
}
