import * as fs from 'fs';
import { join } from 'path';
import type { Campaign } from '../entities/campaign.entity.js';
import type { Recipient } from '../entities/recipient.entity.js';
import { resolveAttachmentsConfig, resolveCustomAttachmentFilename } from '../attachments/attachment.service.js';
import { getUploadsDir } from '../attachments/attachment-paths.js';

/**
 * Nomi dei file allegati della riga nella cartella della campagna d'origine,
 * o null se anche uno solo manca su disco. Stessa risoluzione dell'invio:
 * resolveCustomAttachmentFilename scarta i nomi con componenti di path.
 */
export function resendAttachmentFiles(r: Pick<Recipient, 'extraData'>, source: Campaign): string[] | null {
  const withCampaign = { ...r, campaign: source } as Recipient;
  const dir = getUploadsDir(source.id);
  const configured = resolveAttachmentsConfig(source.channelConfig).length;
  if (configured === 0) {
    // Campagne legacy senza configurazione: allegato facoltativo, ma se il
    // tracciato ne nomina uno deve esistere.
    const named = Object.values(r.extraData ?? {}).some((v) => typeof v === 'string' && v.toLowerCase().endsWith('.pdf'));
    if (!named) return [];
    const legacy = resolveCustomAttachmentFilename(withCampaign, 0);
    return legacy && fs.existsSync(join(dir, legacy)) ? [legacy] : null;
  }
  const files: string[] = [];
  for (let i = 0; i < configured; i++) {
    const name = resolveCustomAttachmentFilename(withCampaign, i);
    if (!name || !fs.existsSync(join(dir, name))) return null;
    files.push(name);
  }
  return files;
}
