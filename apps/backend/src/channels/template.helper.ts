import type { NotificationChannel } from '@comunicapa/shared-types';
import { signDownloadLink } from './download-link.util.js';
import { resolveCustomAttachmentFilename } from '../attachments/attachment.service.js';
import { resolvePhysicalAddress } from './payment-config.util.js';
import type { AppSettingsService } from '../settings/app-settings.service.js';
import type { RecipientInFlight } from './recipient-in-flight.js';

/**
 * Replaces fixed placeholders (%%allegato1%%, %%allegato2%%, ...), the standard
 * "elenco allegati" macro (%%elenco_allegati%%), standard fields (%%nominativo%%,
 * %%nome%%, %%cf%%, etc.), and dynamic CSV variables (both direct %%chiave%% and
 * %%parametro1(mappato"chiave")%%) with the corresponding recipient values.
 *
 * Delimitatore doppio (%%...%%, non %...%): un singolo "%" letterale nel testo
 * (es. "60% del tributo") non deve mai essere scambiato per un placeholder.
 *
 * `attachmentLabels` è l'elenco delle etichette configurate sulla campagna
 * (in ordine: indice 0 → %%allegato1%%, indice 1 → %%allegato2%%, ...). Ogni
 * etichetta produce un link di download firmato per quell'indice specifico.
 */
/**
 * Escapa caratteri speciali HTML in valori NON fidati (colonne CSV del
 * destinatario, extraData) prima che vengano interpolati nel template HTML
 * dell'operatore. Va applicata SOLO ai valori sostituiti nei placeholder
 * (%%chiave%%, {{chiave}}, etichette allegato da colonna), MAI al markup
 * HTML del template stesso (quello scritto dall'operatore nell'editor
 * rich-text) — altrimenti il body verrebbe doppiamente escapato e mostrato
 * come testo letterale invece che renderizzato.
 *
 * Bug reale corretto: un CSV destinatari con un valore tipo
 * `<script>...</script>` in una colonna sostituita in un placeholder
 * finiva verbatim nell'HTML — sia nella mail/PEC reale sia nell'anteprima
 * mostrata all'operatore in admin via dangerouslySetInnerHTML (XSS
 * memorizzato, eseguibile nella sessione autenticata dell'operatore).
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Colonne che finiscono per "importo" (`importo`, `rataN_importo`, la
 * colonna diretta pagoPA) arrivano dal CSV/PDF come stringa italiana SENZA
 * separatore delle migliaia (es. "1386,00" — così le estrae pdf_extractor,
 * il QR/testo del PagoPA non lo include) — bug reale segnalato dal vivo:
 * nel template compare grezzo, mai riformattato. Stesso principio del
 * gotcha CLAUDE.md su `useGrouping: true`/`formatEuroCents()`, applicato
 * qui in fase di sostituzione placeholder. Match solo sul SUFFISSO della
 * chiave (mai un `includes`): una colonna come "Pagamento: importo
 * notifica" non deve essere toccata, resta testo libero dell'operatore.
 * Fail-safe: un valore non numerico (vuoto, testo) torna invariato.
 */
function formatAmountIfImportoColumn(key: string, raw: string): string {
  if (!/importo$/i.test(key.trim())) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const normalized = trimmed.replace(/\./g, '').replace(',', '.');
  const n = Number(normalized);
  if (!Number.isFinite(n)) return raw;
  return n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true });
}

