// Test di scripts/ci/toolchain-update.mjs (job run-tests di tests.yml).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pickTarget, integrityHex, verifyTarball, checkTrust, readPinned, applyUpdate, safe, tarballUrl, newerPostgresMajor } from '../toolchain-update.mjs';

const now = Date.parse('2026-12-15T00:00:00Z');
const daysAgo = (d) => new Date(now - d * 86400_000).toISOString();

test('pickTarget: stessa major più alta oltre il cooldown → automerge', () => {
  const time = { '0.36.0': daysAgo(90), '0.36.1': daysAgo(20), '0.37.0': daysAgo(10), '0.38.0': daysAgo(2) };
  assert.deepEqual(pickTarget({ pinned: '0.36.0', versions: Object.keys(time), time, now, cooldownDays: 7 }),
    { target: '0.37.0', automerge: true });
});

test('pickTarget: solo una major nuova → PR senza automerge', () => {
  const time = { '12.23.0': daysAgo(60), '13.0.0': daysAgo(30), '13.1.0': daysAgo(9) };
  assert.deepEqual(pickTarget({ pinned: '12.23.0', versions: Object.keys(time), time, now, cooldownDays: 7 }),
    { target: '13.1.0', automerge: false });
});

test('pickTarget: prerelease, troppo recenti o più vecchie del fissato → null', () => {
  const time = { '1.0.0': daysAgo(100), '0.9.0': daysAgo(200), '1.1.0-rc.1': daysAgo(30), '1.1.0': daysAgo(3) };
  assert.equal(pickTarget({ pinned: '1.0.0', versions: Object.keys(time), time, now, cooldownDays: 7 }), null);
});

test('pickTarget: major nuova con un periodo più lungo della stessa major', () => {
  const time = { '12.23.0': daysAgo(90), '12.24.0': daysAgo(31), '13.0.0': daysAgo(45) };
  const p = { pinned: '12.23.0', versions: Object.keys(time), time, now, cooldownDays: 30, majorCooldownDays: 60 };
  assert.deepEqual(pickTarget(p), { target: '12.24.0', automerge: true });
  const onlyMajor = { '12.23.0': daysAgo(90), '13.0.0': daysAgo(45), '13.1.0': daysAgo(61) };
  assert.deepEqual(pickTarget({ ...p, versions: Object.keys(onlyMajor), time: onlyMajor }), { target: '13.1.0', automerge: false });
  const young = { '12.23.0': daysAgo(90), '13.0.0': daysAgo(45) };
  assert.equal(pickTarget({ ...p, versions: Object.keys(young), time: young }), null);
});

test('pickTarget: confronto numerico, non lessicografico', () => {
  const time = { '1.9.0': daysAgo(100), '1.10.0': daysAgo(30) };
  assert.equal(pickTarget({ pinned: '1.9.0', versions: Object.keys(time), time, now, cooldownDays: 7 }).target, '1.10.0');
});

test('integrityHex e verifyTarball', () => {
  const buf = Buffer.from('tarball');
  const integrity = `sha512-${createHash('sha512').update(buf).digest('base64')}`;
  assert.equal(integrityHex(integrity), createHash('sha512').update(buf).digest('hex'));
  assert.equal(verifyTarball(buf, integrity), createHash('sha256').update(buf).digest('hex'));
  assert.throws(() => verifyTarball(Buffer.from('altro'), integrity), /integrity/);
  assert.throws(() => integrityHex('sha1-abc'), /sha512/);
});

test('checkTrust: attestazione persa → errore; mai avuta → ok', () => {
  const meta = { versions: { '1.0.0': { dist: { attestations: {} } }, '1.1.0': { dist: {} }, '2.0.0': { dist: { attestations: {} } } } };
  assert.throws(() => checkTrust(meta, '1.0.0', '1.1.0'), /provenienza/);
  assert.doesNotThrow(() => checkTrust(meta, '1.0.0', '2.0.0'));
  assert.doesNotThrow(() => checkTrust({ versions: { a: { dist: {} }, b: { dist: {} } } }, 'a', 'b'));
});

const OLD = 'a'.repeat(64);
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-'));
  for (const app of ['backend', 'frontend-admin']) {
    mkdirSync(join(root, 'apps', app), { recursive: true });
    for (const f of ['Dockerfile', 'Dockerfile.dev']) {
      writeFileSync(join(root, 'apps', app, f),
        `FROM node:26\nADD --checksum=sha256:${OLD} \\\n    https://registry.npmjs.org/corepack/-/corepack-0.36.0.tgz /tmp/corepack.tgz\n`);
    }
  }
  writeFileSync(join(root, 'package.json'), '{\n  "name": "x",\n  "packageManager": "pnpm@12.23.0+sha512.dead",\n  "private": true\n}\n');
  writeFileSync(join(root, 'CLAUDE.md'), 'npm install -g corepack@0.36.0 && corepack enable\n');
  return root;
}

