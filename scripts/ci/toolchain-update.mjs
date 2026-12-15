// Aggiornamento di pnpm (packageManager di package.json, con hash) e corepack (ADD --checksum
// nei Dockerfile di apps/*/), che Dependabot non vede. Usato da toolchain-version-check.yml:
// sceglie la versione, verifica il tarball contro l'integrity del registry npm, riscrive i
// file e scrive su $GITHUB_OUTPUT cosa ha fatto; branch, commit e PR li fa il workflow.
// Regola come Dependabot: stessa major = auto-merge, major nuova = PR a revisione manuale;
// solo versioni stabili pubblicate da almeno `cooldown` giorni (`major-cooldown` per una major nuova).
// Uso: node scripts/ci/toolchain-update.mjs --tool pnpm|corepack [--cooldown-days 30] [--major-cooldown-days 60] [--root .]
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
  published: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
};
export function safe(kind, value) {
  const v = String(value ?? '');
  if (!SAFE[kind].test(v)) throw new Error(`${kind} inatteso dal registry: ${JSON.stringify(v).slice(0, 80)}`);
  return v;
}

/** Tarball solo dal registry npm (dist.tarball è un dato del registry stesso). */
export function tarballUrl(tool, version, url) {
  const expected = `https://registry.npmjs.org/${tool}/-/${tool}-${safe('version', version)}.tgz`;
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

/** Versione fissata (e file da riscrivere) per lo strumento. */
export function readPinned(tool, root) {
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

/** Riscrive i file; ritorna i percorsi toccati (per l'allowlist del commit). */
export function applyUpdate({ tool, root, pinned, target: rawTarget, sha256, integrity, checksum, files }) {
  const target = safe('version', rawTarget);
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
  if (!['pnpm', 'corepack'].includes(a.tool)) throw new Error('--tool pnpm|corepack');
  const root = a.root;
  const pin = readPinned(a.tool, root);
  const meta = await (await fetch(`https://registry.npmjs.org/${a.tool}`)).json();
  const pick = pickTarget({
    pinned: pin.pinned, versions: Object.keys(meta.versions ?? {}), time: meta.time ?? {},
    now: Date.now(), cooldownDays: Number(a['cooldown-days']), majorCooldownDays: Number(a['major-cooldown-days']),
  });
  const out = (k, v) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
  if (!pick) { console.log(`${a.tool} ${pin.pinned}: niente da aggiornare`); return; }
  const target = safe('version', pick.target);
  const automerge = pick.automerge === true;
  const published = safe('published', meta.time[target]);
  checkTrust(meta, pin.pinned, target);
  const dist = meta.versions[target].dist;
  const url = tarballUrl(a.tool, target, dist.tarball);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${url}: HTTP ${res.status}`);
  const sha256 = verifyTarball(Buffer.from(await res.arrayBuffer()), dist.integrity);
  const touched = applyUpdate({ tool: a.tool, root, ...pin, target, sha256, integrity: dist.integrity });
  console.log(`${a.tool} ${pin.pinned} → ${target} (automerge=${automerge}): ${touched.join(' ')}`);
  out('pinned', pin.pinned); out('target', target); out('published', published);
  out('automerge', String(automerge)); out('files', touched.join(' '));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
}