export function processTemplate(
  bodyTemplate: string,
  recipient: RecipientInFlight,
  publicApiUrl: string,
  downloadLinkSecret: string,
  expiresAtUnix: number,
  attachmentLabels: string[] = [],
  format: 'html' | 'markdown' = 'html',
  sourceChannel = '',
  preview = false,
  // Anteprime backoffice per chi non può leggere gli allegati: segnaposto
  // non cliccabile, nessuna firma generata. Mai true negli invii reali né
  // nel portale cittadino.
  redactDownloadLinks = false,
): string {
  let content = bodyTemplate;

  const buildDownloadUrl = (index: number): string => {
    if (redactDownloadLinks) return '#allegato-riservato';
    const sig = signDownloadLink(recipient.id, index, expiresAtUnix, downloadLinkSecret, sourceChannel, preview);
    const chParam = sourceChannel ? `&ch=${encodeURIComponent(sourceChannel)}` : '';
    const previewParam = preview ? '&preview=1' : '';
    return `${publicApiUrl}/public/download/${recipient.id}/${index}?exp=${expiresAtUnix}&sig=${sig}${chParam}${previewParam}`;
  };

  let resolvedLabels = attachmentLabels;
  if (resolvedLabels.length === 0) {
    const legacyFile = resolveCustomAttachmentFilename(recipient, 0);
    if (legacyFile) {
      resolvedLabels = ['Documento principale.pdf'];
    }
  }

  // 1. Placeholder individuali %%allegato1%%, %%allegato2%%, ... (uno per etichetta configurata)
  resolvedLabels.forEach((_, index) => {
    const placeholder = new RegExp(`%%allegato${index + 1}%%`, 'g');
    content = content.replace(placeholder, buildDownloadUrl(index));
  });

  // 2. Macro %%elenco_allegati%%: blocco con etichetta+link per ogni allegato
  if (content.includes('%%elenco_allegati%%')) {
    const block = resolvedLabels.length === 0
      ? ''
      : format === 'markdown'
        ? resolvedLabels
            .map((label, index) => `- **${label}**: [Scarica](${buildDownloadUrl(index)})`)
            .join('\n') + '\n\n'
        : resolvedLabels
            .map(
              (label, index) =>
                `<table style="width:100%; border-collapse: collapse; margin: 0 0 12px 0; background-color: #f7fafc; border: 1px solid #e2e8f0; border-radius: 8px;"><tr>` +
                // label può venire da recipient.extraData[labelColumn] (colonna CSV,
                // vedi resolveAttachmentLabel) — non fidata, va escapata come le
                // altre sostituzioni HTML sopra.
                `<td style="padding: 16px 20px; font-weight: 600; color: #1a202c; font-size: 0.95rem;">📄 ${escapeHtml(label)}</td>` +
                `<td style="padding: 16px 20px; text-align: right; white-space: nowrap;"><a href="${buildDownloadUrl(index)}" target="_blank" rel="noopener" style="display:inline-block; background-color:#0066cc; color:#ffffff; text-decoration:none; font-weight:600; padding:10px 22px; border-radius:6px; font-size:0.875rem;">Scarica</a></td>` +
                `</tr></table>`,
            )
            .join('');
    content = content.replace(/%%elenco_allegati%%/g, block);
  }

  // 3. Helper to get recipient value case-insensitively — valori sempre
  // escapati per HTML (vedi escapeHtml sopra), il template stesso non è
  // toccato da questa funzione.
  const getVal = (key: string): string => {
    const k = key.toLowerCase().trim();
    if (k === 'codice_fiscale' || k === 'codicefiscale' || k === 'cf') {
      return escapeHtml(recipient.codiceFiscale);
    }
    if (k === 'full_name' || k === 'fullname' || k === 'nome' || k === 'nominativo') {
      return escapeHtml(recipient.fullName || '');
    }
    if (k === 'email') {
      return escapeHtml(recipient.email || '');
    }
    if (k === 'pec') {
      return escapeHtml(recipient.pec || '');
    }
    if (k === 'numero_protocollo' || k === 'numeroprotocollo' || k === 'protocollo' || k === 'protocol_number') {
      return escapeHtml(recipient.protocolNumber || '');
    }
    // Search in extraData keys case-insensitively
    if (recipient.extraData) {
      for (const [exKey, exVal] of Object.entries(recipient.extraData)) {
        if (exKey.toLowerCase() === k) {
          return escapeHtml(formatAmountIfImportoColumn(exKey, String(exVal ?? '')));
        }
      }
    }
    return '';
  };

  // 4. Replace %%parametro\d+(mappato"key")%%
  content = content.replace(/%%parametro\d+\(mappato"([^"]+)"\)%%/gi, (_match, key) => {
    return getVal(key);
  });

  // 5. Replace %%key%% (esclude %%allegatoN%% residui non consumati allo step 1:
  // nessuna etichetta configurata per quell'indice → il placeholder resta letterale).
  // Delimitatore doppio: un "%" letterale isolato (es. "60% per cento") non forma
  // mai un placeholder da solo, quindi la chiave può contenere anche spazi.
  content = content.replace(/%%([^%]+?)%%/gi, (fullMatch, key) => {
    if (/^allegato\d+$/i.test(key.trim())) {
      return fullMatch;
    }
    return getVal(key);
  });

  // 6. Replace {{key}} to support double-curly braces syntax in Email/PEC templates
  content = content.replace(/\{\{([^}]+)\}\}/gi, (fullMatch, key) => {
    const k = key.toLowerCase().trim();
    if (k === 'codice_fiscale' || k === 'codicefiscale' || k === 'cf') {
      return escapeHtml(recipient.codiceFiscale);
    }
    if (k === 'full_name' || k === 'fullname' || k === 'nome' || k === 'nominativo') {
      return escapeHtml(recipient.fullName || '');
    }
    if (k === 'email') {
      return escapeHtml(recipient.email || '');
    }
    if (k === 'pec') {
      return escapeHtml(recipient.pec || '');
    }
    if (recipient.extraData) {
      for (const [exKey, exVal] of Object.entries(recipient.extraData)) {
        if (exKey.toLowerCase() === k) {
          return escapeHtml(formatAmountIfImportoColumn(exKey, String(exVal ?? '')));
        }
      }
    }
    return fullMatch;
  });

  if (format === 'markdown') {
    content = htmlToMarkdown(content);
  }

  return content;
}

