// Etichette, formati e validazioni condivisi tra più viste del backoffice.
import type { ComponentType } from 'react';
import {
  MailOpen, MailCheck, Smartphone, HelpCircle, Hourglass, Truck, Inbox, Ban, Eye, CalendarCheck,
  Banknote, UserX, X, Clock, RotateCcw, Pause, Check, MapPin, Settings2, Printer, ThumbsUp,
  RotateCw, CheckCircle2, XCircle, AlertTriangle, AlertCircle, Trash2,
} from 'lucide-react';

// Stati condivisi tra recipient/attempt/campaign: stessa parola, stesso
// significato, stesso colore ovunque compaia in UI (coerenza grafica).
export const STATUS_META: Record<string, { label: string; badge: string }> = {
  draft: { label: 'Bozza', badge: 'bg-secondary' },
  // Stati derivati di una bozza SEND (campaignDisplayStatus): solo elenco campagne.
  awaiting_signature: { label: 'In attesa di firma', badge: 'bg-warning text-dark' },
  signed_ready: { label: 'Firmata, pronta', badge: 'bg-primary' },
  pending: { label: 'In attesa', badge: 'bg-secondary' },
  pending_review: { label: 'PEC da verificare', badge: 'bg-warning text-dark' },
  queued: { label: 'In coda', badge: 'bg-info' },
  processing: { label: 'In elaborazione', badge: 'bg-info' },
  done: { label: 'Completata', badge: 'bg-success' },
  running: { label: 'In corso', badge: 'bg-warning text-dark' },
  checking_inad: { label: 'Verifica INAD', badge: 'bg-info' },
  sent: { label: 'Inviato', badge: 'bg-success' },
  // Stato derivato (canali digitali): inviato e documento scaricato.
  read: { label: 'Letto', badge: 'bg-primary' },
  success: { label: 'Riuscito', badge: 'bg-success' },
  completed: { label: 'Completata', badge: 'bg-success' },
  failed: { label: 'Fallito', badge: 'bg-danger' },
  skipped: { label: 'Saltato', badge: 'bg-secondary' },
  cancelled: { label: 'Annullato', badge: 'bg-dark' },
};

// Stati SEND (campo sendStatus, popolato da SendStatusSyncService da PN
// GET /delivery/v2.9/notifications/sent/{iun}) — spazio valori distinto da
// STATUS_META sopra (quello è per recipient/attempt/campaign interni).
// Fonte: NotificationStatusV26 nello spec ufficiale PN (pn-delivery,
// api-external-b2b-pa-bundle.yaml), 11 valori, verificato 2026-07-14.
export const SEND_STATUS_META: Record<string, { label: string; badge: string; icon: ComponentType<{ className?: string; size?: number }> }> = {
  FAILED: { label: 'Fallito', badge: 'bg-danger', icon: X },
  IN_VALIDATION: { label: 'In validazione', badge: 'bg-secondary', icon: Hourglass },
  ACCEPTED: { label: 'Accettata da SEND', badge: 'bg-info', icon: Inbox },
  REFUSED: { label: 'Rifiutata', badge: 'bg-danger', icon: Ban },
  DELIVERING: { label: 'In consegna', badge: 'bg-warning text-dark', icon: Truck },
  DELIVERED: { label: 'Consegnata', badge: 'bg-primary', icon: MailCheck },
  VIEWED: { label: 'Letta dal destinatario', badge: 'bg-success', icon: Eye },
  EFFECTIVE_DATE: { label: 'Perfezionata per decorrenza termini', badge: 'bg-success', icon: CalendarCheck },
  PAID: { label: 'Pagata (deprecato)', badge: 'bg-secondary', icon: Banknote },
  UNREACHABLE: { label: 'Destinatario irreperibile', badge: 'bg-danger', icon: UserX },
  CANCELLED: { label: 'Annullata', badge: 'bg-secondary text-white', icon: X },
  RETURNED_TO_SENDER: { label: 'Restituita al mittente', badge: 'bg-danger', icon: RotateCcw },
};