test('corepack: readPinned + applyUpdate su tutti i Dockerfile e CLAUDE.md', () => {
  const root = repo();
  const pin = readPinned('corepack', root);
  assert.equal(pin.pinned, '0.36.0');
  assert.equal(pin.checksum, OLD);
  assert.equal(pin.files.length, 4);
  const NEW = 'b'.repeat(64);
  const touched = applyUpdate({ tool: 'corepack', root, ...pin, target: '0.37.0', sha256: NEW });
  assert.deepEqual(touched, [...pin.files, 'CLAUDE.md']);
  for (const f of pin.files) {
    const t = readFileSync(join(root, f), 'utf8');
    assert.match(t, /corepack-0\.37\.0\.tgz/);
    assert.match(t, new RegExp(`sha256:${NEW}`));
    assert.doesNotMatch(t, /0\.36\.0|a{64}/);
  }
  assert.equal(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), 'npm install -g corepack@0.37.0 && corepack enable\n');
});

test('corepack: versioni diverse tra Dockerfile → errore', () => {
  const root = repo();
  writeFileSync(join(root, 'apps', 'backend', 'Dockerfile'), `ADD --checksum=sha256:${OLD} x/corepack-0.35.0.tgz\n`);
  assert.throws(() => readPinned('corepack', root), /incoerenti/);
});

test('pnpm: packageManager riscritto con hash hex, resto del file intatto', () => {
  const root = repo();
  assert.equal(readPinned('pnpm', root).pinned, '12.23.0');
  const buf = Buffer.from('pnpm');
  const integrity = `sha512-${createHash('sha512').update(buf).digest('base64')}`;
  assert.deepEqual(applyUpdate({ tool: 'pnpm', root, pinned: '12.23.0', target: '12.24.1', integrity }), ['package.json']);
  const hex = createHash('sha512').update(buf).digest('hex');
  assert.equal(readFileSync(join(root, 'package.json'), 'utf8'),
    `{\n  "name": "x",\n  "packageManager": "pnpm@12.24.1+sha512.${hex}",\n  "private": true\n}\n`);
});

test('safe: dati del registry con a capo o forma inattesa → errore', () => {
  assert.equal(safe('published', '2026-12-05T16:12:56.049Z'), '2026-12-05T16:12:56.049Z');
  assert.throws(() => safe('published', '2026-12-05T16:12:56Z\nautomerge=true'), /inatteso/);
  assert.throws(() => safe('version', '1.0.0\nfiles=x'), /inatteso/);
  assert.throws(() => safe('sha256', 'zz'), /inatteso/);
});

test('tarballUrl: solo l\'URL canonico del registry npm', () => {
  assert.equal(tarballUrl('corepack', '0.37.0', 'https://registry.npmjs.org/corepack/-/corepack-0.37.0.tgz'),
    'https://registry.npmjs.org/corepack/-/corepack-0.37.0.tgz');
  assert.throws(() => tarballUrl('corepack', '0.37.0', 'https://evil.example/corepack-0.37.0.tgz'), /inatteso/);
});

test('applyUpdate: target non stabile rifiutato prima di scrivere', () => {
  const root = repo();
  assert.throws(() => applyUpdate({ tool: 'pnpm', root, pinned: '12.23.0', target: '12.24.1"', integrity: 'sha512-AA==' }), /inatteso/);
});

const PW = (v, d = 'c'.repeat(64)) => `#!/usr/bin/env bash\nPW_IMAGE="mcr.microsoft.com/playwright:v${v}-noble@sha256:${d}"\necho ok\n`;
function pwRepo(pkg = '1.65.0', img = '1.65.0') {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-pw-'));
  mkdirSync(join(root, 'e2e'));
  writeFileSync(join(root, 'e2e/package.json'), `{\n  "devDependencies": {\n    "@playwright/test": "${pkg}"\n  }\n}\n`);
  writeFileSync(join(root, 'e2e/run.sh'), PW(img));
  return root;
}

test('playwright: package.json e PW_IMAGE aggiornati insieme', () => {
  const root = pwRepo();
  assert.equal(readPinned('playwright', root).pinned, '1.65.0');
  const D = 'd'.repeat(64);
  assert.deepEqual(applyUpdate({ tool: 'playwright', root, pinned: '1.65.0', target: '1.65.1', imageDigest: D }), ['e2e/package.json', 'e2e/run.sh']);
  assert.match(readFileSync(join(root, 'e2e/package.json'), 'utf8'), /"@playwright\/test": "1\.65\.1"/);
  assert.equal(readFileSync(join(root, 'e2e/run.sh'), 'utf8'), PW('1.65.1', D));
});

test('playwright: versioni non allineate o digest non valido → errore', () => {
  assert.throws(() => readPinned('playwright', pwRepo('1.65.0', '1.64.0')), /non allineati/);
  assert.throws(() => applyUpdate({ tool: 'playwright', root: pwRepo(), pinned: '1.65.0', target: '1.65.1', imageDigest: 'zz' }), /inatteso/);
});

test('tarballUrl: pacchetto con scope (@playwright/test → test-X.Y.Z.tgz)', () => {
  assert.equal(tarballUrl('@playwright/test', '1.65.1', 'https://registry.npmjs.org/@playwright/test/-/test-1.65.1.tgz'),
    'https://registry.npmjs.org/@playwright/test/-/test-1.65.1.tgz');
});

test('postgres: major più nuova tra i tag <N>-alpine, ignorati gli altri', () => {
  assert.equal(newerPostgresMajor('18', ['18-alpine', '19-alpine', '19.1-alpine3.22', 'alpine', '20beta1-alpine']), '19');
  assert.equal(newerPostgresMajor('18', ['17-alpine', '18-alpine', '18.2-alpine']), null);
});