/**
 * Oggetto del messaggio: stessi segnaposto del corpo, MAI i link agli
 * allegati. `%%elenco_allegati%%`/`%%allegatoN%%` vengono tolti prima della
 * sostituzione — un oggetto non può contenere un link di download (URL
 * firmato ~200 caratteri, tabella HTML in Email/PEC).
 *
 * Bug reale: oggetto "Comunicazione importante %%elenco_allegati%%" su una
 * campagna App IO → espanso in "- **Allegato 1**: [Scarica](https://…)" →
 * PagoPA risponde HTTP 400 "root.content.subject is not a valid [string of
 * length >= 10 and < 121]". Il wizard contava la lunghezza del template
 * grezzo (45 caratteri), quindi lasciava passare.
 */
export function processSubjectTemplate(
  subjectTemplate: string,
  recipient: RecipientInFlight,
  format: 'html' | 'markdown' = 'html',
): string {
  // Via il segnaposto insieme agli spazi che lo precedono; il resto
  // dell'oggetto (spaziatura inclusa) resta com'è.
  // Niente quantificatore di spazi nella regex (ReDoS polinomiale su input
  // non fidato, CodeQL js/polynomial-redos): gli spazi li toglie trimEnd.
  const parts = subjectTemplate.split(/%%(?:elenco_allegati|allegato\d+)%%/i);
  const withoutAttachments = parts.length === 1
    ? subjectTemplate
    : parts.map((part, i) => (i < parts.length - 1 ? part.trimEnd() : part)).join('').trim();
  return processTemplate(withoutAttachments, recipient, '', '', 0, [], format);
}

/**
 * Verifica che `body` referenzi correttamente gli allegati configurati:
 * valido se contiene %%elenco_allegati%% OPPURE tutti gli %%allegatoN%%
 * da 1 a `count` — un sottoinsieme di singoli non basta. `count === 0`
 * è sempre valido (nessun allegato, nessun vincolo).
 */
export function hasValidAttachmentPlaceholders(body: string, count: number): boolean {
  if (count === 0) return true;
  if (body.includes('%%elenco_allegati%%')) return true;
  for (let i = 1; i <= count; i++) {
    if (!body.includes(`%%allegato${i}%%`)) return false;
  }
  return true;
}

/**
 * Regola opposta a `hasValidAttachmentPlaceholders`: un segnaposto allegati
 * senza allegato corrispondente (`%%elenco_allegati%%` con 0 allegati,
 * `%%allegatoK%%` con K > allegati) arriva al cittadino vuoto o letterale.
 * Riconosce anche le varianti con maiuscole o spazi: `processTemplate` espande
 * solo la forma minuscola esatta, le varianti arrivano comunque rotte (elenco
 * vuoto via getVal, allegatoN letterale). Restituisce il primo orfano così
 * come scritto, o null.
 *
 * Copia speculare di `findOrphanAttachmentPlaceholder` in
 * apps/frontend-admin/src/wizard-rules.ts (blocco al Passo 4 del wizard):
 * tenerle allineate, stessi casi di test sui due lati.
 */
export function findOrphanAttachmentPlaceholder(text: string, count: number): string | null {
  for (const m of text.matchAll(/%%([^%]+?)%%/g)) {
    const key = m[1].trim().toLowerCase();
    if (key === 'elenco_allegati') {
      if (count === 0) return m[0];
      continue;
    }
    const single = /^allegato(\d+)$/.exec(key);
    if (single) {
      const k = Number(single[1]);
      if (k < 1 || k > count) return m[0];
    }
  }
  return null;
}