// Stati POSTAL (campo postalStatus, popolato da PostalStatusSyncService da
// GlobalCom) — 14 valori dell'enum GBCStatus.
export const POSTAL_STATUS_META: Record<string, { label: string; badge: string; icon: ComponentType<{ className?: string; size?: number }> }> = {
  FAILED: { label: 'Fallito', badge: 'bg-danger', icon: X },
  AppIoSostituito: { label: 'Sostituito da App IO', badge: 'bg-info-subtle text-info-emphasis border', icon: Smartphone },
  DirottatoAPec: { label: 'Sostituito da PEC', badge: 'bg-info-subtle text-info-emphasis border', icon: MailOpen },
  Accettato: { label: 'Accettato', badge: 'bg-secondary-subtle text-secondary-emphasis border', icon: Inbox },
  Sospeso: { label: 'Sospeso', badge: 'bg-secondary-subtle text-secondary-emphasis border', icon: Pause },
  Verificato: { label: 'Verificato', badge: 'bg-info-subtle text-info-emphasis border', icon: Check },
  Normalizzazione: { label: 'Normalizzazione indirizzo', badge: 'bg-warning-subtle text-warning-emphasis border', icon: MapPin },
  Inviato: { label: 'Inviato a Poste', badge: 'bg-info-subtle text-info-emphasis border', icon: Truck },
  Elaborato: { label: 'Elaborato', badge: 'bg-info-subtle text-info-emphasis border', icon: Settings2 },
  AttesaStampa: { label: 'Attesa stampa', badge: 'bg-info-subtle text-info-emphasis border', icon: Printer },
  Confermato: { label: 'Confermato', badge: 'bg-primary-subtle text-primary-emphasis border', icon: ThumbsUp },
  Rimandato: { label: 'Rimandato (ritento)', badge: 'bg-warning-subtle text-warning-emphasis border', icon: RotateCw },
  Consegnato: { label: 'Consegnato', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  NonConsegnato: { label: 'Non consegnato', badge: 'bg-danger-subtle text-danger-emphasis border', icon: XCircle },
  ConsegnaParziale: { label: 'Consegna parziale', badge: 'bg-warning-subtle text-warning-emphasis border', icon: AlertTriangle },
  Errore: { label: 'Errore', badge: 'bg-danger', icon: AlertCircle },
  Eliminato: { label: 'Eliminato', badge: 'bg-light text-dark border', icon: Trash2 },
};

export const POSTAL_DELIVERY_STATUS_META: Record<string, { label: string; badge: string; icon: ComponentType<{ className?: string; size?: number }> }> = {
  AppIoSostituito: { label: 'Sostituito da App IO', badge: 'bg-info-subtle text-info-emphasis border', icon: Smartphone },
  DirottatoAPec: { label: 'Sostituito da PEC', badge: 'bg-info-subtle text-info-emphasis border', icon: MailOpen },
  NonTracciato: { label: 'Non tracciato (nessuna AR)', badge: 'bg-light text-dark border', icon: HelpCircle },
  ConsegnatoVerificaPoste: { label: 'Consegnato (verifica Poste)', badge: 'bg-success-subtle text-success-emphasis border border-success', icon: CheckCircle2 },
  'Accettato online': { label: 'Accettato online', badge: 'bg-info-subtle text-info-emphasis border', icon: Inbox },
  'Consegnato': { label: 'Consegnato', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Consegnato a persona abilitata': { label: 'Consegnato a persona abilitata', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Consegnato CAF': { label: 'Consegnato CAF', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Assente': { label: 'Assente', badge: 'bg-warning-subtle text-warning-emphasis border', icon: AlertTriangle },
  'Assente – avviso lasciato': { label: 'Assente (avviso lasciato)', badge: 'bg-warning-subtle text-warning-emphasis border', icon: AlertTriangle },
  'Giacenza': { label: 'In giacenza', badge: 'bg-warning-subtle text-warning-emphasis border', icon: Clock },
  'In lavorazione': { label: 'In lavorazione Poste', badge: 'bg-info-subtle text-info-emphasis border', icon: Truck },
  'Rifiuto': { label: 'Rifiutato', badge: 'bg-danger-subtle text-danger-emphasis border', icon: XCircle },
  'Sconosciuto': { label: 'Destinatario sconosciuto', badge: 'bg-danger-subtle text-danger-emphasis border', icon: UserX },
  'Trasferito': { label: 'Destinatario trasferito', badge: 'bg-danger-subtle text-danger-emphasis border', icon: MapPin },
  'Deceduto': { label: 'Destinatario deceduto', badge: 'bg-secondary-subtle text-secondary-emphasis border', icon: X },
  // Valori reali di StatoConsegna GlobalCom (verificati in produzione).
  // Compiuta giacenza e rifiuto in verde: per legge valgono consegna.
  'Consegnato a Domicilio': { label: 'Consegnato a domicilio', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Consegnato a Sportello': { label: 'Consegnato a sportello', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Consegnato in Digitale': { label: 'Consegnato in digitale', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Compiuta Giacenza': { label: 'Compiuta giacenza', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'Invio Rifiutato': { label: 'Invio rifiutato', badge: 'bg-success-subtle text-success-emphasis border', icon: CheckCircle2 },
  'In giacenza': { label: 'In giacenza', badge: 'bg-warning-subtle text-warning-emphasis border', icon: Clock },
};

// "Stato SEND dal": data di PN da cui vale lo stato attuale (storico stati),
// non il momento in cui il nostro sync l'ha letto; gli eventi del percorso
// dentro lo stesso stato non la spostano. Ultimo controllo nel tooltip.
export const SEND_STATUS_SINCE_TITLE = "Da quando la notifica è nello stato SEND attuale, secondo SEND. Gli eventi del percorso dentro lo stesso stato (es. stampa della raccomandata) non cambiano questa data. Passa il mouse sulla data per l'ultimo controllo su SEND";

export function sendLastCheckedLabel(at?: string | null): string {
  return at ? `Ultimo controllo su SEND: ${new Date(at).toLocaleString('it-IT')}` : 'Non ancora ricontrollata su SEND';
}

// Etichette/descrizioni italiane per i valori ServiceType di GlobalCom
// (ProdottiDisponibili, scoperti da InformazioniUtenza — non tutti gli enum
// del manuale sono pertinenti alla postalizzazione PA, solo quelli che
// possono comparire nell'audit di un'utenza reale). Fallback sul valore
// grezzo se un valore non mappato dovesse comparire (nuova tipologia
// abilitata da GlobalCom non ancora vista).
export const POSTAL_SERVICE_TYPE_META: Record<string, { label: string; description: string }> = {
  Lettera: { label: 'Lettera (posta ordinaria)', description: 'Invio economico via Poste Italiane, senza tracciamento della consegna.' },
  Raccomandata: { label: 'Raccomandata', description: 'Consegna tracciata via Poste Italiane, con firma del destinatario.' },
  LetteraP1: { label: 'Lettera Prioritaria', description: 'Posta prioritaria via Poste Italiane, consegna più rapida della lettera ordinaria.' },
  Raccomandata1: { label: 'Raccomandata 1', description: 'Raccomandata via Poste Italiane, formato/tariffa "1".' },
  LetteraMLN: { label: 'Lettera Millenium', description: 'Lettera tramite canale Millenium (non Poste Italiane diretta).' },
  RaccomandataMLN: { label: 'Raccomandata Millenium', description: 'Raccomandata tramite canale Millenium (non Poste Italiane diretta).' },
  LetteraContest4: { label: 'Lettera Contest 4', description: 'Invio massivo economico tramite canale Postel/Irideos, senza tracciamento consegna. Richiede un codice contratto specifico.' },
  LetteraContest1: { label: 'Lettera Contest 1', description: 'Come Lettera Contest 4, formato/tariffa "1". Richiede un codice contratto specifico.' },
  RaccomandataMarket4: { label: 'Raccomandata Market 4', description: 'Raccomandata tracciata tramite canale Postel/Irideos, tariffa dedicata da contratto. Richiede un codice contratto specifico.' },
  RaccomandataMarket1: { label: 'Raccomandata Market 1', description: 'Come Raccomandata Market 4, formato/tariffa "1". Richiede un codice contratto specifico.' },
  AgolMarket: { label: 'Atto Giudiziario Online (Market)', description: 'Notifica di atti giudiziari tramite canale Market. Richiede un codice contratto specifico.' },
  AgolBusiness: { label: 'Atto Giudiziario Online (Business)', description: 'Notifica di atti giudiziari tramite canale Business. Richiede un codice contratto specifico.' },
  Telegramma: { label: 'Telegramma', description: 'Telegramma postale.' },
  Camerali: { label: 'Certificati Camerali', description: 'Certificati e visure delle Camere di Commercio.' },
  InfoCamere: { label: 'Informazioni Camerali', description: 'Richieste informative verso le Camere di Commercio.' },
  PagoPA: { label: 'Preparazione avviso PagoPA', description: 'Preparazione di avvisi di pagamento PagoPA.' },
  NotificheDigitali: { label: 'Notifiche Digitali (SEND)', description: 'Piattaforma Notifiche Digitali nazionale — usare il canale SEND, non POSTAL, per questo tipo di invio.' },
  Sms: { label: 'SMS', description: 'Messaggio SMS.' },
  Fax: { label: 'Fax', description: 'Invio via fax.' },
  ProcessoBatch: { label: 'Processo Batch', description: 'Elaborazione batch per uso interno GlobalCom.' },
};

export function postalServiceTypeLabel(value: string): string {
  return POSTAL_SERVICE_TYPE_META[value]?.label ?? value;
}

// Stessa logica di isCampaignLegalValue() in campaigns.service.ts — SEND e
// POSTAL Servizio Agol (Atto Giudiziario) sono sempre a valore legale, non
// disattivabile dall'operatore.
export function isChannelAlwaysLegalValue(channelType: string, postalServiceType?: string): boolean {
  if (channelType === 'SEND') return true;
  if (channelType === 'POSTAL' && (postalServiceType || '').startsWith('Agol')) return true;
  return false;
}

// Etichetta breve per il badge canale nel dettaglio campagna — non la
// descrizione completa di POSTAL_SERVICE_TYPE_META (troppo lunga per un
// badge), solo la distinzione che conta all'operatore a colpo d'occhio.
// fallbackEnabledServiceTypes: stesso fallback usato realmente all'invio
// (postal.strategy.ts, `cfg.postalServiceType || provider.enabledServiceTypes[0]
// || 'Raccomandata'`) — una campagna "invio semplice" senza Servizio esplicito
// in channelConfig non deve mostrare un badge vuoto, ma lo stesso tipo che è
// stato davvero usato per l'invio.
export function postalBadgeExtra(channelConfig: Record<string, unknown> | undefined, fallbackEnabledServiceTypes?: string[]): string | undefined {
  const servizio = (channelConfig?.['postalServiceType'] as string) || fallbackEnabledServiceTypes?.[0] || 'Raccomandata';
  if (servizio.startsWith('Agol')) return 'Atto giudiziario';
  if (servizio.startsWith('Raccomandata')) return channelConfig?.['postalReturnReceipt'] ? 'Raccomandata AR' : 'Raccomandata';
  if (servizio.startsWith('Lettera')) return 'Ordinaria';
  return postalServiceTypeLabel(servizio);
}

// Notazione italiana (punto migliaia, virgola decimale) — importi in
// centesimi (costCents) sempre passati direttamente, mai pre-divisi per 100
// dal chiamante, per evitare arrotondamenti float incoerenti tra i vari punti.
export function formatEuroCents(cents: number): string {
  // useGrouping esplicito: senza, il default 'auto' di alcune implementazioni
  // Intl (verificato in Node — probabile anche in browser Chromium meno
  // recenti) non applica il separatore delle migliaia, restituendo "2941,12"
  // invece di "2.941,12" (bug reale segnalato dal vivo).
  return `${(cents / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })} €`;
}

// Codice Fiscale (16 alfanumerici) o Partita IVA (11 cifre) — stesso vincolo
// già applicato riga per riga nella validazione CSV del wizard massivo.
export function isValidCfOrPiva(value: string): boolean {
  const v = value.trim();
  return /^[A-Z0-9]{16}$/i.test(v) || /^\d{11}$/.test(v);
}

// I servizi esterni (ANPR/INAD/App IO/Registro Imprese) restituiscono errori
// come "<contesto>: HTTP <code> — <payload JSON/XML grezzo>" — utile nei log
// backend, illeggibile in UI. Taglia via il payload grezzo dopo l'em-dash,
// tiene solo contesto+codice, e aggiunge un suggerimento in italiano in base
// al codice HTTP.
export function formatExternalErrorMessage(message?: string): string {
  if (!message) return 'Errore sconosciuto.';
  const prefix = message.split(' — ')[0].trim();
  const httpMatch = /HTTP (\d{3})/.exec(prefix);
  const code = httpMatch ? Number(httpMatch[1]) : undefined;
  const hint =
    code === 400 ? 'dati non validi (formato Codice Fiscale/Partita IVA non corretto per questo servizio).' :
    code === 401 || code === 403 ? 'accesso negato — verificare la configurazione PDND in Impostazioni.' :
    code === 404 ? 'nessun dato trovato.' :
    code === 429 ? 'troppe richieste al servizio esterno, riprovare tra qualche minuto.' :
    code && code >= 500 ? 'servizio esterno momentaneamente non disponibile, riprovare più tardi.' :
    'riprovare più tardi o contattare l\'assistenza.';
  return `${prefix} — ${hint}`;
}

// Stesso vincolo già applicato riga per riga nella validazione CSV del
// wizard massivo — qui riusato per i campi diretti del wizard singolo
// (Email/PEC/CAP non erano validati in formato, solo presenza).
export function isValidEmailFormat(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

// Risolve LO STESSO contratto specifico usato sia dal banner di avviso
// "contratto non supporta estero" sia dal gate di esclusione riga per riga
// nella validazione CSV massiva — prima di questo fix i due punti usavano
// notazioni diverse (banner: .every() su TUTTI i contratti della Tipologia,
// gate: il contratto risolto/selezionato), potendo divergere quando esistono
// più contratti per la stessa Tipologia e solo uno supporta l'estero.
// Ritorna: 'none' se nessun contratto esiste per questa Tipologia (caso
// legittimo per Raccomandata/Lettera senza H2H), altrimenti il contratto
// risolto (override esplicito wizPostalCodiceContratto, o il primo match).
export function resolvePostalContract(
  contrattiPerTipo: Array<{ codiceContratto: string; descrizione: string; tipologia: string; estero: boolean }>,
  wizPostalCodiceContratto: string,
): { codiceContratto: string; descrizione: string; tipologia: string; estero: boolean } | 'none' {
  if (contrattiPerTipo.length === 0) return 'none';
  const resolved = contrattiPerTipo.find((c) => c.codiceContratto === (wizPostalCodiceContratto || contrattiPerTipo[0]?.codiceContratto));
  return resolved ?? 'none';
}

export function isJwtExpired(tokenStr: string): boolean {
  try {
    const payloadBase64 = tokenStr.split('.')[1];
    if (!payloadBase64) return true;
    const json = JSON.parse(atob(payloadBase64));
    if (!json.exp) return false;
    return Date.now() >= json.exp * 1000;
  } catch {
    return true;
  }
}

/** Nome ente prima che arrivi il branding: non va nel titolo della scheda. */
export const DEFAULT_BRAND_NAME = 'ComunicaPA';
