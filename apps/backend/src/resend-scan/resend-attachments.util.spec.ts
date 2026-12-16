import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import { join } from 'path';
import type { Campaign } from '../entities/campaign.entity.js';
import { resendAttachmentFiles } from './resend-attachments.util.js';

const SOURCE_ID = '11111111-2222-3333-4444-555555555555';
let root: string;
let previous: string | undefined;

beforeAll(() => {
  previous = process.env['ATTACHMENTS_PATH'];
  root = fs.mkdtempSync(join(os.tmpdir(), 'resend-att-'));
  process.env['ATTACHMENTS_PATH'] = root;
  const dir = join(root, 'uploads', SOURCE_ID);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['avviso.pdf', 'bollettino.pdf']) fs.writeFileSync(join(dir, f), 'x');
});

afterAll(() => {
  if (previous === undefined) delete process.env['ATTACHMENTS_PATH'];
  else process.env['ATTACHMENTS_PATH'] = previous;
  fs.rmSync(root, { recursive: true, force: true });
});

const source = {
  id: SOURCE_ID,
  channelConfig: { attachments: [{ key: 'allegato', label: 'Avviso' }, { key: 'allegato2', label: 'Bollettino' }] },
} as unknown as Campaign;

describe('resendAttachmentFiles', () => {
  it('tutti gli slot valorizzati e presenti → elenco file', () => {
    expect(resendAttachmentFiles({ extraData: { allegato: 'avviso.pdf', allegato2: 'bollettino.pdf' } }, source)).toEqual(['avviso.pdf', 'bollettino.pdf']);
  });

  it('slot facoltativo vuoto per la riga → ignorato, non documento mancante', () => {
    expect(resendAttachmentFiles({ extraData: { allegato: 'avviso.pdf', allegato2: '' } }, source)).toEqual(['avviso.pdf']);
    expect(resendAttachmentFiles({ extraData: { allegato: 'avviso.pdf' } }, source)).toEqual(['avviso.pdf']);
  });

  it('file nominato ma assente → null', () => {
    expect(resendAttachmentFiles({ extraData: { allegato: 'avviso.pdf', allegato2: 'sparito.pdf' } }, source)).toBeNull();
  });

  it('nome con componenti di path → null, mai risolto fuori dalla cartella', () => {
    expect(resendAttachmentFiles({ extraData: { allegato: 'avviso.pdf', allegato2: '../../etc/passwd' } }, source)).toBeNull();
  });

  it('nessuno slot valorizzato → null (la riga non ha documento)', () => {
    expect(resendAttachmentFiles({ extraData: { allegato: ' ', allegato2: '' } }, source)).toBeNull();
  });
});
