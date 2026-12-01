import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { duplicateSendsMessage, findDuplicateSends, hashFile, uniqueHashes, type PreviousSend } from './attachment-hashes.util.js';

const prev = (over: Partial<PreviousSend> = {}): PreviousSend => ({
  codiceFiscale: 'RSSMRA80A01H501U',
  hashes: ['h1'],
  campaignId: 'c-old',
  campaignName: 'Ordinanza 1',
  createdAt: new Date('2026-11-30T10:00:00Z'),
  ...over,
});

describe('uniqueHashes', () => {
  it('ordinati e senza ripetizioni', () => {
    expect(uniqueHashes(['b', 'a', 'a'])).toEqual(['a', 'b']);
    expect(uniqueHashes([])).toEqual([]);
  });
});

describe('hashFile', () => {
  it('stesso contenuto → stesso hash, nome diverso irrilevante', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fp-'));
    writeFileSync(join(dir, 'a.pdf'), 'contenuto');
    writeFileSync(join(dir, 'b.pdf'), 'contenuto');
    writeFileSync(join(dir, 'c.pdf'), 'altro');
    const [a, b, c] = await Promise.all(['a.pdf', 'b.pdf', 'c.pdf'].map((f) => hashFile(join(dir, f))));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('findDuplicateSends', () => {
  it('stesso CF + stesso file → duplicato (CF case-insensitive)', () => {
    const out = findDuplicateSends([{ codiceFiscale: 'rssmra80a01h501u', hashes: ['h1'] }], [prev()]);
    expect(out).toEqual([{ codiceFiscale: 'RSSMRA80A01H501U', campaignId: 'c-old', campaignName: 'Ordinanza 1', createdAt: prev().createdAt }]);
  });

  it('solo uno degli allegati già inviati → duplicato', () => {
    const out = findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', hashes: ['h2'] }], [prev({ hashes: ['h1', 'h2'] })]);
    expect(out).toHaveLength(1);
  });

  it('un file già inviato insieme a uno nuovo → duplicato', () => {
    const out = findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', hashes: ['h1', 'nuovo'] }], [prev()]);
    expect(out).toHaveLength(1);
  });

  it('stesso CF, nessun file in comune → nessun blocco', () => {
    expect(findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', hashes: ['h2'] }], [prev()])).toEqual([]);
  });

  it('stesso documento, altro CF → nessun blocco', () => {
    expect(findDuplicateSends([{ codiceFiscale: 'VRDLGU70A01H501X', hashes: ['h1'] }], [prev()])).toEqual([]);
  });

  it('nessun hash da una delle due parti → nessun blocco', () => {
    expect(findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', hashes: [] }], [prev()])).toEqual([]);
    expect(findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', hashes: ['h1'] }], [prev({ hashes: [] })])).toEqual([]);
  });

  it('più invii precedenti → cita il più recente, un solo blocco per CF', () => {
    const recent = prev({ campaignId: 'c-new', campaignName: 'Ordinanza 2', createdAt: new Date('2026-12-01T09:00:00Z') });
    const out = findDuplicateSends(
      [{ codiceFiscale: 'RSSMRA80A01H501U', hashes: ['h1'] }, { codiceFiscale: 'RSSMRA80A01H501U', hashes: ['h1'] }],
      [prev(), recent],
    );
    expect(out.map((d) => d.campaignId)).toEqual(['c-new']);
  });
});

describe('duplicateSendsMessage', () => {
  it('elenca al massimo 5 destinatari', () => {
    const dups = Array.from({ length: 7 }, (_, i) => ({ codiceFiscale: `CF${i}`, campaignId: 'c', campaignName: 'X', createdAt: new Date('2026-12-01T10:00:00Z') }));
    const msg = duplicateSendsMessage(dups);
    expect(msg).toContain('7 destinatari hanno già ricevuto lo stesso documento negli ultimi 30 giorni');
    expect(msg).toContain('CF4');
    expect(msg).not.toContain('CF5');
    expect(msg).toContain('… e altri 2');
  });

  it('data in ora italiana', () => {
    const msg = duplicateSendsMessage([{ codiceFiscale: 'CF', campaignId: 'c', campaignName: 'X', createdAt: new Date('2026-11-30T23:30:00Z') }]);
    expect(msg).toContain('il 01/12/2026');
    expect(msg).toContain('1 destinatario ha');
  });
});
