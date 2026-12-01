import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { attachmentFingerprint, duplicateSendsMessage, findDuplicateSends, hashFile, type PreviousSend } from './attachment-fingerprint.util.js';

const prev = (over: Partial<PreviousSend> = {}): PreviousSend => ({
  codiceFiscale: 'RSSMRA80A01H501U',
  fingerprint: 'fp1',
  campaignId: 'c-old',
  campaignName: 'Ordinanza 1',
  createdAt: new Date('2026-11-30T10:00:00Z'),
  ...over,
});

describe('attachmentFingerprint', () => {
  it('nessun allegato → null', () => {
    expect(attachmentFingerprint([])).toBeNull();
  });

  it('ordine e ripetizioni irrilevanti', () => {
    expect(attachmentFingerprint(['b', 'a', 'a'])).toBe(attachmentFingerprint(['a', 'b']));
  });

  it('insiemi diversi → impronte diverse (allegato comune da solo non basta)', () => {
    expect(attachmentFingerprint(['comune', 'atto1'])).not.toBe(attachmentFingerprint(['comune', 'atto2']));
    expect(attachmentFingerprint(['comune'])).not.toBe(attachmentFingerprint(['comune', 'atto1']));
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
  it('stesso CF + stessa impronta → duplicato (CF case-insensitive)', () => {
    const out = findDuplicateSends([{ codiceFiscale: 'rssmra80a01h501u', fingerprint: 'fp1' }], [prev()]);
    expect(out).toEqual([{ codiceFiscale: 'RSSMRA80A01H501U', campaignId: 'c-old', campaignName: 'Ordinanza 1', createdAt: prev().createdAt }]);
  });

  it('stesso CF, documento diverso → nessun blocco', () => {
    expect(findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', fingerprint: 'fp2' }], [prev()])).toEqual([]);
  });

  it('stesso documento, altro CF → nessun blocco', () => {
    expect(findDuplicateSends([{ codiceFiscale: 'VRDLGU70A01H501X', fingerprint: 'fp1' }], [prev()])).toEqual([]);
  });

  it('impronte null ignorate da entrambe le parti', () => {
    expect(findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', fingerprint: null }], [prev()])).toEqual([]);
    expect(findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', fingerprint: 'fp1' }], [prev({ fingerprint: null })])).toEqual([]);
  });

  it('più invii precedenti → cita il più recente', () => {
    const recent = prev({ campaignId: 'c-new', campaignName: 'Ordinanza 2', createdAt: new Date('2026-12-01T09:00:00Z') });
    const out = findDuplicateSends([{ codiceFiscale: 'RSSMRA80A01H501U', fingerprint: 'fp1' }], [prev(), recent]);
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