/**
 * Allegati raggiungibili da `%%allegatoK%%` (K = posizione nella config,
 * righe senza colonna comprese): fino all'ultima riga con colonna. Il wizard
 * dalla v1.40.1 non salva più le righe senza colonna (persistedAttachments in
 * apps/frontend-admin/src/wizard-rules.ts); qui restano solo nelle bozze
 * salvate prima, e una riga vuota in coda non deve contare come allegato.
 */
export function attachmentSlotCount(entries: ReadonlyArray<{ key?: string }>): number {
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].key) return i + 1;
  return 0;
}

export function orphanAttachmentPlaceholderMessage(
  placeholder: string,
  count: number,
  attachmentsStep: number | string,
  what = 'Il template',
): string {
  if (count === 0) {
    return `${what} contiene segnaposto degli allegati, ma la campagna non ne ha: toglili dal testo o aggiungi gli allegati al Passo ${attachmentsStep}.`;
  }
  const has = count === 1 ? 'ha solo 1 allegato' : `ha solo ${count} allegati`;
  return `${what} contiene ${placeholder}, ma la campagna ${has}: toglilo dal testo o aggiungi l'allegato al Passo ${attachmentsStep}.`;
}

function htmlToMarkdown(html: string): string {
  let markdown = html;

  // Replace <br> tags
  markdown = markdown.replace(/<br\s*\/?>/gi, '\n');

  // Replace inline tags
  // Bold
  markdown = markdown.replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**');
  markdown = markdown.replace(/<b[^>]*>(.*?)<\/b>/gi, '**$1**');

  // Italic
  markdown = markdown.replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*');
  markdown = markdown.replace(/<i[^>]*>(.*?)<\/i>/gi, '*$1*');

  // Links: <a href="url">text</a> -> [text](url)
  markdown = markdown.replace(/<a\s+[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)');

  // List items: <li>item</li> -> - item\n
  markdown = markdown.replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n');
  // Strip <ul> and </ul>
  markdown = markdown.replace(/<ul[^>]*>/gi, '').replace(/<\/ul>/gi, '\n');

  // Paragraphs: replace <p>...</p> with paragraph text + double newline
  markdown = markdown.replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n');

  // Clean up any other remaining HTML tags
  markdown = markdown.replace(/<[^>]*>/g, '');

  // Clean up multiple consecutive newlines (max 2)
  markdown = markdown.replace(/\n{3,}/g, '\n\n');

  return markdown.trim();
}

export interface HtmlLayoutOptions {
  /** URL assoluto del logo ente (già risolto dal chiamante). */
  logoUrl?: string | null;
  /** URL del portale pubblico cittadini per il footer. */
  portalUrl?: string | null;
}

/**
 * Wraps body content in a standard styled HTML template mimicking the GovPay brand design.
 */
export function wrapInHtmlLayout(
  bodyContent: string,
  brandName: string,
  options: HtmlLayoutOptions = {},
): string {
  // Convert newlines to HTML line breaks
  const formattedContent = bodyContent.replace(/\n/g, '<br />');

  const logoHtml = options.logoUrl
    ? `<img src="${options.logoUrl}" alt="${brandName}" style="max-height: 48px; max-width: 180px; vertical-align: middle; margin-right: 12px;" />`
    : '';

  const portalHtml = options.portalUrl
    ? `<br />Consulta le tue comunicazioni sul <a href="${options.portalUrl}" style="color: #0066cc; font-weight: bold;">Portale ComunicaPA</a>.`
    : '';

  return `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
  <div style="background-color: #0066cc; padding: 24px; color: white; display: flex; align-items: center; justify-content: space-between;">
    <div style="font-size: 1.25rem; font-weight: bold; letter-spacing: -0.025em; display: flex; align-items: center;">${logoHtml}${brandName}</div>
    <div style="font-size: 0.875rem; opacity: 0.9; font-weight: 500;">ComunicaPA</div>
  </div>
  <div style="padding: 32px 24px; color: #1a202c; line-height: 1.6; font-size: 0.95rem; background-color: #ffffff;">
    ${formattedContent}
  </div>
  <div style="background-color: #f7fafc; padding: 20px 24px; font-size: 0.775rem; color: #718096; text-align: center; border-top: 1px solid #edf2f7;">
    Questa è una comunicazione ufficiale inviata da <strong>ComunicaPA</strong> per conto di <strong>${brandName}</strong>.<br />
    Si prega di non rispondere direttamente a questa e-mail.${portalHtml}
  </div>
</div>
  `;
}

/** Dedup del pattern `(await settings.get('system.citizenPublicUrl')) || null`, duplicato in ogni strategy/preview. */
export async function resolveCitizenPortalUrl(settings: AppSettingsService): Promise<string | null> {
  return (await settings.get<string>('system.citizenPublicUrl')) || null;
}

function formatPostalAddressForNotice(
  recipient: RecipientInFlight,
  physicalAddressConfig: Record<string, unknown> | undefined,
): string {
  const resolved = resolvePhysicalAddress(recipient, physicalAddressConfig);
  if (!resolved) return '';
  const locality = resolved.foreignState
    ? `${resolved.municipality} (${resolved.foreignState})`
    : `${resolved.municipality}${resolved.province ? ` (${resolved.province})` : ''}`;
  return `${resolved.address}, ${resolved.zip ? `${resolved.zip} ` : ''}${locality}`;
}

/**
 * Frase di cortesia da appendere al messaggio App IO inviato in co-consegna
 * PARALLELA (mai in esclusiva, dove il canale primario non viene inviato):
 * indica su quale canale primario è stata spedita la comunicazione ufficiale.
 * `primaryChannel` è già `attempt.channelType`/job.data.channel, che riflette
 * un eventuale dirottamento INAD — nessuna logica di dirottamento qui.
 */
export function buildParallelChannelNotice(
  recipient: RecipientInFlight,
  primaryChannel: NotificationChannel,
  physicalAddressConfig?: Record<string, unknown>,
): string {
  if (primaryChannel === 'PEC' && recipient.pec) {
    return `Questo messaggio vale come notifica di cortesia per la comunicazione spedita mediante PEC all'indirizzo ${recipient.pec}.`;
  }
  if (primaryChannel === 'EMAIL' && recipient.email) {
    return `Questo messaggio vale come notifica di cortesia per la comunicazione spedita mediante Email all'indirizzo ${recipient.email}.`;
  }
  if (primaryChannel === 'POSTAL') {
    const address = formatPostalAddressForNotice(recipient, physicalAddressConfig);
    if (address) {
      return `Questo messaggio vale come notifica di cortesia per la comunicazione spedita mediante Raccomandata AR all'indirizzo ${address}.`;
    }
  }
  return '';
}

/**
 * Dicitura in calce a OGNI messaggio App IO inviato da ComunicaPA (primario,
 * co-consegna parallela, esclusiva): fuori da SEND App IO non ha valore di
 * notificazione. L'apertura degli allegati è davvero tracciata (DownloadEvent
 * canale APP_IO) — dichiararlo rende il download utilizzabile come indizio di
 * conoscenza effettiva dell'atto.
 */
export const APP_IO_LEGAL_DISCLAIMER =
  "_Il presente messaggio ha carattere informativo e non costituisce notificazione ai sensi di legge. L'apertura degli allegati viene registrata dall'ente._";

/** Footer markdown (App IO consuma content.markdown, mai HTML): dicitura legale + link al Portale ComunicaPA. */
export function appendAppIoPortalFooter(markdown: string, portalUrl: string | null): string {
  const footer = [APP_IO_LEGAL_DISCLAIMER];
  if (portalUrl) {
    footer.push(`La comunicazione ufficiale ed i relativi atti/allegati sono disponibili ed accessibili con SPID/CIE sul [Portale ComunicaPA](${portalUrl}).`);
  }
  return `${markdown}\n\n---\n${footer.join('\n\n')}`;
}

export interface FormatAppIoMarkdownOptions {
  /** Non vuoto solo per co-consegna parallela; esclusiva/primario App IO non lo passano. */
  parallelNotice?: string;
  portalUrl: string | null;
}

/** Combina markdown base + cortesia canale primario (se parallela) + footer Portale ComunicaPA. */
export function formatAppIoMarkdown(markdown: string, options: FormatAppIoMarkdownOptions): string {
  const withNotice = options.parallelNotice ? `${markdown}\n\n${options.parallelNotice}` : markdown;
  return appendAppIoPortalFooter(withNotice, options.portalUrl);
}

