import * as fs from 'fs';
import { join } from 'path';
import type { Campaign } from '../entities/campaign.entity.js';
import type { Recipient } from '../entities/recipient.entity.js';
import { resolveAttachmentsConfig, resolveCustomAttachmentFilename } from '../attachments/attachment.service.js';
import { getUploadsDir } from '../attachments/attachment-paths.js';

/**
 * Nomi dei file allegati della riga nella cartella della campagna d'origine,
 * o null se un file nominato manca su disco (o ha un nome non valido) o se la
 * riga non ne nomina nessuno. Gli slot vuoti per la riga si saltano. Stessa risoluzione dell'invio:
 * resolveCustomAttachmentFilename scarta i nomi con componenti di path.
 */
export function resendAttachmentFiles(r: Pick<Recipient, 'extraData'>, source: Campaign): string[] | null {
  const withCampaign = { ...r, campaign: source } as Recipient;
  const dir = getUploadsDir(source.id);
  const entries = resolveAttachmentsConfig(source.channelConfig);
  const configured = entries.length;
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
    // Slot vuoto per questa riga: allegato facoltativo, come all'invio.
    const raw = r.extraData?.[entries[i]!.key];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const name = resolveCustomAttachmentFilename(withCampaign, i);
    if (!name || !fs.existsSync(join(dir, name))) return null;
    files.push(name);
  }
  // Nessun documento per la riga: non reinviabile.
  return files.length > 0 ? files : null;
}
