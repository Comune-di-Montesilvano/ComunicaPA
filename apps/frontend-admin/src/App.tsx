import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { TemplateEditor } from './components/TemplateEditor';
import { CampaignSummary, type OutcomeSegment, type OutcomeTone, type KeyFigure } from './components/campaign-detail/CampaignSummary';
import { ToolbarMenu } from './components/campaign-detail/ToolbarMenu';
import { SearchableSelect } from './components/SearchableSelect';
import { SendIunLookupView } from './components/send-iun-lookup/SendIunLookupView';
import { ResendScanView } from './components/resend-scan/ResendScanView';
import { RESEND_JOB_STATUS_LABELS, buildResendFilters, splitResendJobs, type ResendScanJobView } from './resend-scan';
import { StatisticsView } from './components/StatisticsView';
import { DashboardView, type RecentCampaign } from './components/DashboardView';
import { uploadFileInChunks } from './chunked-upload';
import { SignaturePanel, ATTACHMENT_RESTRICTED_MESSAGE } from './components/signature/SignaturePanel';
import { RemoteSignModal } from './components/signature/RemoteSignModal';
import { UnsignedDecisionModal, type UnsignedDecision } from './components/signature/UnsignedDecisionModal';
import { invalidFilesPlainText, invalidRecipientsText } from './components/signature/invalidSignature';
import type { SignatureJobStatus } from './components/signature/types';
import { COUNTRIES, matchCountry, isValidCap, abbreviateLongMunicipality, isPosteTrackableService, SEND_ENTITY_TYPES, SEND_TAXONOMY_CATALOG } from '@comunicapa/shared-types';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Mail, MailOpen, Mails, Smartphone, Send, HelpCircle, Hourglass, Truck, Ban, EyeOff, X, Clock,
  RotateCcw, ChevronLeft, ChevronRight, Loader2, Download, Pause, Check, MapPin, Settings2,
  RotateCw, CheckCircle2, XCircle, AlertTriangle, AlertCircle, Trash2, Plus, Server, User,
  TestTube, ToggleRight, ToggleLeft, Pencil, AtSign, Gauge, ArrowLeft, ArrowRight, Menu, Building2,
  Megaphone, LineChart as LineChartIcon, PieChart as PieChartIcon, Copy, CreditCard,
  FileSpreadsheet, FileText, Save, History, Info, Link, List, Lock, Wand2, Search, Reply, LogOut,
  SlidersHorizontal, RefreshCw, Tag, UserCheck, Sparkles, CheckCheck, Shield, Paperclip, Upload,
  Filter, ExternalLink, Contact, Play, FileArchive, Key, Minus, Star, Stamp,
  BarChart3, ShieldCheck, Rocket, ArrowDown, ArrowUp, ArrowUpDown, Users, Euro,
  ChevronDown, PenLine, FileSearch,
} from 'lucide-react';

import { CHANNELS_REGISTRY, EMBEDDED_LOGOS, getChannelMeta, channelLabel } from './data/channels';
import { guessOcrColumns, ocrPairs, parseOcrCsv, type OcrCsv } from './ocr-csv';
import { ADMIN_ONLY_VIEWS, documentTitle, isCanonicalPath, isPlainClick, pathToRoute, routeKey, routeToPath, type Route, type SettingsTab, type View } from './routes';
import { browserHistory, newWizardEntry, resolveNavigation, type NavContext, type NavIntent, type NavOrigin, type Tri } from './navigation';
import { GUIDA_PER_VISTA, GUIDA_WIZARD_MASSIVO, GUIDA_WIZARD_SINGOLO, GUIDA_DATE_TERMINI } from './guida';
import { GuidaView } from './views/GuidaView';
import { AuditLogsView } from './views/AuditLogsView';
import { CercaDomicilioView } from './views/CercaDomicilioView';
import { TemplateView } from './views/TemplateView';
import { VerificaDomiciliView } from './views/VerificaDomiciliView';
import { NotificationDetailProvider } from './views/NotificationDetailProvider';
import { NotificationSearchView } from './views/NotificationSearchView';
import { useDomicileVerificationStore } from './stores/domicile-verification';
import { pickWizardMailConfigId, coDeliveryModeWithServices } from './wizard-defaults';
import { errorMessage } from './error-message';
import { sendTaxonomyLabel } from './send-taxonomy';
import { SEND_RECIPIENT_STATUS_META, sendRecipientDisplayStatus } from './send-recipient-status';
import { useBackdropClose } from './backdrop-close';
import { API_BASE, ADMIN_API_BASE, ApiAuthError, createApiFetch, type ApiFetch } from './api';
import { AppContext, makeEpoch, useLatestCallback, type AppContextValue, type NotificationDetailApi } from './app-context';
import { parseSendTaxonomies, useAppConfig, type IoService, type MailConfigItem, type PostalProviderItem } from './stores/app-config';
import {
  STATUS_META, SEND_STATUS_META, POSTAL_STATUS_META, POSTAL_DELIVERY_STATUS_META,
  POSTAL_SERVICE_TYPE_META, postalServiceTypeLabel,
  isChannelAlwaysLegalValue, postalBadgeExtra, formatEuroCents, isValidCfOrPiva,
  formatExternalErrorMessage, isValidEmailFormat, resolvePostalContract, isJwtExpired,
  DEFAULT_BRAND_NAME, SEND_STATUS_SINCE_TITLE,
} from './format';
import { useCampaignsStore, type PhysicalAddressConfigColumns, type AppIoCoDeliveryMode, type CampaignChannelConfig, type Campaign, CAMPAIGN_NOT_ACCESSIBLE_MESSAGE } from './stores/campaigns';
import { useCampaignDetailStore } from './stores/campaign-detail';
import { useWizardStore, type ManualRow } from './stores/wizard';
import { useViewMemory } from './stores/view-memory';
import { ChannelBadge, StatusBadge, SendStatusBadge, SendStatusSinceCell, PostalDeliveryStatusBadge } from './ui/badges';

// ---------------------------------------------------------------------------
// Definizione centralizzata delle voci di navigazione della pagina Impostazioni.
// Le voci canale leggono icona, logo e label direttamente da CHANNELS_REGISTRY.
// ---------------------------------------------------------------------------
type AnprPurposeKey = 'c002' | 'c019' | 'massivo-id' | 'massivo-vita';
type SettingsNavSection = { section: string };
type SettingsNavItem = {
  tab: SettingsTab;
  channelKey?: string;           // se presente, icona/label/logo vengono dal registry
  icon?: React.ComponentType<{ className?: string; size?: number; style?: React.CSSProperties }>;
  label?: string;
  logoSrc?: string;
  logoHeight?: number;
  onClick?: () => void;          // azione extra oltre al cambio di tab
};
const _sm = getChannelMeta;
const SETTINGS_NAV: Array<SettingsNavSection | SettingsNavItem> = [
  // ── Server di posta ────────────────────────────────────────────────────
  { tab: 'smtp',             channelKey: 'EMAIL',          icon: _sm('EMAIL').icon,          label: `${_sm('EMAIL').label} Server` },
  { tab: 'pec',              channelKey: 'PEC',            icon: _sm('PEC').icon,            label: `${_sm('PEC').label} Server` },
  // ── Integrazioni API ───────────────────────────────────────────────────
  { section: 'Integrazioni API' },
  { tab: 'app-io',           channelKey: 'APP_IO',         logoSrc: EMBEDDED_LOGOS.APP_IO,  label: _sm('APP_IO').label,   logoHeight: 16 },
  { tab: 'pdnd',             icon: Key,                    label: 'Client PDND' },
  { tab: 'send',             channelKey: 'SEND',           logoSrc: EMBEDDED_LOGOS.SEND,    label: _sm('SEND').label,     logoHeight: 12 },
  { tab: 'inad',             channelKey: 'INAD',           logoSrc: EMBEDDED_LOGOS.INAD,    label: _sm('INAD').label,     logoHeight: 16 },
  { tab: 'anpr',             icon: MapPin,                 label: 'ANPR (C002/C019)' },
  { tab: 'protocollo',       channelKey: 'PROTOCOLLAZIONE', icon: _sm('PROTOCOLLAZIONE').icon, label: _sm('PROTOCOLLAZIONE').label },
  { tab: 'postalizzazione',  channelKey: 'POSTAL',          icon: _sm('POSTAL').icon,          label: _sm('POSTAL').label },
  { tab: 'firma-remota',     icon: PenLine,                 label: 'Firma remota (Aruba)' },
  { tab: 'external-api',     icon: Lock,                    label: 'API Esterne' },
  // ── Sicurezza ──────────────────────────────────────────────────────────
  { section: 'Sicurezza' },
  { tab: 'oidc',             icon: Contact,                label: 'SPID / CIE (OIDC)' },
  // ── Sistema ────────────────────────────────────────────────────────────
  { section: 'Sistema' },
  { tab: 'motori',           icon: Settings2,              label: 'Motori di Invio' },
];

// Sentinella filtro "Stato Consegna" per attempt SUCCESS senza send_status/postal_status
// ancora sincronizzato — stringa concordata a mano col backend (campaigns.service.ts),
// mai un valore reale emesso da PN/GlobalCom.
const PENDING_DELIVERY_STATUS_SENTINEL = '__PENDING__';

// Stesso pattern, per il bucket "In corso" del filtro "Recapito Poste"
// (postal_delivery_status ancora null) — deve combaciare col backend.
const POSTAL_DELIVERY_PENDING_SENTINEL = '__POSTAL_DELIVERY_PENDING__';

// Palette per il grafico "Canale Effettivo": derivata dal registro centralizzato.
const EFFECTIVE_CHANNEL_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(CHANNELS_REGISTRY).map(([k, v]) => [k, v.color])
);

type StatusMeta = { label: string; badge: string; icon: React.ComponentType<{ className?: string; size?: number }> };

/** Stato di un motore di invio per canale (GET admin/engines). */
interface EngineStatus {
  channel: string;
  queueName: string;
  pausable: boolean;
  paused: boolean;
  counts: Record<string, number>;
}

function ChannelStatusBar({ breakdown, meta, pendingLabel, colorMap }: { breakdown: Array<{ status: string | null; count: number }>; meta: Record<string, StatusMeta>; pendingLabel: string; colorMap?: Record<string, string> }): React.JSX.Element {
  const total = breakdown.reduce((sum, b) => sum + b.count, 0);
  if (total === 0) {
    return <div className="text-muted small">Nessun destinatario ancora processato.</div>;
  }
  // Bug reale segnalato dal vivo: l'ordine cambiava ad ogni poll — breakdown
  // arriva da un Map lato backend (ordine di inserimento, non deterministico
  // tra una query e l'altra), mai ordinato qui. Stesso criterio già usato
  // dai donut (valore desc, poi label) per restare stabile.
  const sortedBreakdown = [...breakdown].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const labelA = (a.status ? meta[a.status]?.label : null) ?? pendingLabel;
    const labelB = (b.status ? meta[b.status]?.label : null) ?? pendingLabel;
    return labelA.localeCompare(labelB);
  });
  breakdown = sortedBreakdown;
  // Le classi badge di meta (es. POSTAL_STATUS_META) sono quasi tutte varianti
  // "subtle" — pensate per un badge di testo piccolo, non per un segmento
  // pieno di barra: affiancate diventano una macchia pastello indistinguibile
  // (bug reale segnalato dal vivo: barra POSTAL "senza colori"). Con un
  // colorMap esplicito (hex, stessa palette dei donut) il colore del
  // segmento — E dell'icona in legenda, altrimenti sempre grigio/nero,
  // nessuna associazione visiva col segmento — non dipende più dalla classe
  // badge. Senza colorMap: comportamento invariato (badge-derived), per non
  // toccare SEND che già usa classi solide.
  const colorFor = (status: string | null): string | undefined => {
    if (!colorMap) return undefined;
    if (!status) return '#adb5bd';
    return colorMap[status] ?? stableColorForKey(status);
  };
  return (
    <div>
      <div className="d-flex rounded overflow-hidden" style={{ height: '20px' }}>
        {breakdown.map((b) => {
          const m = b.status ? meta[b.status] : null;
          const pct = (b.count / total) * 100;
          const color = colorFor(b.status);
          const bgClass = color ? undefined : (m ? m.badge.split(' ')[0] : 'bg-secondary');
          return (
            <div
              key={b.status ?? 'pending'}
              className={bgClass}
              style={{ width: `${pct}%`, ...(color ? { backgroundColor: color } : {}) }}
              title={`${m ? m.label : pendingLabel}: ${b.count} (${pct.toFixed(0)}%)`}
            ></div>
          );
        })}
      </div>
      <div className="d-flex flex-wrap gap-2 mt-2 small">
        {breakdown.map((b) => {
          const m = b.status ? meta[b.status] : null;
          const color = colorFor(b.status);
          return (
            <span key={b.status ?? 'pending'} className="text-muted">
              {(() => { const Icon = m ? m.icon : Hourglass; return <Icon className="me-1" size={14} style={color ? { color } : undefined} />; })()}
              {m ? m.label : pendingLabel}: <strong>{b.count}</strong>
            </span>
          );
        })}
      </div>
    </div>
  );
}

// Esito legale POSTAL ("Stato Documento"): unico registro etichette/colori,
// codici calcolati dal backend (campaigns/postal-legal-outcome.util.ts).
const POSTAL_LEGAL_OUTCOME_META: Record<string, { label: string; badge: string; color: string; tone: OutcomeTone; icon: React.ComponentType<{ className?: string; size?: number }> }> = {
  delivered: { label: 'Consegnato', badge: 'bg-success-subtle text-success-emphasis border', color: '#198754', tone: 'ok', icon: CheckCircle2 },
  not_delivered: { label: 'Non consegnato', badge: 'bg-danger-subtle text-danger-emphasis border', color: '#dc3545', tone: 'ko', icon: XCircle },
  in_progress: { label: 'In corso', badge: 'bg-light text-dark border', color: '#adb5bd', tone: 'muted', icon: Clock },
  no_legal_value: { label: 'Senza valore legale (solo App IO)', badge: 'bg-info-subtle text-info-emphasis border', color: '#0dcaf0', tone: 'alt', icon: Smartphone },
  no_ar: { label: 'Senza AR', badge: 'bg-secondary-subtle text-secondary-emphasis border', color: '#6c757d', tone: 'muted', icon: HelpCircle },
  unclassified: { label: 'Non classificato', badge: 'bg-secondary-subtle text-secondary-emphasis border', color: '#6c757d', tone: 'muted', icon: HelpCircle },
};
const POSTAL_LEGAL_OUTCOME_RANK: Record<string, number> = { delivered: 0, not_delivered: 1, in_progress: 2, no_legal_value: 3, no_ar: 4, unclassified: 5 };

// Cella "Stato Documento": esito legale; motivo e stato GlobalCom grezzo nel
// tooltip (la data legale ha una colonna sua, "Data notifica").
function PostalLegalOutcomeBadge({ outcome, reason, postalStatus }: { outcome?: string | null; reason?: string | null; postalStatus?: string | null }): React.JSX.Element {
  if (!outcome) return <span className="badge bg-light text-dark border">—</span>;
  const meta = POSTAL_LEGAL_OUTCOME_META[outcome] ?? POSTAL_LEGAL_OUTCOME_META['unclassified']!;
  const title = [reason, postalStatus ? `GlobalCom: ${POSTAL_STATUS_META[postalStatus]?.label ?? postalStatus}` : null].filter(Boolean).join(' — ') || undefined;
  return <span className={`badge ${meta.badge}`} title={title}><meta.icon className="me-1" size={14} />{meta.label}</span>;
}

// Colonne "Notificata per l'ente" (solo SEND) e "Notificata per il destinatario" (POSTAL e SEND): data con valore legale di
// avvenuta notifica, solo giorno, fuso Europe/Rome come nei report CSV.
// Due date per scissione degli effetti: per l'ente conta la spedizione/messa a
// disposizione, per il destinatario la consegna/perfezionamento (da cui
// decorrono i SUOI termini: pagamento, ricorso, 90 giorni di un'ordinanza...).
const RECIPIENT_DATE_HEADER_TITLE = "Data da cui decorrono i termini del destinatario (pagamento, ricorso, adempimento) — POSTAL: consegna o compiuta giacenza (solo esito Consegnato); SEND: perfezionamento, la prima tra presa visione e decorrenza termini (art. 26, c. 9 lett. b, D.L. 76/2020)";
const SEND_ENTITY_DATE_HEADER_TITLE = "Data che conta per il Comune: messa a disposizione su SEND (art. 26, c. 9 lett. a e c. 10, D.L. 76/2020), salva da decadenze e interrompe la prescrizione. Non usarla per contare i termini del destinatario";
function LegalDateCell({ at }: { at?: string | null }): React.JSX.Element {
  if (!at) return <td className="small text-muted">—</td>;
  return <td className="small text-nowrap">{new Date(at).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' })}</td>;
}

// GlobalCom NonConsegnato ma consegnato secondo il tracking Poste: badge
// dedicato con lo stato GlobalCom originale nel tooltip (la discrepanza
// resta visibile, vedi spec 2026-09-24-postal-verifica-poste-design.md).
function PostalDeliveryWithPosteBadge({ postalStatus, postalDeliveryStatus, postalDeliveryCode, posteVerificationStatus, posteDeliveredAt }: {
  postalStatus?: string | null;
  postalDeliveryStatus?: string | null;
  postalDeliveryCode?: number | null;
  posteVerificationStatus?: string | null;
  posteDeliveredAt?: string | null;
}): React.JSX.Element {
  if (postalStatus !== 'Consegnato' && posteVerificationStatus === 'delivered') {
    const meta = POSTAL_DELIVERY_STATUS_META['ConsegnatoVerificaPoste']!;
    const Icon = meta.icon;
    const title = `GlobalCom: ${postalDeliveryStatus ?? postalStatus ?? 'Non consegnato'} — Poste: consegnato${posteDeliveredAt ? ` il ${new Date(posteDeliveredAt).toLocaleString('it-IT')}` : ''}`;
    return <span className={`badge ${meta.badge}`} title={title}><Icon className="me-1" size={14} />{meta.label}</span>;
  }
  return <PostalDeliveryStatusBadge status={postalDeliveryStatus} code={postalDeliveryCode} />;
}

// Colori fissi degli stati SEND nella barra esiti della campagna: con
// stableColorForKey (hash dello stato) "Consegnata" e "Accettata da SEND"
// uscivano dello stesso colore. Progressione: grigio → azzurro → giallo →
// blu → verde; esiti negativi in rosso/arancio.
const SEND_STATUS_COLORS: Record<string, string> = {
  IN_VALIDATION: '#6c757d',
  ACCEPTED: '#0dcaf0',
  DELIVERING: '#ffc107',
  DELIVERED: '#0d6efd',
  VIEWED: '#198754',
  EFFECTIVE_DATE: '#20c997',
  PAID: '#6610f2',
  UNREACHABLE: '#fd7e14',
  REFUSED: '#dc3545',
  RETURNED_TO_SENDER: '#d63384',
  CANCELLED: '#adb5bd',
};

const POSTAL_STATUS_PIE_COLORS: Record<string, string> = {
  FAILED: '#dc3545',
  Accettato: '#6c757d',
  Sospeso: '#6c757d',
  Verificato: '#0dcaf0',
  Normalizzazione: '#ffc107',
  Inviato: '#0dcaf0',
  Elaborato: '#0dcaf0',
  AttesaStampa: '#0dcaf0',
  Confermato: '#0d6efd',
  Rimandato: '#ffc107',
  Consegnato: '#198754',
  NonConsegnato: '#dc3545',
  ConsegnaParziale: '#ffc107',
  Errore: '#dc3545',
  Eliminato: '#6c757d',
};

const POSTAL_DELIVERY_STATUS_PIE_COLORS: Record<string, string> = {
  FAILED: '#dc3545',
  AppIoSostituito: '#0dcaf0',
  DirottatoAPec: '#6610f2',
  NonTracciato: '#adb5bd',
  ConsegnatoVerificaPoste: '#20c997',
  'Accettato online': '#0dcaf0',
  'Consegnato': '#198754',
  'Consegnato a persona abilitata': '#198754',
  'Consegnato CAF': '#198754',
  'Assente': '#ffc107',
  'Assente – avviso lasciato': '#ffc107',
  'Giacenza': '#ffc107',
  'In lavorazione': '#0dcaf0',
  'Rifiuto': '#dc3545',
  'Sconosciuto': '#dc3545',
  'Trasferito': '#dc3545',
  'Deceduto': '#6c757d',
  'Consegnato a Domicilio': '#198754',
  'Consegnato a Sportello': '#198754',
  'Consegnato in Digitale': '#198754',
  'Compiuta Giacenza': '#198754',
  'Invio Rifiutato': '#198754',
  'In giacenza': '#ffc107',
};

// Pannello anteprima live destinatari (canale + tab App IO, paging record CSV,
// rendering oggetto/corpo). Estratto da wizStep === 4 ("Template & Anteprima")
// per essere riusato invariato anche da wizStep === 6 ("Anteprima e Invio").
// Nessuno stato interno: riceve tutto da props, comportamento identico all'originale.
function WizRecipientPreviewPanel({
  wizValidRows,
  wizPreviewIndex,
  setWizPreviewIndex,
  wizPreviewResult,
  wizPreviewLoading,
  wizPreviewChannelTab,
  setWizPreviewChannelTab,
  wizChannel,
  wizAppIoMode,
  wizMapping,
  settInadCheckEnabled,
  wizPecReserveMailConfigId,
  wizSingleMode,
  wizPdfFiles,
  fullWidth,
  widthClass,
}: {
  wizValidRows: Record<string, string>[];
  wizPreviewIndex: number;
  setWizPreviewIndex: React.Dispatch<React.SetStateAction<number>>;
  wizPreviewResult: { subject: string; bodyHtml?: string; bodyMarkdown?: string } | null;
  wizPreviewLoading: boolean;
  wizPreviewChannelTab: 'MAIN' | 'PEC' | 'APP_IO';
  setWizPreviewChannelTab: (tab: 'MAIN' | 'PEC' | 'APP_IO') => void;
  wizChannel: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL';
  wizAppIoMode: 'none' | 'parallel' | 'exclusive';
  wizMapping: Record<string, string>;
  settInadCheckEnabled?: boolean;
  wizPecReserveMailConfigId?: string;
  wizSingleMode?: boolean;
  wizPdfFiles?: File[];
  fullWidth?: boolean;
  /** Classe colonna Bootstrap quando non fullWidth (default 'col-lg-6'). */
  widthClass?: string;
}): React.JSX.Element {
  return (
    <div className={fullWidth ? 'col-12' : (widthClass || 'col-lg-6')}>
      <h4 className="h6 fw-bold text-dark mb-2">Anteprima Live Destinatari ({wizValidRows.length} totali)</h4>
      <p className="small text-muted mb-3">Sfoglia i record validi del CSV per vedere come verranno risolti i parametri Jolly. Anteprima renderizzata con lo stesso motore usato per l'invio reale (logo, footer e link inclusi).</p>

      {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
        <div className="btn-group btn-group-sm mb-3" role="group">
          <button
            type="button"
            className={`btn ${wizPreviewChannelTab === 'MAIN' ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setWizPreviewChannelTab('MAIN')}
          >
            <ChannelBadge channel={wizChannel} />
          </button>
          {wizChannel === 'POSTAL' && (settInadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode && (
            <button
              type="button"
              className={`btn ${wizPreviewChannelTab === 'PEC' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setWizPreviewChannelTab('PEC')}
            >
              <ChannelBadge channel="PEC" extra="INAD" />
            </button>
          )}
          <button
            type="button"
            className={`btn ${wizPreviewChannelTab === 'APP_IO' ? 'btn-primary' : 'btn-outline-secondary'}`}
            onClick={() => setWizPreviewChannelTab('APP_IO')}
          >
            <ChannelBadge channel="APP_IO" />
          </button>
        </div>
      )}

      <div className="d-flex align-items-center justify-content-between p-2 border rounded bg-light mb-3">
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex === 0}
          onClick={() => setWizPreviewIndex(i => Math.max(0, i - 1))}
        >
          <ChevronLeft size={16} /> Prec.
        </button>
        <span className="small fw-bold">Record {wizPreviewIndex + 1} di {wizValidRows.length}</span>
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex >= wizValidRows.length - 1}
          onClick={() => setWizPreviewIndex(i => Math.min(wizValidRows.length - 1, i + 1))}
        >
          Succ. <ChevronRight size={16} />
        </button>
      </div>

      {wizValidRows[wizPreviewIndex] && (
        <div className="border rounded p-3" style={{ background: '#f8fafc' }}>
          <div className="mb-2 text-muted" style={{ fontSize: '0.8rem' }}>
            <strong>A:</strong> {wizValidRows[wizPreviewIndex][wizMapping.email || ''] || wizValidRows[wizPreviewIndex][wizMapping.pec || ''] || 'N/A'}<br />
            <strong>Oggetto:</strong> {wizPreviewLoading ? '...' : (wizPreviewResult?.subject ?? '')}
          </div>
          {wizPreviewLoading ? (
            <div className="text-center text-muted small py-4">
              <Loader2 className="icon-spin me-1" size={16} /> Rendering anteprima...
            </div>
          ) : wizPreviewChannelTab === 'APP_IO' ? (
            <div className="bg-white border rounded p-3" data-color-mode="light">
              <MDEditor.Markdown source={wizPreviewResult?.bodyMarkdown ?? ''} />
            </div>
          ) : wizPreviewChannelTab === 'MAIN' && wizChannel === 'POSTAL' ? (
            <div className="bg-white border rounded overflow-hidden" style={{ padding: '4px' }}>
              {(() => {
                const row = wizValidRows[wizPreviewIndex];
                if (!row) return null;
                const pdfNameInRow = Object.values(row).find(v => typeof v === 'string' && v.toLowerCase().endsWith('.pdf'));
                let matchedFile = wizPdfFiles?.find(f => f.name === pdfNameInRow);
                if (!matchedFile && wizSingleMode && wizPdfFiles && wizPdfFiles.length > 0) {
                  matchedFile = wizPdfFiles[0];
                }
                
                if (matchedFile) {
                  const url = URL.createObjectURL(matchedFile);
                  // Non ripuliamo URL.revokeObjectURL qui perché causerebbe sfarfallio
                  // continuo ai re-render. Il browser garbage-collecta gli url all'uscita.
                  return <embed type="application/pdf" src={url} style={{ width: '100%', aspectRatio: '1 / 1.414', border: 'none' }} />;
                }
                return (
                  <div className="text-center text-muted small py-5 px-3 bg-light rounded">
                    <FileText className="mb-2 text-secondary" size={32} /><br />
                    Anteprima documento cartaceo indisponibile.<br />
                    Il file PDF verrà caricato o generato {wizSingleMode ? '' : 'nello step successivo.'}
                    {pdfNameInRow && <strong className="d-block mt-3 text-dark">File PDF atteso: {pdfNameInRow}</strong>}
                  </div>
                );
              })()}
            </div>
          ) : wizPreviewResult?.bodyHtml ? (
            <div
              className="bg-white border rounded overflow-hidden"
              style={{ padding: '4px' }}
              dangerouslySetInnerHTML={{ __html: wizPreviewResult.bodyHtml }}
            />
          ) : wizPreviewResult?.bodyMarkdown ? (
            <div className="bg-white border rounded p-3" data-color-mode="light">
              <MDEditor.Markdown source={wizPreviewResult.bodyMarkdown} />
            </div>
          ) : (
            <div className="text-center text-muted small py-4">Nessuna anteprima disponibile per questo canale.</div>
          )}
        </div>
      )}
    </div>
  );
}

// Anteprima inline di un allegato per il record CSV corrente nel wizard
// (Step "Anteprima e Invio"). Fetch autenticato (apiFetch, non un <embed src>
// nudo — l'endpoint richiede il JWT) + conversione Blob -> Object URL,
// stesso pattern di isolamento locale (nessuno stato esterno) di
// WizRecipientPreviewPanel sopra. Non montato da nessuna parte in questo
// task — solo dichiarato.
function WizAttachmentInlinePreview({
  campaignId,
  row,
  attachmentEntry,
  apiFetch,
  bordered = true,
  singleMode = false,
}: {
  campaignId: string | null;
  row: Record<string, string>;
  attachmentEntry: { key: string; label: string; labelColumn?: string };
  apiFetch: ApiFetch;
  /** Separatore superiore (margine+bordo): sì quando il pannello è impilato
   * sotto altro contenuto (es. indirizzo SEND/POSTAL), no quando è l'unico
   * contenuto della propria colonna (step6 EMAIL/PEC/APP_IO affiancato). */
  bordered?: boolean;
  /** Modalità invio singolo: l'allegato si carica al Passo 1, non a un passo dedicato. */
  singleMode?: boolean;
}): React.JSX.Element | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filename = row[attachmentEntry.key] || '';
  const isPdf = filename.toLowerCase().endsWith('.pdf');

  useEffect(() => {
    setObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setError(null);

    if (!campaignId || !filename) return;

    let cancelled = false;
    setLoading(true);
    apiFetch(`/campaigns/${campaignId}/attachments/preview-file?filename=${encodeURIComponent(filename)}`)
      .then(async (res) => {
        if (res.ok) return res.blob();
        if (res.status === 403) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.message || ATTACHMENT_RESTRICTED_MESSAGE);
        }
        throw new Error(res.status === 404 ? `Allegato non trovato — verifica il Passo ${singleMode ? 1 : 5}` : 'Errore caricamento allegato');
      })
      .then((blob) => {
        if (cancelled) return;
        setObjectUrl(URL.createObjectURL(blob));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Errore caricamento allegato');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, filename]);

  // Cleanup solo allo smontaggio: revoca l'ultimo Object URL vivo tramite
  // il setter funzionale (non la variabile `objectUrl` catturata alla
  // creazione dell'effect, che sarebbe sempre null essendo le dipendenze []).
  useEffect(() => {
    return () => {
      setObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  if (!filename) return null;

  return (
    <div className={bordered ? 'mt-3 pt-3 border-top' : ''}>
      <strong className="d-block mb-2">{attachmentEntry.label || 'Allegato'}: {filename}</strong>
      {loading && <div className="text-center text-muted small py-3"><Loader2 className="icon-spin me-1" size={16} /> Caricamento allegato...</div>}
      {error && <div className="text-danger small">{error}</div>}
      {!loading && !error && objectUrl && isPdf && (
        // Altezza in proporzione A4 (1:1.414) invece di un valore fisso: si
        // adatta alla larghezza reale della colonna invece di un'altezza
        // arbitraria scollegata dalla larghezza disponibile.
        <embed type="application/pdf" src={objectUrl} style={{ width: '100%', aspectRatio: '1 / 1.414', border: '1px solid #dee2e6', borderRadius: '4px' }} />
      )}
      {!loading && !error && objectUrl && (
        <a href={objectUrl} download={filename} className="btn btn-sm btn-outline-secondary mt-2">
          <Download className="me-1" size={16} /> Scarica
        </a>
      )}
    </div>
  );
}

// Pannello anteprima SEND/POSTAL: niente template renderizzato (questi canali
// non hanno un body HTML/markdown risolto come EMAIL/PEC/APP_IO — per POSTAL
// il body non è mai il contenuto reale inviato, vedi gotcha in CLAUDE.md), solo
// indirizzo fisico risolto (4 colonne, sempre obbligatorie per questi canali)
// + un'anteprima inline per ciascun allegato configurato. Stessa barra sfoglia
// di WizRecipientPreviewPanel sopra, sullo stesso stato condiviso
// wizPreviewIndex/setWizPreviewIndex (un solo indice, due render a seconda del
// canale) — nessuno stato interno proprio.
function WizAddressAttachmentPreviewPanel({
  wizValidRows,
  wizPreviewIndex,
  setWizPreviewIndex,
  wizPostalAddressColumn,
  wizPostalMunicipalityColumn,
  wizPostalZipColumn,
  wizPostalProvinceColumn,
  wizAttachments,
  campaignId,
  apiFetch,
  singleMode = false,
}: {
  wizValidRows: Record<string, string>[];
  wizPreviewIndex: number;
  setWizPreviewIndex: React.Dispatch<React.SetStateAction<number>>;
  wizPostalAddressColumn: string;
  wizPostalMunicipalityColumn: string;
  wizPostalZipColumn: string;
  wizPostalProvinceColumn: string;
  wizAttachments: Array<{ key: string; label: string; labelColumn?: string }>;
  campaignId: string | null;
  apiFetch: ApiFetch;
  singleMode?: boolean;
}): React.JSX.Element {
  const row = wizValidRows[wizPreviewIndex];

  return (
    <div>
      <h4 className="h6 fw-bold text-dark mb-2">Anteprima Destinatari ({wizValidRows.length} totali)</h4>
      <p className="small text-muted mb-3">Sfoglia i record validi del CSV per verificare indirizzo e allegato reale prima dell'invio.</p>

      <div className="d-flex align-items-center justify-content-between p-2 border rounded bg-light mb-3">
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex === 0}
          onClick={() => setWizPreviewIndex(i => Math.max(0, i - 1))}
        >
          <ChevronLeft size={16} /> Prec.
        </button>
        <span className="small fw-bold">Record {wizPreviewIndex + 1} di {wizValidRows.length}</span>
        <button
          className="btn btn-sm btn-outline-secondary"
          disabled={wizPreviewIndex >= wizValidRows.length - 1}
          onClick={() => setWizPreviewIndex(i => Math.min(wizValidRows.length - 1, i + 1))}
        >
          Succ. <ChevronRight size={16} />
        </button>
      </div>

      {row && (
        <div className="border rounded p-3" style={{ background: '#f8fafc' }}>
          <div className="mb-2 text-muted" style={{ fontSize: '0.85rem' }}>
            <strong>Indirizzo:</strong> {row[wizPostalAddressColumn] || 'N/A'}<br />
            <strong>Comune:</strong> {row[wizPostalMunicipalityColumn] || 'N/A'} &nbsp;
            <strong>CAP:</strong> {row[wizPostalZipColumn] || 'N/A'} &nbsp;
            <strong>Provincia:</strong> {row[wizPostalProvinceColumn] || 'N/A'}
          </div>
          {wizAttachments.map((entry, idx) => (
            <WizAttachmentInlinePreview
              key={entry.key || idx}
              campaignId={campaignId}
              row={row}
              attachmentEntry={entry}
              apiFetch={apiFetch}
              singleMode={singleMode}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// Chiave stabile "tipo campagna" per il filtro Lista Campagne — per POSTAL
// distingue Ordinaria/Raccomandata senza AR (nessun tracciamento Poste
// possibile, stesso bucket "NonTracciato" lato backend) da Raccomandata AR e
// Atto giudiziario (Agol, AR sempre forzata) — stessa condizione di
// ricevutaDiRitorno in postal.strategy.ts.
function campaignTypeKey(c: Pick<Campaign, 'channelType' | 'channelConfig'>): string {
  if (c.channelType !== 'POSTAL') return c.channelType;
  const servizio = (c.channelConfig?.['postalServiceType'] as string) || 'Raccomandata';
  if (servizio.startsWith('Agol')) return 'POSTAL_AGOL';
  if (servizio.startsWith('Raccomandata')) return c.channelConfig?.['postalReturnReceipt'] ? 'POSTAL_AR' : 'POSTAL_ORDINARIA';
  if (servizio.startsWith('Lettera')) return 'POSTAL_ORDINARIA';
  return 'POSTAL_ALTRO';
}

function campaignTypeLabel(key: string): string {
  switch (key) {
    case 'POSTAL_ORDINARIA': return 'Postalizzazione — Ordinaria';
    case 'POSTAL_AR': return 'Postalizzazione — Raccomandata AR';
    case 'POSTAL_AGOL': return 'Postalizzazione — Atto giudiziario';
    case 'POSTAL_ALTRO': return 'Postalizzazione — Altro';
    default: return channelLabel(key);
  }
}

function downloadComboLabel(channels: string[]): string {
  if (channels.length === 0) return 'Non scaricato';
  return channels.map((c) => channelLabel(c)).join(' + ');
}

function renderDonutCard(
  title: string,
  data: Array<{ label: string; value: number; color: string }>,
  emptyMessage: string,
  showTotal: boolean = true
): React.ReactNode {
  if (!data || data.length === 0) {
    return <div className="text-muted small py-4 text-center">{emptyMessage}</div>;
  }
  const total = data.reduce((acc, d) => acc + (d.value || 0), 0);
  const topItem = data[0];
  const topPct = total > 0 && topItem ? Math.round((topItem.value / total) * 100) : 0;
  const shortCenterLabel = (label: string) => {
    if (label.includes('Inviati')) return 'Inviati';
    if (label.includes('Confermato')) return 'Confermati';
    if (label.includes('Consegnato')) return 'Consegnati';
    if (label.includes('Accettato')) return 'Accettati';
    if (label.length > 12) return label.substring(0, 10) + '...';
    return label;
  };

  return (
    <div className="d-flex flex-column h-100 p-2">
      <div className="d-flex flex-column align-items-center mb-2">
        <h4 className="small fw-bold text-muted mb-0">{title}</h4>
        {showTotal && (
          <span className="text-muted" style={{ fontSize: '0.73rem' }}>
            Totale: <strong className="text-dark">{total.toLocaleString('it-IT')}</strong>
          </span>
        )}
      </div>
      <div style={{ height: '145px', position: 'relative' }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius={44}
              outerRadius={62}
              paddingAngle={data.length > 1 ? 2 : 0}
              stroke="none"
              label={false}
              labelLine={false}
            >
              {data.map((entry, idx) => (
                <Cell key={`cell-${idx}-${entry.label}`} fill={entry.color} />
              ))}
            </Pie>
            <text x="50%" y="44%" textAnchor="middle" dominantBaseline="middle" className="fw-bold" style={{ fontSize: '1.2rem', fill: '#111827' }}>
              {topPct}%
            </text>
            <text x="50%" y="62%" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: '0.65rem', fill: '#6b7280', fontWeight: 600 }}>
              {topItem?.label ? shortCenterLabel(topItem.label) : ''}
            </text>
            <Tooltip formatter={(val, name) => [`${val} (${total > 0 ? Math.round((Number(val) / total) * 100) : 0}%)`, name || 'Quantità']} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 pe-1 flex-grow-1 text-start" style={{ maxHeight: '180px', overflowY: 'auto' }}>
        {data.map((item, idx) => {
          const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
          return (
            <div key={`donut-item-${idx}-${item.label}`} className="mb-2">
              <div className="d-flex align-items-center justify-content-between mb-1" style={{ fontSize: '0.76rem' }}>
                <div className="d-flex align-items-center text-truncate me-2" style={{ maxWidth: '68%' }}>
                  <span
                    className="rounded-circle me-1.5 flex-shrink-0"
                    style={{ width: 7, height: 7, backgroundColor: item.color, display: 'inline-block' }}
                  />
                  <span className="text-dark fw-medium text-truncate" title={item.label}>
                    {item.label}
                  </span>
                </div>
                <div className="text-nowrap">
                  <span className="fw-bold text-dark me-1">{item.value.toLocaleString('it-IT')}</span>
                  <span className="text-muted small">({pct}%)</span>
                </div>
              </div>
              <div className="progress" style={{ height: 4, borderRadius: 2, backgroundColor: '#e9ecef' }}>
                <div
                  className="progress-bar"
                  role="progressbar"
                  style={{ width: `${pct}%`, backgroundColor: item.color, borderRadius: 2 }}
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function renderProgressListCard(
  title: string,
  data: Array<{ label: string; value: number; color: string }>,
  emptyMessage: string,
  showTotal: boolean = true
): React.ReactNode {
  if (!data || data.length === 0) {
    return <div className="text-muted small py-4 text-center">{emptyMessage}</div>;
  }
  const total = data.reduce((acc, d) => acc + (d.value || 0), 0);

  return (
    <div className="d-flex flex-column h-100 p-2">
      <div className="d-flex flex-column align-items-center mb-2">
        <h4 className="small fw-bold text-muted mb-0">{title}</h4>
        {showTotal && (
          <span className="text-muted" style={{ fontSize: '0.73rem' }}>
            Totale: <strong className="text-dark">{total.toLocaleString('it-IT')}</strong>
          </span>
        )}
      </div>
      <div className="pe-1 flex-grow-1" style={{ maxHeight: '280px', overflowY: 'auto' }}>
        {data.map((item, idx) => {
          const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
          return (
            <div key={`prog-item-${idx}-${item.label}`} className="mb-3 text-start">
              <div className="d-flex align-items-center justify-content-between mb-1" style={{ fontSize: '0.8rem' }}>
                <div className="d-flex align-items-center text-truncate me-2" style={{ maxWidth: '68%' }}>
                  <span
                    className="rounded-circle me-1.5 flex-shrink-0"
                    style={{ width: 7, height: 7, backgroundColor: item.color, display: 'inline-block' }}
                  />
                  <span className="text-dark fw-medium text-truncate" title={item.label}>
                    {item.label}
                  </span>
                </div>
                <div className="text-nowrap" style={{ fontSize: '0.78rem' }}>
                  <span className="fw-bold text-dark me-1">{item.value.toLocaleString('it-IT')}</span>
                  <span className="text-muted font-monospace">({pct}%)</span>
                </div>
              </div>
              <div className="progress" style={{ height: 4, borderRadius: 2, backgroundColor: '#e9ecef' }}>
                <div
                  className="progress-bar"
                  role="progressbar"
                  style={{ width: `${pct}%`, backgroundColor: item.color, borderRadius: 2 }}
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}



// Tiptap's editor.getHTML() always returns a non-empty shell (e.g. '<p></p>')
// even when the user has deleted all content, so a plain truthiness check on
// the HTML string is not enough to detect an "empty" body.
function isWizBodyEmpty(html: string): boolean {
  const text = html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();
  return text.length === 0;
}

// La step-bar mostra solo 3 tab in modalità singola ([1,4,6] internamente,
// vedi "Steps Progress Header"), ma le intestazioni "Passo N" dentro il
// contenuto di ogni step usavano il numero di step INTERNO (4, 5, 6) invece
// che quello mostrato nella tab-bar (1, 2, 3) — l'operatore vedeva "Passo 6"
// sotto la tab "3. Anteprima e Invio". Questa funzione converte lo step
// interno nel numero da mostrare, coerente con la tab-bar.
function wizDisplayStep(internalStep: number, singleMode: boolean): number {
  if (!singleMode) return internalStep;
  if (internalStep <= 1) return 1;
  if (internalStep <= 4) return 2;
  return 3;
}

// Valido se il body contiene %%elenco_allegati%% OPPURE TUTTI gli %%allegatoN%%
// da 1 a count (un sottoinsieme di singoli non basta) — altrimenti il
// destinatario non ha modo di scaricare uno o più allegati della campagna.
// count === 0 (nessun allegato configurato) è sempre valido.
function hasValidAttachmentPlaceholders(body: string, count: number): boolean {
  if (count === 0) return true;
  if (body.includes('%%elenco_allegati%%')) return true;
  for (let i = 1; i <= count; i++) {
    if (!body.includes(`%%allegato${i}%%`)) return false;
  }
  return true;
}

// Testo puro (senza tag HTML) del corpo, per validare il vincolo App IO su
// PagoPA: il campo content.markdown deve avere lunghezza >= 80 e < 10001
// caratteri, altrimenti l'invio fallisce con HTTP 400 ("Invalid message
// structure"). Il conteggio sui tag HTML grezzi darebbe un falso positivo
// (es. "<p>ttr</p>" sembra >= 10 caratteri ma il testo visibile è "ttr").
function wizPlainTextLength(html: string): number {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length;
}

const APP_IO_MARKDOWN_MIN = 80;
const APP_IO_MARKDOWN_MAX = 10000;
const APP_IO_SUBJECT_MIN = 10;
const APP_IO_SUBJECT_MAX = 120;
const SUBJECT_ATTACHMENT_PLACEHOLDER_RE = /%%(?:elenco_allegati|allegato\d+)%%/i;
// Limite PN su subject (HTTP 400 PN_INVALID_BODY "maximum allowed: 134").
const SEND_SUBJECT_MAX = 134;
// Nome proposto dal wizard per un solo destinatario: con 2+ destinatari va
// scelto a mano.
const isAutoSingleName = (name: string): boolean => /^Invio singolo a /i.test(name.trim());


// Più warning di arricchimento sulla stessa riga/PDF (es. "Indirizzo non
// estratto" + "Città mancante" + "Provincia mancante") vanno mostrati come
// un solo blocco con un solo form "Correggi indirizzo" — raggruppa per
// `pdf` preservando l'ordine di prima apparizione (openEnrichAddressEdit
// identifica la riga editabile solo per `pdf`, quindi il raggruppamento
// usa la stessa chiave, nessuna assunzione nuova).
function groupWarningsByPdf(
  warnings: Array<{ row: number; pdf: string; message: string }>,
): Array<{ row: number; pdf: string; messages: string[] }> {
  const groups: Array<{ row: number; pdf: string; messages: string[] }> = [];
  const indexByPdf = new Map<string, number>();
  for (const w of warnings) {
    const idx = indexByPdf.get(w.pdf);
    if (idx !== undefined) {
      groups[idx].messages.push(w.message);
    } else {
      indexByPdf.set(w.pdf, groups.length);
      groups.push({ row: w.row, pdf: w.pdf, messages: [w.message] });
    }
  }
  return groups;
}

// Divide le righe raggruppate in "da sistemare" e "risolte" (corrette o
// ignorate) in base allo stato di risoluzione per pdf — usato sia per il
// conteggio del badge "Avvisi (N)" sia per le due sezioni del pannello.
function splitWarningGroupsByResolution(
  warnings: Array<{ row: number; pdf: string; message: string }>,
  resolutionByPdf: Record<string, 'corrected' | 'dismissed'>,
): {
  unresolved: Array<{ row: number; pdf: string; messages: string[] }>;
  resolved: Array<{ row: number; pdf: string; messages: string[] }>;
} {
  const groups = groupWarningsByPdf(warnings);
  return {
    unresolved: groups.filter((g) => !resolutionByPdf[g.pdf]),
    resolved: groups.filter((g) => resolutionByPdf[g.pdf]),
  };
}

// Classificazione per TIPO di avviso — il backend restituisce solo un
// `message` in prosa libera (nessun campo type), qui si riconosce il tipo
// per pattern sul prefisso testuale. Ordine = priorità di visualizzazione
// (PagoPa/PDF prima, sono i più spesso "da decidere"; CF è quasi sempre già
// auto-corretto dal PDF, informativo).
const ENRICH_WARNING_CATEGORIES: Array<{
  key: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badgeClass: string;
  match: (message: string) => boolean;
}> = [
  { key: 'pdf', label: 'PDF/Estrazione', icon: AlertCircle, badgeClass: 'bg-danger-subtle text-danger-emphasis border', match: (m) => /pdf non trovato|estrazione fallita|pdf non elaborabile/i.test(m) },
  { key: 'pagopa', label: 'PagoPa', icon: CreditCard, badgeClass: 'bg-warning-subtle text-warning-emphasis border', match: (m) => /pagopa|cbill|qr /i.test(m) },
  { key: 'indirizzo', label: 'Indirizzo', icon: MapPin, badgeClass: 'bg-secondary-subtle text-secondary-emphasis border', match: (m) => /indirizzo|città|provincia|\bcap\b|paese/i.test(m) },
  { key: 'cf', label: 'Codice Fiscale/Partita IVA', icon: Contact, badgeClass: 'bg-secondary-subtle text-secondary-emphasis border', match: (m) => /codice fiscale|partita iva/i.test(m) },
];
const ENRICH_WARNING_CATEGORY_OTHER = {
  key: 'altro',
  label: 'Altro',
  icon: Info,
  badgeClass: 'bg-secondary-subtle text-secondary-emphasis border',
};

// Un gruppo (riga/pdf) può avere più messaggi di categorie diverse (es.
// "Provincia mancante" + "Codice Fiscale non valido" sulla stessa riga) —
// compare in OGNI sezione pertinente, non solo nella prima che matcha:
// l'operatore che apre "Indirizzo" deve vederlo anche se il problema
// principale della riga è altrove.
function groupEnrichWarningsByCategory(
  groups: Array<{ row: number; pdf: string; messages: string[] }>,
): Array<{ category: typeof ENRICH_WARNING_CATEGORIES[number] | typeof ENRICH_WARNING_CATEGORY_OTHER; groups: typeof groups }> {
  const byKey = new Map<string, typeof groups>();
  for (const g of groups) {
    const matched = ENRICH_WARNING_CATEGORIES.filter((c) => g.messages.some((m) => c.match(m)));
    const cats = matched.length > 0 ? matched : [ENRICH_WARNING_CATEGORY_OTHER];
    for (const c of cats) {
      const bucket = byKey.get(c.key) ?? [];
      bucket.push(g);
      byKey.set(c.key, bucket);
    }
  }
  const ordered = [...ENRICH_WARNING_CATEGORIES, ENRICH_WARNING_CATEGORY_OTHER];
  return ordered
    .filter((c) => (byKey.get(c.key)?.length ?? 0) > 0)
    .map((c) => ({ category: c, groups: byKey.get(c.key)! }));
}

// NOTA: la sanificazione XSS dei valori sostituiti nei placeholder (colonne
// CSV, extraData) è stata spostata a monte, nel backend
// (apps/backend/src/channels/template.helper.ts, funzione escapeHtml lì
// definita) — è l'unico punto che compone il bodyHtml, sia per l'invio
// reale sia per l'anteprima admin (wizPreviewResult/notifDetail.preview/
// campaign.channelConfig['body'], i 3 usi di dangerouslySetInnerHTML in
// questo file). Un escapeHtml lato frontend qui sarebbe stato un secondo
// livello ridondante su dati già sanificati, non una difesa aggiuntiva
// reale — rimosso invece di lasciarlo come dead code (audit ESLint
// 2026-09-06, bug corretto nel backend).

// Stato mostrato in elenco: una bozza SEND diventa "In attesa di firma" /
// "Firmata, pronta" in base all'ultima verifica firme. Mai usato per la
// logica (Riprendi/Elimina/lancio guardano sempre `status`).
function campaignDisplayStatus(c: Pick<Campaign, 'status' | 'signatureState'>): string {
  if (c.status !== 'draft') return c.status;
  if (c.signatureState === 'awaiting') return 'awaiting_signature';
  if (c.signatureState === 'signed') return 'signed_ready';
  return c.status;
}

const CAMPAIGN_TAXONOMY_NONE = '__none__';

/** Chiave del filtro tassonomia in Lista Campagne (solo campagne SEND). */
function campaignTaxonomyKey(c: Pick<Campaign, 'channelConfig'>): string {
  return c.channelConfig?.taxonomyCode || CAMPAIGN_TAXONOMY_NONE;
}

const EMPTY_MAIL_CONFIG: Omit<MailConfigItem, 'id' | 'testedAt' | 'active'> = {
  type: 'EMAIL', name: '', host: '', port: 587, secure: false,
  authEnabled: true, username: '', password: '', fromAddress: '',
  batchSize: 100, batchIntervalSeconds: 60, isDefault: false,
};

type PostalAuthorizedUserItem = {
  id: string;
  username: string;
  addedBy: string;
  addedByDisplayName?: string;
  createdAt: string;
};

const EMPTY_POSTAL_PROVIDER: Omit<PostalProviderItem, 'id' | 'testedAt' | 'active' | 'enabledServiceTypes' | 'contratti'> = {
  type: 'GLOBALCOM', name: '', baseUrl: '', username: '', password: '', group: '',
  centroDiCosto: '', mittenteDenominazione1: '', mittenteIndirizzo1: '', mittenteCap: '',
  mittenteCitta: '', mittenteProvincia: '',
};

type ExternalClientItem = {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

// Canale effettivo di una riga dell'Invio Manuale: un dirottamento INAD manda
// la riga sul bucket PEC, TRANNE se l'operatore ha scelto SEND — PN risolve da
// sé il domicilio digitale, e la select canale ammette esplicitamente SEND
// anche con INAD trovato. Bug reale: una riga INAD scelta SEND finiva in un
// bucket PEC separato mai lanciato (gruppo SEND+PEC non voluto, 1 destinatario
// rimasto in bozza).
const manualRowEffectiveChannel = (row: ManualRow): ManualRow['channel'] =>
  row.inadForced && row.channel !== 'SEND' ? 'PEC' : row.channel;

const PIE_COLORS = ['var(--bi-navy)', 'var(--ms-purple-600)', 'var(--ms-gold-500)', 'var(--ms-green-600)', 'var(--bi-primary)'];

// Colore stabile per chiave (mai per indice in array): un pie che si
// ricalcola a ogni polling (nuova categoria comparsa/scomparsa tra un fetch
// e l'altro) con colori assegnati per posizione (PIE_COLORS[i % len])
// riassegna colori diversi alle STESSE categorie ogni volta che l'ordine
// dell'array cambia — leggibilità pessima (bug reale segnalato: "Download
// per Canale" cambiava colore/ordine ad ogni refresh). L'hash sulla chiave
// (nome canale, combinazione canali...) resta identico indipendentemente da
// quante altre categorie esistono in quel momento o in che ordine arrivano.
function stableColorForKey(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return PIE_COLORS[Math.abs(hash) % PIE_COLORS.length];
}

/** Chiave di retryingGroup per "Rimetti in coda tutti i falliti" (non è un motivo d'errore). */
const RETRY_ALL_FAILED_KEY = '__all__';

export function App(): React.JSX.Element {
  const [token, setToken] = useState<string | null>(localStorage.getItem('comunicapa_token'));
  const [username, setUsername] = useState<string | null>(localStorage.getItem('comunicapa_username'));
  const [displayName, setDisplayName] = useState<string | null>(localStorage.getItem('comunicapa_display_name'));
  const [role, setRole] = useState<string | null>(localStorage.getItem('comunicapa_role'));
  const [canUsePostal, setCanUsePostal] = useState<boolean>(localStorage.getItem('comunicapa_can_use_postal') === 'true');
  // apiFetch con identità stabile: legge il token dell'ultimo render (ref
  // aggiornato nel primo layout effect di App, prima di qualunque altro).
  const tokenRef = useRef(token);
  useLayoutEffect(() => { tokenRef.current = token; }, [token]);
  const [apiFetch] = useState<ApiFetch>(() => createApiFetch(() => tokenRef.current, () => handleLogout('expired')));
  // Configurazione SALVATA (shell e viste fuori da Impostazioni): i moduli di
  // Impostazioni restano stato proprio e la aggiornano solo dopo un salvataggio.
  const config = useAppConfig(apiFetch, token);
  const { mailConfigs, ioServices, ioServicesLoaded, postalProviders, templates } = config;
  const fetchMailConfigs = config.reloadMailConfigs;
  const fetchTemplates = config.reloadTemplates;
  const fetchIoServices = config.reloadIoServices;
  const fetchPostalProviders = config.reloadPostalProviders;
  // Verifica Domicili: tracciato, job aperto e storico sopravvivono alla vista
  // (il polling del job prosegue anche fuori vista).
  const domicileVerif = useDomicileVerificationStore(apiFetch, ioServices);
  // Clic su una voce che porta alla route già aperta (la route non cambia):
  // le viste che vogliono ricaricare osservano il contatore.
  const [sameRouteClick, setSameRouteClick] = useState(0);
  // La route (dall'indirizzo) è l'unica fonte della vista: cambia solo con
  // navigate() o con Indietro/Avanti (listener popstate).
  const [route, setRoute] = useState<Route>(() => pathToRoute(window.location.pathname, window.location.hash) ?? { view: 'dashboard' });
  const view: View = route.view;
  // Epoca di navigazione: cresce a ogni cambio di route; i flussi asincroni la
  // confrontano per non scrivere/navigare dopo che l'utente è andato altrove.
  const navEpoch = useRef(0);
  // Ultima route impostata (da navigate o popstate), sempre aggiornata: un
  // flusso asincrono che naviga dopo un await (es. 404 dopo navigate verso la
  // bozza) non deve confrontarsi con la route vecchia della sua closure.
  const routeRef = useRef<Route>(route);
  // Epoca al momento della richiesta di conversione Arricchimento → bozza:
  // alla fine della conversione si apre la bozza solo se è ancora la stessa.
  const enrichConversionEpochRef = useRef(0);
  // Route derivate per gli effetti di caricamento per vista (Task 5).
  const detailRouteId = route.view === 'campaign-detail' ? route.campaignId : null;
  const draftRouteId = route.view === 'invio-massivo-wizard' && route.draftId ? route.draftId : null;
  const newWizardRouteMode = route.view === 'invio-massivo-wizard' && 'wizardMode' in route ? route.wizardMode : null;
  // Vista "Esito reinvio": il job viene dall'indirizzo (refresh, Indietro/Avanti).
  const resendJobId = route.view === 'reinvio-esito' ? route.resendJobId : null;

  const openGuida = useLatestCallback((anchor?: string) => {
    const target: Route = { view: 'guida', guidaAnchor: anchor || null };
    // Stessa ancora già aperta: la route non cambia, si riporta la sezione in vista.
    if (anchor && routeKey(routeRef.current) === routeKey(target)) {
      document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
      return;
    }
    navigate(target);
  });

  const guidaLink = useCallback((anchor: string) => (
    <a
      className="btn btn-link btn-sm p-0 ms-2 align-baseline text-decoration-none"
      title="Apri la guida su questo argomento"
      href={routeToPath({ view: 'guida', guidaAnchor: anchor || null })}
      onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); openGuida(anchor); }}
    >
      <HelpCircle size={14} className="me-1" />Guida
    </a>
  ), [openGuida]);
  // Dettaglio campagna aperto: stato in store, vivo anche fuori dalla vista.
  const detail = useCampaignDetailStore({ fetchCampaignData: (id, epoch) => fetchCampaignData(id, epoch) });
  const {
    selectedCampaignId, setSelectedCampaignId, selectedCampaignIdRef, campaign, setCampaign,
    loadingCampaignDetail, setLoadingCampaignDetail, detailError, setDetailError, failureGroups,
    setFailureGroups, retryingGroup, setRetryingGroup, retryBulkJobId, setRetryBulkJobId, retryBulkStatus,
    setRetryBulkStatus, pendingPecReview, setPendingPecReview, recipientsPage, setRecipientsPage,
    recipientsSearch, setRecipientsSearch, recipientsPageNum, setRecipientsPageNum, recipientsStatusFilter,
    setRecipientsStatusFilter, recipientsDeliveryStatusFilter, setRecipientsDeliveryStatusFilter,
    recipientsPostalDeliveryStatusFilter, setRecipientsPostalDeliveryStatusFilter, recipientsSortBy,
    setRecipientsSortBy, recipientsSortDir, setRecipientsSortDir, recipientsTagsFilter,
    setRecipientsTagsFilter, recipientsDownloadFilter, setRecipientsDownloadFilter,
    recipientsDownloadChannelFilter, setRecipientsDownloadChannelFilter, recipientsResentFilter,
    setRecipientsResentFilter, recipientsFiltersPanelOpen, setRecipientsFiltersPanelOpen,
    recipientsFilterOptions, setRecipientsFilterOptions, channelBreakdown, setChannelBreakdown,
    effectiveChannelBreakdown, setEffectiveChannelBreakdown, campaignSendStageCounts,
    setCampaignSendStageCounts, sendStatusBreakdown, setSendStatusBreakdown, postalStatusBreakdown,
    setPostalStatusBreakdown, maggioliSummary, setMaggioliSummary, postalDeliveryStatusBreakdown,
    setPostalDeliveryStatusBreakdown, campaignCost, setCampaignCost, campaignCostSavings,
    setCampaignCostSavings, campaignPaymentTotal, setCampaignPaymentTotal, downloadCombinations,
    setDownloadCombinations, postalNoDigitalDownloaded, setPostalNoDigitalDownloaded, resendLatestJob,
    setResendLatestJob, resendJobHistory, setResendJobHistory, isCurrentCampaign, loadCampaignDetail,
  } = detail;
  const [appVersion, setAppVersion] = useState<string>('');
  const [isLdapMock, setIsLdapMock] = useState<boolean>(false);
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<{ username: string; displayName: string }[]>([]);
  const [recentActivityCampaigns, setRecentActivityCampaigns] = useState<RecentCampaign[]>([]);
  const [recentActivityLoading, setRecentActivityLoading] = useState(false);
  const [recentActivityError, setRecentActivityError] = useState<string | null>(null);
  const [backendStatus, setBackendStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [brandLogoUrl, setBrandLogoUrl] = useState<string | null>(null);
  const [brandName, setBrandName] = useState<string>(DEFAULT_BRAND_NAME);
  const [brandSubtitle, setBrandSubtitle] = useState<string>('Amministrazione & Gestione Invii');

  // Filtri, pagina e risultati delle viste che sopravvivono a Indietro/Avanti.
  const memory = useViewMemory();
  const [postalErrorsResetting, setPostalErrorsResetting] = useState(false);
  const [posteRun, setPosteRun] = useState<{ campaignId: string; running: boolean; total: number; done: number; delivered: number; returned: number; errors: number; skipped?: number; remaining?: number; etaSeconds?: number; blockedUntil?: string | null } | null>(null);

  // Dettaglio Notifica: lo apre il provider (Dashboard e dettaglio campagna
  // sono ancora qui, fuori dalla portata di useNotificationDetail()).
  const notifDetailApi = useRef<NotificationDetailApi>(null);
  const openNotificationDetail = (recipientId: string) => { notifDetailApi.current?.openNotificationDetail(recipientId); };

  // ── Arricchimento tracciati ──
  interface EnrichmentJobItem {
    id: string;
    status: 'queued' | 'processing' | 'done' | 'failed';
    traceFormat: string;
    searchPayments?: boolean;
    sourceFilename: string;
    totalRecords: number;
    processedRecords: number;
    checkpointRow: number;
    warningCount: number;
    warnings: Array<{ row: number; pdf: string; message: string }>;
    errorMessage: string | null;
    campaignId: string | null;
    // Seconda bozza campagna creata quando "Crea bozza campagna" separa i
    // destinatari senza dati PagoPa (splitMissingPayment).
    secondaryCampaignId: string | null;
    // Righe con numero_avviso/importo/scadenza tutte vuote — usato per
    // proporre lo split in "Crea bozza campagna".
    missingPaymentCount: number;
    // Conversione in campagna asincrona (coda BullMQ, mai dentro la richiesta
    // HTTP: unzip + scrittura di migliaia di PDF bloccherebbe l'event loop
    // Node abbastanza a lungo da far scattare il timeout del proxy esterno).
    campaignConversionStatus: 'pending' | 'processing' | 'done' | 'failed' | null;
    campaignConversionError: string | null;
    createdAt: string;
  }
  const [enrichJobs, setEnrichJobs] = useState<EnrichmentJobItem[]>([]);
  const [enrichFiles, setEnrichFiles] = useState<File[]>([]);
  const [enrichDragOver, setEnrichDragOver] = useState(false);
  const [enrichSearchPayments, setEnrichSearchPayments] = useState(true);
  const [enrichUploading, setEnrichUploading] = useState(false);
  const [enrichUploadProgress, setEnrichUploadProgress] = useState(0);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [enrichDetailJobId, setEnrichDetailJobId] = useState<string | null>(null);
  const [enrichCreateCampaignJobId, setEnrichCreateCampaignJobId] = useState<string | null>(null);
  const [enrichCampaignName, setEnrichCampaignName] = useState('');
  const [enrichCampaignChannel, setEnrichCampaignChannel] = useState<'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL'>('PEC');
  const [enrichSplitMissingPayment, setEnrichSplitMissingPayment] = useState(true);
  const [enrichCampaignSubmitting, setEnrichCampaignSubmitting] = useState(false);
  const [enrichCampaignError, setEnrichCampaignError] = useState<string | null>(null);
  // Job la cui conversione in campagna è stata accodata: la UI aspetta che
  // campaignConversionStatus diventi 'done'/'failed' via polling, poi apre
  // il wizard o mostra l'errore (vedi useEffect più sotto).
  const [enrichAwaitingConversionJobId, setEnrichAwaitingConversionJobId] = useState<string | null>(null);
  interface EnrichLogEntry {
    type?: 'log';
    row: number;
    pdf: string;
    detail: 'full' | 'summary';
    payload: Record<string, unknown>;
  }
  interface EnrichStageEntry {
    type: 'stage';
    message: string;
  }
  type EnrichLiveEntry = EnrichLogEntry | EnrichStageEntry;
  const [enrichLiveLogs, setEnrichLiveLogs] = useState<Record<string, EnrichLiveEntry[]>>({});
  const [enrichStreamingJobId, setEnrichStreamingJobId] = useState<string | null>(null);

  const [enrichAddressEditJobId, setEnrichAddressEditJobId] = useState<string | null>(null);
  const [enrichAddressEditPdf, setEnrichAddressEditPdf] = useState<string | null>(null);
  const [enrichAddressEditCf, setEnrichAddressEditCf] = useState('');
  // Form dinamico: campi = tutte le colonne del CSV del job (incl. rataN_* variabili),
  // non una lista fissa — caso PDF illeggibile (es. "ADM-ZIP: Unknown descriptor
  // format"), nessun dato estratto, l'operatore deve poter compilare tutto a mano.
  const [enrichAddressEditHeaders, setEnrichAddressEditHeaders] = useState<string[]>([]);
  const [enrichAddressEditFields, setEnrichAddressEditFields] = useState<Record<string, string>>({});
  const [enrichAddressEditLoading, setEnrichAddressEditLoading] = useState(false);
  const [enrichAddressEditAnprLoading, setEnrichAddressEditAnprLoading] = useState(false);
  const [enrichAddressEditSaving, setEnrichAddressEditSaving] = useState(false);
  const [enrichAddressEditError, setEnrichAddressEditError] = useState<string | null>(null);
  // Stato di risoluzione per pdf (per job) — riconciliato dal server via
  // GET overrides, mai solo ottimistico: 'corrected' (dati modificati) vs
  // 'dismissed' (avviso ignorato senza toccare i dati) sono due concetti
  // distinti sulla stessa riga (jobId+pdfFilename).
  const [enrichWarningResolution, setEnrichWarningResolution] = useState<Record<string, Record<string, 'corrected' | 'dismissed'>>>({});
  const [enrichResolvedSectionOpen, setEnrichResolvedSectionOpen] = useState<Record<string, boolean>>({});
  // Toggle per sezione categoria avvisi, chiave `${jobId}__${unresolved|resolved}__${categoryKey}` — default aperto.
  const [enrichWarningCategoryOpen, setEnrichWarningCategoryOpen] = useState<Record<string, boolean>>({});

  // Verifica su Poste in corso (run in memoria lato backend): alla apertura
  // di una campagna si rilegge lo stato, così avanzamento e riepilogo finale
  // sopravvivono a reload/navigazione e un run di un'altra campagna non
  // resta mai attaccato al bottone di quella aperta.
  useEffect(() => {
    if (!selectedCampaignId || !token) return;
    let cancelled = false;
    apiFetch(`/campaigns/${selectedCampaignId}/postal/poste-check`)
      .then((r) => (r.ok ? r.json() : null))
      .then((state) => {
        if (cancelled) return;
        setPosteRun(state?.running ? { ...state, campaignId: selectedCampaignId } : null);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCampaignId, token]);

  // Polling avanzamento solo per la campagna aperta: cleanup su cambio
  // campagna/fine run; qualunque errore (401, 4xx/5xx, rete) ferma il timer.
  useEffect(() => {
    if (!posteRun?.running || posteRun.campaignId !== selectedCampaignId) return;
    const campaignId = posteRun.campaignId;
    let stopped = false;
    // Un tick alla volta: se una GET dura più dell'intervallo, due tick
    // vedevano entrambi il run finito → avviso di fine mostrato due volte.
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight || stopped) return;
      inFlight = true;
      try {
        const r = await apiFetch(`/campaigns/${campaignId}/postal/poste-check`);
        if (stopped) return;
        if (!r.ok) {
          clearInterval(timer);
          setPosteRun(null);
          return;
        }
        const state = await r.json();
        if (stopped) return;
        if (state.running) {
          setPosteRun({ ...state, campaignId });
          return;
        }
        stopped = true;
        clearInterval(timer);
        setPosteRun(null);
        alert(`Verifica su Poste completata: ${state.delivered} consegnate secondo Poste, ${state.returned} restituite, ${state.errors} errori${state.skipped ? `, ${state.skipped} saltate (già controllate nelle ultime 23 ore)` : ''}.`);
        fetchCampaignDetail(campaignId);
        fetchRecipientsPage(campaignId);
        fetchRecipientsFilterOptions(campaignId);
        fetchPostalDeliveryStatusBreakdown(campaignId);
      } catch {
        clearInterval(timer);
        if (!stopped) setPosteRun(null);
      } finally {
        inFlight = false;
      }
    }, 3000);
    return () => { stopped = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posteRun?.running, posteRun?.campaignId, selectedCampaignId]);

  useEffect(() => {
    if (view === 'dashboard' && token) {
      fetchEngines();
      fetchOnlineCount();
      fetchRecentActivity();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, token]);

  const wasBackendOfflineRef = useRef(false);
  useEffect(() => {
    const checkBackend = () => {
      fetch(`${API_BASE}/version`)
        .then((r) => {
          if (!r.ok) throw new Error('not ok');
          return r.json();
        })
        .then((d: { version?: string; isLdapMock?: boolean }) => {
          setAppVersion(d.version ?? 'dev');
          setIsLdapMock(d.isLdapMock ?? false);
          setBackendStatus('online');
          // Riconnessione dopo un down: i fetch falliti durante quella finestra
          // (Impostazioni, config canali/motori per il wizard) sono rimasti
          // fermi sull'ultimo stato — senza questo refetch un operatore che
          // apre "Nuova Campagna" subito dopo un riavvio backend non vede
          // alcun motore configurato, invio impossibile (bug reale segnalato
          // dal vivo). Solo se token già presente (sennò niente da ricaricare).
          if (wasBackendOfflineRef.current && token) {
            fetchSettings();
            fetchMailConfigs();
            fetchPostalProviders();
            fetchPostalAuthorizedUsers();
            fetchIoServices();
          }
          wasBackendOfflineRef.current = false;
        })
        .catch(() => {
          setBackendStatus('offline');
          wasBackendOfflineRef.current = true;
        });
    };
    checkBackend();
    const intervalId = setInterval(checkBackend, 15000);
    return () => clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    fetch(`${API_BASE}/branding`)
      .then((r) => r.json())
      .then((b: { name?: string; subtitle?: string; logoUrl?: string | null }) => {
        if (b.name) {
          setBrandName(b.name);
        }
        if (b.subtitle) {
          setBrandSubtitle(b.subtitle);
        }
        // logo: path relativo al backend o URL esterno assoluto.
        // brand.favicon vale solo per il portale cittadini: il backoffice tiene l'icona ComunicaPA fissa.
        if (b.logoUrl) {
          setBrandLogoUrl(/^https?:\/\//i.test(b.logoUrl) ? b.logoUrl : `${API_BASE}${b.logoUrl}`);
        }
      })
      .catch(() => { /* branding default */ });
  }, []);

  // Login form state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const campaignsStore = useCampaignsStore({ apiFetch });
  const {
    campaigns, loadingCampaigns, dashboardError, fetchCampaigns, patchCampaign,
  } = campaignsStore;

  const [, setInitialVersion] = useState<string | null>(null);
  const [newVersionAvailable, setNewVersionAvailable] = useState<string | null>(null);

  const {
    campaignSearch, setCampaignSearch, campaignTypeFilter, setCampaignTypeFilter, campaignTaxonomyFilter,
    setCampaignTaxonomyFilter, campaignStatusFilter, setCampaignStatusFilter, campaignAuthorFilter,
    setCampaignAuthorFilter, campaignStartDate, setCampaignStartDate, campaignEndDate, setCampaignEndDate,
    campaignPage, setCampaignPage, highlightCampaignId, setHighlightCampaignId,
  } = memory.list;
  const CAMPAIGN_PAGE_SIZE = 20;

  // Wizard: stato in store, vivo anche fuori dalla vista (wizard non salvato, Duplica).
  const wizard = useWizardStore({
    apiFetch,
    navigate: (target, opts) => navigate(target, opts),
    navEpoch,
    currentRoute: () => routeRef.current,
    fetchCampaigns,
  });
  const {
    singleCf, setSingleCf, singleSurname, setSingleSurname, singleFirstName, setSingleFirstName, singleEmail,
    setSingleEmail, singlePec, setSinglePec, singleAddress, setSingleAddress, singleMunicipality,
    setSingleMunicipality, singleZip, setSingleZip, singleProvince, setSingleProvince, singleCountry,
    setSingleCountry, singlePaymentIuv, setSinglePaymentIuv, singlePaymentImporto, setSinglePaymentImporto,
    singlePaymentScadenza, setSinglePaymentScadenza, wizSingleAttachmentSlots, setWizSingleAttachmentSlots,
    singleAnprLoading, setSingleAnprLoading, singleAnprCheckedCf, setSingleAnprCheckedCf, singleInadForced,
    setSingleInadForced, singleInadAddress, setSingleInadAddress, singleRegistroImpreseNoPec,
    setSingleRegistroImpreseNoPec, singleAppIoActive, setSingleAppIoActive, wizManualRows, setWizManualRows,
    wizManualEditingId, setWizManualEditingId, wizManualChannelConfigs, setWizManualChannelConfigs,
    wizGroupChannels, setWizGroupChannels, wizGroupIndex, setWizGroupIndex, wizGroupId, setWizGroupId,
    wizStep, setWizStep, wizSingleMode, setWizSingleMode, wizName, setWizName, wizDesc, setWizDesc,
    wizChannel, setWizChannel, wizAppIoServiceId, setWizAppIoServiceId, wizCsvFile, setWizCsvFile,
    wizCsvFileSyncedRef, wizCsvHeaders, setWizCsvHeaders, wizCsvRows, setWizCsvRows, wizCsvHasHeaders,
    setWizCsvHasHeaders, wizPdfFiles, setWizPdfFiles, wizMapping, setWizMapping, wizAttachments,
    setWizAttachments, wizSignatureJobStatus, setWizSignatureJobStatus, wizValidationErrors,
    setWizValidationErrors, wizValidationWarnings, setWizValidationWarnings, wizValidRows, setWizValidRows,
    wizSubject, setWizSubject, wizProtocolla, setWizProtocolla, wizIsLegalValue, setWizIsLegalValue,
    wizTaxonomyCode, setWizTaxonomyCode, wizPhysicalCommunicationType, setWizPhysicalCommunicationType,
    wizPostalServiceType, setWizPostalServiceType, wizPostalReturnReceipt, setWizPostalReturnReceipt,
    wizPostalColorPrint, setWizPostalColorPrint, wizPostalDuplex, setWizPostalDuplex,
    wizPostalCodiceContratto, setWizPostalCodiceContratto, wizPostalAgolTipoNotificante,
    setWizPostalAgolTipoNotificante, wizPostalAgolSecondoTentativo, setWizPostalAgolSecondoTentativo,
    wizPostalAgolNomeNotificante, setWizPostalAgolNomeNotificante, wizPostalAgolNumeroCronologico,
    setWizPostalAgolNumeroCronologico, wizPostalIdCoverPage, setWizPostalIdCoverPage, wizPostalAddressColumn,
    setWizPostalAddressColumn, wizPostalMunicipalityColumn, setWizPostalMunicipalityColumn,
    wizPostalZipColumn, setWizPostalZipColumn, wizPostalProvinceColumn, setWizPostalProvinceColumn,
    wizPostalCountryColumn, setWizPostalCountryColumn, wizPostalUserDataColumn, setWizPostalUserDataColumn,
    wizBody, setWizBody, wizLastFocusedField, setWizLastFocusedField, wizPreviewIndex, setWizPreviewIndex,
    wizPreviewResult, setWizPreviewResult, wizPreviewLoading, setWizPreviewLoading, wizPreviewChannelTab,
    setWizPreviewChannelTab, wizSending, setWizSending, wizUploadProgress, setWizUploadProgress,
    wizUploadedAttachmentFiles, setWizUploadedAttachmentFiles, wizMailConfigId, setWizMailConfigId,
    wizPecReserveMailConfigId, setWizPecReserveMailConfigId, wizAppIoMode, setWizAppIoMode,
    wizAppIoDifferentiate, setWizAppIoDifferentiate, wizAppIoSubjectOverride, setWizAppIoSubjectOverride,
    wizAppIoBodyOverride, setWizAppIoBodyOverride, wizCampaignId, setWizCampaignId, wizLoadingDraft,
    wizDraftSaving, setWizDraftSaving, wizMaxReachedStep, setWizMaxReachedStep, wizLastSyncedHeaders,
    setWizLastSyncedHeaders, wizLastSyncedMapping, setWizLastSyncedMapping, wizRecipientsSyncFingerprint,
    setWizRecipientsSyncFingerprint, wizAttachmentProgress, setWizAttachmentProgress, wizAttachmentSearch,
    setWizAttachmentSearch, wizAttachmentFilter, setWizAttachmentFilter, wizTestForm, setWizTestForm,
    wizTestHistory, setWizTestHistory, wizTestSubmitting, setWizTestSubmitting, wizTestError,
    setWizTestError, wizTestCampaignId, setWizTestCampaignId, wizPaymentEnabled, setWizPaymentEnabled,
    wizPaymentAmountCol, setWizPaymentAmountCol, wizPaymentAmountType, setWizPaymentAmountType,
    wizPaymentNoticeCol, setWizPaymentNoticeCol, wizPaymentDueDateCol, setWizPaymentDueDateCol,
    wizPaymentPayeeType, setWizPaymentPayeeType, wizPaymentPayeeStatic, setWizPaymentPayeeStatic,
    wizPaymentPayeeCol, setWizPaymentPayeeCol, wizAddTaxonomyCode, setWizAddTaxonomyCode, wizCampaignAccess,
    setWizCampaignAccess, wizCampaignAccessReload, setWizCampaignAccessReload, wizGenerationRef,
    wizSavedAfterLeavingRef, applyCsvText, resetWizard, prefillWizardFrom, loadDraft, assignWizCampaignId,
    releaseLaunchedDraft,
  } = wizard;

  // Wizard singolo: SEND ha solo Oggetto (nessun body reale, contenuto = allegato)
  // e POSTAL non mostra mai template in singolo (INAD mai automatico, vedi
  // gate settInadCheckEnabled && !wizSingleMode) — per questi due canali lo
  // step "Template" viene saltato del tutto nella step-bar, l'Oggetto si
  // inserisce direttamente nello step finale "Anteprima e Invio".
  const wizSingleNeedsTemplateStep = wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO';
  // Admin sempre autorizzato; un 'user' solo se presente nell'elenco
  // caricato al login (canUsePostal) — gate solo UX, il controllo reale
  // resta server-side in launch()/launchTestSend().
  const canSelectPostal = role === 'admin' || canUsePostal;
  // Invio Manuale SEND: decisione dell'operatore su allegati non firmati,
  // risolta da UnsignedDecisionModal (firma Aruba / invia comunque / annulla).
  const [unsignedDecision, setUnsignedDecision] = useState<{
    campaignId: string;
    status: SignatureJobStatus;
    arubaEnabled: boolean;
    signatureRequired: boolean;
    resolve: (d: UnsignedDecision) => void;
  } | null>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const insertTokenIntoSubject = (token: string) => {
    const input = subjectInputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const value = input.value;
    const newValue = value.substring(0, start) + ` ${token} ` + value.substring(end);
    setWizSubject(newValue);
    setTimeout(() => {
      input.focus();
      const newCursorPos = start + token.length + 2; // +2 for surrounding spaces
      input.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const getWizRowFullName = useCallback((row: Record<string, string>) => {
    if (!row) return '';
    const fn1 = row[wizMapping.full_name] || '';
    const fn2 = wizMapping.full_name_2 ? (row[wizMapping.full_name_2] || '') : '';
    return [fn1, fn2].filter(Boolean).join(' ');
  }, [wizMapping.full_name, wizMapping.full_name_2]);

  // Con CSV senza header le colonne sono "Colonna N": senza un'anteprima del
  // valore reale l'operatore non ha modo di sapere quale colonna scegliere.
  const wizColumnOptionLabel = (h: string): string => {
    const sample = wizCsvRows[0]?.[h];
    if (!sample) return h;
    const truncated = sample.length > 30 ? `${sample.slice(0, 30)}…` : sample;
    return `${h} — ${truncated}`;
  };

  // Anteprima Step 4: chiama l'endpoint reale di rendering (stesso motore
  // usato per l'invio) invece di ricostruire il template a mano nel JSX.
  useEffect(() => {
    if ((wizStep !== 4 && wizStep !== 6) || !wizValidRows[wizPreviewIndex]) {
      return;
    }
    const row = wizValidRows[wizPreviewIndex];
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setWizPreviewLoading(true);
      apiFetch(`/campaigns/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          campaignId: wizCampaignId || undefined,
          channelType: wizPreviewChannelTab === 'APP_IO' ? 'APP_IO' : (wizPreviewChannelTab === 'PEC' ? 'PEC' : wizChannel),
          subject: wizPreviewChannelTab === 'APP_IO'
            ? (wizAppIoDifferentiate ? wizAppIoSubjectOverride : wizSubject)
            : ((wizMapping.subject && row[wizMapping.subject]?.trim()) || wizSubject || 'Oggetto della comunicazione'),
          body: wizPreviewChannelTab === 'APP_IO'
            ? (wizAppIoDifferentiate ? wizAppIoBodyOverride : wizBody)
            : (wizBody || ''),
          attachments: (wizAttachments || [])
            .filter(a => a && (a.key || a.label || a.labelColumn))
            .map((a, i) => ({
              key: a.key || `key_${i + 1}`,
              label: a.label || a.key || (a.labelColumn ? `Da colonna ${a.labelColumn}` : `Allegato ${i + 1}`),
              labelColumn: a.labelColumn,
            })),
          recipient: {
            codiceFiscale: (wizMapping.codice_fiscale && row[wizMapping.codice_fiscale]) || 'TSTMRA80A01H501U',
            fullName: getWizRowFullName(row) || 'Destinatario di prova',
            email: (wizMapping.email && row[wizMapping.email]) || undefined,
            pec: (wizMapping.pec && row[wizMapping.pec]) || undefined,
            extraData: row || {},
            protocolNumber: wizProtocolla ? '[N. Protocollo]' : undefined,
          },
          // Cortesia canale primario nell'anteprima App IO: solo se la co-consegna
          // è parallela (in esclusiva il canale primario non parte, nessuna cortesia).
          ...(wizPreviewChannelTab === 'APP_IO' && wizAppIoMode === 'parallel' ? {
            appIoParallelPrimaryChannel: wizChannel,
            ...(wizChannel === 'POSTAL' ? {
              physicalAddressConfig: {
                enabled: true,
                addressColumn: wizPostalAddressColumn,
                municipalityColumn: wizPostalMunicipalityColumn,
                zipColumn: wizPostalZipColumn,
                provinceColumn: wizPostalProvinceColumn,
                countryColumn: wizPostalCountryColumn,
              },
            } : {}),
          } : {}),
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const errBody = await res.text();
            throw new Error(`preview failed ${res.status} - ${errBody}`);
          }
          return res.json();
        })
        .then((data) => setWizPreviewResult(data))
        .catch((err) => {
          if (err.name !== 'AbortError' && !(err instanceof ApiAuthError)) {
            console.error('Preview fetch error:', err);
            setWizPreviewResult(null);
          }
        })
        .finally(() => setWizPreviewLoading(false));
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- apiFetch non memoizzata: il trigger è token
  }, [wizStep, wizPreviewIndex, wizSubject, wizBody, wizChannel, wizAttachments, wizValidRows, wizMapping, token, wizPreviewChannelTab, wizAppIoDifferentiate, wizAppIoSubjectOverride, wizAppIoBodyOverride, wizProtocolla, getWizRowFullName, wizAppIoMode, wizCampaignId, wizPostalAddressColumn, wizPostalCountryColumn, wizPostalMunicipalityColumn, wizPostalProvinceColumn, wizPostalZipColumn]);

  // Step 7: precompila il form di test dal primo record CSV valido, usando
  // la stessa mappatura colonne del canale corrente (CF/email/pec).
  // Solo all'ingresso nello step, non a ogni digitazione del form.
  useEffect(() => {
    if (wizStep !== 7 || wizValidRows.length === 0) return;
    const first = wizValidRows[0];
    setWizTestForm((prev) => ({
      ...prev,
      codiceFiscale: first[wizMapping.codice_fiscale] ?? '',
      email: first[wizMapping.email] ?? '',
      pec: first[wizMapping.pec] ?? '',
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizStep]);

  // App IO impone al campo content.markdown una lunghezza >= 80 e < 10001
  // caratteri (altrimenti PagoPA rifiuta con HTTP 400 "Invalid message
  // [Moved down below settInadCheckEnabled]

  const wizAppIoInvolved = wizChannel === 'APP_IO' || wizAppIoMode !== 'none';
  const wizAppIoBodyText = wizChannel === 'APP_IO'
    ? wizBody
    : (wizAppIoDifferentiate ? wizAppIoBodyOverride : wizBody);
  const wizAppIoBodyLen = wizAppIoInvolved ? wizPlainTextLength(wizAppIoBodyText) : 0;
  const wizAppIoBodyLenInvalid = wizAppIoInvolved
    && (wizAppIoBodyLen < APP_IO_MARKDOWN_MIN || wizAppIoBodyLen > APP_IO_MARKDOWN_MAX);

  // Stesso vincolo di PagoPA su content.subject (>= 10 e < 121 caratteri) —
  // errore reale riscontrato: HTTP 400 "value ... at root.content.subject is
  // not a valid [string of length >= 10 and < 121]". Nessun check bloccante
  // esisteva finché l'invio non falliva lato provider.
  const wizAppIoSubjectText = wizChannel === 'APP_IO'
    ? wizSubject
    : (wizAppIoDifferentiate ? wizAppIoSubjectOverride : wizSubject);
  const wizAppIoSubjectLen = wizAppIoInvolved ? wizAppIoSubjectText.length : 0;
  const wizAppIoSubjectLenInvalid = wizAppIoInvolved
    && (wizAppIoSubjectLen < APP_IO_SUBJECT_MIN || wizAppIoSubjectLen > APP_IO_SUBJECT_MAX);

  // I segnaposto allegati valgono solo nel testo: nell'oggetto il backend li
  // toglie (processSubjectTemplate). Bug reale: "Comunicazione importante
  // %%elenco_allegati%%" → oggetto espanso oltre 120 caratteri → HTTP 400 App IO.
  const wizSubjectHasAttachmentPlaceholder =
    SUBJECT_ATTACHMENT_PLACEHOLDER_RE.test(wizSubject) ||
    (wizAppIoMode !== 'none' && wizAppIoDifferentiate && SUBJECT_ATTACHMENT_PLACEHOLDER_RE.test(wizAppIoSubjectOverride));

  // SEND: oggetto max 134 caratteri, sia il template unico sia la colonna
  // CSV per destinatario (righe vuote ripiegano sul template).
  const wizSendSubjectLenInvalid = wizChannel === 'SEND' && wizSubject.length > SEND_SUBJECT_MAX;
  const wizSendSubjectColumnTooLong = wizChannel === 'SEND' && wizMapping.subject
    ? wizCsvRows.filter(r => (r[wizMapping.subject] ?? '').trim().length > SEND_SUBJECT_MAX).length
    : 0;

  // Se ci sono allegati configurati, il template deve poterli referenziare
  // (elenco o tutti i link singoli) — altrimenti il destinatario non ha modo
  // di scaricarli. POSTAL/SEND esclusi: per loro il body non è mai il
  // contenuto reale (vedi gotcha CLAUDE.md).
  const wizAttachmentCount = wizAttachments.filter(a => a.key).length;
  const wizPrimaryBodyMissingAttachmentPlaceholder =
    (wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO') &&
    !hasValidAttachmentPlaceholders(wizBody, wizAttachmentCount);
  const wizAppIoBodyMissingAttachmentPlaceholder =
    wizAppIoMode !== 'none' && wizAppIoDifferentiate &&
    !hasValidAttachmentPlaceholders(wizAppIoBodyOverride, wizAttachmentCount);

  // Settings State (loaded from backend GET /settings; see useEffect below)
  const [settEntityName, setSettEntityName] = useState('Ente');
  const [settSubtitle, setSettSubtitle] = useState('ComunicaPA Hub');
  // brand.logo / brand.favicon: filename locale (da upload) oppure URL esterno https://
  const [settLogoValue, setSettLogoValue] = useState('');
  const [settFaviconValue, setSettFaviconValue] = useState('');

  // Configurazioni mail/PEC multiple (tabella mail_server_configs)
  const [editingMailConfig, setEditingMailConfig] = useState<(Partial<MailConfigItem> & { type: 'EMAIL' | 'PEC' }) | null>(null);
  const [mailConfigTestTo, setMailConfigTestTo] = useState('');
  const [mailConfigBusyId, setMailConfigBusyId] = useState<string | null>(null);
  const [mailConfigMsg, setMailConfigMsg] = useState<{ text: string; error: boolean } | null>(null);

  // App IO Settings — persistiti lato server (IoServiceConfig), non più in localStorage

  // Passo 1 wizard: mittente predefinito anche quando EMAIL/PEC è già il canale
  // all'apertura (non solo al cambio canale) e mai un mittente dell'altro tipo
  // dopo un passaggio EMAIL ↔ PEC.
  useEffect(() => {
    setWizMailConfigId(prev => pickWizardMailConfigId(mailConfigs, wizChannel, prev));
  }, [mailConfigs, wizChannel, wizMailConfigId, setWizMailConfigId]);

  // Co-consegna App IO senza servizi configurati: disabilitata, altrimenti il
  // passo 1 resta bloccato sul servizio obbligatorio senza alcun messaggio.
  useEffect(() => {
    setWizAppIoMode(prev => coDeliveryModeWithServices(prev, ioServicesLoaded, ioServices.length));
  }, [ioServicesLoaded, ioServices.length, wizAppIoMode, setWizAppIoMode]);

  // App IO New Service form
  const [newSvcNome, setNewSvcNome] = useState('');
  const [newSvcIdService, setNewSvcIdService] = useState('');
  const [newSvcDesc, setNewSvcDesc] = useState('');
  const [newSvcApiKeyPrimaria, setNewSvcApiKeyPrimaria] = useState('');
  const [newSvcApiKeySecondaria, setNewSvcApiKeySecondaria] = useState('');
  const [newSvcCodiceCatalogo, setNewSvcCodiceCatalogo] = useState('');
  const [newSvcIsDefault, setNewSvcIsDefault] = useState(false);
  const [showNewSvcForm, setShowNewSvcForm] = useState(false);

  // App IO Test Service
  const [ioTestCf, setIoTestCf] = useState('');
  const [ioTestBusyId, setIoTestBusyId] = useState<string | null>(null);
  const [ioTestMsg, setIoTestMsg] = useState<{ id: string; text: string; error: boolean } | null>(null);
  const [editingIoService, setEditingIoService] = useState<IoService | null>(null);

  const [settSendEnvironment, setSettSendEnvironment] = useState<'collaudo' | 'produzione'>('collaudo');
  const [settSendTestBaseUrl, setSettSendTestBaseUrl] = useState('https://api.uat.notifichedigitali.it');
  const [settSendTestApiKey, setSettSendTestApiKey] = useState('');
  const [settSendTestLookupApiKey, setSettSendTestLookupApiKey] = useState('');
  const [settSendTestPurposeId, setSettSendTestPurposeId] = useState('');
  const [settSendTestGroup, setSettSendTestGroup] = useState('');
  const [settSendSenderTaxId, setSettSendSenderTaxId] = useState('');
  const [settSendRequireSignedAttachments, setSettSendRequireSignedAttachments] = useState(false);
  const [settSendTaxonomies, setSettSendTaxonomies] = useState<Array<{ code: string; label: string; isDefault?: boolean }>>([]);
  const [settDenominazioneAbbreviationsText, setSettDenominazioneAbbreviationsText] = useState('[]');
  const [settDenominazioneAbbreviationsError, setSettDenominazioneAbbreviationsError] = useState('');
  const [settSendEntityType, setSettSendEntityType] = useState('');
  const [settSendProdBaseUrl, setSettSendProdBaseUrl] = useState('https://api.notifichedigitali.it');
  const [settSendProdApiKey, setSettSendProdApiKey] = useState('');
  const [settSendProdLookupApiKey, setSettSendProdLookupApiKey] = useState('');
  const [settSendProdPurposeId, setSettSendProdPurposeId] = useState('');
  const [settSendProdGroup, setSettSendProdGroup] = useState('');
  const [settSendTesting, setSettSendTesting] = useState<'test' | 'prod' | null>(null);
  const [settSendTestResult, setSettSendTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);
  const [settSendGroups, setSettSendGroups] = useState<Record<'test' | 'prod', Array<{ id: string; name: string; description: string }>>>({ test: [], prod: [] });
  const [settSendGroupsLoading, setSettSendGroupsLoading] = useState<'test' | 'prod' | null>(null);
  const [settSendGroupsError, setSettSendGroupsError] = useState<Record<'test' | 'prod', string | null>>({ test: null, prod: null });

  // Postalizzazione — provider multi-riga (postal_provider_configs), stesso
  // pattern di mailConfigs: CRUD + test (InformazioniUtenza, auto-discovery
  // tipologie/contratti) + attiva/disattiva. Non più app_settings postal.*.
  const [editingPostalProvider, setEditingPostalProvider] = useState<(Partial<PostalProviderItem> & { type: 'GLOBALCOM' }) | null>(null);
  const [postalProviderBusyId, setPostalProviderBusyId] = useState<string | null>(null);
  const [postalProviderMsg, setPostalProviderMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [postalAuthorizedUsers, setPostalAuthorizedUsers] = useState<PostalAuthorizedUserItem[]>([]);
  const [postalAuthorizedUserMsg, setPostalAuthorizedUserMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [postalAuthorizedUserBusy, setPostalAuthorizedUserBusy] = useState(false);
  const [newPostalAuthorizedUsername, setNewPostalAuthorizedUsername] = useState('');

  const [externalClients, setExternalClients] = useState<ExternalClientItem[]>([]);
  const [externalClientsLoading, setExternalClientsLoading] = useState(false);
  const [externalClientBusyId, setExternalClientBusyId] = useState<string | null>(null);
  const [externalClientMsg, setExternalClientMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [newExternalClientName, setNewExternalClientName] = useState('');
  const [revealedApiKey, setRevealedApiKey] = useState<{ clientId: string; key: string } | null>(null);

  const [settPdndTestTokenUrl, setSettPdndTestTokenUrl] = useState('https://auth.uat.interop.pagopa.it/token.oauth2');
  const [settPdndTestAudience, setSettPdndTestAudience] = useState('auth.uat.interop.pagopa.it/client-assertion');
  const [settPdndTestClientId, setSettPdndTestClientId] = useState('');
  const [settPdndTestKid, setSettPdndTestKid] = useState('');
  const [settPdndTestPrivateKey, setSettPdndTestPrivateKey] = useState('');
  const [settPdndProdTokenUrl, setSettPdndProdTokenUrl] = useState('https://auth.interop.pagopa.it/token.oauth2');
  const [settPdndProdAudience, setSettPdndProdAudience] = useState('auth.interop.pagopa.it/client-assertion');
  const [settPdndProdClientId, setSettPdndProdClientId] = useState('');
  const [settPdndProdKid, setSettPdndProdKid] = useState('');
  const [settPdndProdPrivateKey, setSettPdndProdPrivateKey] = useState('');
  const [settPdndGeneratingKey, setSettPdndGeneratingKey] = useState<'test' | 'prod' | null>(null);
  const [settPdndGeneratedPubKey, setSettPdndGeneratedPubKey] = useState<{ env: 'test' | 'prod'; pem: string } | null>(null);
  const [settPdndTesting, setSettPdndTesting] = useState<'test' | 'prod' | null>(null);
  const [settPdndTestResult, setSettPdndTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);

  const [settInadCheckEnabled, setSettInadCheckEnabled] = useState(false);
  // Invio di prova solo dove c'è un testo da controllare e nessun costo per
  // notifica (stesse regole di launchTestSend nel backend): Email, PEC, App IO;
  // Postalizzazione solo con App IO o controllo INAD attivi, e la prova arriva
  // solo da lì (la raccomandata non parte mai). Mai SEND.
  const wizPostalTestAppIo = wizChannel === 'POSTAL' && wizAppIoMode !== 'none' && !!wizAppIoServiceId;
  const wizPostalTestInad = wizChannel === 'POSTAL' && config.inadCheckEnabled && !wizSingleMode;
  const wizTestSendAllowed = wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO' || wizPostalTestAppIo || wizPostalTestInad;
  const [settPostalPosteTrackingEnabled, setSettPostalPosteTrackingEnabled] = useState(true);
  const [settPostalPosteIntervalSeconds, setSettPostalPosteIntervalSeconds] = useState('15');
  const [settPostalPosteCooldownMinutes, setSettPostalPosteCooldownMinutes] = useState('30');
  const [settPostalPosteStaleDays, setSettPostalPosteStaleDays] = useState('30');
  const [settPostalPosteRecheckDays, setSettPostalPosteRecheckDays] = useState('1');
  const [settInadTestPurposeId, setSettInadTestPurposeId] = useState('');
  const [settInadProdPurposeId, setSettInadProdPurposeId] = useState('');
  const [settInadTesting, setSettInadTesting] = useState<'test' | 'prod' | null>(null);
  const [settInadTestResult, setSettInadTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);
  const [settInadExtractCf, setSettInadExtractCf] = useState('');
  const [settInadExtracting, setSettInadExtracting] = useState(false);
  const [settInadExtractResult, setSettInadExtractResult] = useState<
    { success: boolean; found?: boolean; data?: { codiceFiscale: string; since: string; digitalAddress: Array<{ digitalAddress: string; practicedProfession?: string; usageInfo: { motivation: string; dateEndValidity: string } }> }; message?: string } | null
  >(null);
  const [settRegistroImpreseTestPurposeId, setSettRegistroImpreseTestPurposeId] = useState('');
  const [settRegistroImpreseProdPurposeId, setSettRegistroImpreseProdPurposeId] = useState('');
  const [settAnprC002PurposeId, setSettAnprC002PurposeId] = useState('');
  const [settAnprC019PurposeId, setSettAnprC019PurposeId] = useState('');
  const [settAnprMassivoIdPurposeId, setSettAnprMassivoIdPurposeId] = useState('');
  const [settAnprMassivoVitaPurposeId, setSettAnprMassivoVitaPurposeId] = useState('');
  const [settAnprTracingUserLocation, setSettAnprTracingUserLocation] = useState('');
  const [settAnprTracingLoA, setSettAnprTracingLoA] = useState('');
  const [settAnprTesting, setSettAnprTesting] = useState<AnprPurposeKey | null>(null);
  const [settAnprTestResult, setSettAnprTestResult] = useState<{ key: AnprPurposeKey; ok: boolean; message: string } | null>(null);
  const [settRegistroImpreseTesting, setSettRegistroImpreseTesting] = useState<'test' | 'prod' | null>(null);
  const [settRegistroImpreseTestResult, setSettRegistroImpreseTestResult] = useState<{ env: 'test' | 'prod'; ok: boolean; message: string } | null>(null);
  const [settRegistroImpreseDettaglioPiva, setSettRegistroImpreseDettaglioPiva] = useState('');
  const [settRegistroImpreseDettaglioLoading, setSettRegistroImpreseDettaglioLoading] = useState(false);
  const [settRegistroImpreseDettaglioResult, setSettRegistroImpreseDettaglioResult] = useState<
    { success: boolean; found?: boolean; pec?: string; denominazione?: string; message?: string } | null
  >(null);
  const [settRetentionDays, setSettRetentionDays] = useState('90');
  const [settEnrichmentRetentionDays, setSettEnrichmentRetentionDays] = useState('30');

  const [settOidcIssuer, setSettOidcIssuer] = useState('');
  const [settOidcAudience, setSettOidcAudience] = useState('');
  const [settOidcJwksUri, setSettOidcJwksUri] = useState('');
  const [settOidcClientId, setSettOidcClientId] = useState('');
  const [settOidcClientSecret, setSettOidcClientSecret] = useState('');
  const [settOidcLogoutUrl, setSettOidcLogoutUrl] = useState('');
  const [settOidcLegalEntityEnabled, setSettOidcLegalEntityEnabled] = useState(false);
  const [settRemoteSignEnabled, setSettRemoteSignEnabled] = useState(false);
  const [settRemoteSignWsdlUrl, setSettRemoteSignWsdlUrl] = useState('https://arss.arubapec.it/ArubaSignService/ArubaSignService?wsdl');
  const [settRemoteSignOtpDomain, setSettRemoteSignOtpDomain] = useState('firma');
  const [settRemoteSignTypeHsm, setSettRemoteSignTypeHsm] = useState('COSIGN');
  const [settRemoteSignCertId, setSettRemoteSignCertId] = useState('AS0');
  const [remoteSignTestOpen, setRemoteSignTestOpen] = useState(false);
  const [settOidcLegalEntityScope, setSettOidcLegalEntityScope] = useState('legal_entity');
  const [settCitizenPublicUrl, setSettCitizenPublicUrl] = useState('');

  const [settProtoProvider, setSettProtoProvider] = useState('tinn');
  const [settProtoUrl, setSettProtoUrl] = useState('');
  const [settProtoCodiceEnte, setSettProtoCodiceEnte] = useState('');
  const [settProtoUser, setSettProtoUser] = useState('');
  const [settProtoPass, setSettProtoPass] = useState('');
  const [settProtoCodiceTitolario, setSettProtoCodiceTitolario] = useState('6022');
  const [settProtoCodiceAmministrazione, setSettProtoCodiceAmministrazione] = useState('1');
  const [settProtoUnitaOrganizzativa, setSettProtoUnitaOrganizzativa] = useState('1');
  const [settProtoMittenteDenominazione, setSettProtoMittenteDenominazione] = useState('');
  const [settProtoTimeoutMs, setSettProtoTimeoutMs] = useState('120000');


  // Tab delle Impostazioni: viene dall'indirizzo (/impostazioni/:tab).
  const activeSettingsTab: SettingsTab = route.view === 'impostazioni' ? (route.settingsTab ?? 'personalizzazione') : 'personalizzazione';
  // Ultimo tab aperto: la voce di menu "Impostazioni" ci torna, stessa fonte
  // per href (Ctrl+clic, nuova scheda) e clic.
  const [lastSettingsTab, setLastSettingsTab] = useState<SettingsTab>('personalizzazione');
  useEffect(() => {
    if (route.view === 'impostazioni') setLastSettingsTab(activeSettingsTab);
  }, [route.view, activeSettingsTab]);
  const selectSettingsTab = (tab: SettingsTab): void => {
    if (tab === activeSettingsTab) {
      // Stesso tab: la route non cambia, si ripetono gli effetti del clic.
      if (tab === 'smtp' || tab === 'pec') setEditingMailConfig(null);
      if (tab === 'motori') fetchEngines();
      return;
    }
    navigate({ view: 'impostazioni', settingsTab: tab === 'personalizzazione' ? null : tab }, { origin: 'auto', intent: 'redirect' });
  };
  const [engines, setEngines] = useState<EngineStatus[]>([]);
  const [sendStageCounts, setSendStageCounts] = useState<{ protocollato: number; inviato: number; fallito: number } | null>(null);
  const [posteQueueHealth, setPosteQueueHealth] = useState<{ enabled: boolean; processing: boolean; blockedUntil: string | null; pending: number; dueNow: number; delivered: number; returned: number; gaveUp: number; intervalSeconds: number; activeCampaignRuns: number; lastTickAt: string | null; lastTickChecks: number } | null>(null);
  const [postalQueueHealth, setPostalQueueHealth] = useState<{ candidatesCount: number; oldestCandidateAgeMinutes: number | null; verifiedCount: number; errorCount: number } | null>(null);
  const [loadingEngines, setLoadingEngines] = useState(false);
  const [enginesError, setEnginesError] = useState<string | null>(null);
  const [engineJobsChannel, setEngineJobsChannel] = useState<string | null>(null);
  const [engineJobsStatus, setEngineJobsStatus] = useState<'active' | 'waiting' | 'failed'>('failed');
  const [engineJobs, setEngineJobs] = useState<Array<{ jobId: string; campaignId: string; campaignName: string | null; recipientId: string; failedReason?: string; attemptsMade: number; timestamp: number; finishedOn?: number }>>([]);
  const [expandedJobLogs, setExpandedJobLogs] = useState<{ jobId: string; logs: string[] } | null>(null);
  const [loadingJobLogs, setLoadingJobLogs] = useState(false);
  // Sidebar mobile (≤991px): il CSS la nasconde con translateX finché body non ha .bo-sidebar-open
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // App IO impone al campo content.markdown una lunghezza >= 80 e < 10001
  // caratteri (altrimenti PagoPA rifiuta con HTTP 400 "Invalid message
  // structure"). Vale sia per il canale App IO diretto sia per il testo
  // (eventualmente differenziato) usato in co-consegna con EMAIL/PEC.
  // POSTAL non ha un body "riusabile" per App IO (è html da stampa, non testo
  // per notifica push): niente fallback silenzioso al corpo della lettera,
  // il campo differenziato è sempre attivo per questo canale (checkbox nascosta).
  useEffect(() => {
    if (wizChannel === 'POSTAL' && wizAppIoMode !== 'none' && !wizAppIoDifferentiate) {
      // Se INAD è disattivo (né globalmente né per la campagna via PEC di riserva),
      // o se è un invio singolo, la POSTAL non ha un template PEC da riusare.
      const hasInad = config.inadCheckEnabled || !!wizPecReserveMailConfigId;
      if (!hasInad || wizSingleMode) {
        setWizAppIoDifferentiate(true);
      }
    }
  }, [wizChannel, wizAppIoMode, wizAppIoDifferentiate, config.inadCheckEnabled, wizSingleMode, wizPecReserveMailConfigId, setWizAppIoDifferentiate]);

  useEffect(() => {
    document.body.classList.toggle('bo-sidebar-open', sidebarOpen);
    return () => document.body.classList.remove('bo-sidebar-open');
  }, [sidebarOpen]);
  const [settingsSavedMessage, setSettingsSavedMessage] = useState<{ text: string; error: boolean } | null>(null);

  const [launching, setLaunching] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pecReviewResolving, setPecReviewResolving] = useState<string | null>(null);
  const [recipientsTagsMenuOpen, setRecipientsTagsMenuOpen] = useState(false);
  const recipientsTagsMenuRef = useRef<HTMLDivElement>(null);
  // Freccetta del pannello filtri destinatari allineata al centro del bottone "Filtri".
  const recipientsFiltersBtnRef = useRef<HTMLButtonElement>(null);
  const recipientsFiltersBoxRef = useRef<HTMLDivElement>(null);
  const [recipientsFiltersCaretLeft, setRecipientsFiltersCaretLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!recipientsTagsMenuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (recipientsTagsMenuRef.current && !recipientsTagsMenuRef.current.contains(e.target as Node)) {
        setRecipientsTagsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setRecipientsTagsMenuOpen(false); };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [recipientsTagsMenuOpen]);
  useEffect(() => {
    if (!recipientsFiltersPanelOpen) return;
    const measure = () => {
      const btn = recipientsFiltersBtnRef.current;
      const box = recipientsFiltersBoxRef.current;
      if (!btn || !box) return;
      const b = btn.getBoundingClientRect();
      setRecipientsFiltersCaretLeft(b.left + b.width / 2 - box.getBoundingClientRect().left);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [recipientsFiltersPanelOpen]);
  const [resendingOutcome, setResendingOutcome] = useState<string | null>(null);
  // Export esiti per Sicr@Web (tracciati Service Maggioli): SEND/POSTAL/PEC con OCR in external ID.
  // Abbinamento OCR a posteriori da CSV (campagne SEND/POSTAL).
  const [ocrImportOpen, setOcrImportOpen] = useState(false);
  const [ocrImportCsv, setOcrImportCsv] = useState<OcrCsv | null>(null);
  const [ocrImportCols, setOcrImportCols] = useState<{ cf: number; ocr: number }>({ cf: -1, ocr: -1 });
  const [ocrImportPreview, setOcrImportPreview] = useState<Record<string, number> | null>(null);
  const [ocrImportBusy, setOcrImportBusy] = useState(false);
  // Scrittura OCR in corso: la finestra non si chiude cambiando route
  // (Indietro durante l'invio), così l'esito resta visibile.
  const ocrImportWritingRef = useRef(false);
  const ocrImportBackdrop = useBackdropClose(() => { if (!ocrImportBusy) setOcrImportOpen(false); });
  const [ocrImportDone, setOcrImportDone] = useState(false);
  const [ocrImportOverwrite, setOcrImportOverwrite] = useState(false);
  const [contentCorrectionOpen, setContentCorrectionOpen] = useState(false);
  const [contentCorrectionSubject, setContentCorrectionSubject] = useState('');
  const [contentCorrectionBody, setContentCorrectionBody] = useState('');
  const [contentCorrectionSaving, setContentCorrectionSaving] = useState(false);
  const [contentCorrectionError, setContentCorrectionError] = useState<string | null>(null);



  // Auto-refresh campaign detail if running/queued. Aggiorna anche i pannelli
  // di breakdown/statistiche, non solo l'oggetto campaign principale — prima
  // solo lo stato/badge si aggiornava da solo, i grafici e i conteggi per
  // canale restavano fermi allo snapshot del primo caricamento.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (view === 'campaign-detail' && selectedCampaignId && campaign) {
      // SEND/POSTAL: il completamento campagna e' deciso a livello di
      // submission (tutti gli attempt hanno un esito terminale), ma lo
      // stato di consegna a valle (sendStatus/postalStatus, es. Accettato
      // -> Consegnato/Errore) continua ad aggiornarsi per giorni dopo via
      // demoni separati (SendStatusSyncService/PostalStatusSyncService) --
      // una campagna gia' "completed" smetteva di essere ripollata, quindi
      // l'elenco messaggi restava fermo all'ultimo stato di consegna visto
      // al completamento, visibile solo ricaricando la pagina.
      const hasAsyncDeliveryTracking = campaign.channelType === 'SEND' || campaign.channelType === 'POSTAL';
      const isRunningStatus = campaign.status === 'queued' || campaign.status === 'checking_inad' || campaign.status === 'running';
      // Anche 'cancelled': gli invii già partiti prima dell'annullamento
      // continuano a essere tracciati (SEND/GlobalCom/Poste).
      if (isRunningStatus || (hasAsyncDeliveryTracking && (campaign.status === 'completed' || campaign.status === 'cancelled'))) {
        timer = setInterval(() => {
          fetchCampaignDetail(selectedCampaignId);
          // Bug reale (confronto fatto tra i fetch di loadCampaignDetail e
          // questo polling): il commento sopra promette l'aggiornamento di
          // "pannelli di breakdown/statistiche", ma quasi NESSUNO di questi
          // pannelli era mai stato aggiunto qui — tutti restavano fermi allo
          // snapshot iniziale finché l'operatore non usciva e rientrava nel
          // dettaglio campagna. Stesso gate isRunningStatus/hasAsyncDeliveryTracking
          // di sopra: proprio i pannelli SEND/POSTAL (stage counts, send/postal
          // status breakdown) sono quelli con più bisogno di restare live dopo
          // il completamento, esattamente il caso che questo gate copre.
          fetchChannelBreakdown(selectedCampaignId);
          fetchFailureGroups(selectedCampaignId);
          fetchEffectiveChannelBreakdown(selectedCampaignId);
          fetchCampaignSendStageCounts(selectedCampaignId);
          fetchSendStatusBreakdown(selectedCampaignId);
          fetchPostalStatusBreakdown(selectedCampaignId);
          fetchPostalDeliveryStatusBreakdown(selectedCampaignId);
          fetchCampaignCost(selectedCampaignId);
          fetchCampaignCostSavings(selectedCampaignId);
          fetchCampaignPaymentTotal(selectedCampaignId);
        }, 5000);
      }
    }
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [view, selectedCampaignId, campaign]);

  // "Download per Canale": polling indipendente dallo status campagna, stesso
  // principio del pannello PEC difformi sotto — un cittadino può scaricare
  // l'allegato in qualunque momento durante la retention, su QUALUNQUE
  // canale (non solo SEND/POSTAL come il gate hasAsyncDeliveryTracking sopra,
  // pensato per lo stato di consegna, non per i download). Bug reale
  // segnalato dal vivo: pannello fermo allo snapshot iniziale su una
  // campagna EMAIL/PEC già completata, aggiornato solo uscendo e rientrando.
  useEffect(() => {
    if (view !== 'campaign-detail' || !selectedCampaignId) return undefined;
    fetchDownloadCombinationStats(selectedCampaignId);
    const timer = setInterval(() => fetchDownloadCombinationStats(selectedCampaignId), 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [view, selectedCampaignId]);

  // Pannello PEC difformi: proprio polling indipendente dallo status
  // campagna (un PENDING_REVIEW può restare aperto anche a campagna
  // COMPLETED — non è la stessa condizione del poller sopra).
  useEffect(() => {
    if (view !== 'campaign-detail' || !selectedCampaignId || campaign?.channelType !== 'PEC') {
      setPendingPecReview([]);
      return;
    }
    fetchPendingPecReview(selectedCampaignId);
    const timer = setInterval(() => fetchPendingPecReview(selectedCampaignId), 3000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [view, selectedCampaignId, campaign?.channelType]);

  // Auto-refresh degli elenchi campagne (dashboard "Attività Recenti" e "Campagne
  // Massive"): fetchCampaigns() girava solo una volta al login ([token]) — una
  // campagna che passa da "In coda" a "Completata" lato server (worker BullMQ)
  // non si vedeva mai aggiornata in queste liste senza ricaricare la pagina
  // (a differenza del dettaglio campagna, che già fa polling quando in corso).
  useEffect(() => {
    if (!token || (view !== 'dashboard' && view !== 'invio-massivo')) return;
    const timer = setInterval(() => {
      fetchCampaigns();
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token, view]);


  useEffect(() => {
    if (!token || view !== 'dashboard') return;
    const timer = setInterval(() => {
      fetchEngines();
      fetchOnlineCount();
      fetchRecentActivity();
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token, view]);

  // Salute coda POSTAL: pannello visibile solo nella tab Motori — fetch/polling
  // dedicato, mai parte del giro fetchEngines() del dashboard (vedi
  // fetchPostalQueueHealth sopra). Fetch immediato all'apertura tab + polling
  // 5s (stessa cadenza del dashboard) finché la tab resta attiva.
  // Ingresso in un tab (clic, indirizzo, Indietro/Avanti): gli effetti che
  // prima stavano nel clic — form mail chiuso per SMTP/PEC.
  useEffect(() => {
    if (view === 'impostazioni' && (activeSettingsTab === 'smtp' || activeSettingsTab === 'pec')) setEditingMailConfig(null);
  }, [view, activeSettingsTab]);
  useEffect(() => {
    if (!token || view !== 'impostazioni' || activeSettingsTab !== 'motori') return;
    fetchEngines();
    fetchPostalQueueHealth();
    const timer = setInterval(() => {
      fetchPostalQueueHealth();
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token, view, activeSettingsTab]);

  // Ricarica la pagina destinatari su cambio pagina/ricerca/filtri/ordinamento
  // (debounce 300ms solo sul testo di ricerca per non appesantire la digitazione,
  // istantaneo 0ms per ordinamento, filtri e paginazione)
  const prevSearchRef = useRef(recipientsSearch);
  useEffect(() => {
    if (!selectedCampaignId || view !== 'campaign-detail') return undefined;

    const searchChanged = prevSearchRef.current !== recipientsSearch;
    prevSearchRef.current = recipientsSearch;

    // Polling indipendente dallo status campagna, stesse ragioni di
    // "Download per Canale" sopra — lo stato di un destinatario (Recapito
    // Poste, esito consegna...) e i conteggi delle opzioni filtro possono
    // cambiare in qualunque momento, non solo mentre la campagna è
    // "in corso". L'intervallo vive DENTRO questo stesso effect (non uno
    // separato) apposta: si resetta da solo a ogni cambio filtro/pagina/
    // ordinamento, mai una chiusura stantia su valori vecchi.
    const poll = () => {
      fetchRecipientsPage(selectedCampaignId);
      fetchRecipientsFilterOptions(selectedCampaignId);
    };

    if (searchChanged && recipientsSearch.trim()) {
      const handle = setTimeout(poll, 300);
      const timer = setInterval(poll, 5000);
      return () => {
        clearTimeout(handle);
        clearInterval(timer);
      };
    }

    poll();
    const timer = setInterval(poll, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [selectedCampaignId, view, recipientsPageNum, recipientsSearch, recipientsStatusFilter, recipientsDeliveryStatusFilter, recipientsTagsFilter, recipientsDownloadFilter, recipientsDownloadChannelFilter, recipientsResentFilter, recipientsPostalDeliveryStatusFilter, recipientsSortBy, recipientsSortDir]);

  useEffect(() => {
    if (token) {
      if (isJwtExpired(token)) {
        handleLogout('expired');
        return;
      }
      fetchCampaigns();
      fetchMailConfigs();
      fetchPostalProviders();
      fetchPostalAuthorizedUsers();
      fetchIoServices();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [token]);

  useEffect(() => {
    const checkVersion = async () => {
      try {
        const rawBase = (window as Window & { __COMUNICAPA_CONFIG__?: { apiBase?: string } }).__COMUNICAPA_CONFIG__?.apiBase || API_BASE || '';
        const rootBase = rawBase.replace(/\/admin\/?$/, '').replace(/\/api\/?$/, '');
        const targetUrl = rootBase ? `${rootBase}/version` : '/version';
        const res = await fetch(targetUrl);
        if (res.ok) {
          const data = await res.json();
          if (data?.version) {
            setInitialVersion((prev) => {
              if (!prev) return data.version;
              if (prev !== data.version) {
                setNewVersionAvailable(data.version);
              }
              return prev;
            });
          }
        }
      } catch {
        // ignora errori temporanei
      }
    };
    checkVersion();
    const timer = setInterval(checkVersion, 60000);
    return () => clearInterval(timer);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  useEffect(() => { if (token) fetchTemplates(); }, [token]);

  // Carica le impostazioni persistite dal backend — al login e a ogni
  // riconnessione backend (vedi checkBackend sotto): senza refetch al
  // ritorno online, la pagina Impostazioni resta bloccata sull'ultimo
  // fetch fallito durante il down (bug reale segnalato dal vivo).
  // Una sola GET: config.reloadSettings aggiorna la configurazione salvata e
  // restituisce i valori grezzi, da cui si (re)inizializzano i moduli.
  const fetchSettings = () => {
    void config.reloadSettings().then((s) => {
        // null: 401 (apiFetch torna al login) o backend non raggiungibile — la pagina resta editabile
        if (!s) return;
        setSettEntityName(String(s['brand.name'] ?? ''));
        setSettSubtitle(String(s['brand.subtitle'] ?? ''));
        setSettLogoValue(String(s['brand.logo'] ?? ''));
        setSettFaviconValue(String(s['brand.favicon'] ?? ''));
        // SMTP and PEC are loaded dynamically via fetchMailConfigs(); App IO via fetchIoServices()
        setSettSendEnvironment((String(s['send.environment'] ?? 'collaudo')) as 'collaudo' | 'produzione');
        setSettSendTestBaseUrl(String(s['send.test.baseUrl'] ?? ''));
        setSettSendTestApiKey(String(s['send.test.apiKey'] ?? ''));
        setSettSendTestLookupApiKey(String(s['send.test.lookupApiKey'] ?? ''));
        setSettSendTestPurposeId(String(s['send.test.purposeId'] ?? ''));
        setSettSendTestGroup(String(s['send.test.group'] ?? ''));
        setSettSendSenderTaxId(String(s['send.senderTaxId'] ?? ''));
        setSettSendRequireSignedAttachments(s['send.requireSignedAttachments'] === true);
        setSettSendEntityType(String(s['send.entityType'] ?? ''));
        setSettSendTaxonomies(parseSendTaxonomies(s['send.enabledTaxonomyCodes']));
        setSettDenominazioneAbbreviationsText(String(s['notifiche.denominazioneAbbreviations'] ?? '[]'));
        setSettSendProdBaseUrl(String(s['send.prod.baseUrl'] ?? ''));
        setSettSendProdApiKey(String(s['send.prod.apiKey'] ?? ''));
        setSettSendProdLookupApiKey(String(s['send.prod.lookupApiKey'] ?? ''));
        setSettSendProdPurposeId(String(s['send.prod.purposeId'] ?? ''));
        setSettSendProdGroup(String(s['send.prod.group'] ?? ''));
        setSettPdndTestTokenUrl(String(s['pdnd.test.tokenUrl'] ?? ''));
        setSettPdndTestAudience(String(s['pdnd.test.audience'] ?? ''));
        setSettPdndTestClientId(String(s['pdnd.test.clientId'] ?? ''));
        setSettPdndTestKid(String(s['pdnd.test.kid'] ?? ''));
        setSettPdndTestPrivateKey(String(s['pdnd.test.privateKey'] ?? ''));
        setSettPdndProdTokenUrl(String(s['pdnd.prod.tokenUrl'] ?? ''));
        setSettPdndProdAudience(String(s['pdnd.prod.audience'] ?? ''));
        setSettPdndProdClientId(String(s['pdnd.prod.clientId'] ?? ''));
        setSettPdndProdKid(String(s['pdnd.prod.kid'] ?? ''));
        setSettPdndProdPrivateKey(String(s['pdnd.prod.privateKey'] ?? ''));
        setSettInadCheckEnabled(Boolean(s['inad.checkEnabled']));
        setSettPostalPosteTrackingEnabled(s['postalPosteTracking.enabled'] !== false);
        setSettPostalPosteIntervalSeconds(String(s['postalPosteTracking.intervalSeconds'] ?? '15'));
        setSettPostalPosteCooldownMinutes(String(s['postalPosteTracking.cooldownMinutes'] ?? '30'));
        setSettPostalPosteStaleDays(String(s['postalPosteTracking.staleDays'] ?? '30'));
        setSettPostalPosteRecheckDays(String(s['postalPosteTracking.recheckDays'] ?? '1'));
        setSettInadTestPurposeId(String(s['inad.test.purposeId'] ?? ''));
        setSettInadProdPurposeId(String(s['inad.prod.purposeId'] ?? ''));
        setSettRegistroImpreseTestPurposeId(String(s['registroImprese.test.purposeId'] ?? ''));
        setSettRegistroImpreseProdPurposeId(String(s['registroImprese.prod.purposeId'] ?? ''));
        setSettAnprC002PurposeId(String(s['anpr.c002.purposeId'] ?? ''));
        setSettAnprC019PurposeId(String(s['anpr.c019.purposeId'] ?? ''));
        setSettAnprMassivoIdPurposeId(String(s['anpr.massivoId.purposeId'] ?? ''));
        setSettAnprMassivoVitaPurposeId(String(s['anpr.massivoVita.purposeId'] ?? ''));
        setSettAnprTracingUserLocation(String(s['anpr.trackingUserLocation'] ?? 'comunicapa-backend'));
        setSettAnprTracingLoA(String(s['anpr.trackingLoA'] ?? 'https://www.spid.gov.it/SpidL2'));
        setSettProtoProvider(String(s['protocollo.provider'] ?? 'tinn'));
        setSettProtoUrl(String(s['protocollo.baseUrl'] ?? ''));
        setSettProtoCodiceEnte(String(s['protocollo.codiceEnte'] ?? ''));
        setSettProtoUser(String(s['protocollo.username'] ?? ''));
        setSettProtoPass(String(s['protocollo.password'] ?? ''));
        setSettProtoCodiceTitolario(String(s['protocollo.codiceTitolario'] ?? '6022'));
        setSettProtoCodiceAmministrazione(String(s['protocollo.codiceAmministrazione'] ?? '1'));
        setSettProtoUnitaOrganizzativa(String(s['protocollo.unitaOrganizzativa'] ?? '1'));
        setSettProtoMittenteDenominazione(String(s['protocollo.mittenteDenominazione'] ?? ''));
        setSettProtoTimeoutMs(String(s['protocollo.timeoutMs'] ?? '120000'));
        setSettRetentionDays(String(s['retention.maxDays'] ?? '90'));
        setSettEnrichmentRetentionDays(String(s['enrichment.retentionDays'] ?? '30'));
        setSettOidcIssuer(String(s['oidc.issuer'] ?? ''));
        setSettOidcAudience(String(s['oidc.audience'] ?? ''));
        setSettOidcJwksUri(String(s['oidc.jwksUri'] ?? ''));
        setSettOidcClientId(String(s['oidc.clientId'] ?? ''));
        setSettOidcClientSecret(String(s['oidc.clientSecret'] ?? ''));
        setSettOidcLogoutUrl(String(s['oidc.logoutUrl'] ?? ''));
        setSettOidcLegalEntityEnabled(Boolean(s['oidc.legalEntityEnabled']));
        setSettRemoteSignEnabled(Boolean(s['remoteSign.enabled']));
        setSettRemoteSignWsdlUrl(String(s['remoteSign.wsdlUrl'] ?? ''));
        setSettRemoteSignOtpDomain(String(s['remoteSign.otpDomain'] ?? 'firma'));
        setSettRemoteSignTypeHsm(String(s['remoteSign.typeHsm'] ?? 'COSIGN'));
        setSettRemoteSignCertId(String(s['remoteSign.certId'] ?? 'AS0'));
        setSettOidcLegalEntityScope(String(s['oidc.legalEntityScope'] || 'legal_entity'));
        setSettCitizenPublicUrl(String(s['system.citizenPublicUrl'] ?? ''));
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  useEffect(() => { fetchSettings(); }, [token]);

  // Ultimo utente che ha avuto una sessione in questa scheda (sopravvive al
  // logout): un login di un utente diverso azzera i dati in memoria.
  const lastSessionUserRef = useRef<string | null>(username);
  const clearSessionMemory = () => {
    navEpoch.current++;
    resetWizard();
    wizSavedAfterLeavingRef.current = null;
    selectedCampaignIdRef.current = null;
    setSelectedCampaignId(null);
    setCampaign(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch(`${ADMIN_API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Credenziali non valide o servizio LDAP non disponibile.');
      }

      const data = await res.json();
      // Utente diverso dall'ultimo della scheda (sessione scaduta o Esci, poi
      // login di un altro): wizard e dettaglio in memoria sono del precedente.
      // Azzerati nello stesso batch del token, così gli effetti d'ingresso
      // ricaricano la route per il nuovo utente.
      if (lastSessionUserRef.current !== null && lastSessionUserRef.current !== data.username) clearSessionMemory();
      lastSessionUserRef.current = data.username;
      localStorage.setItem('comunicapa_token', data.access_token);
      localStorage.setItem('comunicapa_username', data.username);
      if (data.displayName) {
        localStorage.setItem('comunicapa_display_name', data.displayName);
        setDisplayName(data.displayName);
      } else {
        localStorage.removeItem('comunicapa_display_name');
        setDisplayName(null);
      }
      localStorage.setItem('comunicapa_role', data.role);
      localStorage.setItem('comunicapa_can_use_postal', String(!!data.canUsePostal));

      setToken(data.access_token);
      setUsername(data.username);
      setRole(data.role);
      setCanUsePostal(!!data.canUsePostal);
      // Nessuna navigazione: la route resta quella dell'indirizzo (link diretto
      // o sessione scaduta); la correzione d'avvio gira all'arrivo del token.
    } catch (err) {
      if (err instanceof TypeError) {
        setLoginError('Impossibile contattare il server. Verificare che il backend sia avviato.');
      } else {
        setLoginError(errorMessage(err, 'Errore durante il login'));
      }
    } finally {
      setLoginLoading(false);
    }
  };

  // voluntary (Esci): torna a "/" con replace. expired (401/token scaduto):
  // l'indirizzo resta, dopo il nuovo login si torna lì.
  const handleLogout = useLatestCallback((reason: 'voluntary' | 'expired') => {
    localStorage.removeItem('comunicapa_token');
    localStorage.removeItem('comunicapa_username');
    localStorage.removeItem('comunicapa_display_name');
    localStorage.removeItem('comunicapa_role');
    localStorage.removeItem('comunicapa_can_use_postal');
    setToken(null);
    setUsername(null);
    setDisplayName(null);
    setRole(null);
    setCanUsePostal(false);
    if (reason === 'voluntary') navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'redirect' });
  });


  const [resendStarting, setResendStarting] = useState(false);

  const fetchResendLatestJob = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/resend-scan/campaigns/${campaignId}/jobs`);
      if (!isCurrentCampaign(campaignId)) return;
      if (!res.ok) { setResendLatestJob(null); setResendJobHistory([]); return; }
      const jobs = (await res.json()) as ResendScanJobView[];
      if (!isCurrentCampaign(campaignId)) return;
      const { banner, history } = splitResendJobs(jobs);
      setResendLatestJob(banner);
      setResendJobHistory(history);
    } catch {
      /* avviso facoltativo: nessun errore a video */
    }
  };

  const handleStartResend = async () => {
    if (!selectedCampaignId) return;
    const total = recipientsPage?.total ?? 0;
    if (total === 0) return;
    if (!confirm(
      `Riverificare ${total} destinatari su ANPR (persone) e Registro Imprese (imprese) per preparare il reinvio?\n\n`
      + 'Non parte nessun invio: a verifica conclusa rivedi gli esiti, scegli riga per riga l\'indirizzo da usare e crei una bozza di campagna.',
    )) return;
    setResendStarting(true);
    try {
      const filters = buildResendFilters({
        search: recipientsSearch,
        status: recipientsStatusFilter,
        deliveryStatus: recipientsDeliveryStatusFilter,
        postalDeliveryStatus: recipientsPostalDeliveryStatusFilter,
        tags: recipientsTagsFilter,
        hasDownload: recipientsDownloadFilter,
        downloadChannels: recipientsDownloadChannelFilter,
        resent: recipientsResentFilter,
      });
      const res = await apiFetch(`/campaigns/${selectedCampaignId}/resend-scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...filters, expectedTotal: total }),
      });
      const data = (await res.json().catch(() => ({}))) as { jobId?: string; total?: number; expectedTotal?: number | null; message?: string | string[] };
      if (!res.ok || !data.jobId) {
        alert(Array.isArray(data.message) ? data.message.join(' ') : (data.message || 'Avvio della verifica non riuscito.'));
        return;
      }
      if (data.expectedTotal != null && data.total !== data.expectedTotal) {
        alert(`Nel frattempo i destinatari filtrati sono cambiati: la verifica riguarda ${data.total} destinatari invece di ${data.expectedTotal}.`);
      }
      navigate({ view: 'reinvio-esito', resendJobId: data.jobId }, { origin: 'auto' });
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Avvio della verifica non riuscito.');
    } finally {
      setResendStarting(false);
    }
  };

  // Avviso nel dettaglio campagna: segue l'avanzamento di una verifica in corso.
  useEffect(() => {
    if (view !== 'campaign-detail' || !selectedCampaignId) return;
    if (resendLatestJob?.status !== 'processing' && resendLatestJob?.conversionStatus !== 'processing') return;
    const id = selectedCampaignId;
    const t = setInterval(() => { void fetchResendLatestJob(id); }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selectedCampaignId, resendLatestJob?.status, resendLatestJob?.conversionStatus]);

  // Ricerca IUN SEND: voce di menu solo con la apiKey PN di ricerca configurata
  // (Impostazioni → SEND). Riletto all'uscita dalle Impostazioni.
  // Tre stati: 'unknown' finché non arriva una risposta valida. Errore di rete
  // o risposta non ok (500, 403) non cambiano lo stato: niente rinvio, la
  // vista mostra il caricamento; solo un "enabled: false" esplicito rinvia.
  // Nuova sessione (login, cambio utente): si riparte da 'unknown'.
  const [sendIunLookup, setSendIunLookup] = useState<Tri>('unknown');
  const inSettingsView = view === 'impostazioni';
  useEffect(() => { setSendIunLookup('unknown'); }, [token]);
  useEffect(() => {
    if (!token || inSettingsView) return;
    let alive = true; // risposta per una sessione già chiusa: ignorata
    apiFetch('/send-iun-lookup/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { enabled?: boolean } | null) => { if (d && alive) setSendIunLookup(d.enabled === true ? 'yes' : 'no'); })
      .catch(() => { /* rete: resta lo stato precedente */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, inSettingsView]);
  // Guardie di vista (anche dopo Indietro/Avanti, che non passa da
  // resolveNavigation): IUN disattivata, vista solo admin per un operatore.
  // Navigate in un effetto: questo, la correzione d'avvio e (eccezioni
  // accettate) la conversione dell'Arricchimento (job completato -> wizard) e
  // il ritorno da /campagne/nuova alla bozza salvata dopo l'uscita. Solo con
  // sessione: da sloggati l'indirizzo resta dietro il login. Idempotenti
  // (StrictMode): navigate verso la dashboard già corrente non fa nulla.
  useEffect(() => {
    if (!token) return;
    const blocked = (view === 'ricerca-iun-send' && sendIunLookup === 'no') || (ADMIN_ONLY_VIEWS.has(view) && role !== 'admin');
    if (blocked && routeRef.current.view === view) navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'redirect' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate non memoizzata: il trigger sono vista, flag, ruolo e sessione
  }, [token, view, sendIunLookup, role]);

  useEffect(() => {
    if (!token) return;
    const sendHeartbeat = () => {
      apiFetch('/presence/heartbeat', { method: 'POST' }).catch(() => {});
    };
    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/x-pem-file' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdndPublicKey = async (env: 'test' | 'prod') => {
    try {
      const res = await apiFetch(`/settings/pdnd/${env}/public-key`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Errore durante il recupero della chiave pubblica.');
      }
      const data = await res.json();
      downloadTextFile(`pdnd-${env}-public.pem`, data.publicKey);
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err));
    }
  };

  const handleExportPdndPrivateKey = async (env: 'test' | 'prod') => {
    if (!confirm('La chiave privata verrà scaricata in chiaro sul tuo dispositivo. Continuare?')) return;
    try {
      const res = await apiFetch(`/settings/pdnd/${env}/private-key`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Errore durante il recupero della chiave privata.');
      }
      const data = await res.json();
      downloadTextFile(`pdnd-${env}-private.pem`, data.privateKey);
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err));
    }
  };

  const handleImportPdndPrivateKeyFile = (env: 'test' | 'prod', file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '').trim();
      if (env === 'test') setSettPdndTestPrivateKey(content);
      else setSettPdndProdPrivateKey(content);
      setSettPdndGeneratedPubKey(null);
    };
    reader.readAsText(file);
  };

  const handleGeneratePdndKeypair = async (env: 'test' | 'prod') => {
    if (!confirm(`Generare una nuova coppia di chiavi RSA per l'ambiente ${env === 'prod' ? 'produzione' : 'collaudo'}? La chiave privata attuale verrà sostituita.`)) return;
    setSettPdndGeneratingKey(env);
    setSettPdndGeneratedPubKey(null);
    try {
      const res = await apiFetch(`/settings/pdnd/${env}/generate-keypair`, { method: 'POST' });
      if (!res.ok) throw new Error('Errore durante la generazione della coppia di chiavi.');
      const data = await res.json();
      setSettPdndGeneratedPubKey({ env, pem: data.publicKey });
      if (env === 'test') setSettPdndTestPrivateKey('••••••••');
      else setSettPdndProdPrivateKey('••••••••');
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err));
    } finally {
      setSettPdndGeneratingKey(null);
    }
  };

  const fetchEnrichJobs = async (): Promise<EnrichmentJobItem[]> => {
    if (!token) return [];
    try {
      const res = await apiFetch('/enrichment/jobs');
      if (res.ok) {
        const body = await res.json();
        const jobs: EnrichmentJobItem[] = body.jobs || [];
        setEnrichJobs(jobs);
        return jobs;
      }
    } catch {
      // errore transitorio di polling: riprova al giro successivo
    }
    return [];
  };

  const streamEnrichJobLog = async (jobId: string) => {
    setEnrichStreamingJobId(jobId);
    setEnrichLiveLogs((prev) => ({ ...prev, [jobId]: [] }));
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/stream`);
      if (!res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data:')) continue;
          let json: unknown;
          try {
            json = JSON.parse(line.slice('data:'.length).trim());
          } catch {
            // Riga malformata/troncata: la si scarta, il log continua a
            // ricevere gli eventi successivi invece di terminare l'intero
            // stream su un singolo evento non parsabile.
            continue;
          }
          const eventType = (json as { type?: string } | null)?.type;
          if (eventType === 'done' || eventType === 'error') {
            setEnrichStreamingJobId(null);
            await fetchEnrichJobs();
            return;
          }
          // Evento di log/fase dello stream SSE dell'arricchimento (JSON del backend).
          const entry = json as EnrichLiveEntry;
          setEnrichLiveLogs((prev) => ({
            ...prev,
            [jobId]: [...(prev[jobId] || []), entry],
          }));
        }
      }
    } catch {
      setEnrichStreamingJobId(null);
    }
  };

  useEffect(() => {
    if (view !== 'arricchimento' || !token) return;
    fetchEnrichJobs().then((jobs) => {
      // Lettura diretta del valore risolto, mai un side-effect dentro
      // l'updater di setEnrichJobs: un updater impuro viene invocato due
      // volte in dev (React 19 StrictMode), avviando due connessioni SSE
      // concorrenti per lo stesso job.
      const inProgress = jobs.find((j) => j.status === 'queued' || j.status === 'processing');
      if (inProgress && !enrichStreamingJobId) streamEnrichJobLog(inProgress.id);
    });
    const interval = setInterval(() => {
      // Poll se c'è un job non terminale O una conversione in campagna in corso
      setEnrichJobs((prev) => {
        if (prev.some((j) => j.status === 'queued' || j.status === 'processing' || j.campaignConversionStatus === 'pending' || j.campaignConversionStatus === 'processing')) {
          fetchEnrichJobs();
        }
        return prev;
      });
    }, 3000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, token]);

  // Badge "Avvisi (N)" deve contare solo le righe NON risolte fin da subito
  // (senza aspettare che l'operatore apra il pannello) — fetch eager degli
  // override per ogni job con warningCount>0 non ancora riconciliato.
  useEffect(() => {
    for (const job of enrichJobs) {
      if (job.warningCount > 0 && !(job.id in enrichWarningResolution)) {
        fetchEnrichOverrides(job.id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichJobs]);

  // Reagisce al completamento (in background) della conversione in campagna
  // richiesta da handleEnrichCreateCampaignConfirm: apre il wizard su
  // successo, mostra l'errore su fallimento.
  useEffect(() => {
    if (!enrichAwaitingConversionJobId) return;
    const job = enrichJobs.find((j) => j.id === enrichAwaitingConversionJobId);
    if (!job) return;
    if (job.campaignConversionStatus === 'done' && job.campaignId) {
      setEnrichAwaitingConversionJobId(null);
      // Navigava già da qui (via prefillWizardFrom). Solo se l'operatore non è
      // andato altrove dopo la richiesta (epoca invariata): la bozza resta
      // comunque raggiungibile da Lista Campagne. La carica l'effetto della bozza.
      if (navEpoch.current !== enrichConversionEpochRef.current) return;
      navigate({ view: 'invio-massivo-wizard', draftId: job.campaignId }, { origin: 'auto' });
    } else if (job.campaignConversionStatus === 'failed') {
      setEnrichAwaitingConversionJobId(null);
      alert(job.campaignConversionError || 'Creazione bozza campagna fallita');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichJobs, enrichAwaitingConversionJobId]);

  const handleEnrichUpload = async () => {
    if (enrichFiles.length === 0 || !token) return;
    setEnrichUploading(true);
    setEnrichError(null);
    setEnrichUploadProgress(0);
    try {
      const batchInitRes = await apiFetch('/enrichment/upload/batch/init', { method: 'POST' });
      if (!batchInitRes.ok) throw new Error('Errore inizializzazione upload');
      const { batchId } = await batchInitRes.json() as { batchId: string };

      const totalSize = enrichFiles.reduce((sum, f) => sum + f.size, 0);
      let loadedBefore = 0;
      for (const file of enrichFiles) {
        const baseLoaded = loadedBefore;
        const result = await uploadFileInChunks(
          `${ADMIN_API_BASE}/enrichment/upload`,
          token,
          file,
          file.name,
          (loaded) => setEnrichUploadProgress(Math.round(((baseLoaded + loaded) / totalSize) * 100)),
          undefined,
          { batchId },
        );
        if (result.blocked) {
          throw new Error(result.message || `Errore caricamento "${file.name}"`);
        }
        loadedBefore += file.size;
      }

      const completeRes = await apiFetch(`/enrichment/upload/batch/${batchId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ traceFormat: 'MAGGIOLI', searchPayments: enrichSearchPayments }),
      });
      if (!completeRes.ok) throw new Error('Errore completamento upload');
      const result = await completeRes.json();
      if (result.blocked) {
        setEnrichError(result.message || 'Tracciato non valido');
      } else {
        setEnrichFiles([]);
        await fetchEnrichJobs();
        if (result.jobId) streamEnrichJobLog(result.jobId);
      }
    } catch (err) {
      setEnrichError(errorMessage(err, 'Errore durante il caricamento'));
    } finally {
      setEnrichUploading(false);
    }
  };

  const downloadEnrichResult = async (jobId: string, kind: 'csv' | 'zip') => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/result.${kind}`);
      if (!res.ok) {
        // 403 = ZIP riservato a chi ha caricato l'Arricchimento e agli admin.
        const body = res.status === 403 ? await res.json().catch(() => null) : null;
        alert(body?.message || 'Download non disponibile');
        return;
      }
      // Il backend risponde 200 + {blocked:true} (mai un errore HTTP) se il
      // risultato non è (più) disponibile: senza questo controllo il JSON
      // verrebbe salvato come se fosse il file richiesto.
      if ((res.headers.get('Content-Type') || '').includes('application/json')) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || 'Download non disponibile');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arricchito_${jobId.slice(0, 8)}.${kind}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      alert('Errore durante il download');
    }
  };

  const handleEnrichDelete = async (jobId: string) => {
    if (!token || !confirm('Eliminare il job e i suoi file? Azione irreversibile.')) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (body.blocked) { alert(body.message); return; }
      fetchEnrichJobs();
    } catch {
      alert('Errore durante l\'eliminazione');
    }
  };

  // `enrichWarningResolution` va sempre riconciliato dal server (mai solo
  // ottimistico): un remount/refresh lo azzera anche se correzione/dismiss
  // restano salvati in DB (override table).
  const fetchEnrichOverrides = async (jobId: string) => {
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/overrides`);
      const body = await res.json();
      if (res.ok && Array.isArray(body.pdfs)) {
        const map: Record<string, 'corrected' | 'dismissed'> = {};
        for (const p of body.pdfs as Array<{ pdfFilename: string; dismissed: boolean }>) {
          map[p.pdfFilename] = p.dismissed ? 'dismissed' : 'corrected';
        }
        setEnrichWarningResolution((prev) => ({ ...prev, [jobId]: map }));
      }
    } catch {
      // best-effort — il badge resta quello già in stato locale (vuoto al primo giro)
    }
  };

  const openEnrichWarnings = async (jobId: string) => {
    if (enrichDetailJobId === jobId) {
      setEnrichDetailJobId(null);
      return;
    }
    setEnrichDetailJobId(jobId);
    await fetchEnrichOverrides(jobId);
  };

  const handleEnrichDismissWarning = async (jobId: string, pdfFilename: string) => {
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/rows/${encodeURIComponent(pdfFilename)}/dismiss`, { method: 'POST' });
      if (!res.ok) throw new Error();
      setEnrichWarningResolution((prev) => ({
        ...prev,
        [jobId]: { ...(prev[jobId] || {}), [pdfFilename]: 'dismissed' },
      }));
    } catch {
      alert('Errore durante l\'operazione. Riprova.');
    }
  };

  const openEnrichAddressEdit = async (jobId: string, pdfFilename: string) => {
    setEnrichAddressEditJobId(jobId);
    setEnrichAddressEditPdf(pdfFilename);
    setEnrichAddressEditError(null);
    setEnrichAddressEditLoading(true);
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/rows/${encodeURIComponent(pdfFilename)}`);
      const row = await res.json();
      if (!res.ok) {
        setEnrichAddressEditError(row.message || 'Riga non trovata');
        return;
      }
      const headers: string[] = row.headers || [];
      const currentRow: Record<string, string> = row.row || {};
      const override = row.override;
      const fields: Record<string, string> = {};
      for (const h of headers) {
        if (override) {
          // "stato_estero" (colonna CSV) è l'unico header mappato a un nome
          // diverso lato override tipizzato (camelCase "statoEstero") — tutti
          // gli altri campi tipizzati e ogni extraField usano lo stesso nome
          // colonna, nessuna traduzione.
          if (h === 'stato_estero' && override.statoEstero != null) { fields[h] = override.statoEstero; continue; }
          if ((h === 'indirizzo' || h === 'cap' || h === 'comune' || h === 'provincia') && override[h] != null) { fields[h] = override[h]; continue; }
          if (override.extraFields && override.extraFields[h] != null) { fields[h] = override.extraFields[h]; continue; }
        }
        fields[h] = currentRow[h] ?? '';
      }
      setEnrichAddressEditHeaders(headers);
      setEnrichAddressEditFields(fields);
      // Valore riconciliato (override se presente), non il CSV grezzo —
      // altrimenti riaprire una riga già corretta mostra il vecchio CF nel
      // testo di stato pur avendo il campo form già aggiornato.
      setEnrichAddressEditCf(fields['codice_fiscale'] || row.codiceFiscale || '');
    } catch {
      setEnrichAddressEditError('Errore durante il caricamento della riga');
    } finally {
      setEnrichAddressEditLoading(false);
    }
  };

  const enrichHeaderLabel = (h: string): string => {
    const m = h.match(/^rata(\d+)_(numero_avviso|importo|scadenza)$/);
    if (m) {
      const sub = { numero_avviso: 'N. avviso', importo: 'Importo', scadenza: 'Scadenza' }[m[2]];
      return `Rata ${m[1]} — ${sub}`;
    }
    return h.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  };

  const closeEnrichAddressEdit = () => {
    setEnrichAddressEditJobId(null);
    setEnrichAddressEditPdf(null);
    setEnrichAddressEditError(null);
    setEnrichAddressEditHeaders([]);
    setEnrichAddressEditFields({});
  };

  // Stessa mappatura toponimo+numeroCivico → indirizzo già usata in
  // runAddressEditAnprCheck (correzione indirizzo POSTAL) — qui adattata ai
  // nomi colonna del CSV arricchito (indirizzo/cap/comune/provincia/statoEstero).
  const runEnrichAddressAnprCheck = async () => {
    const cf = (enrichAddressEditFields['codice_fiscale'] || '').trim();
    if (!cf || !isValidCfOrPiva(cf)) return;
    setEnrichAddressEditAnprLoading(true);
    try {
      const res = await apiFetch('/domicilio/cerca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: cf }),
      });
      const data = await res.json();
      // Persona giuridica (PIVA/CF 11 cifre) — backend instrada su Registro
      // Imprese, mai su ANPR: leggere data.registroImprese, non data.anpr.
      if (/^\d{11}$/.test(cf)) {
        const ri = data?.registroImprese;
        const ind = ri?.data?.sede?.indirizzo;
        if (ri?.success && ri?.found && ind) {
          const via = [ind.toponimo, ind.via].filter(Boolean).join(' ');
          setEnrichAddressEditFields((f) => ({
            ...f,
            indirizzo: [via, ind.nCivico].filter(Boolean).join(', '),
            cap: ind.cap || '',
            comune: ind.comune || '',
            provincia: ind.provincia || '',
            stato_estero: '',
            ...(f.pec !== undefined ? { pec: ri.pec || '' } : {}),
          }));
        } else if (ri?.success && !ri?.found) {
          alert('Registro Imprese: nessuna impresa trovata per questo Codice Fiscale/Partita IVA.');
        } else {
          alert(formatExternalErrorMessage(ri?.message));
        }
        return;
      }
      const residenza = data?.anpr?.residenza?.[0];
      if (data?.anpr?.success && data?.anpr?.found && residenza?.indirizzo) {
        const ind = residenza.indirizzo;
        const via = [ind.toponimo?.specie, ind.toponimo?.denominazioneToponimo].filter(Boolean).join(' ');
        const civico = [ind.numeroCivico?.numero, ind.numeroCivico?.lettera].filter(Boolean).join('');
        setEnrichAddressEditFields((f) => ({
          ...f,
          indirizzo: [via, civico].filter(Boolean).join(', '),
          cap: ind.cap || '',
          comune: ind.comune?.nomeComune || '',
          provincia: ind.comune?.siglaProvinciaIstat || '',
          stato_estero: '',
        }));
      } else if (data?.anpr?.success && data?.anpr?.found && residenza?.localitaEstera?.indirizzoEstero) {
        const ind = residenza.localitaEstera.indirizzoEstero;
        const via = [ind.toponimo?.denominazione, ind.toponimo?.numeroCivico].filter(Boolean).join(' ');
        setEnrichAddressEditFields((f) => ({
          ...f,
          indirizzo: via,
          cap: ind.cap || '',
          comune: ind.localita?.descrizioneLocalita || '',
          provincia: '',
          stato_estero: ind.localita?.descrizioneStato || '',
        }));
      } else {
        alert('ANPR: nessun indirizzo di residenza trovato per questo CF.');
      }
    } catch {
      alert('Errore di connessione durante la verifica ANPR.');
    } finally {
      setEnrichAddressEditAnprLoading(false);
    }
  };

  const handleSaveEnrichAddress = async () => {
    if (!enrichAddressEditJobId || !enrichAddressEditPdf) return;
    if (!(enrichAddressEditFields.indirizzo ?? '').trim() || !(enrichAddressEditFields.comune ?? '').trim()) {
      setEnrichAddressEditError('Indirizzo e Comune sono obbligatori.');
      return;
    }
    setEnrichAddressEditSaving(true);
    setEnrichAddressEditError(null);
    try {
      const res = await apiFetch(
        `/enrichment/jobs/${enrichAddressEditJobId}/rows/${encodeURIComponent(enrichAddressEditPdf)}`,
        { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(enrichAddressEditFields) },
      );
      const body = await res.json();
      if (body.blocked) {
        setEnrichAddressEditError(body.message || 'Errore durante il salvataggio');
        return;
      }
      // Un job già DONE non rilegge più le correzioni da solo (il CSV finale
      // è già scritto) — senza questo, "Scarica CSV"/"Scarica ZIP"/"Crea
      // bozza campagna" restano sull'indirizzo vecchio finché l'operatore
      // non clicca "Rigenera CSV" a mano, e "Crea bozza campagna" in
      // particolare elimina la cartella del job subito dopo: la correzione
      // andrebbe persa in modo irrecuperabile se dimenticata. Silenzioso e
      // best-effort: per un job ancora in PROCESSING l'endpoint risponde
      // blocked (nessun CSV finale da rigenerare ancora), normale qui, non
      // un errore da segnalare.
      try {
        const regenRes = await apiFetch(`/enrichment/jobs/${enrichAddressEditJobId}/regenerate-csv`, { method: 'POST' });
        await regenRes.json();
      } catch {
        // best-effort — un fallimento qui non deve bloccare la chiusura del
        // form, la correzione è comunque salvata in DB e riapplicabile con
        // "Rigenera CSV" manualmente.
      }
      setEnrichWarningResolution((prev) => ({
        ...prev,
        [enrichAddressEditJobId]: { ...(prev[enrichAddressEditJobId] || {}), [enrichAddressEditPdf]: 'corrected' },
      }));
      closeEnrichAddressEdit();
    } catch {
      setEnrichAddressEditError('Errore durante il salvataggio dell\'indirizzo');
    } finally {
      setEnrichAddressEditSaving(false);
    }
  };

  const handleEnrichRegenerateCsv = async (jobId: string) => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/regenerate-csv`, { method: 'POST' });
      const body = await res.json();
      if (body.blocked) { alert(body.message); return; }
      // missingPaymentCount/warningCount vengono ricalcolati lato server dal
      // CSV appena rigenerato — senza un refetch qui restano quelli vecchi
      // nello stato React (bug reale: checkbox split PagoPa mai comparsa
      // dopo "Rigenera CSV", anche a fix backend deployato).
      await fetchEnrichJobs();
      alert('CSV rigenerato con le correzioni applicate.');
    } catch {
      alert('Errore durante la rigenerazione del CSV');
    }
  };

  const handleEnrichRetryFailedPdfs = async (jobId: string) => {
    if (!token) return;
    try {
      const res = await apiFetch(`/enrichment/jobs/${jobId}/retry-failed-pdfs`, { method: 'POST' });
      const body = await res.json();
      if (body.blocked) { alert(body.message); return; }
      await fetchEnrichJobs();
      alert(
        body.queuedRows === 0
          ? 'Nessuna riga con "Estrazione fallita" da riprovare.'
          : `${body.queuedRows} righe accodate per il retry: verranno rielaborate dal job dopo aver finito il passaggio principale.`,
      );
    } catch {
      alert('Errore durante il retry delle righe fallite');
    }
  };

  const handleEnrichCreateCampaignOpen = (job: EnrichmentJobItem) => {
    setEnrichCreateCampaignJobId(job.id);
    setEnrichCampaignName(job.sourceFilename.replace(/\.zip$/i, ''));
    setEnrichCampaignChannel('PEC');
    setEnrichSplitMissingPayment(true);
    setEnrichCampaignError(null);
  };

  const handleEnrichCreateCampaignCancel = () => {
    setEnrichCreateCampaignJobId(null);
    setEnrichCampaignError(null);
  };

  const handleEnrichCreateCampaignConfirm = async () => {
    if (!token || !enrichCreateCampaignJobId || !enrichCampaignName.trim()) return;
    const epoch = navEpoch.current;
    setEnrichCampaignSubmitting(true);
    setEnrichCampaignError(null);
    try {
      const res = await apiFetch(`/enrichment/jobs/${enrichCreateCampaignJobId}/create-campaign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: enrichCampaignName.trim(),
          channelType: enrichCampaignChannel,
          splitMissingPayment: enrichSplitMissingPayment,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // 403 = conversione riservata a chi ha caricato l'Arricchimento e agli admin.
        const msg = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
        setEnrichCampaignError(msg || 'Errore durante la creazione della campagna');
        return;
      }
      if (body.blocked) {
        setEnrichCampaignError(body.message || 'Richiesta bloccata');
        return;
      }
      // Risposta immediata (accepted:true): il lavoro pesante (unzip +
      // scrittura PDF) gira in background su coda, mai dentro questa
      // richiesta HTTP. La UI aspetta campaignConversionStatus via polling
      // (vedi useEffect enrichAwaitingConversionJobId più sotto).
      enrichConversionEpochRef.current = epoch;
      setEnrichAwaitingConversionJobId(enrichCreateCampaignJobId);
      setEnrichCreateCampaignJobId(null);
      await fetchEnrichJobs();
    } catch (err) {
      setEnrichCampaignError(errorMessage(err, 'Errore durante la creazione della campagna'));
    } finally {
      setEnrichCampaignSubmitting(false);
    }
  };

  const fetchCampaignDetail = async (id: string, epoch: number = navEpoch.current) => {
    setLoadingCampaignDetail(true);
    setDetailError(null);
    try {
      const res = await apiFetch(`/campaigns/${id}`);
      if (res.status === 404) {
        // Bozza di un altro operatore (o campagna eliminata): torna all'elenco,
        // solo se l'operatore è ancora dove ha chiesto il dettaglio (epoca).
        if (!isCurrentCampaign(id) || navEpoch.current !== epoch) return;
        setDetailError(CAMPAIGN_NOT_ACCESSIBLE_MESSAGE);
        alert(CAMPAIGN_NOT_ACCESSIBLE_MESSAGE);
        navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' });
        void fetchCampaigns();
        return;
      }
      if (!res.ok) throw new Error('Impossibile caricare il dettaglio della campagna.');
      const data = await res.json();
      patchCampaign({ ...data, id });
      if (!isCurrentCampaign(id)) return;
      setCampaign(data);
      if (data.status === 'checking_inad') {
        fetchInadStatus(id);
      }
    } catch (err) {
      if (err instanceof ApiAuthError || !isCurrentCampaign(id)) return;
      setDetailError(errorMessage(err));
    } finally {
      if (isCurrentCampaign(id)) setLoadingCampaignDetail(false);
    }
  };

  const fetchPendingPecReview = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/pending-pec-review`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setPendingPecReview(data.recipients ?? []);
    } catch {
      // best-effort, stesso principio del polling di dettaglio campagna
    }
  };

  const handleResolvePecReview = async (campaignId: string, recipientId: string, useFoundAddress: boolean) => {
    setPecReviewResolving(recipientId);
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/recipients/${recipientId}/resolve-pec-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useFoundAddress }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        alert(body?.message || 'Errore durante la risoluzione del conflitto PEC.');
        return;
      }
      setPendingPecReview((prev) => prev.filter((r) => r.recipientId !== recipientId));
      fetchCampaignDetail(campaignId);
    } catch {
      alert('Errore di connessione durante la risoluzione del conflitto PEC.');
    } finally {
      setPecReviewResolving(null);
    }
  };

  interface InadStatusBatch {
    id: string;
    recipientCount: number;
    done: boolean;
    state: string | null;
    error: string | null;
  }
  interface InadStatusInfo {
    requestedAt: string | null;
    totalBatches: number;
    completedBatches: number;
    batches: InadStatusBatch[];
    pivaTotal: number;
    pivaCompleted: number;
  }

  const [inadStatusInfo, setInadStatusInfo] = useState<InadStatusInfo | null>(null);
  const [loadingInadStatus, setLoadingInadStatus] = useState<boolean>(false);

  const fetchInadStatus = async (campaignId: string): Promise<InadStatusInfo | null> => {
    setLoadingInadStatus(true);
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/inad-check/status`);
      if (!res.ok) return null;
      const data: InadStatusInfo = await res.json();
      setInadStatusInfo(data);
      return data;
    } catch {
      return null;
    } finally {
      setLoadingInadStatus(false);
    }
  };

  const fetchFailureGroups = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/failures/by-reason`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(campaignId)) return;
      setFailureGroups(data);
    } catch {
      // Non bloccante.
    }
  };

  const refreshCampaignAllDetails = async (id: string) => {
    await Promise.all([
      fetchCampaignDetail(id),
      fetchCampaigns(),
      fetchFailureGroups(id),
      fetchChannelBreakdown(id),
      fetchEffectiveChannelBreakdown(id),
      fetchCampaignSendStageCounts(id),
      fetchSendStatusBreakdown(id),
      fetchPostalStatusBreakdown(id),
      fetchPostalDeliveryStatusBreakdown(id),
      fetchMaggioliSummary(id),
      fetchCampaignCost(id),
      fetchCampaignCostSavings(id),
      fetchCampaignPaymentTotal(id),
      fetchDownloadCombinationStats(id),
      fetchRecipientsFilterOptions(id),
    ]);
  };

  // group null = tutti i destinatari falliti, qualunque sia il motivo.
  const handleRetryGroup = async (group: { errorMessage: string; count: number; recipientIds: string[] } | null) => {
    if (!selectedCampaignId) return;
    const totalFailed = failureGroups.reduce((sum, g) => sum + g.count, 0);
    const question = group
      ? `Rimettere in coda ${group.count} destinatari con errore "${group.errorMessage}"?`
      : `Rimettere in coda tutti i ${totalFailed} destinatari con invio fallito, qualunque sia il motivo?`;
    if (!confirm(question)) return;
    setRetryingGroup(group ? group.errorMessage : RETRY_ALL_FAILED_KEY);
    setRetryBulkStatus(null);
    try {
      // Solo l'errorMessage viaggia nel body — l'elenco recipientId lo
      // risolve il backend da solo (mai più migliaia di UUID nella
      // richiesta, vedi commento sul controller).
      const res = await apiFetch(`/campaigns/${selectedCampaignId}/recipients/retry-bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(group ? { errorMessage: group.errorMessage } : { all: true }),
      });
      if (!res.ok) throw new Error('Errore durante l\'avvio della rimessa in coda.');
      const { jobId, totalCount } = await res.json();
      setRetryBulkJobId(jobId);
      setRetryBulkStatus({ status: 'queued', totalCount, processedCount: 0, requeuedCount: 0, failed: [], errorMessage: null });
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err));
      setRetryingGroup(null);
    }
  };

  // Polling stato job async — si ferma da solo a DONE/FAILED, poi aggiorna
  // una volta i pannelli campagna (stesso pattern verifica bulk App IO/INAD).
  useEffect(() => {
    if (!retryBulkJobId) return;
    if (retryBulkStatus?.status === 'done' || retryBulkStatus?.status === 'failed') return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/campaigns/${selectedCampaignId}/recipients/retry-bulk/${retryBulkJobId}`);
        const data = await res.json();
        setRetryBulkStatus(data);
        if (data.status === 'done' || data.status === 'failed') {
          setRetryingGroup(null);
          if (selectedCampaignId) await refreshCampaignAllDetails(selectedCampaignId);
        }
      } catch {
        // errore transitorio di polling: riprova al giro successivo
      }
    }, 2000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [retryBulkJobId, retryBulkStatus?.status, selectedCampaignId]);

  // App IO Service Management handlers — persistiti lato server (IoServiceConfig)
  const handleAddIoService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSvcNome || !newSvcIdService || !newSvcApiKeyPrimaria) {
      alert('I campi contrassegnati con asterisco sono obbligatori.');
      return;
    }
    try {
      const res = await apiFetch('/io-services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: newSvcNome,
          idService: newSvcIdService.toUpperCase().trim(),
          descrizione: newSvcDesc,
          apiKeyPrimaria: newSvcApiKeyPrimaria,
          apiKeySecondaria: newSvcApiKeySecondaria,
          codiceCatalogo: newSvcCodiceCatalogo,
          isDefault: newSvcIsDefault || ioServices.length === 0,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Errore durante la creazione del servizio App IO.');
      }
      await fetchIoServices();

      // Reset Form
      setNewSvcNome('');
      setNewSvcIdService('');
      setNewSvcDesc('');
      setNewSvcApiKeyPrimaria('');
      setNewSvcApiKeySecondaria('');
      setNewSvcCodiceCatalogo('');
      setNewSvcIsDefault(false);
      setShowNewSvcForm(false);
      alert('Servizio creato con successo!');
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err, 'Errore durante la creazione del servizio App IO.'));
    }
  };

  const handleUpdateIoService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIoService) return;
    if (!editingIoService.nome || !editingIoService.idService || !editingIoService.apiKeyPrimaria) {
      alert('I campi contrassegnati con asterisco sono obbligatori.');
      return;
    }
    try {
      const res = await apiFetch(`/io-services/${editingIoService.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: editingIoService.nome,
          idService: editingIoService.idService.toUpperCase().trim(),
          descrizione: editingIoService.descrizione,
          apiKeyPrimaria: editingIoService.apiKeyPrimaria,
          apiKeySecondaria: editingIoService.apiKeySecondaria,
          codiceCatalogo: editingIoService.codiceCatalogo,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Errore durante la modifica del servizio App IO.');
      }
      await fetchIoServices();
      setEditingIoService(null);
      alert('Servizio modificato con successo!');
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err, 'Errore durante la modifica del servizio App IO.'));
    }
  };

  const handleSetDefaultIoService = async (id: string) => {
    await apiFetch(`/io-services/${id}/default`, {
      method: 'PATCH',
    });
    await fetchIoServices();
  };

  const handleDeleteIoService = async (id: string) => {
    const svcToDelete = ioServices.find(s => s.id === id);
    if (!svcToDelete) return;
    if (!confirm(`Sei sicuro di voler eliminare il servizio "${svcToDelete.nome}"?`)) {
      return;
    }
    const res = await apiFetch(`/io-services/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 204) {
      const body = await res.json().catch(() => null);
      alert(body?.message || 'Impossibile eliminare il servizio.');
      return;
    }
    await fetchIoServices();
  };

  const handleTestIoService = async (id: string) => {
    if (!ioTestCf) {
      alert('Inserisci un codice fiscale di test.');
      return;
    }
    setIoTestBusyId(id);
    setIoTestMsg(null);
    try {
      const res = await apiFetch(`/io-services/${id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: ioTestCf.toUpperCase().trim() }),
      });
      let errMsg = 'Test fallito';
      let successMsg = 'Messaggio di test inviato con successo.';
      let isError = false;
      try {
        const data = await res.json();
        if (data.success === false) {
          errMsg = data.message || errMsg;
          isError = true;
        } else {
          successMsg = data.message || successMsg;
        }
      } catch {
        errMsg = `Errore di rete/server (HTTP ${res.status})`;
        isError = true;
      }
      if (!res.ok || isError) throw new Error(isError ? errMsg : errMsg);
      setIoTestMsg({ id, text: successMsg, error: false });
    } catch (err) {
      setIoTestMsg({ id, text: errorMessage(err), error: true });
    } finally {
      setIoTestBusyId(null);
    }
  };

  // Settings Save handler
  const buildSettingsPayload = () => ({
    'brand.name': settEntityName,
    'brand.subtitle': settSubtitle,
    'brand.logo': settLogoValue,
    'brand.favicon': settFaviconValue,
    // SMTP and PEC are saved via their own endpoints; App IO via /io-services
    'send.environment': settSendEnvironment,
    'send.test.baseUrl': settSendTestBaseUrl,
    'send.test.apiKey': settSendTestApiKey,
    'send.test.lookupApiKey': settSendTestLookupApiKey,
    'send.test.purposeId': settSendTestPurposeId,
    'send.test.group': settSendTestGroup,
    'send.senderTaxId': settSendSenderTaxId,
    'send.requireSignedAttachments': settSendRequireSignedAttachments,
    'send.entityType': settSendEntityType,
    'send.enabledTaxonomyCodes': JSON.stringify(settSendTaxonomies),
    'notifiche.denominazioneAbbreviations': settDenominazioneAbbreviationsText,
    'send.prod.baseUrl': settSendProdBaseUrl,
    'send.prod.apiKey': settSendProdApiKey,
    'send.prod.lookupApiKey': settSendProdLookupApiKey,
    'send.prod.purposeId': settSendProdPurposeId,
    'send.prod.group': settSendProdGroup,
    'pdnd.test.tokenUrl': settPdndTestTokenUrl,
    'pdnd.test.audience': settPdndTestAudience,
    'pdnd.test.clientId': settPdndTestClientId,
    'pdnd.test.kid': settPdndTestKid,
    'pdnd.test.privateKey': settPdndTestPrivateKey,
    'pdnd.prod.tokenUrl': settPdndProdTokenUrl,
    'pdnd.prod.audience': settPdndProdAudience,
    'pdnd.prod.clientId': settPdndProdClientId,
    'pdnd.prod.kid': settPdndProdKid,
    'pdnd.prod.privateKey': settPdndProdPrivateKey,
    'inad.checkEnabled': settInadCheckEnabled,
    'postalPosteTracking.enabled': settPostalPosteTrackingEnabled,
    'postalPosteTracking.intervalSeconds': Number(settPostalPosteIntervalSeconds) || 15,
    'postalPosteTracking.cooldownMinutes': Number(settPostalPosteCooldownMinutes) || 30,
    'postalPosteTracking.staleDays': Number(settPostalPosteStaleDays) || 30,
    'postalPosteTracking.recheckDays': Number(settPostalPosteRecheckDays) || 1,
    'inad.test.purposeId': settInadTestPurposeId,
    'inad.prod.purposeId': settInadProdPurposeId,
    'registroImprese.test.purposeId': settRegistroImpreseTestPurposeId,
    'registroImprese.prod.purposeId': settRegistroImpreseProdPurposeId,
    'anpr.c002.purposeId': settAnprC002PurposeId,
    'anpr.c019.purposeId': settAnprC019PurposeId,
    'anpr.massivoId.purposeId': settAnprMassivoIdPurposeId,
    'anpr.massivoVita.purposeId': settAnprMassivoVitaPurposeId,
    'anpr.trackingUserLocation': settAnprTracingUserLocation,
    'anpr.trackingLoA': settAnprTracingLoA,
    'protocollo.provider': settProtoProvider,
    'protocollo.baseUrl': settProtoUrl,
    'protocollo.codiceEnte': settProtoCodiceEnte,
    'protocollo.username': settProtoUser,
    'protocollo.password': settProtoPass,
    'protocollo.codiceTitolario': settProtoCodiceTitolario,
    'protocollo.codiceAmministrazione': settProtoCodiceAmministrazione,
    'protocollo.unitaOrganizzativa': settProtoUnitaOrganizzativa,
    'protocollo.mittenteDenominazione': settProtoMittenteDenominazione,
    'protocollo.timeoutMs': Number(settProtoTimeoutMs) || 120000,
    'retention.maxDays': Number(settRetentionDays) || 90,
    'enrichment.retentionDays': Number(settEnrichmentRetentionDays) || 30,
    'oidc.issuer': settOidcIssuer,
    'oidc.audience': settOidcAudience,
    'oidc.jwksUri': settOidcJwksUri,
    'oidc.clientId': settOidcClientId,
    'oidc.clientSecret': settOidcClientSecret,
    'oidc.logoutUrl': settOidcLogoutUrl,
    'oidc.legalEntityEnabled': settOidcLegalEntityEnabled,
    'remoteSign.enabled': settRemoteSignEnabled,
    'remoteSign.wsdlUrl': settRemoteSignWsdlUrl.trim() || 'https://arss.arubapec.it/ArubaSignService/ArubaSignService?wsdl',
    'remoteSign.otpDomain': settRemoteSignOtpDomain.trim() || 'firma',
    'remoteSign.typeHsm': settRemoteSignTypeHsm.trim() || 'COSIGN',
    'remoteSign.certId': settRemoteSignCertId.trim() || 'AS0',
    'oidc.legalEntityScope': settOidcLegalEntityScope.trim() || 'legal_entity',
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed: unknown = JSON.parse(settDenominazioneAbbreviationsText || '[]');
      if (!Array.isArray(parsed)) {
        throw new Error('non è un array');
      }
      for (const entry of parsed) {
        if (
          !entry ||
          typeof entry !== 'object' ||
          typeof (entry as { pattern?: unknown }).pattern !== 'string' ||
          (entry as { pattern: string }).pattern.length === 0 ||
          typeof (entry as { replacement?: unknown }).replacement !== 'string'
        ) {
          throw new Error('voce malformata');
        }
      }
      setSettDenominazioneAbbreviationsError('');
    } catch {
      setSettDenominazioneAbbreviationsError(
        'Formato non valido nella tabella abbreviazioni denominazione — deve essere un array di oggetti { pattern, replacement } con pattern non vuoto, correggi prima di salvare.',
      );
      return;
    }
    try {
      const res = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { message?: string };
        setSettingsSavedMessage({ text: `Errore salvataggio: ${err.message ?? res.status}`, error: true });
      } else {
        setSettingsSavedMessage({ text: 'Impostazioni salvate con successo!', error: false });
        void config.reloadSettings();
      }
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setSettingsSavedMessage({ text: 'Errore di rete durante il salvataggio.', error: true });
    }
    setTimeout(() => setSettingsSavedMessage(null), 3000);
  };

  const runPdndTest = async (
    endpoint: string,
    env: 'test' | 'prod',
    setTesting: (v: 'test' | 'prod' | null) => void,
    setResult: (v: { env: 'test' | 'prod'; ok: boolean; message: string } | null) => void,
  ) => {
    setTesting(env);
    setResult(null);
    try {
      // Salva prima le impostazioni correnti: il test legge le credenziali dal DB.
      const saveRes = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!saveRes.ok) {
        const err = (await saveRes.json()) as { message?: string };
        setResult({ env, ok: false, message: `Errore salvataggio: ${err.message ?? saveRes.status}` });
        return;
      }
      void config.reloadSettings();

      const res = await apiFetch(endpoint, { method: 'POST' });
      const data = await res.json() as { success: boolean; message: string };
      setResult({ env, ok: data.success, message: data.message });
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setResult({ env, ok: false, message: errorMessage(err, 'Errore di rete durante il test.') });
    } finally {
      setTesting(null);
    }
  };

  const handleValidatePdndClient = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/pdnd/${env}/validate-client`, env, setSettPdndTesting, setSettPdndTestResult);

  const handleTestSendConnection = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/send/${env}/test-connection`, env, setSettSendTesting, setSettSendTestResult);

  const handleLoadSendGroups = async (env: 'test' | 'prod') => {
    setSettSendGroupsLoading(env);
    setSettSendGroupsError(prev => ({ ...prev, [env]: null }));
    try {
      // Salva prima le impostazioni correnti: l'endpoint legge baseUrl/apiKey dal DB.
      const saveRes = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!saveRes.ok) {
        const err = (await saveRes.json()) as { message?: string };
        setSettSendGroupsError(prev => ({ ...prev, [env]: `Errore salvataggio: ${err.message ?? saveRes.status}` }));
        return;
      }
      void config.reloadSettings();
      const res = await apiFetch(`/settings/send/${env}/groups`);
      const data = await res.json() as { groups: Array<{ id: string; name: string; description: string }>; error?: string };
      setSettSendGroups(prev => ({ ...prev, [env]: data.groups }));
      if (data.error) setSettSendGroupsError(prev => ({ ...prev, [env]: data.error! }));
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setSettSendGroupsError(prev => ({ ...prev, [env]: errorMessage(err, 'Errore di rete durante il caricamento dei gruppi.') }));
    } finally {
      setSettSendGroupsLoading(null);
    }
  };

  const handleTestInadConnection = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/inad/${env}/test-connection`, env, setSettInadTesting, setSettInadTestResult);

  const handleTestAnprConnection = async (key: AnprPurposeKey) => {
    setSettAnprTesting(key);
    setSettAnprTestResult(null);
    try {
      const saveRes = await apiFetch('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: buildSettingsPayload() }),
      });
      if (!saveRes.ok) {
        const err = (await saveRes.json()) as { message?: string };
        setSettAnprTestResult({ key, ok: false, message: `Errore salvataggio: ${err.message ?? saveRes.status}` });
        return;
      }
      void config.reloadSettings();
      const res = await apiFetch(`/settings/anpr/${key}/test-connection`, { method: 'POST' });
      const data = (await res.json()) as { success: boolean; message: string };
      setSettAnprTestResult({ key, ok: data.success, message: data.message });
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      setSettAnprTestResult({ key, ok: false, message: errorMessage(err, 'Errore di rete durante il test.') });
    } finally {
      setSettAnprTesting(null);
    }
  };

  const handleExtractInad = async () => {
    if (!settInadExtractCf.trim()) return;
    setSettInadExtracting(true);
    setSettInadExtractResult(null);
    try {
      const res = await apiFetch('/settings/inad/prod/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: settInadExtractCf.trim() }),
      });
      const data = await res.json();
      setSettInadExtractResult(data);
    } catch (error) {
      if (error instanceof ApiAuthError) return;
      setSettInadExtractResult({ success: false, message: errorMessage(error, 'Errore di rete') });
    } finally {
      setSettInadExtracting(false);
    }
  };


  const handleTestRegistroImpreseConnection = (env: 'test' | 'prod') =>
    runPdndTest(`/settings/registro-imprese/${env}/test-connection`, env, setSettRegistroImpreseTesting, setSettRegistroImpreseTestResult);

  const handleTestRegistroImpreseDettaglio = async () => {
    if (!settRegistroImpreseDettaglioPiva.trim()) return;
    setSettRegistroImpreseDettaglioLoading(true);
    setSettRegistroImpreseDettaglioResult(null);
    try {
      const res = await apiFetch('/settings/registro-imprese/prod/dettaglio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partitaIva: settRegistroImpreseDettaglioPiva.trim() }),
      });
      const data = await res.json();
      setSettRegistroImpreseDettaglioResult(data);
    } catch (error) {
      if (error instanceof ApiAuthError) return;
      setSettRegistroImpreseDettaglioResult({ success: false, message: errorMessage(error, 'Errore di rete') });
    } finally {
      setSettRegistroImpreseDettaglioLoading(false);
    }
  };

  const fetchEngines = async () => {
    if (!token) return;
    setLoadingEngines(true);
    setEnginesError(null);
    try {
      const res = await apiFetch(`/engines`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setEngines(data.engines || []);
      const stageRes = await apiFetch(`/engines/send/stage-counts`);
      if (stageRes.ok) setSendStageCounts(await stageRes.json());
    } catch (err) {
      setEnginesError(`Errore nel caricamento dei motori: ${errorMessage(err)}`);
    } finally {
      setLoadingEngines(false);
    }
  };

  // Estratto da fetchEngines: la salute coda POSTAL è visibile solo nella tab
  // Motori (mai sulla dashboard) — fetch dedicato, mai dentro il polling
  // dashboard-wide di fetchEngines (3 query aggregate non indicizzate su
  // notification_attempts, inutili se il pannello non è a schermo).
  const fetchPostalQueueHealth = async () => {
    if (!token) return;
    try {
      const res = await apiFetch(`/engines/postal/queue-health`);
      if (res.ok) setPostalQueueHealth(await res.json());
    } catch {
      // silenzioso: pannello secondario, non deve bloccare/segnalare errore sulla tab Motori
    }
    try {
      const res = await apiFetch(`/engines/poste/queue-health`);
      if (res.ok) setPosteQueueHealth(await res.json());
    } catch {
      // silenzioso, come sopra
    }
  };

  const handleEngineAction = async (channel: string, action: 'pause' | 'resume') => {
    if (!token) return;
    setLoadingEngines(true);
    setEnginesError(null);
    try {
      const res = await apiFetch(`/engines/${channel.toLowerCase()}/${action}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || `Errore ${action}`);
      }
      await fetchEngines();
    } catch (err) {
      setEnginesError(`Errore: ${errorMessage(err)}`);
      setLoadingEngines(false);
    }
  };

  const handleReconcileOrphans = async (channel: string) => {
    if (!token) return;
    setLoadingEngines(true);
    setEnginesError(null);
    try {
      const res = await apiFetch(`/engines/${channel.toLowerCase()}/reconcile-orphans`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Errore controllo job orfani');
      }
      await fetchEngines();
      alert(
        data.repaired > 0
          ? `Controllati ${data.checked} attempt in coda: riparati ${data.repaired} job orfani (job BullMQ mancante, es. perso su riavvio Redis). Il motore riprenderà a processarli.`
          : `Controllati ${data.checked} attempt in coda: nessun job orfano trovato.`,
      );
    } catch (err) {
      setEnginesError(`Errore: ${errorMessage(err)}`);
    } finally {
      setLoadingEngines(false);
    }
  };

  const handleViewEngineJobs = async (channel: string, status: 'active' | 'waiting' | 'failed' = engineJobsStatus) => {
    // Riapre sullo stesso canale con lo status scelto (toggle "In corso"/"In
    // attesa"/"Falliti") — mai un default fisso "failed": prima era l'unico
    // stato visibile, impossibile vedere "cosa sta inviando adesso".
    const closing = engineJobsChannel === channel && engineJobsStatus === status;
    if (closing) {
      setEngineJobsChannel(null);
      return;
    }
    setEngineJobsChannel(channel);
    setEngineJobsStatus(status);
    setExpandedJobLogs(null);
    const res = await apiFetch(`/engines/${channel.toLowerCase()}/jobs?status=${status}&limit=50`);
    const data = await res.json();
    setEngineJobs(data.jobs || []);
  };

  const handleViewJobLogs = async (channel: string, jobId: string) => {
    if (expandedJobLogs?.jobId === jobId) {
      setExpandedJobLogs(null);
      return;
    }
    setLoadingJobLogs(true);
    try {
      const res = await apiFetch(`/engines/${channel.toLowerCase()}/jobs/${jobId}/logs`);
      const data = await res.json();
      setExpandedJobLogs({ jobId, logs: data.logs || [] });
    } finally {
      setLoadingJobLogs(false);
    }
  };

  const handleUploadBranding = async (kind: 'logo' | 'favicon', file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch(`/settings/branding/${kind}`, {
      method: 'POST',
      body: form,
    });
    if (res.ok) {
      // Allinea il campo URL/filename al file appena caricato, così un
      // successivo "Salva impostazioni" non sovrascrive l'upload
      const { filename } = (await res.json()) as { filename: string };
      if (kind === 'logo') setSettLogoValue(filename);
      else setSettFaviconValue(filename);
    }
    setSettingsSavedMessage(res.ok
      ? { text: `${kind === 'logo' ? 'Logo' : 'Favicon'} caricato.`, error: false }
      : { text: 'Errore upload.', error: true });
    setTimeout(() => setSettingsSavedMessage(null), 3000);
  };

  const handleSaveMailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMailConfig || !token) return;
    setMailConfigBusyId(editingMailConfig.id || 'new');
    setMailConfigMsg(null);

    const isEdit = !!editingMailConfig.id;

    // UpdateMailConfigDto (backend) vieta esplicitamente la proprietà "type"
    // (non modificabile dopo la creazione) e il ValidationPipe globale ha
    // forbidNonWhitelisted:true: includerla in una PUT causa 400 Bad Request
    // "property type should not exist". Va inviata solo in creazione (POST).
    const payload = {
      ...(isEdit ? {} : { type: editingMailConfig.type }),
      name: editingMailConfig.name,
      host: editingMailConfig.host,
      port: Number(editingMailConfig.port),
      secure: editingMailConfig.secure,
      authEnabled: editingMailConfig.authEnabled,
      username: editingMailConfig.username,
      password: editingMailConfig.password,
      fromAddress: editingMailConfig.fromAddress,
      batchSize: Number(editingMailConfig.batchSize),
      batchIntervalSeconds: Number(editingMailConfig.batchIntervalSeconds),
      isDefault: editingMailConfig.isDefault ?? false,
    };

    try {
      const url = isEdit ? `/mail-configs/${editingMailConfig.id}` : `/mail-configs`;
      const method = isEdit ? 'PUT' : 'POST';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Errore durante il salvataggio');
      }

      setMailConfigMsg({ text: 'Configurazione salvata con successo!', error: false });
      setEditingMailConfig(null);
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleDeleteMailConfig = async (id: string, name: string) => {
    if (!token) return;
    if (!confirm(`Sei sicuro di voler eliminare la configurazione "${name}"?`)) return;

    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Errore durante l\'eliminazione');
      }

      setMailConfigMsg({ text: 'Configurazione eliminata.', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleToggleMailConfigActive = async (id: string, currentActive: boolean) => {
    if (!token) return;
    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !currentActive }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Errore attivazione');
      }

      setMailConfigMsg({ text: !currentActive ? 'Configurazione attivata.' : 'Configurazione disattivata.', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleSetDefaultMailConfig = async (id: string) => {
    if (!token) return;
    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}/default`, {
        method: 'PATCH',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Errore impostazione predefinito');
      }
      setMailConfigMsg({ text: 'Configurazione impostata come predefinita.', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleTestMailConfig = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!token || !mailConfigTestTo) return;
    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: mailConfigTestTo }),
      });

      let errMsg = 'Errore invio email test';
      let isError = false;
      try {
        const data = await res.json();
        if (data.success === false) {
          errMsg = data.message || errMsg;
          isError = true;
        }
      } catch {
        errMsg = `Errore di rete/server (HTTP ${res.status})`;
        isError = true;
      }

      if (!res.ok || isError) {
        throw new Error(errMsg);
      }

      setMailConfigMsg({ text: 'Messaggio di test inviato con successo!', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const fetchPostalAuthorizedUsers = async () => {
    if (!token || role !== 'admin') return;
    try {
      const res = await apiFetch(`/postal-authorized-users`);
      if (res.ok) {
        const data = await res.json();
        setPostalAuthorizedUsers(data.users || []);
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) console.error("Errore caricamento postal-authorized-users:", err);
    }
  };

  const handleAddPostalAuthorizedUser = async () => {
    if (!token || !newPostalAuthorizedUsername.trim()) return;
    setPostalAuthorizedUserBusy(true);
    setPostalAuthorizedUserMsg(null);
    try {
      const res = await apiFetch(`/postal-authorized-users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: newPostalAuthorizedUsername.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Errore aggiunta (HTTP ${res.status})`);
      }
      setPostalAuthorizedUserMsg({ text: 'Utente abilitato.', error: false });
      setNewPostalAuthorizedUsername('');
      fetchPostalAuthorizedUsers();
    } catch (err) {
      setPostalAuthorizedUserMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalAuthorizedUserBusy(false);
    }
  };

  const handleRemovePostalAuthorizedUser = async (id: string, usernameLabel: string) => {
    if (!token || !window.confirm(`Rimuovere "${usernameLabel}" dagli utenti abilitati?`)) return;
    setPostalAuthorizedUserBusy(true);
    setPostalAuthorizedUserMsg(null);
    try {
      const res = await apiFetch(`/postal-authorized-users/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore rimozione (HTTP ${res.status})`);
      }
      setPostalAuthorizedUserMsg({ text: 'Utente rimosso.', error: false });
      fetchPostalAuthorizedUsers();
    } catch (err) {
      setPostalAuthorizedUserMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalAuthorizedUserBusy(false);
    }
  };

  const handleSavePostalProvider = async () => {
    if (!editingPostalProvider || !token) return;
    setPostalProviderBusyId(editingPostalProvider.id || 'new');
    setPostalProviderMsg(null);

    const isEdit = !!editingPostalProvider.id;
    const body: Record<string, unknown> = {
      // UpdatePostalProviderDto (backend) vieta esplicitamente la proprietà "type"
      ...(isEdit ? {} : { type: editingPostalProvider.type }),
      name: editingPostalProvider.name,
      baseUrl: editingPostalProvider.baseUrl,
      username: editingPostalProvider.username,
      password: editingPostalProvider.password,
      group: editingPostalProvider.group,
      centroDiCosto: editingPostalProvider.centroDiCosto,
      mittenteDenominazione1: editingPostalProvider.mittenteDenominazione1,
      mittenteIndirizzo1: editingPostalProvider.mittenteIndirizzo1,
      mittenteCap: editingPostalProvider.mittenteCap,
      mittenteCitta: editingPostalProvider.mittenteCitta,
      mittenteProvincia: editingPostalProvider.mittenteProvincia,
    };

    try {
      const url = isEdit ? `/postal-providers/${editingPostalProvider.id}` : `/postal-providers`;
      const res = await apiFetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore salvataggio (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: 'Provider salvato con successo!', error: false });
      setEditingPostalProvider(null);
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const handleDeletePostalProvider = async (id: string, name: string) => {
    if (!token || !window.confirm(`Eliminare il provider "${name}"?`)) return;
    setPostalProviderBusyId(id);
    setPostalProviderMsg(null);
    try {
      const res = await apiFetch(`/postal-providers/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore eliminazione (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: 'Provider eliminato.', error: false });
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const handleTogglePostalProviderActive = async (id: string, currentActive: boolean) => {
    if (!token) return;
    setPostalProviderBusyId(id);
    setPostalProviderMsg(null);
    try {
      const res = await apiFetch(`/postal-providers/${id}/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !currentActive }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: !currentActive ? 'Provider attivato.' : 'Provider disattivato.', error: false });
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const handleTestPostalProvider = async (id: string) => {
    if (!token) return;
    setPostalProviderBusyId(id);
    setPostalProviderMsg(null);
    try {
      const res = await apiFetch(`/postal-providers/${id}/test`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.message || `Errore test (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: data.message || 'Test riuscito.', error: false });
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const renderPostalProvidersTab = () => {
    const editing = editingPostalProvider;

    return (
      <div className="d-flex flex-column gap-4">
        <div className="form-check form-switch mb-0">
          <input className="form-check-input" type="checkbox" role="switch" id="postal_poste_tracking_enabled"
            checked={settPostalPosteTrackingEnabled} onChange={(e) => setSettPostalPosteTrackingEnabled(e.target.checked)} />
          <label className="form-check-label small fw-semibold" htmlFor="postal_poste_tracking_enabled">
            Verifica consegna su tracking Poste Italiane per le raccomandate che GlobalCom dà come Non consegnate (controllo periodico, max 90 giorni) — salva con "Salva Impostazioni" in fondo alla pagina
          </label>
        </div>
        {settPostalPosteTrackingEnabled && (
          <div className="d-flex flex-wrap gap-3">
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <label className="form-label small fw-semibold" htmlFor="postal_poste_interval">Pausa tra due chiamate a Poste (secondi)</label>
              <input id="postal_poste_interval" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteIntervalSeconds} onChange={(e) => setSettPostalPosteIntervalSeconds(e.target.value)} />
              <div className="form-text small">Poste blocca dopo circa 20 controlli per circa mezz'ora, anche con chiamate distanziate: allungare la pausa non aumenta i controlli al giorno.</div>
            </div>
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <label className="form-label small fw-semibold" htmlFor="postal_poste_cooldown">Pausa quando Poste blocca (minuti)</label>
              <input id="postal_poste_cooldown" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteCooldownMinutes} onChange={(e) => setSettPostalPosteCooldownMinutes(e.target.value)} />
              <div className="form-text small">Raddoppia a ogni nuovo blocco, fino a 4 ore; poi la verifica riprende da sola.</div>
            </div>
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <label className="form-label small fw-semibold" htmlFor="postal_poste_stale">Verifica anche gli invii fermi da (giorni)</label>
              <input id="postal_poste_stale" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteStaleDays} onChange={(e) => setSettPostalPosteStaleDays(e.target.value)} />
              <div className="form-text small">Oltre ai Non consegnati: invii che GlobalCom non dà consegnati e non aggiorna da questi giorni.</div>
            </div>
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <label className="form-label small fw-semibold" htmlFor="postal_poste_recheck">Ricontrolla ogni (giorni)</label>
              <input id="postal_poste_recheck" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteRecheckDays} onChange={(e) => setSettPostalPosteRecheckDays(e.target.value)} />
              <div className="form-text small">Raccomandate ancora senza esito. Poste regge circa 950 controlli al giorno: se le raccomandate in verifica sono di più, aumenta i giorni.</div>
            </div>
          </div>
        )}
        {postalProviderMsg && (
          <div className={`alert ${postalProviderMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-0`}>
            {postalProviderMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
            <div>{postalProviderMsg.text}</div>
          </div>
        )}

        {!editing && (
          <div>
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="mb-0 text-dark fw-bold small text-uppercase tracking-wider">
                Provider Postalizzazione ({postalProviders.length})
              </h5>
              <button
                type="button"
                className="btn btn-sm btn-primary px-3 d-flex align-items-center gap-1"
                onClick={() => setEditingPostalProvider({ ...EMPTY_POSTAL_PROVIDER })}
              >
                <Plus /> Nuovo Provider
              </button>
            </div>

            {postalProviders.length === 0 ? (
              <div className="text-center py-4 border rounded bg-white text-muted">
                <Truck size={24} className="mb-2 text-secondary" />
                <p className="mb-0">Nessun provider di postalizzazione configurato.</p>
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                {postalProviders.map((p) => (
                  <div key={p.id} className={`card border shadow-sm ${p.active ? 'border-success' : 'border-light'}`}>
                    <div className="card-body p-3">
                      <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
                        <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0 }}>
                          <div className={`rounded-circle d-flex align-items-center justify-content-center text-white flex-shrink-0 ${p.active ? 'bg-success' : 'bg-secondary'}`} style={{ width: 40, height: 40 }}>
                            <Truck />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div className="fw-bold text-dark d-flex align-items-center gap-2">
                              {p.name}
                              <span className="badge bg-info" style={{ fontSize: '0.65rem' }}>GlobalCom</span>
                              <span className={`badge ${p.active ? 'bg-success' : 'bg-secondary'}`} style={{ fontSize: '0.65rem' }}>
                                {p.active ? 'Attivo' : 'Inattivo'}
                              </span>
                            </div>
                            <div className="text-muted small mt-1">
                              <Server className="me-1" size={14} />
                              <code>{p.baseUrl}</code>
                            </div>
                            <div className="text-muted small mt-1">
                              <User className="me-1" size={14} />
                              {p.username} / {p.group || '(nessun gruppo)'}
                              {p.testedAt && (
                                <span className="ms-3 text-success">
                                  <CheckCircle2 className="me-1" size={14} />
                                  Testato il {new Date(p.testedAt).toLocaleDateString('it-IT')}
                                </span>
                              )}
                            </div>
                            {p.testedAt && (
                              <div className="mt-2">
                                <div className="small text-muted fw-semibold mb-1">Tipologie abilitate ({p.enabledServiceTypes.length}):</div>
                                <div className="d-flex flex-wrap gap-1">
                                  {p.enabledServiceTypes.length === 0 && <span className="text-muted small fst-italic">nessuna</span>}
                                  {p.enabledServiceTypes.map((st) => (
                                    <span key={st} className="badge bg-light text-dark border" style={{ fontSize: '0.65rem' }}>{st}</span>
                                  ))}
                                </div>
                                {p.contratti.length > 0 && (
                                  <div className="mt-2">
                                    <div className="small text-muted fw-semibold mb-1">Contratti disponibili ({p.contratti.length}):</div>
                                    <ul className="small mb-0 ps-3">
                                      {p.contratti.map((c) => (
                                        <li key={c.codiceContratto}>
                                          <code>{c.codiceContratto}</code> — {c.descrizione} <span className="text-muted">({c.tipologia})</span>
                                          {c.estero
                                            ? <span className="badge bg-success-subtle text-success-emphasis border border-success-subtle ms-1">Estero abilitato</span>
                                            : <span className="badge bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle ms-1">Solo Italia</span>}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="d-flex flex-column gap-2 flex-shrink-0">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                            onClick={() => handleTestPostalProvider(p.id)}
                            disabled={postalProviderBusyId === p.id}
                          >
                            <TestTube /> {postalProviderBusyId === p.id ? 'Test in corso…' : 'Test'}
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${p.active ? 'btn-outline-success' : 'btn-outline-secondary'} d-flex align-items-center gap-1`}
                            onClick={() => handleTogglePostalProviderActive(p.id, p.active)}
                            disabled={postalProviderBusyId === p.id || (!p.active && !p.testedAt)}
                            title={!p.active && !p.testedAt ? 'Esegui prima il Test' : undefined}
                          >
                            {p.active ? <ToggleRight /> : <ToggleLeft />}
                            {p.active ? 'Disattiva' : 'Attiva'}
                          </button>
                          <div className="d-flex gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary px-2"
                              onClick={() => setEditingPostalProvider(p)}
                              title="Modifica"
                            >
                              <Pencil className="me-1" size={14} />Modifica
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger px-2"
                              onClick={() => handleDeletePostalProvider(p.id, p.name)}
                              disabled={postalProviderBusyId === p.id}
                              title="Elimina"
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="card border shadow-sm">
          <div className="card-body p-3">
            {postalAuthorizedUserMsg && (
              <div className={`alert ${postalAuthorizedUserMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-3`}>
                {postalAuthorizedUserMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
                <div>{postalAuthorizedUserMsg.text}</div>
              </div>
            )}
            <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-3 d-flex align-items-center gap-2">
              <Users size={18} /> Utenti abilitati all'invio Postalizzazione ({postalAuthorizedUsers.length})
            </h5>
            <p className="text-muted small mb-3">
              Gli amministratori possono sempre avviare campagne POSTAL. Aggiungi qui gli operatori
              'user' a cui vuoi consentire l'avvio di invii Postalizzazione.
            </p>
            <div className="d-flex gap-2 mb-3">
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Username operatore (es. mario.rossi)"
                value={newPostalAuthorizedUsername}
                onChange={(e) => setNewPostalAuthorizedUsername(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary d-flex align-items-center gap-1 text-nowrap"
                disabled={postalAuthorizedUserBusy || !newPostalAuthorizedUsername.trim()}
                onClick={() => handleAddPostalAuthorizedUser()}
              >
                <Plus size={16} /> Aggiungi
              </button>
            </div>
            {postalAuthorizedUsers.length === 0 ? (
              <div className="text-center py-3 border rounded bg-white text-muted small">
                Nessun utente abilitato oltre agli amministratori.
              </div>
            ) : (
              <table className="table table-sm mb-0">
                <thead>
                  <tr>
                    <th>Utente</th>
                    <th>Aggiunto da</th>
                    <th>Data</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {postalAuthorizedUsers.map((u) => (
                    <tr key={u.id}>
                      <td>{u.username}</td>
                      <td>{u.addedByDisplayName || u.addedBy}</td>
                      <td>{new Date(u.createdAt).toLocaleDateString('it-IT')}</td>
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          disabled={postalAuthorizedUserBusy}
                          onClick={() => handleRemovePostalAuthorizedUser(u.id, u.username)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {editing && (
          // <div>, non <form>: questo pannello vive dentro la <form> generale
          // di Impostazioni (handleSaveSettings) — una <form> annidata è HTML
          // non valido e il browser instrada il submit su quella esterna
          // (bug reale: "Salva" riportava alla home invece di salvare il
          // provider). Submit gestito esplicitamente sul click del bottone.
          <div className="border rounded bg-white p-4 shadow-sm">
            <h5 className="text-dark fw-bold mb-4">
              {editing.id ? 'Modifica Provider' : 'Nuovo Provider'}
            </h5>

            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label small fw-bold">Tipo Provider</label>
                <select className="form-select form-select-sm" value={editing.type} disabled>
                  <option value="GLOBALCOM">GlobalCom</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-bold">Nome Configurazione</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  required
                  placeholder="Es. GlobalCom Ente"
                  value={editing.name || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, name: e.target.value })}
                />
              </div>

              <div className="col-md-8">
                <label className="form-label small fw-bold">URL Web Service (WSDL)</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  required
                  placeholder="https://<comune>.corrispondenzadigitale.it/gbcweb/GBCWebservice.asmx"
                  value={editing.baseUrl || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, baseUrl: e.target.value })}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small fw-bold">Centro di Costo</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={editing.centroDiCosto || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, centroDiCosto: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="form-label small fw-bold">Utente</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  required
                  value={editing.username || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, username: e.target.value })}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small fw-bold">Password</label>
                <input
                  type="password"
                  className="form-control form-control-sm"
                  placeholder={editing.id ? '••••••••' : ''}
                  value={editing.password || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, password: e.target.value })}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small fw-bold">Gruppo</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="<DEFAULT> se utenza spare"
                  value={editing.group || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, group: e.target.value })}
                />
              </div>

              <div className="col-12"><hr /><span className="small text-muted fw-bold">Mittente (opzionale — vuoto = mittente predefinito utenza GlobalCom)</span></div>
              <div className="col-md-6">
                <label className="form-label small text-dark">Denominazione</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={editing.mittenteDenominazione1 || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, mittenteDenominazione1: e.target.value })}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label small text-dark">Indirizzo</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={editing.mittenteIndirizzo1 || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, mittenteIndirizzo1: e.target.value })}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small text-dark">CAP</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={editing.mittenteCap || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, mittenteCap: e.target.value })}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small text-dark">Città</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  value={editing.mittenteCitta || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, mittenteCitta: e.target.value })}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small text-dark">Provincia</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  maxLength={2}
                  value={editing.mittenteProvincia || ''}
                  onChange={(e) => setEditingPostalProvider({ ...editing, mittenteProvincia: e.target.value.toUpperCase() })}
                />
              </div>

              <div className="col-12 form-text small text-muted">
                Dopo il salvataggio, esegui il <strong>Test</strong> dalla lista: verifica le credenziali e scopre automaticamente le tipologie di invio e i codici contratto abilitati per questa utenza (nessuna spedizione reale).
              </div>
            </div>

            <div className="d-flex gap-2 mt-4 pt-3 border-top">
              <button
                type="button"
                className="btn btn-primary"
                disabled={postalProviderBusyId === (editing.id || 'new') || !editing.name || !editing.baseUrl || !editing.username}
                onClick={() => handleSavePostalProvider()}
              >
                {postalProviderBusyId === (editing.id || 'new') ? 'Salvataggio…' : 'Salva'}
              </button>
              <button type="button" className="btn btn-outline-secondary" onClick={() => setEditingPostalProvider(null)}>
                Annulla
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const fetchExternalClients = async () => {
    if (!token) return;
    setExternalClientsLoading(true);
    try {
      const res = await apiFetch(`/external-clients`);
      if (res.ok) {
        setExternalClients(await res.json());
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) console.error("Errore caricamento external-clients:", err);
    } finally {
      setExternalClientsLoading(false);
    }
  };

  useEffect(() => {
    if (token && activeSettingsTab === 'external-api') {
      fetchExternalClients();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeSettingsTab]);

  const handleCreateExternalClient = async () => {
    if (!token || !newExternalClientName.trim()) return;
    setExternalClientBusyId('new');
    setExternalClientMsg(null);
    try {
      const res = await apiFetch(`/external-clients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newExternalClientName.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore creazione (HTTP ${res.status})`);
      }
      const { client, apiKeyPlain } = await res.json();
      setRevealedApiKey({ clientId: client.id, key: apiKeyPlain });
      setNewExternalClientName('');
      setExternalClientMsg({ text: 'Client creato con successo.', error: false });
      fetchExternalClients();
    } catch (err) {
      setExternalClientMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setExternalClientBusyId(null);
    }
  };

  const handleRegenerateExternalClientKey = async (id: string) => {
    if (!token) return;
    setExternalClientBusyId(id);
    setExternalClientMsg(null);
    try {
      const res = await apiFetch(`/external-clients/${id}/regenerate-key`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore rigenerazione (HTTP ${res.status})`);
      }
      const { apiKeyPlain } = await res.json();
      setRevealedApiKey({ clientId: id, key: apiKeyPlain });
      fetchExternalClients();
    } catch (err) {
      setExternalClientMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setExternalClientBusyId(null);
    }
  };

  const handleRevokeExternalClient = async (id: string, name: string) => {
    if (!token || !window.confirm(`Revocare l'accesso del client "${name}"? La chiave attuale smetterà di funzionare.`)) return;
    setExternalClientBusyId(id);
    setExternalClientMsg(null);
    try {
      const res = await apiFetch(`/external-clients/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore revoca (HTTP ${res.status})`);
      }
      if (revealedApiKey?.clientId === id) setRevealedApiKey(null);
      setExternalClientMsg({ text: 'Client revocato.', error: false });
      fetchExternalClients();
    } catch (err) {
      setExternalClientMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setExternalClientBusyId(null);
    }
  };

  const renderExternalClientsTab = () => {
    return (
      <div className="d-flex flex-column gap-4">
        {externalClientMsg && (
          <div className={`alert ${externalClientMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-0`}>
            {externalClientMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
            <div>{externalClientMsg.text}</div>
          </div>
        )}

        {revealedApiKey && (
          <div className="alert alert-warning mb-0">
            <div className="fw-bold mb-1 d-flex align-items-center gap-2"><AlertTriangle size={16} /> API key generata — copiala ora, non sarà più mostrata</div>
            <code className="d-block mt-2 p-2 bg-white border rounded" style={{ wordBreak: 'break-all' }}>{revealedApiKey.key}</code>
            <div className="d-flex gap-2 mt-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                onClick={() => navigator.clipboard.writeText(revealedApiKey.key)}
              >
                <Copy size={14} /> Copia
              </button>
              <button type="button" className="btn btn-sm btn-link" onClick={() => setRevealedApiKey(null)}>
                Chiudi
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="mb-0 text-dark fw-bold small text-uppercase tracking-wider">
              Client API Esterni ({externalClients.length})
            </h5>
          </div>

          <div className="d-flex gap-2 mb-3">
            <input
              type="text"
              className="form-control"
              placeholder="Nome client (es. Sistema Tributi)"
              value={newExternalClientName}
              onChange={(e) => setNewExternalClientName(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm btn-primary px-3 d-flex align-items-center gap-1 flex-shrink-0"
              onClick={() => handleCreateExternalClient()}
              disabled={!newExternalClientName.trim() || externalClientBusyId === 'new'}
            >
              <Plus /> {externalClientBusyId === 'new' ? 'Creazione…' : 'Nuovo client'}
            </button>
          </div>

          {externalClientsLoading ? (
            <div className="text-center py-4 text-muted">
              <Loader2 className="mb-2 animate-spin" size={24} />
              <p className="mb-0">Caricamento...</p>
            </div>
          ) : externalClients.length === 0 ? (
            <div className="text-center py-4 border rounded bg-white text-muted">
              <Lock size={24} className="mb-2 text-secondary" />
              <p className="mb-0">Nessun client API esterno configurato.</p>
            </div>
          ) : (
            <div className="d-flex flex-column gap-3">
              {externalClients.map((c) => (
                <div key={c.id} className={`card border shadow-sm ${c.active ? 'border-success' : 'border-light'}`}>
                  <div className="card-body p-3">
                    <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
                      <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0 }}>
                        <div className={`rounded-circle d-flex align-items-center justify-content-center text-white flex-shrink-0 ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ width: 40, height: 40 }}>
                          <Lock />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="fw-bold text-dark d-flex align-items-center gap-2">
                            {c.name}
                            <span className={`badge ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ fontSize: '0.65rem' }}>
                              {c.active ? 'Attivo' : 'Revocato'}
                            </span>
                          </div>
                          <div className="text-muted small mt-1">
                            Creato il {new Date(c.createdAt).toLocaleString('it-IT')}
                          </div>
                          <div className="text-muted small mt-1">
                            Ultimo utilizzo: {c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleString('it-IT') : 'mai'}
                          </div>
                        </div>
                      </div>

                      <div className="d-flex flex-column gap-2 flex-shrink-0">
                        {c.active && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                            onClick={() => handleRegenerateExternalClientKey(c.id)}
                            disabled={externalClientBusyId === c.id}
                          >
                            <RefreshCw size={14} /> {externalClientBusyId === c.id ? 'Rigenerazione…' : 'Rigenera key'}
                          </button>
                        )}
                        {c.active && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                            onClick={() => handleRevokeExternalClient(c.id, c.name)}
                            disabled={externalClientBusyId === c.id}
                          >
                            <Trash2 size={14} /> Revoca
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderMailConfigTab = (type: 'EMAIL' | 'PEC') => {
    const list = mailConfigs.filter((c) => c.type === type);
    const label = channelLabel(type);
    const editing = editingMailConfig && editingMailConfig.type === type ? editingMailConfig : null;

    return (
      <div className="d-flex flex-column gap-4">
        {mailConfigMsg && (
          <div className={`alert ${mailConfigMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-0`}>
            {mailConfigMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
            <div>{mailConfigMsg.text}</div>
          </div>
        )}

        {!editing && (
          <div>
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h5 className="mb-0 text-dark fw-bold small text-uppercase tracking-wider">
                Server {label} Configurati ({list.length})
              </h5>
              <button
                type="button"
                className="btn btn-sm btn-primary px-3 d-flex align-items-center gap-1"
                onClick={() => setEditingMailConfig({ ...EMPTY_MAIL_CONFIG, type })}
              >
                <Plus /> Nuovo Server {label}
              </button>
            </div>

            {list.length === 0 ? (
              <div className="text-center py-4 border rounded bg-white text-muted">
                <Server size={24} className="mb-2 text-secondary" />
                <p className="mb-0">Nessun server {label} configurato.</p>
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                {list.map((c) => (
                  <div key={c.id} className={`card border shadow-sm ${c.active ? 'border-success' : 'border-light'}`}>
                    <div className="card-body p-3">
                      <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
                        {/* Left: Info */}
                        <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0 }}>
                          <div className={`rounded-circle d-flex align-items-center justify-content-center text-white flex-shrink-0 ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ width: 40, height: 40 }}>
                            {type === 'EMAIL' ? <Mail /> : <MailOpen />}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div className="fw-bold text-dark d-flex align-items-center gap-2">
                              {c.name}
                              {c.secure && <span className="badge bg-info" style={{ fontSize: '0.65rem' }}>SSL/TLS</span>}
                              <span className={`badge ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ fontSize: '0.65rem' }}>
                                {c.active ? 'Attivo' : 'Inattivo'}
                              </span>
                              {c.isDefault && <span className="badge bg-primary" style={{ fontSize: '0.65rem' }}>Predefinito</span>}
                            </div>
                            <div className="text-muted small mt-1">
                              <Server className="me-1" size={14} />
                              <code>{c.host}:{c.port}</code>
                              <span className="mx-2">&middot;</span>
                              <AtSign className="me-1" size={14} />
                              {c.fromAddress}
                            </div>
                            <div className="text-muted small mt-1">
                              <Gauge className="me-1" size={14} />
                              {c.batchSize} invii / {c.batchIntervalSeconds}s
                              {c.testedAt && (
                                <span className="ms-3 text-success">
                                  <CheckCircle2 className="me-1" size={14} />
                                  Testato il {new Date(c.testedAt).toLocaleDateString('it-IT')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Actions */}
                        <div className="d-flex flex-column gap-2 flex-shrink-0">
                          {!c.isDefault && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1"
                              onClick={() => handleSetDefaultMailConfig(c.id)}
                              disabled={mailConfigBusyId === c.id}
                              title="Imposta come predefinito"
                            >
                              <Star size={14} /> Predefinito
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn btn-sm ${c.active ? 'btn-outline-success' : 'btn-outline-secondary'} d-flex align-items-center gap-1`}
                            onClick={() => handleToggleMailConfigActive(c.id, c.active)}
                            disabled={mailConfigBusyId === c.id}
                          >
                            {c.active ? <ToggleRight /> : <ToggleLeft />}
                            {c.active ? 'Disattiva' : 'Attiva'}
                          </button>
                          <div className="d-flex gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary px-2"
                              onClick={() => setEditingMailConfig(c)}
                              title="Modifica"
                            >
                              <Pencil className="me-1" size={14} />Modifica
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger px-2"
                              onClick={() => handleDeleteMailConfig(c.id, c.name)}
                              disabled={mailConfigBusyId === c.id}
                              title="Elimina"
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Test row */}
                      <div className="mt-3 pt-2 border-top">
                        <form onSubmit={(e) => handleTestMailConfig(e, c.id)} className="d-flex align-items-center gap-2">
                          <span className="text-muted small fw-semibold">Test invio:</span>
                          <input
                            type="email"
                            className="form-control form-control-sm"
                            placeholder="destinatario@test.it"
                            required
                            value={mailConfigTestTo}
                            onChange={(e) => setMailConfigTestTo(e.target.value)}
                            style={{ maxWidth: 220 }}
                          />
                          <button
                            type="submit"
                            className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                            disabled={mailConfigBusyId === c.id || !mailConfigTestTo}
                          >
                            <Send /> Invia Test
                          </button>
                        </form>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}



        {editing && (
          <form onSubmit={handleSaveMailConfig} className="border rounded bg-white p-4 shadow-sm">
            <h5 className="text-dark fw-bold mb-4">
              {editing.id ? `Modifica Server ${label}` : `Nuovo Server ${label}`}
            </h5>

            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label small fw-bold">Nome Configurazione</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  required
                  placeholder="Es. SMTP Istituzionale"
                  value={editing.name || ''}
                  onChange={(e) => setEditingMailConfig({ ...editing, name: e.target.value })}
                />
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-bold">Mittente (From Address)</label>
                <input
                  type="email"
                  className="form-control form-control-sm"
                  required
                  placeholder="noreply@ente.it"
                  value={editing.fromAddress || ''}
                  onChange={(e) => setEditingMailConfig({ ...editing, fromAddress: e.target.value })}
                />
              </div>

              <div className="col-md-8">
                <label className="form-label small fw-bold">Host Server</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  required
                  placeholder="smtp.ente.it"
                  value={editing.host || ''}
                  onChange={(e) => setEditingMailConfig({ ...editing, host: e.target.value })}
                />
              </div>

              <div className="col-md-4">
                <label className="form-label small fw-bold">Porta</label>
                <input
                  type="number"
                  className="form-control form-control-sm"
                  required
                  value={editing.port || 587}
                  onChange={(e) => setEditingMailConfig({ ...editing, port: Number(e.target.value) })}
                />
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-semibold text-muted">Username Autenticazione</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Username (se richiesto)"
                  value={editing.username || ''}
                  onChange={(e) => setEditingMailConfig({ ...editing, username: e.target.value })}
                />
              </div>

              <div className="col-md-6">
                <label className="form-label small fw-semibold text-muted">Password Autenticazione</label>
                <input
                  type="password"
                  className="form-control form-control-sm"
                  placeholder={editing.id ? '••••••••' : 'Password (se richiesta)'}
                  value={editing.password || ''}
                  onChange={(e) => setEditingMailConfig({ ...editing, password: e.target.value })}
                />
              </div>

              <div className="col-md-6">
                <div className="form-check mt-2">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    id="chkSecure"
                    checked={editing.secure || false}
                    onChange={(e) => setEditingMailConfig({ ...editing, secure: e.target.checked })}
                  />
                  <label className="form-check-label small" htmlFor="chkSecure">
                    Connessione sicura (SSL/TLS implicito)
                  </label>
                </div>
              </div>

              <div className="col-md-6">
                <div className="form-check mt-2">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    id="chkAuth"
                    checked={editing.authEnabled ?? true}
                    onChange={(e) => setEditingMailConfig({ ...editing, authEnabled: e.target.checked })}
                  />
                  <label className="form-check-label small" htmlFor="chkAuth">
                    Abilita Autenticazione
                  </label>
                </div>
              </div>

              <div className="col-md-6">
                <div className="form-check mt-2">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    id="chkMailDefault"
                    checked={editing.isDefault ?? false}
                    onChange={(e) => setEditingMailConfig({ ...editing, isDefault: e.target.checked })}
                  />
                  <label className="form-check-label small" htmlFor="chkMailDefault">
                    Imposta come predefinito per {label}
                  </label>
                </div>
              </div>

              <div className="col-12 border-top pt-3 mt-4">
                <h6 className="text-secondary fw-semibold small text-uppercase mb-3">Limiti di Invio (Throttling)</h6>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label small">Dimensione Batch (Max Messaggi)</label>
                    <input
                      type="number"
                      className="form-control form-control-sm"
                      required
                      min={1}
                      value={editing.batchSize || 100}
                      onChange={(e) => setEditingMailConfig({ ...editing, batchSize: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small">Finestra Temporale (Secondi)</label>
                    <input
                      type="number"
                      className="form-control form-control-sm"
                      required
                      min={1}
                      value={editing.batchIntervalSeconds || 60}
                      onChange={(e) => setEditingMailConfig({ ...editing, batchIntervalSeconds: Number(e.target.value) })}
                    />
                  </div>
                </div>
              </div>

              <div className="col-12 d-flex justify-content-end gap-2 mt-4">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary px-3"
                  onClick={() => setEditingMailConfig(null)}
                  disabled={mailConfigBusyId !== null}
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="btn btn-sm btn-primary px-4"
                  disabled={mailConfigBusyId !== null}
                >
                  {mailConfigBusyId !== null ? (
                    <><Loader2 className="icon-spin me-1" size={16} />Salvataggio...</>
                  ) : (
                    'Salva'
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  };


  const recipientsActiveFilterCount = [
    recipientsStatusFilter,
    recipientsDeliveryStatusFilter,
    recipientsPostalDeliveryStatusFilter,
    recipientsDownloadFilter,
    recipientsDownloadChannelFilter,
    recipientsResentFilter,
  ].filter(Boolean).length + (recipientsTagsFilter.length > 0 ? 1 : 0);

  const handleResetRecipientFilters = () => {
    setRecipientsStatusFilter('');
    setRecipientsDeliveryStatusFilter('');
    setRecipientsPostalDeliveryStatusFilter('');
    setRecipientsTagsFilter([]);
    setRecipientsDownloadFilter('');
    setRecipientsDownloadChannelFilter('');
    setRecipientsResentFilter('');
    setRecipientsPageNum(1);
    if (selectedCampaignId) {
      fetchRecipientsPage(selectedCampaignId, 1, recipientsSearch, '', '', [], '', '', recipientsSortBy, recipientsSortDir, '');
    }
  };

  const handleExportDownloadReport = async () => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-download-report.csv`);
      if (!res.ok) {
        alert('Errore durante il download del report');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `report_download_campagna_${campaign.id.slice(0, 8)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      alert('Errore durante il download del report');
    }
  };

  const handleExportSendReport = async (variant: 'attuale' | 'storico') => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-send-report-${variant}.csv`);
      if (!res.ok) {
        alert('Errore durante il download del report');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `report_send_${variant}_campagna_${campaign.id.slice(0, 8)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      alert('Errore durante il download del report');
    }
  };

  const handleExportPostalReport = async (variant: 'attuale' | 'storico') => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-postal-report-${variant}.csv`);
      if (!res.ok) {
        alert('Errore durante il download del report');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `report_postal_${variant}_campagna_${campaign.id.slice(0, 8)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      alert('Errore durante il download del report');
    }
  };

  const resetOcrImport = () => {
    setOcrImportCsv(null);
    setOcrImportCols({ cf: -1, ocr: -1 });
    setOcrImportPreview(null);
    setOcrImportDone(false);
    setOcrImportOverwrite(false);
  };

  const handleOcrImportFile = async (file: File | undefined) => {
    resetOcrImport();
    if (!file) return;
    const csv = parseOcrCsv(await file.text());
    setOcrImportCsv(csv);
    setOcrImportCols(guessOcrColumns(csv.headers));
  };

  const handleOcrImportRun = async (dryRun: boolean) => {
    if (!campaign || !ocrImportCsv || ocrImportCols.cf < 0 || ocrImportCols.ocr < 0) return;
    const sovrascritti = ocrImportPreview?.sovrascritti ?? 0;
    if (!dryRun && ocrImportOverwrite && sovrascritti > 0
      && !confirm(`Verrà sostituito l'OCR già presente su ${sovrascritti} destinatari con quello del CSV. Procedere?`)) return;
    setOcrImportBusy(true);
    if (!dryRun) ocrImportWritingRef.current = true;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/maggioli-ocr-import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairs: ocrPairs(ocrImportCsv, ocrImportCols.cf, ocrImportCols.ocr), dryRun, overwrite: ocrImportOverwrite }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        alert(data?.message || 'Errore durante l\'abbinamento OCR');
        return;
      }
      setOcrImportPreview(data);
      if (!dryRun) {
        setOcrImportDone(true);
        fetchMaggioliSummary(campaign.id);
      }
    } catch {
      alert('Errore durante l\'abbinamento OCR');
    } finally {
      if (!dryRun) ocrImportWritingRef.current = false;
      setOcrImportBusy(false);
    }
  };

  // Anteprima automatica: ricalcolata a ogni cambio di file, colonne o
  // "Sovrascrivi" (selettori disabilitati durante la richiesta: niente
  // risposte fuori ordine).
  useEffect(() => {
    if (!ocrImportOpen || ocrImportDone || !ocrImportCsv || ocrImportCols.cf < 0 || ocrImportCols.ocr < 0) return;
    void handleOcrImportRun(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ocrImportOpen, ocrImportDone, ocrImportCsv, ocrImportCols.cf, ocrImportCols.ocr, ocrImportOverwrite]);

  const handleExportMaggioli = async (variant: 'notifiche' | 'mancate') => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-maggioli-${variant}.txt`);
      if (!res.ok) {
        alert('Errore durante l\'esportazione per Maggioli');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `maggioli_${variant === 'mancate' ? 'mancate_notifiche' : 'notifiche'}_${campaign.id.slice(0, 8)}.txt`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      alert('Errore durante l\'esportazione per Maggioli');
    }
  };

  const handlePosteCheckCampaign = async () => {
    if (!campaign) return;
    const campaignId = campaign.id;
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/postal/poste-check`, { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || "Errore durante l'avvio della verifica su Poste.");
        return;
      }
      const { total } = await res.json();
      if (total === 0) {
        alert('Nessuna notifica Non consegnata da verificare su Poste.');
        return;
      }
      // Il polling dell'avanzamento lo fa l'useEffect legato a selectedCampaignId.
      setPosteRun({ campaignId, running: true, total, done: 0, delivered: 0, returned: 0, errors: 0, remaining: total });
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert("Errore durante l'avvio della verifica su Poste.");
    }
  };

  const handleResetPostalErrorsForRecheck = async () => {
    if (!campaign) return;
    setPostalErrorsResetting(true);
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/postal/reset-errors-for-recheck`, { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || 'Errore durante il reset dello stato GlobalCom.');
        return;
      }
      const data = await res.json();
      alert(data.resetCount > 0
        ? `${data.resetCount} raccomandate resettate — il ricontrollo automatico le riprende entro un minuto.`
        : 'Nessuna raccomandata in Errore con IDPRO da ricontrollare.');
      fetchCampaignDetail(campaign.id);
      fetchRecipientsPage(campaign.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante il reset dello stato GlobalCom.');
    } finally {
      setPostalErrorsResetting(false);
    }
  };

  const parseCsvFile = (
    file: File,
    hasHeaders: boolean,
    pendingMappingOverride?: typeof wizMapping | null,
    pendingAttachmentsOverride?: Array<{ key: string; label: string }> | null,
    pendingPhysicalAddressOverride?: PhysicalAddressConfigColumns | null
  ): Promise<string[]> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        resolve(applyCsvText(
          event.target?.result as string,
          hasHeaders,
          pendingMappingOverride,
          pendingAttachmentsOverride,
          pendingPhysicalAddressOverride,
        ));
      };
      reader.onerror = () => resolve([]);
      reader.readAsText(file);
    });
  };

  const handleWizCsvChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setWizCsvFile(file);
    parseCsvFile(file, wizCsvHasHeaders);
  };

  const handleWizMappingChange = (field: string, value: string) => {
    setWizMapping(prev => ({ ...prev, [field]: value }));
  };

  const runWizAnprCheck = async () => {
    if (!isValidCfOrPiva(singleCf)) {
      alert('Codice Fiscale/P.IVA non valido: 16 caratteri alfanumerici o 11 cifre.');
      return;
    }
    setSingleAnprLoading(true);
    try {
      const res = await apiFetch('/domicilio/cerca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: singleCf }),
      });
      const data = await res.json();
      setSingleAnprCheckedCf(singleCf);

      // Partita IVA: risposta con `registroImprese` invece di `anpr`/`inad`/`appIo`
      // (vedi DomicilioService.cercaDomicilio) — persona giuridica, ramo separato.
      if (data?.registroImprese) {
        const ri = data.registroImprese;
        if (ri.success && ri.found) {
          if (ri.denominazione) {
            setSingleSurname(ri.denominazione);
            if (wizManualRows.length === 0) setWizName(`Invio singolo a ${ri.denominazione}`);
          }
          const sedeIndirizzo = ri.data?.sede?.indirizzo;
          if (sedeIndirizzo) {
            const via = [sedeIndirizzo.toponimo, sedeIndirizzo.via].filter(Boolean).join(' ');
            setSingleAddress([via, sedeIndirizzo.nCivico].filter(Boolean).join(', '));
            setSingleMunicipality(sedeIndirizzo.comune || '');
            setSingleZip(sedeIndirizzo.cap || '');
            setSingleProvince(sedeIndirizzo.provincia || '');
            setSingleCountry('Italia');
          }
          const pecFound = Boolean(ri.pec);
          setSingleInadForced(pecFound);
          setSingleInadAddress(pecFound ? ri.pec : '');
          setSingleRegistroImpreseNoPec(!pecFound);
          if (pecFound) {
            setWizChannel('PEC');
            setSinglePec(ri.pec);
            setWizPaymentEnabled(false);
          }
        } else {
          setSingleRegistroImpreseNoPec(false);
        }
        // App IO non si applica a una Partita IVA (n/a, vedi matrice canali).
        setSingleAppIoActive(false);
        setWizAppIoMode('none');
        return;
      }

      const g = data?.anpr?.generalita;
      if (data?.anpr?.success && data?.anpr?.found && g) {
        if (g.cognome) setSingleSurname(g.cognome);
        if (g.nome) setSingleFirstName(g.nome);
        const nomeCompleto = [g.cognome, g.nome].filter(Boolean).join(' ');
        if (nomeCompleto && wizManualRows.length === 0) setWizName(`Invio singolo a ${nomeCompleto}`);
      }

      const residenza = data?.anpr?.residenza?.[0];
      if (data?.anpr?.success && data?.anpr?.found && residenza?.indirizzo) {
        const ind = residenza.indirizzo;
        const via = [ind.toponimo?.specie, ind.toponimo?.denominazioneToponimo].filter(Boolean).join(' ');
        const civico = [ind.numeroCivico?.numero, ind.numeroCivico?.lettera].filter(Boolean).join('');
        setSingleAddress([via, civico].filter(Boolean).join(', '));
        setSingleMunicipality(ind.comune?.nomeComune || '');
        setSingleZip(ind.cap || '');
        setSingleProvince(ind.comune?.siglaProvinciaIstat || '');
        setSingleCountry('Italia');
      } else if (data?.anpr?.success && data?.anpr?.found && residenza?.localitaEstera?.indirizzoEstero) {
        const ind = residenza.localitaEstera.indirizzoEstero;
        const via = [ind.toponimo?.denominazione, ind.toponimo?.numeroCivico].filter(Boolean).join(' ');
        const paeseRaw = ind.localita?.descrizioneStato || '';
        const matched = paeseRaw ? matchCountry(paeseRaw) : null;
        setSingleAddress(via);
        setSingleMunicipality(ind.localita?.descrizioneLocalita || '');
        setSingleZip(ind.cap || '');
        setSingleProvince('');
        setSingleCountry(matched || paeseRaw || 'Italia');
      } else {
        // Nessun indirizzo (domestico o AIRE) trovato per questo CF: azzera
        // singleCountry, altrimenti resta al valore di un CF precedente
        // controllato nella stessa sessione del form, facendo scattare
        // falsamente il badge "Compilato da AIRE" (singleAnprCheckedCf
        // viene comunque aggiornato al CF corrente sopra).
        setSingleCountry('Italia');
      }

      const inadFound = Boolean(data?.inad?.success && data?.inad?.found && (data?.inad?.digitalAddress?.length ?? 0) > 0);
      const appIoActiveNow = Boolean(data?.appIo?.success && data?.appIo?.active);
      setSingleInadForced(inadFound);
      setSingleInadAddress(inadFound ? data.inad.digitalAddress[0].digitalAddress : '');
      if (inadFound) {
        setWizChannel('PEC');
        setSinglePec(data.inad.digitalAddress[0].digitalAddress);
        // PEC non è mai SEND/APP_IO: replica la stessa condizione di eleggibilità
        // pagamenti usata altrove (select canale, card Opzioni di Invio), che qui
        // bypassiamo forzando il canale direttamente (vedi finding 2 review finale).
        if (!(wizAppIoMode === 'parallel' && appIoActiveNow)) {
          setWizPaymentEnabled(false);
        }
      }

      setSingleAppIoActive(appIoActiveNow);
      // Default: se App IO risulta attivo per il destinatario, la co-consegna
      // parte già in modalità parallela (combinato) — l'operatore può comunque
      // passare a esclusiva o disabilitarla dal select. Se non attivo, azzera.
      setWizAppIoMode(appIoActiveNow ? 'parallel' : 'none');
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err, 'Errore di connessione durante la verifica ANPR.'));
    } finally {
      setSingleAnprLoading(false);
    }
  };

  const needsWizSinglePhysicalAddress = wizChannel === 'POSTAL' || wizChannel === 'SEND';

  const buildManualRowFromForm = (id: string): ManualRow => ({
    id,
    channel: wizChannel,
    cf: singleCf.toUpperCase(),
    surname: singleSurname.trim(),
    firstName: singleFirstName.trim(),
    email: singleEmail,
    pec: singlePec,
    address: singleAddress,
    // Uno dei 5 comuni italiani noti oltre 30 caratteri (vedi
    // abbreviateLongMunicipality, @comunicapa/shared-types) → forma
    // abbreviata applicata qui in modo trasparente, mai un blocco.
    municipality: abbreviateLongMunicipality(singleMunicipality),
    zip: singleZip,
    province: singleProvince,
    country: singleCountry,
    paymentIuv: singlePaymentIuv,
    paymentImporto: singlePaymentImporto,
    paymentScadenza: singlePaymentScadenza,
    inadForced: singleInadForced,
    inadAddress: singleInadAddress,
    registroImpreseNoPec: singleRegistroImpreseNoPec,
    appIoActive: singleAppIoActive,
    attachmentOverrides: {},
  });

  const clearManualRowForm = () => {
    setSingleCf('');
    setSingleSurname('');
    setSingleFirstName('');
    setSingleEmail('');
    setSinglePec('');
    setSingleAddress('');
    setSingleMunicipality('');
    setSingleZip('');
    setSingleProvince('');
    setSingleCountry('Italia');
    setSinglePaymentIuv('');
    setSinglePaymentImporto('');
    setSinglePaymentScadenza('');
    setSingleAnprCheckedCf(null);
    setSingleInadForced(false);
    setSingleInadAddress('');
    setSingleRegistroImpreseNoPec(false);
    setSingleAppIoActive(false);
    setWizManualEditingId(null);
  };

  const isManualCfDuplicate = (cf: string, excludeId: string | null): boolean =>
    wizManualRows.some(r => r.id !== excludeId && r.cf === cf.toUpperCase());

  const groupForcesLegalValue = (): boolean =>
    wizManualRows.some(r => isChannelAlwaysLegalValue(r.channel, wizManualChannelConfigs[r.channel]?.postalServiceType));

  const groupForcesProtocol = (): boolean =>
    wizManualRows.some(r => r.channel === 'SEND');

  const isFirstRowOfChannel = (channel: ManualRow['channel']): boolean =>
    !wizManualChannelConfigs[channel];

  const captureManualChannelConfig = (channel: ManualRow['channel']) => {
    setWizManualChannelConfigs(prev => ({
      ...prev,
      [channel]: {
        mailConfigId: wizMailConfigId,
        taxonomyCode: wizTaxonomyCode,
        physicalCommunicationType: wizPhysicalCommunicationType,
        postalServiceType: wizPostalServiceType,
        postalReturnReceipt: wizPostalReturnReceipt,
        postalColorPrint: wizPostalColorPrint,
        postalDuplex: wizPostalDuplex,
        postalAgolTipoNotificante: wizPostalAgolTipoNotificante,
        postalAgolSecondoTentativo: wizPostalAgolSecondoTentativo,
        postalAgolNomeNotificante: wizPostalAgolNomeNotificante,
        postalAgolNumeroCronologico: wizPostalAgolNumeroCronologico,
        postalCodiceContratto: wizPostalCodiceContratto,
        ioServiceId: wizAppIoServiceId,
      },
    }));
  };

  const applyManualChannelConfig = (channel: ManualRow['channel']) => {
    const cfg = wizManualChannelConfigs[channel];
    if (!cfg) return;
    setWizMailConfigId(cfg.mailConfigId);
    setWizTaxonomyCode(cfg.taxonomyCode);
    setWizPhysicalCommunicationType(cfg.physicalCommunicationType);
    setWizPostalServiceType(cfg.postalServiceType);
    setWizPostalReturnReceipt(cfg.postalReturnReceipt);
    setWizPostalColorPrint(cfg.postalColorPrint);
    setWizPostalDuplex(cfg.postalDuplex);
    setWizPostalAgolTipoNotificante(cfg.postalAgolTipoNotificante);
    setWizPostalAgolSecondoTentativo(cfg.postalAgolSecondoTentativo);
    setWizPostalAgolNomeNotificante(cfg.postalAgolNomeNotificante);
    setWizPostalAgolNumeroCronologico(cfg.postalAgolNumeroCronologico);
    setWizPostalCodiceContratto(cfg.postalCodiceContratto);
    setWizAppIoServiceId(cfg.ioServiceId);
  };

  const commitCurrentManualRow = (): boolean => {
    if (isManualRowFormInvalid) return false;
    const cf = singleCf.toUpperCase();
    if (isManualCfDuplicate(cf, wizManualEditingId)) {
      alert(`Codice Fiscale/P.IVA ${cf} già presente nella lista.`);
      return false;
    }
    if (isFirstRowOfChannel(wizChannel)) captureManualChannelConfig(wizChannel);
    const id = wizManualEditingId ?? `row-${Date.now()}-${wizManualRows.length}`;
    const row = buildManualRowFromForm(id);
    setWizManualRows(prev => {
      const withoutEditing = prev.filter(r => r.id !== wizManualEditingId);
      return [...withoutEditing, row];
    });
    // Con più destinatari il nome automatico "Invio singolo a X" è falso
    // (bug reale: campagne a 2 destinatari chiamate "Invio singolo a …"):
    // si svuota e l'operatore lo sceglie a mano.
    if (wizManualRows.filter(r => r.id !== wizManualEditingId).length >= 1 && isAutoSingleName(wizName)) setWizName('');
    clearManualRowForm();
    return true;
  };

  const startEditManualRow = (row: ManualRow) => {
    setWizChannel(row.channel);
    setSingleCf(row.cf);
    setSingleSurname(row.surname);
    setSingleFirstName(row.firstName);
    setSingleEmail(row.email);
    setSinglePec(row.pec);
    setSingleAddress(row.address);
    setSingleMunicipality(row.municipality);
    setSingleZip(row.zip);
    setSingleProvince(row.province);
    setSingleCountry(row.country);
    setSinglePaymentIuv(row.paymentIuv);
    setSinglePaymentImporto(row.paymentImporto);
    setSinglePaymentScadenza(row.paymentScadenza);
    setSingleInadForced(row.inadForced);
    setSingleInadAddress(row.inadAddress);
    setSingleRegistroImpreseNoPec(row.registroImpreseNoPec);
    setSingleAppIoActive(row.appIoActive);
    setWizManualRows(prev => prev.filter(r => r.id !== row.id));
    setWizManualEditingId(row.id);
  };

  const removeManualRow = (id: string) => {
    setWizManualRows(prev => prev.filter(r => r.id !== id));
    if (wizManualEditingId === id) clearManualRowForm();
  };

  // Costruisce il CSV virtuale per UN bucket-canale, sincronizza la bozza
  // campagna (crea/patcha) e carica gli allegati — riusata sia dal primo
  // bucket (handleWizManualSubmit, dal form) sia dall'avanzamento al bucket
  // successivo di un gruppo multicanale (handleWizLaunch, dopo il lancio
  // riuscito del bucket precedente). `channel`/`rows`/`targetStep` sono
  // sempre parametri espliciti, mai letti da state asincrono nello stesso
  // tick — stesso principio della stale-closure fix sopra.
  const syncManualBucket = async (
    channel: ManualRow['channel'],
    rows: ManualRow[],
    targetStep: number,
    isGrouped: boolean,
    forceNewCampaign?: boolean,
    // Sempre passato esplicitamente dal chiamante (mai letto da wizGroupId
    // di stato qui dentro) — stesso principio di `channel`: subito dopo un
    // eventuale setWizGroupId() nello stesso tick, lo stato non è ancora
    // visibile in questa chiusura.
    groupId?: string,
  ): Promise<boolean> => {
    // Epoca all'inizio: se l'operatore lascia il wizard durante il
    // salvataggio, alla fine non si cambia step (l'id della bozza lo
    // registra comunque assignWizCampaignId, senza navigare).
    const epoch = navEpoch.current;
    // Generazione del wizard all'inizio: se dopo un await il wizard in memoria
    // è stato azzerato o precompilato (altro invio aperto), non si scrive più.
    const generation = wizGenerationRef.current;
    setWizChannel(channel);
    if (!isFirstRowOfChannel(channel)) applyManualChannelConfig(channel);

    const bucketRows = isGrouped ? rows.filter(r => manualRowEffectiveChannel(r) === channel) : rows;
    const bucketNeedsPhysicalAddress = channel === 'POSTAL' || channel === 'SEND';

    const cols: string[] = ['codice_fiscale', 'full_name', 'email', 'pec'];
    if (bucketNeedsPhysicalAddress) cols.push('sd_indirizzo', 'sd_comune', 'sd_cap', 'sd_provincia', 'sd_paese');
    if (wizPaymentEnabled) cols.push('sd_iuv', 'sd_importo', 'sd_scadenza');
    const defaultSlotsWithFile = wizSingleAttachmentSlots.filter(s => s.file);
    defaultSlotsWithFile.forEach((_s, i) => cols.push(`sd_allegato_${i + 1}`));

    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [cols.join(',')];
    const filesToUpload = new Map<string, File>();
    defaultSlotsWithFile.forEach(s => filesToUpload.set(s.file!.name, s.file!));

    bucketRows.forEach(row => {
      const fullName = [row.surname, row.firstName].filter(Boolean).join(' ');
      const vals: string[] = [row.cf, fullName, row.email, row.pec];
      if (bucketNeedsPhysicalAddress) vals.push(row.address, row.municipality, row.zip, row.province, row.country);
      if (wizPaymentEnabled) vals.push(row.paymentIuv, row.paymentImporto, row.paymentScadenza);
      defaultSlotsWithFile.forEach((s) => {
        const override = row.attachmentOverrides[s.id];
        const file = override || s.file!;
        if (override) filesToUpload.set(override.name, override);
        vals.push(file.name);
      });
      lines.push(vals.map(esc).join(','));
    });

    const csvContent = lines.join('\n');
    const file = new File([csvContent], 'destinatari.csv', { type: 'text/csv' });
    setWizCsvFile(file);
    await parseCsvFile(file, true);
    if (wizGenerationRef.current !== generation) return false;

    if (bucketNeedsPhysicalAddress) {
      setWizPostalAddressColumn('sd_indirizzo');
      setWizPostalMunicipalityColumn('sd_comune');
      setWizPostalZipColumn('sd_cap');
      setWizPostalProvinceColumn('sd_provincia');
      setWizPostalCountryColumn('sd_paese');
    }
    if (wizPaymentEnabled) {
      setWizPaymentNoticeCol('sd_iuv');
      setWizPaymentAmountCol('sd_importo');
      setWizPaymentAmountType('euro');
      setWizPaymentDueDateCol('sd_scadenza');
    }
    const newWizAttachments = defaultSlotsWithFile.map((s, i) => ({ key: `sd_allegato_${i + 1}`, label: s.label || `Allegato ${i + 1}` }));
    setWizAttachments(newWizAttachments);
    const uploadFiles = Array.from(filesToUpload.values());
    setWizPdfFiles(uploadFiles);

    const recipientsCsvBlobOverride = new Blob([csvContent], { type: 'text/csv' });
    const campaignId = await syncWizDraftAndRecipients(targetStep, newWizAttachments, recipientsCsvBlobOverride, forceNewCampaign, groupId, channel);
    if (!campaignId || wizGenerationRef.current !== generation) return false;

    try {
      if (!(await ensureWizSingleAttachmentsUploaded(campaignId, uploadFiles))) return false;
    } catch (err) {
      alert(errorMessage(err, 'Errore durante il caricamento degli allegati.'));
      return false;
    }

    if (navEpoch.current !== epoch || wizGenerationRef.current !== generation) return false;
    setWizStep(targetStep);
    return true;
  };

  const handleWizManualSubmit = async (explicitTargetStep?: number) => {
    // Se il form corrente ha dati validi, committalo come ultima riga —
    // preserva l'esperienza "riempi una volta, clicca un bottone" per il
    // caso a 1 destinatario (nessun bisogno di premere "Aggiungi" a parte).
    // `rows` va costruito localmente (mai da wizManualRows subito dopo
    // commitCurrentManualRow): setWizManualRows è asincrono, la closure di
    // questa funzione vedrebbe ancora l'array PRIMA del commit nello stesso
    // tick — stesso bug di stale closure già noto altrove in questo file
    // (vedi commento gemello su wizValidRows/handleWizSingleSubmit).
    let rows = wizManualRows;
    if (singleCf.trim() && !isManualRowFormInvalid) {
      if (isFirstRowOfChannel(wizChannel)) captureManualChannelConfig(wizChannel);
      const cf = singleCf.toUpperCase();
      if (isManualCfDuplicate(cf, wizManualEditingId)) {
        alert(`Codice Fiscale/P.IVA ${cf} già presente nella lista.`);
        return;
      }
      const id = wizManualEditingId ?? `row-${Date.now()}-${wizManualRows.length}`;
      const newRow = buildManualRowFromForm(id);
      rows = [...wizManualRows.filter(r => r.id !== wizManualEditingId), newRow];
      setWizManualRows(rows);
      clearManualRowForm();
    } else if (singleCf.trim() && isManualRowFormInvalid) {
      alert('Completa correttamente i dati del destinatario corrente prima di procedere, oppure svuota il Codice Fiscale se vuoi inviare solo le righe già aggiunte.');
      return;
    }

    if (rows.length === 0) {
      alert('Aggiungi almeno un destinatario prima di procedere.');
      return;
    }
    if (rows.length >= 2 && (!wizName.trim() || isAutoSingleName(wizName))) {
      alert(isAutoSingleName(wizName) ? 'Con più destinatari la campagna non è un invio singolo: scegli un nome per la campagna.' : 'Inserisci il nome della campagna prima di procedere.');
      return;
    }

    const distinctChannels = Array.from(new Set(rows.map(manualRowEffectiveChannel)));

    // groupId calcolato localmente (mai da wizGroupId di stato subito dopo
    // averlo appena impostato — stessa stale closure di `rows` sopra):
    // un setWizGroupId() qui non sarebbe ancora leggibile da questa stessa
    // chiusura sincrona.
    const effectiveGroupId = distinctChannels.length > 1 ? (wizGroupId ?? crypto.randomUUID()) : wizGroupId ?? undefined;
    if (distinctChannels.length > 1 && !wizGroupId) {
      setWizGroupChannels(distinctChannels);
      setWizGroupIndex(0);
      setWizGroupId(effectiveGroupId!);
    }
    const activeGroupChannels = distinctChannels.length > 1 ? distinctChannels : [];
    const currentBucketChannel = activeGroupChannels.length > 0 ? activeGroupChannels[0] : wizChannel;
    // explicitTargetStep arriva SOLO dal click su una tab della step-bar
    // (navigazione esplicita dell'operatore verso uno step preciso) — va
    // sempre onorato. Omesso (bottoni "Aggiungi"/"Conferma e Invia"), si
    // ricalcola sul canale reale di QUESTO bucket: il valore che il
    // chiamante avrebbe calcolato da wizChannel al momento del click può
    // non coincidere col bucket effettivamente in lavorazione qui (ordine
    // bucket ≠ canale del form al click).
    const bucketNeedsTemplateStep = currentBucketChannel === 'EMAIL' || currentBucketChannel === 'PEC' || currentBucketChannel === 'APP_IO';
    const resolvedTargetStep = explicitTargetStep ?? (bucketNeedsTemplateStep ? 4 : 6);

    await syncManualBucket(currentBucketChannel, rows, resolvedTargetStep, activeGroupChannels.length > 0, undefined, effectiveGroupId);
  };

  const isManualRowFormInvalid =
    !singleCf.trim() ||
    !singleSurname.trim() ||
    (wizChannel === 'EMAIL' && (!singleEmail.trim() || !isValidEmailFormat(singleEmail))) ||
    (wizChannel === 'PEC' && (!singlePec.trim() || !isValidEmailFormat(singlePec))) ||
    (needsWizSinglePhysicalAddress && (
      !singleAddress.trim() || !singleMunicipality.trim() || abbreviateLongMunicipality(singleMunicipality.trim()).length > 30
      || ((!singleCountry || matchCountry(singleCountry) === 'Italia') && (!singleZip.trim() || !isValidCap(singleZip) || !singleProvince.trim()))
    )) ||
    ((wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizSingleAttachmentSlots.filter(s => s.file).length === 0) ||
    ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && !wizMailConfigId) ||
    ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && !wizAppIoServiceId) ||
    (wizChannel === 'APP_IO' && !wizAppIoServiceId) ||
    (wizChannel === 'POSTAL' && !wizPostalServiceType) ||
    (wizChannel === 'SEND' && !wizTaxonomyCode) ||
    (wizPaymentEnabled && (!singlePaymentIuv.trim() || !singlePaymentImporto.trim()));

  useEffect(() => {
    if (wizCsvRows.length === 0) {
      setWizValidationErrors([]);
      setWizValidationWarnings([]);
      setWizValidRows([]);
      return;
    }

    const cfRegex = /^[A-Z0-9]{16}$/i;
    const pivaRegex = /^\d{11}$/;
    const cfAppIoRegex = /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/i;

    const cfField = wizMapping.codice_fiscale;
    const emailField = wizMapping.email;
    const pecField = wizMapping.pec;

    const isEmailMandatory = wizChannel === 'EMAIL';
    const isPecMandatory = wizChannel === 'PEC';
    const isCfMandatory = wizChannel === 'APP_IO' || wizChannel === 'SEND' || wizAppIoInvolved;

    const errors: Array<{ row: number; field: string; val: string; err: string }> = [];
    const warnings: Array<{ row: number; field: string; val: string; warn: string }> = [];
    const valid: Record<string, string>[] = [];

    wizCsvRows.forEach((row, idx) => {
      let isRowValid = true;
      const rowNum = idx + 1;

      if (row.__colMismatch) {
        errors.push({ row: rowNum, field: 'Struttura riga', val: '', err: row.__colMismatch });
        isRowValid = false;
      }

      if (isEmailMandatory && !emailField) {
        errors.push({ row: rowNum, field: 'Mappatura', val: '', err: 'La colonna Email deve essere mappata per il canale EMAIL' });
        isRowValid = false;
      } else if (emailField && row[emailField]) {
        const valClean = row[emailField].trim();
        if (valClean && !isValidEmailFormat(valClean)) {
          errors.push({ row: rowNum, field: 'Email', val: row[emailField], err: 'Formato e-mail non valido' });
          isRowValid = false;
        }
      } else if (isEmailMandatory && !row[emailField]) {
        errors.push({ row: rowNum, field: 'Email', val: '', err: 'Indirizzo e-mail mancante' });
        isRowValid = false;
      }

      if (isPecMandatory && !pecField) {
        errors.push({ row: rowNum, field: 'Mappatura', val: '', err: 'La colonna PEC deve essere mappata per il canale PEC' });
        isRowValid = false;
      } else if (pecField && row[pecField]) {
        const valClean = row[pecField].trim();
        if (valClean && !isValidEmailFormat(valClean)) {
          errors.push({ row: rowNum, field: 'PEC', val: row[pecField], err: 'Formato PEC non valido' });
          isRowValid = false;
        }
      } else if (isPecMandatory && !row[pecField]) {
        errors.push({ row: rowNum, field: 'PEC', val: '', err: 'Indirizzo PEC mancante' });
        isRowValid = false;
      }

      if (isCfMandatory && !cfField) {
        errors.push({ row: rowNum, field: 'Mappatura', val: '', err: 'La colonna Codice Fiscale / P.IVA deve essere mappata' });
        isRowValid = false;
      } else if (cfField && row[cfField]) {
        const valClean = row[cfField].trim().replace(/\s/g, '');
        const isCf = cfRegex.test(valClean);
        const isPiva = pivaRegex.test(valClean);
        const isAppIoCompatible = cfAppIoRegex.test(valClean);
        if (wizAppIoInvolved && !isAppIoCompatible) {
          if (wizChannel === 'APP_IO') {
            errors.push({ row: rowNum, field: 'Codice Fiscale (App IO)', val: row[cfField], err: 'Codice Fiscale non valido per App IO: richiesto un CF di persona fisica, non una Partita IVA o un valore fuori formato' });
            isRowValid = false;
          } else {
            if (isCf || isPiva) {
              warnings.push({ row: rowNum, field: 'Codice Fiscale (App IO)', val: row[cfField], warn: 'Codice Fiscale non idoneo per App IO: richiesto un CF di persona fisica. La notifica App IO verrà saltata, ma il record sarà inviato tramite il canale primario.' });
            } else {
              if (isCfMandatory) {
                errors.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], err: 'Codice Fiscale (16 caratteri) o P.IVA (11 cifre) non valida' });
                isRowValid = false;
              } else {
                warnings.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], warn: 'Formato non standard (atteso CF a 16 caratteri o P.IVA a 11 cifre) — il record verrà incluso' });
              }
            }
          }
        } else if (!isCf && !isPiva) {
          if (isCfMandatory) {
            errors.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], err: 'Codice Fiscale (16 caratteri) o P.IVA (11 cifre) non valida' });
            isRowValid = false;
          } else {
            warnings.push({ row: rowNum, field: 'Codice Fiscale / P.IVA', val: row[cfField], warn: 'Formato non standard (atteso CF a 16 caratteri o P.IVA a 11 cifre) — il record verrà incluso' });
          }
        }
      } else if (isCfMandatory && !row[cfField]) {
        errors.push({ row: rowNum, field: 'Codice Fiscale', val: '', err: 'Codice Fiscale o P.IVA mancante' });
        isRowValid = false;
      }

      if (wizChannel === 'POSTAL' || wizChannel === 'SEND') {
        const rawCountryVal = wizPostalCountryColumn ? (row[wizPostalCountryColumn]?.trim() || '') : '';
        const matchedCountry = rawCountryVal ? matchCountry(rawCountryVal) : null;
        const isForeignRow = !!matchedCountry && matchedCountry !== 'Italia';

        if (rawCountryVal && !matchedCountry) {
          errors.push({ row: rowNum, field: 'Paese', val: rawCountryVal, err: `Paese "${rawCountryVal}" non riconosciuto: record escluso dall'invio.` });
          isRowValid = false;
        }

        // Indirizzo fisico obbligatorio anche per SEND: PN spedisce la
        // raccomandata quando il destinatario non ha un domicilio digitale,
        // e il lancio blocca la campagna se manca (bug reale: il controllo
        // formale lo ignorava, l'errore usciva solo all'avvio).
        const addressChannelLabel = wizChannel === 'POSTAL' ? 'Postalizzazione' : 'SEND';
        if (wizPostalAddressColumn && !row[wizPostalAddressColumn]?.trim()) {
          errors.push({ row: rowNum, field: 'Indirizzo', val: '', err: `Indirizzo mancante (obbligatorio per ${addressChannelLabel})` });
          isRowValid = false;
        }
        if (wizPostalMunicipalityColumn && !row[wizPostalMunicipalityColumn]?.trim()) {
          errors.push({ row: rowNum, field: 'Città', val: '', err: `Città mancante (obbligatoria per ${addressChannelLabel})` });
          isRowValid = false;
        }
        if (!isForeignRow && (!wizPostalProvinceColumn || !row[wizPostalProvinceColumn]?.trim())) {
          errors.push({ row: rowNum, field: 'Provincia', val: wizPostalProvinceColumn ? (row[wizPostalProvinceColumn] || '') : '', err: `Provincia mancante (obbligatoria per indirizzi italiani in ${addressChannelLabel})` });
          isRowValid = false;
        }
        if (
          !isForeignRow &&
          wizPostalZipColumn && row[wizPostalZipColumn]?.trim() && !isValidCap(row[wizPostalZipColumn])
        ) {
          errors.push({ row: rowNum, field: 'CAP', val: row[wizPostalZipColumn], err: 'CAP non valido (richieste 5 cifre)' });
          isRowValid = false;
        }

        if (wizChannel === 'POSTAL') {
          if (wizPostalMunicipalityColumn && row[wizPostalMunicipalityColumn]?.trim().length > 30) {
            // Uno dei 5 comuni italiani noti oltre 30 caratteri (vedi
            // abbreviateLongMunicipality, @comunicapa/shared-types) →
            // sovrascrive la riga con la forma abbreviata, nessun errore.
            const abbreviated = abbreviateLongMunicipality(row[wizPostalMunicipalityColumn].trim());
            if (abbreviated.length <= 30) {
              row[wizPostalMunicipalityColumn] = abbreviated;
            } else {
              errors.push({ row: rowNum, field: 'Città', val: row[wizPostalMunicipalityColumn], err: 'Città troppo lunga (massimo 30 caratteri per Postalizzazione)' });
              isRowValid = false;
            }
          }
          if (isForeignRow) {
            const activeProvider = postalProviders.find(p => p.active);
            const contrattiPerTipoRow = activeProvider?.contratti.filter(c => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
            const contrattoAttivo = resolvePostalContract(contrattiPerTipoRow, wizPostalCodiceContratto);
            if (contrattoAttivo === 'none') {
              errors.push({ row: rowNum, field: 'Paese', val: matchedCountry || rawCountryVal, err: 'Indirizzo estero ma nessun contratto è configurato per questo Servizio: impossibile verificare il supporto estero, il destinatario verrà escluso dall\'invio.' });
              isRowValid = false;
            } else if (!contrattoAttivo.estero) {
              errors.push({ row: rowNum, field: 'Paese', val: matchedCountry || rawCountryVal, err: 'Indirizzo estero ma il contratto POSTAL configurato non supporta spedizioni estero: record escluso dall\'invio.' });
              isRowValid = false;
            }
          }
        }
      }

      if (isRowValid) {
        valid.push(row);
      }
    });

    setWizValidationErrors(errors);
    setWizValidationWarnings(warnings);
    setWizValidRows(valid);
  }, [wizCsvRows, wizMapping, wizChannel, wizAppIoInvolved, wizPostalAddressColumn, wizPostalMunicipalityColumn, wizPostalZipColumn, wizPostalProvinceColumn, wizPostalCountryColumn, postalProviders, wizPostalServiceType, wizPostalCodiceContratto, setWizValidRows, setWizValidationErrors, setWizValidationWarnings]);

  useEffect(() => {
    if (wizStep === 5 && wizCampaignId) {
      apiFetch(`/campaigns/${wizCampaignId}/attachments/progress`)
        .then(res => {
          if (res.ok) return res.json();
          throw new Error();
        })
        .then(data => {
          setWizAttachmentProgress({
            expected: data.attachmentsExpected,
            present: data.attachmentsPresent
          });
          if (data.filenames) {
            setWizUploadedAttachmentFiles(data.filenames);
          }
        })
        .catch(() => {
          setWizAttachmentProgress(null);
        });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- apiFetch non memoizzata: il trigger è token
  }, [wizStep, wizCampaignId, token]);

  useEffect(() => {
    if (!(wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && wizStep === 6)) return;
    let cancelled = false;
    apiFetch(`/campaigns/${wizCampaignId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setWizCampaignAccess({
          campaignId: wizCampaignId,
          createdBy: data.createdBy,
          canReadAttachments: data.canReadAttachments !== false,
          signerUsername: data.signerUsername ?? null,
          signerDisplayName: data.signerDisplayName ?? null,
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizChannel, wizSingleMode, wizCampaignId, wizStep, wizCampaignAccessReload]);
  const wizAccess = wizCampaignAccess && wizCampaignAccess.campaignId === wizCampaignId ? wizCampaignAccess : null;

  useEffect(() => {
    if (!(wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && wizStep === 6)) return;
    let cancelled = false;
    // Il job parte di norma all'upload allegati dello step 5, ma una bozza
    // con allegati già sul server senza upload dal wizard (campagna da
    // Arricchimento Tracciati, canale cambiato in SEND dopo l'upload) non ne
    // ha nessuno: GET → 404 e il banner resterebbe "in corso" per sempre col
    // lancio bloccato. Su 404 lo si avvia qui, una sola volta per montaggio.
    let started = false;
    const poll = async () => {
      try {
        const res = await apiFetch(`/campaigns/${wizCampaignId}/signature-verification`);
        if (cancelled) return;
        if (res.ok) {
          setWizSignatureJobStatus(await res.json());
        } else if (res.status === 404 && !started) {
          started = true;
          await apiFetch(`/campaigns/${wizCampaignId}/signature-verification`, { method: 'POST' });
        }
      } catch {
        // silenzioso: stesso principio del polling stato campagna esistente
      }
    };
    poll();
    const interval = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(interval); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [wizChannel, wizSingleMode, wizCampaignId, wizStep]);

  const handleWizValidation = async () => {
    setWizPreviewIndex(0);
    if (wizValidationErrors.length === 0) {
      await syncAndGoToStep(4);
    }
  };

  const downloadErrorsCsv = () => {
    if (wizValidationErrors.length === 0) return;
    const errorRows = wizCsvRows.filter((_, idx) => {
      return wizValidationErrors.some(err => err.row === idx + 1);
    });
    const headers = [...wizCsvHeaders, 'Motivo Errore'];
    const lines = [headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(',')];
    errorRows.forEach((row) => {
      const realIndex = wizCsvRows.indexOf(row);
      const rowNum = realIndex + 1;
      const rowErrors = wizValidationErrors
        .filter(err => err.row === rowNum)
        .map(err => `${err.field}: ${err.err}`)
        .join('; ');
      const lineValues = wizCsvHeaders.map(h => row[h] || '');
      lineValues.push(rowErrors);
      const line = lineValues.map(val => `"${String(val).replace(/"/g, '""')}"`).join(',');
      lines.push(line);
    });
    const csvContent = lines.join('\n');
    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const baseName = (wizCsvFile?.name || 'campagna').replace(/\.csv$/i, '');
    link.setAttribute('download', `errori_validazione_${baseName}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDuplicateCampaign = async (campaignId: string) => {
    const epoch = navEpoch.current;
    let source;
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/duplicate-source`);
      if (navEpoch.current !== epoch) return;
      if (!res.ok) {
        alert('Impossibile leggere i dati della campagna da duplicare.');
        return;
      }
      source = await res.json();
    } catch (err) {
      if (!(err instanceof ApiAuthError) && navEpoch.current === epoch) alert('Impossibile leggere i dati della campagna da duplicare.');
      return;
    }
    if (navEpoch.current !== epoch) return;
    // Stesso tick: l'effetto d'ingresso su /campagne/nuova vede già il
    // wizard precompilato (non salvato, massivo) e non lo azzera.
    navigate({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'duplicate' });
    prefillWizardFrom(source, { isDuplicate: true });
  };

  // Ingresso su /campagne/:id/bozza (Riprendi, Indietro/Avanti, refresh, link
  // diretto dopo il login): se il wizard in memoria è già quella bozza nessun
  // ricaricamento. Guardia idempotente (StrictMode) azzerata uscendo.
  // Layout effect: loadDraft accende il segnaposto prima del paint, così il
  // wizard vecchio non compare nemmeno per un frame (solo setState + fetch).
  const draftLoadedFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!draftRouteId || !token) { draftLoadedFor.current = null; return; }
    const key = `${draftRouteId}|${token}`;
    if (draftLoadedFor.current === key) return;
    draftLoadedFor.current = key;
    // Bozza riaperta dal suo indirizzo (Riprendi, resume): le vecchie voci
    // /campagne/nuova non devono più riportare qui.
    if (wizSavedAfterLeavingRef.current === draftRouteId) wizSavedAfterLeavingRef.current = null;
    if (wizCampaignId === draftRouteId) return;
    void loadDraft(draftRouteId, navEpoch.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger: route + token; wizCampaignId letto al momento dell'ingresso
  }, [draftRouteId, token]);

  // Ingresso su /campagne/nuova[/singolo] con Indietro/Avanti o refresh: il
  // wizard resta com'è solo se in memoria c'è un wizard mai salvato della
  // stessa modalità (stessa regola di resolveNavigation per 'pop'); se il
  // primo salvataggio è finito dopo l'uscita da qui, la voce diventa la bozza
  // (newWizardEntry 'resume', replace). I clic
  // del menu azzerano già in navigate (intent new-wizard), Duplica precompila
  // nello stesso tick: in entrambi i casi qui non scatta nulla.
  const newWizardEnteredFor = useRef<string | null>(null);
  useEffect(() => {
    if (!newWizardRouteMode || !token) { newWizardEnteredFor.current = null; return; }
    const key = `${newWizardRouteMode}|${token}`;
    if (newWizardEnteredFor.current === key) return;
    newWizardEnteredFor.current = key;
    const entry = newWizardEntry(newWizardRouteMode, { mode: wizSingleMode ? 'singolo' : 'massivo', campaignId: wizCampaignId }, wizSavedAfterLeavingRef.current);
    if (entry === 'keep') return;
    if (entry === 'resume' && wizCampaignId) {
      // Primo salvataggio concluso dopo l'uscita da qui: questa voce è ormai
      // la bozza (replace, il wizard in memoria resta).
      wizSavedAfterLeavingRef.current = null;
      navigate({ view: 'invio-massivo-wizard', draftId: wizCampaignId }, { origin: 'auto', intent: 'redirect' });
      return;
    }
    resetWizard();
    if (newWizardRouteMode === 'singolo') setWizSingleMode(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger: route + token; stato del wizard letto al momento dell'ingresso
  }, [newWizardRouteMode, token]);

  const campaignIsLegalValue = (c: { channelType: string; channelConfig?: CampaignChannelConfig; isLegalValue?: boolean }): boolean => {
    if (c.isLegalValue) return true;
    return isChannelAlwaysLegalValue(c.channelType, c.channelConfig?.postalServiceType);
  };

  // Stessa regola del backend (CampaignsService.isNeverDelivered), dai
  // contatori: avviata, chiusa, tutti i destinatari falliti e nessun invio
  // riuscito → nulla notificato, eliminabile anche se a valore legale. Il
  // backend ricontrolla sui tentativi (IUN, raccomandata) e decide.
  const campaignAllFailed = (c: { status: string; totalRecipients: number; sentCount: number; failedCount: number }): boolean =>
    ['completed', 'failed', 'cancelled'].includes(c.status) && c.totalRecipients > 0 && c.sentCount === 0 && c.failedCount >= c.totalRecipients;
  // In coda/in corso senza invii riusciti: il backend la annulla e poi la
  // elimina se nulla è arrivato a SEND o alla posta.
  const campaignInProgress = (c: { status: string }): boolean => ['queued', 'running', 'checking_inad'].includes(c.status);
  const campaignDeleteLocked = (c: Parameters<typeof campaignIsLegalValue>[0] & { status: string; totalRecipients: number; sentCount: number; failedCount: number }): boolean =>
    campaignIsLegalValue(c) && c.status !== 'draft' && !campaignAllFailed(c) && !(campaignInProgress(c) && c.sentCount === 0);

  const handleDeleteCampaign = async (id: string, name: string, status?: string) => {
    const inProgress = !!status && campaignInProgress({ status });
    const prompt = inProgress
      ? `La campagna "${name}" è ancora in coda: verrà prima annullata (nessun altro invio partirà) e poi eliminata definitivamente con destinatari, tentativi di invio e allegati. Azione irreversibile. Continuare?`
      : `Eliminare definitivamente la campagna "${name}"? Verranno cancellati destinatari, tentativi di invio e allegati. Azione irreversibile.`;
    if (!confirm(prompt)) {
      return;
    }
    const res = await apiFetch(`/campaigns/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      alert(errData.message || 'Impossibile eliminare la campagna.');
      return;
    }
    fetchCampaigns();
    if (selectedCampaignId === id) {
      navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' });
    }
  };

  const buildWizChannelConfigDraft = (
    targetStep?: number,
    // wizAttachments può non essere ancora aggiornato: setWizAttachments()
    // chiamato subito prima di questa funzione nello stesso tick (es.
    // handleWizSingleSubmit) non si riflette nella closure corrente — React
    // applica lo state update solo al render successivo. Passare il valore
    // appena calcolato qui evita di persistere channelConfig.attachments
    // stantio (bug reale: wizard singolo, allegato configurato ma mai scritto
    // in channelConfig al primo "Avanti").
    attachmentsOverride?: Array<{ key: string; label: string }>,
    // channelOverride: canale REALE da usare per decidere quali campi
    // includere in channelConfig — mai wizChannel da solo. setWizChannel()
    // è asincrono: un chiamante che l'ha appena invocato nello stesso tick
    // (syncManualBucket, avanzamento bucket gruppo multicanale) leggerebbe
    // qui ancora il canale del bucket PRECEDENTE (stessa classe di bug
    // stale-closure già nota altrove in questo file — verificato dal vivo:
    // senza questo parametro, il channelType salvato in DB per un lancio
    // di gruppo risultava quello del bucket precedente, non quello reale).
    channelOverride?: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL',
  ): Record<string, unknown> => {
    const effectiveWizChannel = channelOverride ?? wizChannel;
    const cfg: Record<string, unknown> = {
      subject: wizSubject,
      body: wizBody,
      mailConfigId: wizMailConfigId,
      protocolla: wizProtocolla || groupForcesProtocol(),
      wizStep: targetStep !== undefined ? targetStep : wizStep,
      wizRowCount: wizValidRows.length,
      wizSingleMode,
    };
    if (wizCsvFile) {
      cfg.wizCsvFilename = wizCsvFile.name;
      cfg.wizCsvHasHeaders = wizCsvHasHeaders;
    }
    if (effectiveWizChannel === 'SEND') {
      cfg.taxonomyCode = wizTaxonomyCode;
      cfg.physicalCommunicationType = wizPhysicalCommunicationType;
      // Obbligatorio per SEND (raccomandata quando PN non trova un domicilio
      // digitale; il lancio blocca senza): scritto sia in modalità singola
      // che massiva (bug: prima le campagne SEND massive non avevano MAI
      // physicalAddressConfig, indipendentemente dalla mappatura).
      if (wizPostalAddressColumn) {
        cfg.physicalAddressConfig = {
          enabled: true,
          addressColumn: wizPostalAddressColumn,
          municipalityColumn: wizPostalMunicipalityColumn,
          zipColumn: wizPostalZipColumn,
          provinceColumn: wizPostalProvinceColumn,
          countryColumn: wizPostalCountryColumn,
        };
      }
    }
    if (effectiveWizChannel === 'POSTAL') {
      cfg.postalServiceType = wizPostalServiceType;
      cfg.postalReturnReceipt = wizPostalReturnReceipt;
      cfg.postalColorPrint = wizPostalColorPrint;
      cfg.postalDuplex = wizPostalDuplex;
      if (wizPostalServiceType.startsWith('Agol')) {
        cfg.postalAgolTipoNotificante = wizPostalAgolTipoNotificante;
        cfg.postalAgolSecondoTentativo = wizPostalAgolSecondoTentativo;
        cfg.postalAgolNomeNotificante = wizPostalAgolNomeNotificante;
        cfg.postalAgolNumeroCronologico = wizPostalAgolNumeroCronologico;
        if (wizPostalIdCoverPage) cfg.postalIdCoverPage = wizPostalIdCoverPage;
      }
      if (wizPostalCodiceContratto) {
        cfg.postalCodiceContratto = wizPostalCodiceContratto;
      }
      cfg.physicalAddressConfig = {
        enabled: true,
        addressColumn: wizPostalAddressColumn,
        municipalityColumn: wizPostalMunicipalityColumn,
        zipColumn: wizPostalZipColumn,
        provinceColumn: wizPostalProvinceColumn,
        countryColumn: wizPostalCountryColumn,
      };
      if (wizPostalUserDataColumn) {
        cfg.userDataColumn = wizPostalUserDataColumn;
      }
    }
    const effectiveAttachmentsForConfig = attachmentsOverride !== undefined ? attachmentsOverride : wizAttachments;
    if (effectiveAttachmentsForConfig.length > 0) cfg.attachments = effectiveAttachmentsForConfig;
    if (wizMapping.codice_fiscale) cfg.csvMapping = wizMapping;
    if (effectiveWizChannel === 'APP_IO') {
      cfg.ioServiceId = wizAppIoServiceId;
    }
    if (wizAppIoMode !== 'none' && wizAppIoServiceId) {
      cfg.secondaryChannels = [{
        channel: 'APP_IO',
        mode: wizAppIoMode,
        ioServiceId: wizAppIoServiceId,
        ...(wizAppIoDifferentiate ? { subjectOverride: wizAppIoSubjectOverride, bodyOverride: wizAppIoBodyOverride } : {}),
      }];
    }
    if (wizPecReserveMailConfigId) cfg.pecReserveMailConfigId = wizPecReserveMailConfigId;

    if (wizPaymentEnabled) {
      cfg.paymentConfig = {
        enabled: true,
        amountColumn: wizPaymentAmountCol,
        amountType: wizPaymentAmountType,
        noticeNumberColumn: wizPaymentNoticeCol,
        dueDateColumn: wizPaymentDueDateCol || null,
        payeeFiscalCodeType: wizPaymentPayeeType,
        payeeFiscalCodeStatic: wizPaymentPayeeType === 'static' ? wizPaymentPayeeStatic : null,
        payeeFiscalCodeColumn: wizPaymentPayeeType === 'column' ? wizPaymentPayeeCol : null,
      };
    }
    return cfg;
  };

  const buildNormalizedRecipientsCsvBlob = (): Blob => {
    const extraHeaders = wizCsvHeaders.filter(h => 
      h !== wizMapping.codice_fiscale && 
      h !== wizMapping.full_name && 
      h !== wizMapping.full_name_2 && 
      h !== wizMapping.email && 
      h !== wizMapping.pec
    );

    const headerLine = ['codice_fiscale', 'full_name', 'email', 'pec', ...extraHeaders].join(',');
    const rowLines = wizValidRows.map(row => {
      const cf = row[wizMapping.codice_fiscale] || '';
      
      const fn1 = row[wizMapping.full_name] || '';
      const fn2 = wizMapping.full_name_2 ? (row[wizMapping.full_name_2] || '') : '';
      const fn = [fn1, fn2].filter(Boolean).join(' ');

      const email = row[wizMapping.email] || '';
      // wizMapping.pec può essere valorizzato dall'euristica automatica anche
      // per canali diversi da PEC (nessun selettore mostrato per confermarlo/
      // correggerlo in quel caso, vedi CLAUDE.md) — scrivere comunque quel
      // valore su recipient.pec per un canale non-PEC ha già causato dati
      // fuorvianti in UI su campagne EMAIL. Ignorarlo se il canale non è PEC.
      const pec = wizChannel === 'PEC' ? (row[wizMapping.pec] || '') : '';
      const extra = extraHeaders.map(h => row[h] || '');
      return [cf, fn, email, pec, ...extra].map(val => `"${String(val).replace(/"/g, '""')}"`).join(',');
    });

    const csvContent = [headerLine, ...rowLines].join('\n');
    return new Blob([csvContent], { type: 'text/csv' });
  };

  const syncWizDraftAndRecipients = async (
    targetStep: number,
    attachmentsOverride?: Array<{ key: string; label: string }>,
    // wizValidRows è popolato da un useEffect separato che reagisce a
    // wizCsvRows — se questa funzione viene chiamata subito dopo
    // parseCsvFile() nello stesso tick sincrono (handleWizSingleSubmit),
    // wizValidRows è ancora quello di PRIMA (vuoto al primo invio): il gate
    // sotto (wizValidRows.length > 0) salta la creazione del recipient, e
    // l'allegato caricato subito dopo viene scartato da finalizeAttachments
    // perché nessun recipient lo referenzia ancora. Bug reale: "Allegato non
    // trovato" al primo giro di wizard singolo, anche senza mai tornare
    // indietro. Passare qui il blob CSV già pronto bypassa la dipendenza da
    // wizValidRows per questa chiamata.
    recipientsCsvBlobOverride?: Blob,
    // true SOLO quando il chiamante sa di dover creare una campagna
    // NUOVA anche se wizCampaignId in stato riflette ancora quella del
    // bucket precedente (avanzamento gruppo multicanale, handleWizLaunch
    // → syncManualBucket): un setWizCampaignId(null) appena chiamato non è
    // ancora visibile in questa stessa chiusura sincrona (nessun nuovo
    // render tra la chiamata e l'await successivo) — stesso principio di
    // stale closure già noto altrove in questo file.
    forceNewCampaign?: boolean,
    // Stesso principio di forceNewCampaign/channelOverride sopra: wizGroupId
    // appena impostato con setWizGroupId() nello stesso tick (prima riga di
    // un gruppo multicanale, handleWizManualSubmit) non è ancora leggibile
    // dalla chiusura di questa funzione — va passato esplicitamente.
    groupIdOverride?: string,
    channelOverride?: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL',
  ): Promise<string | null> => {
    if (!wizName) {
      alert('Inserisci almeno il nome della campagna prima di salvare la bozza.');
      return null;
    }
    const epoch = navEpoch.current;
    setWizDraftSaving(true);
    const effectiveWizChannel = channelOverride ?? wizChannel;
    const effectiveGroupId = groupIdOverride ?? wizGroupId;
    const startingCampaignId = forceNewCampaign ? null : wizCampaignId;
    let activeCampaignId = startingCampaignId;
    try {
      const channelConfig = buildWizChannelConfigDraft(targetStep, attachmentsOverride, channelOverride);
      if (!startingCampaignId) {
        const res = await apiFetch('/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc,
            channelType: effectiveWizChannel,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(effectiveWizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
            groupId: effectiveGroupId ?? undefined,
          }),
        });
        if (!res.ok) throw new Error('Errore durante il salvataggio della bozza');
        const created = await res.json();
        activeCampaignId = created.id;
        assignWizCampaignId(created.id, epoch);
      } else {
        const res = await apiFetch(`/campaigns/${startingCampaignId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(effectiveWizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
          }),
        });
        if (!res.ok) throw new Error('Errore durante il salvataggio della bozza');
      }

      const alreadySynced =
        wizCsvFileSyncedRef.current?.campaignId === activeCampaignId &&
        wizCsvFileSyncedRef.current?.file === wizCsvFile;
      if (wizCsvFile && !alreadySynced) {
        const formData = new FormData();
        formData.append('file', wizCsvFile);
        const csvUploadRes = await apiFetch(`/campaigns/${activeCampaignId}/recipients/draft-csv`, {
          method: 'POST',
          body: formData,
        });
        if (!csvUploadRes.ok) throw new Error('Errore durante il caricamento del file CSV in bozza');
        wizCsvFileSyncedRef.current = { campaignId: activeCampaignId!, file: wizCsvFile };
      }

      if (recipientsCsvBlobOverride || (wizValidRows.length > 0 && wizMapping.codice_fiscale)) {
        const currentFingerprint = recipientsCsvBlobOverride
          ? null
          : JSON.stringify({
              headers: wizCsvHeaders,
              mapping: wizMapping,
              rowCount: wizValidRows.length,
            });
        if (recipientsCsvBlobOverride || currentFingerprint !== wizRecipientsSyncFingerprint) {
          const blob = recipientsCsvBlobOverride || buildNormalizedRecipientsCsvBlob();
          setWizUploadProgress({ label: 'Caricamento destinatari', loaded: 0, total: blob.size });
          const uploadData = await uploadFileInChunks(
            `${ADMIN_API_BASE}/campaigns/${activeCampaignId}/recipients/upload`,
            token!,
            blob,
            'normalized_recipients.csv',
            (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded } : p)),
            () => setWizUploadProgress({ label: 'Elaborazione destinatari in corso', loaded: blob.size, total: blob.size }),
          );
          setWizUploadProgress(null);
          if (uploadData?.blocked) {
            throw new Error(uploadData.message || 'Errore durante il caricamento dei destinatari.');
          }
          setWizRecipientsSyncFingerprint(currentFingerprint);
        }
      }

      if (targetStep === 4) {
        setWizLastSyncedHeaders([...wizCsvHeaders]);
        setWizLastSyncedMapping({ ...wizMapping });
      }

      setWizMaxReachedStep(m => Math.max(m, targetStep));
      fetchCampaigns();
      return activeCampaignId ?? null;
    } catch (err) {
      if (err instanceof ApiAuthError) return null;
      alert(errorMessage(err));
      return null;
    } finally {
      setWizDraftSaving(false);
      setWizUploadProgress(null);
    }
  };

  const handleSaveWizardDraft = async (): Promise<string | null> => {
    const id = await syncWizDraftAndRecipients(wizStep);
    if (id) {
      alert('Bozza salvata.');
    }
    return id;
  };

  // Salva la bozza alla transizione step4->step5 (non dentro handleWizUploadAttachments):
  // il lavoro fatto attraverso lo step 4 (Template & Anteprima) non deve rischiare di
  // andare perso se l'operatore abbandona il wizard fermo sullo step 5 prima di aver
  // mai cliccato "Carica allegati e continua". Avanza solo se il salvataggio riesce
  // (stesso pattern di handleWizUploadAttachments: handleSaveWizardDraft mostra già
  // l'errore ed eventualmente ritorna null).
  // Salva la bozza e passa allo step, solo se l'operatore è ancora nello
  // stesso wizard (epoca invariata: il primo salvataggio nuova → bozza non la
  // cambia). Uscito durante il salvataggio, lo step non si tocca.
  const syncAndGoToStep = async (step: number): Promise<void> => {
    const epoch = navEpoch.current;
    if (await syncWizDraftAndRecipients(step) && navEpoch.current === epoch) setWizStep(step);
  };

  const handleWizAdvanceToStep5 = async (): Promise<void> => {
    // In modalità singola lo Step 5 (Upload Allegati) non esiste nella step-bar
    // ([1,4,6], vedi "Steps Progress Header") — gli allegati sono già raccolti
    // allo Step 1 dell'invio singolo. Saltare direttamente allo Step 6.
    await syncAndGoToStep(wizSingleMode ? 6 : 5);
  };

  // Core condiviso di upload allegati (chunked, stesso pattern usato in precedenza da
  // handleWizLaunch): estratto da handleWizUploadAttachments per essere riusabile anche
  // dal flusso di invio singolo (Task 6). Nessun alert/reset qui — solo side-effect di
  // stato progress/attachment comuni a entrambi i chiamanti; alert e reset dei file
  // restano responsabilità del chiamante (comportamento pubblico invariato).
  const uploadAttachmentFilesCore = async (
    campaignId: string,
    files: File[],
  ): Promise<{ uploaded: number; discarded?: number; attachmentsExpected?: number; attachmentsPresent?: number; filenames?: string[]; blocked?: boolean; message?: string } | null> => {
    if (files.length === 0) return null;
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    setWizUploadProgress({ label: 'Caricamento allegati', loaded: 0, total: totalBytes });
    let cumulativeBefore = 0;
    let lastAttachData: { uploaded: number; discarded?: number; attachmentsExpected?: number; attachmentsPresent?: number; filenames?: string[]; blocked?: boolean; message?: string } | null = null;
    for (const [i, file] of files.entries()) {
      const base = cumulativeBefore;
      const isZip = file.name.toLowerCase().endsWith('.zip');
      // Validazione (blocco + pulizia cartella) solo sull'ultimo file: farla a
      // ogni file bloccava sempre gli upload multi-file (il primo PDF risultava
      // "senza il secondo" e veniva cancellato).
      const isLast = i === files.length - 1;
      lastAttachData = await uploadFileInChunks<{ uploaded: number; discarded?: number; attachmentsExpected?: number; attachmentsPresent?: number; filenames?: string[] }>(
        `${ADMIN_API_BASE}/campaigns/${campaignId}/attachments/upload`,
        token!,
        file,
        file.name,
        (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded: base + loaded } : p)),
        () => setWizUploadProgress({
          label: isZip ? 'Estrazione allegati in corso' : 'Salvataggio allegato in corso',
          loaded: base + file.size,
          total: totalBytes,
        }),
        { final: isLast },
      );
      cumulativeBefore += file.size;
      if (lastAttachData?.blocked) break;
    }
    setWizUploadProgress(null);
    if (lastAttachData?.blocked) {
      throw new Error(lastAttachData.message || 'Errore durante la finalizzazione degli allegati.');
    }
    if (lastAttachData) {
      setWizAttachmentProgress({
        expected: lastAttachData.attachmentsExpected ?? 0,
        present: lastAttachData.attachmentsPresent ?? 0,
      });
      if (lastAttachData.filenames) {
        setWizUploadedAttachmentFiles(lastAttachData.filenames);
      }
    }
    return lastAttachData;
  };

  // Avvia la verifica firma (job unico, singolo o massivo — il job non
  // distingue) e attende il risultato con un poll breve per dare un alert
  // SUBITO al momento del caricamento, non solo al lancio: l'operatore deve
  // sapere di un allegato non firmato mentre sta ancora sullo step allegati,
  // non scoprirlo minuti dopo al bottone "Lancia". Timeout 20s (un solo file
  // o pochi file, il job dovrebbe chiudersi in pochi secondi) — oltre il
  // timeout si desiste silenziosamente: il pannello di stato allo step 6/7
  // (massivo) o il gate al lancio (singolo) mostrano comunque l'esito reale.
  // Per invio singolo: spiega la conseguenza normativa reale (l'allegato È il
  // documento legale notificato su SEND, vedi "Allegati e co-consegna App IO
  // — gotcha" in CLAUDE.md) e chiede conferma esplicita. `window.confirm` non
  // permette di rinominare i bottoni nativi (restano OK/Annulla) né di
  // impostarne il default a livello browser — il testo lo rende comunque
  // esplicito: Annulla è l'opzione consigliata, OK prosegue a rischio
  // dell'operatore. Ritorna `true` solo se l'operatore sceglie di proseguire.
  const confirmContinueDespiteInvalidSignature = (status: SignatureJobStatus): boolean => {
    const files = invalidFilesPlainText(status.invalidFiles, status.invalidFilesTotal, status.totalRows);
    return window.confirm(
      `ATTENZIONE: ${invalidRecipientsText(status.invalidCount, status.totalRows)}.\n\n` +
      (files ? `${files}\n\n` : '') +
      `Per il canale SEND tutti gli allegati sono notificati al cittadino come documenti dell'atto: senza una firma digitale valida (o con firma non riconducibile a una CA della lista di fiducia AgID) non è garantita l'integrità né la provenienza del documento. La notifica rischia di NON avere piena validità legale/probatoria — possibili contestazioni su autenticità dell'atto o decorrenza dei termini.\n\n` +
      `Premi ANNULLA (consigliato) per tornare indietro e caricare un allegato correttamente firmato.\n` +
      `Premi OK solo se vuoi procedere comunque, sotto la tua responsabilità.`
    );
  };

  // Avvia la verifica firma (job unico, singolo o massivo — il job non
  // distingue) e attende il risultato con un poll breve per un esito SUBITO
  // al momento del caricamento, non solo al lancio. Timeout 20s — oltre il
  // timeout si desiste silenziosamente: il pannello di stato allo step 6/7
  // (massivo) o il gate al lancio (singolo) mostrano comunque l'esito reale.
  // Niente popup sul caso valido (rumore inutile, l'operatore non ha nulla
  // da decidere) — solo sul caso invalido, dove serve davvero una reazione.
  // Ritorna `false` solo se il singolo viene annullato (Annulla sulla
  // conferma) — i chiamanti interrompono il flusso silenziosamente, nessun
  // ulteriore popup di errore: la conferma già spiegata è l'unico messaggio.
  const askUnsignedDecision = async (campaignId: string, status: SignatureJobStatus, signatureRequired: boolean): Promise<boolean> => {
    let arubaEnabled = false;
    try {
      const res = await apiFetch('/remote-sign/config');
      if (res.ok) arubaEnabled = Boolean((await res.json()).enabled);
    } catch {
      // senza config: solo Invia comunque / Annulla
    }
    const decision = await new Promise<UnsignedDecision>((resolve) => {
      setUnsignedDecision({ campaignId, status, arubaEnabled, signatureRequired, resolve });
    });
    setUnsignedDecision(null);
    return decision === 'continue';
  };

  const triggerAndAlertSignatureVerification = async (campaignId: string): Promise<boolean> => {
    const isSingolo = wizChannel === 'SEND' && wizSingleMode;
    try {
      await apiFetch(`/campaigns/${campaignId}/signature-verification`, { method: 'POST' });
    } catch {
      return true;
    }
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const res = await apiFetch(`/campaigns/${campaignId}/signature-verification`);
        if (!res.ok) continue;
        const status: SignatureJobStatus = await res.json();
        if (wizChannel === 'SEND' && !wizSingleMode) setWizSignatureJobStatus(status);
        if (status.status === 'done') {
          if (status.invalidCount > 0) {
            if (isSingolo) {
              return askUnsignedDecision(campaignId, status, status.required === true);
            }
            const files = invalidFilesPlainText(status.invalidFiles, status.invalidFilesTotal, status.totalRows);
            alert(status.required
              ? `${invalidRecipientsText(status.invalidCount, status.totalRows)}.${files ? `\n\n${files}` : ''}\n\nLa firma digitale è obbligatoria: correggi o firma i file prima di avviare la campagna.`
              : `Attenzione: ${invalidRecipientsText(status.invalidCount, status.totalRows)}.${files ? `\n\n${files}` : ''}`);
          }
          return true;
        }
        if (status.status === 'failed') return true;
      } catch {
        // silenzioso: stesso principio del polling stato campagna esistente
      }
    }
    return true;
  };

  const ensureWizSingleAttachmentsUploaded = async (campaignId: string, filesOverride?: File[]): Promise<boolean> => {
    // filesOverride: setWizPdfFiles() è async — un chiamante che l'ha appena
    // invocato nello stesso tick (handleWizSingleSubmit) leggerebbe qui
    // wizPdfFiles ancora allo stato PRIMA dell'update (closure stale, stesso
    // bug già noto per wizValidRows), saltando l'upload al primo invio
    // ("nessun allegato" finché non si torna indietro e si riavanza, quando
    // lo state è finalmente committato dal giro precedente).
    const files = filesOverride !== undefined ? filesOverride : wizPdfFiles;
    if (!wizSingleMode || files.length === 0) return true;
    await uploadAttachmentFilesCore(campaignId, files);
    setWizPdfFiles([]);
    if (wizChannel === 'SEND') {
      return triggerAndAlertSignatureVerification(campaignId);
    }
    return true;
  };

  const addWizSingleAttachmentSlot = () => {
    setWizSingleAttachmentSlots(prev => [
      ...prev,
      { id: `slot-${Date.now()}-${prev.length}`, label: `Allegato ${prev.length + 1}`, file: null },
    ]);
  };

  const removeWizSingleAttachmentSlot = (id: string) => {
    setWizSingleAttachmentSlots(prev => prev.filter(s => s.id !== id));
  };

  const updateWizSingleAttachmentSlot = (id: string, patch: Partial<{ label: string; file: File | null }>) => {
    setWizSingleAttachmentSlots(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));
  };

  const setManualRowOverride = (rowId: string, slotId: string, file: File | null) => {
    setWizManualRows(prev => prev.map(r => {
      if (r.id !== rowId) return r;
      const overrides = { ...r.attachmentOverrides };
      if (file) overrides[slotId] = file;
      else delete overrides[slotId];
      return { ...r, attachmentOverrides: overrides };
    }));
  };

  const handleWizUploadAttachments = async (): Promise<void> => {
    setWizSending(true);
    try {
      const campaignId = wizCampaignId;
      if (!campaignId) {
        // Non dovrebbe più accadere: la bozza viene salvata alla transizione
        // step4->step5 (handleWizAdvanceToStep5), prima che questo step sia
        // raggiungibile. Difesa esplicita invece di procedere silenziosamente.
        alert('Campagna non ancora salvata. Torna indietro e riprova.');
        return;
      }

      // Stesso pattern di upload chunked usato in precedenza da handleWizLaunch per
      // gli allegati (chunk client-side, sotto il limite del reverse proxy esterno
      // ~1MB) — spostato qui perché ora è un passo esplicito del wizard invece che
      // parte del lancio finale, in modo che gli allegati siano già sul server
      // quando serve un "Avvia Test" (Task 10).
      if (wizPdfFiles && wizPdfFiles.length > 0) {
        const lastAttachData = await uploadAttachmentFilesCore(campaignId, wizPdfFiles);

        const discardCount = lastAttachData?.discarded || 0;
        if (discardCount > 0) {
          alert(`Allegati caricati con successo.\nNota: ${discardCount} file non referenziati da alcun cittadino sono stati scartati.`);
        } else {
          alert('Allegati caricati con successo.');
        }

        setWizPdfFiles([]);
        const input = document.getElementById('wiz_pdf_input') as HTMLInputElement;
        if (input) {
          input.value = '';
        }

        // Verifica firma digitale allegati (solo SEND massivo — il singolo la
        // avvia da ensureWizSingleAttachmentsUploaded): avvia il job appena gli
        // allegati sono fisicamente sul server (altrimenti "Allegato non
        // trovato su disco"), poi attende con un poll breve per un alert
        // immediato invece di scoprirlo solo al bottone "Lancia" — il pannello
        // di stato allo step 6/7 resta comunque aggiornato dal proprio poll.
        if (wizChannel === 'SEND' && !wizSingleMode) {
          await triggerAndAlertSignatureVerification(campaignId);
        }
      }
    } catch (err) {
      alert(errorMessage(err, 'Errore durante il caricamento degli allegati.'));
    } finally {
      setWizSending(false);
      setWizUploadProgress(null);
    }
  };

  const handleWizLaunch = async () => {
    if (wizValidRows.length === 0) {
      alert('Non ci sono destinatari validi da inviare.');
      return;
    }
    // SEND massivo con allegati non firmati validamente: lancio consentito
    // solo dopo conferma esplicita (stesso avviso del singolo) — il backend
    // blocca senza il flag forceUnsignedAttachments e traccia la forzatura in audit.
    let forceUnsignedAttachments = false;
    if (wizChannel === 'SEND' && !wizSingleMode && wizSignatureJobStatus?.status === 'done' && wizSignatureJobStatus.invalidCount > 0) {
      if (wizSignatureJobStatus.required) {
        const files = invalidFilesPlainText(wizSignatureJobStatus.invalidFiles, wizSignatureJobStatus.invalidFilesTotal, wizSignatureJobStatus.totalRows);
        alert(`${invalidRecipientsText(wizSignatureJobStatus.invalidCount, wizSignatureJobStatus.totalRows)}.${files ? `\n\n${files}` : ''}\n\nLa firma digitale è obbligatoria (Impostazioni → SEND): correggi o firma i file prima di avviare.`);
        return;
      }
      if (!confirmContinueDespiteInvalidSignature(wizSignatureJobStatus)) return;
      forceUnsignedAttachments = true;
    }
    // Epoca all'inizio del lancio: alla fine si esce dal wizard verso la
    // dashboard solo se l'operatore è ancora qui.
    const epoch = navEpoch.current;
    const generation = wizGenerationRef.current;
    setWizSending(true);

    try {
      let channelConfig: Record<string, unknown> = {};
      if (wizChannel === 'APP_IO') {
        const svc = ioServices.find(s => s.id === wizAppIoServiceId) || ioServices[0];
        channelConfig = {
          ioServiceId: svc ? svc.id : '',
          subject: wizSubject,
          body: wizBody,
          attachments: wizAttachments,
        };
      } else if (wizChannel === 'EMAIL' || wizChannel === 'PEC') {
        const activeCfg = mailConfigs.find(c => c.id === wizMailConfigId);
        channelConfig = {
          subject: wizSubject,
          body: wizBody,
          attachments: wizAttachments,
          mailConfigId: wizMailConfigId,
          from: activeCfg?.fromAddress || '',
        };
      } else if (wizChannel === 'SEND') {
        channelConfig = {
          subject: wizSubject,
          body: wizBody,
          protocolla: true,
          taxonomyCode: wizTaxonomyCode,
          physicalCommunicationType: wizPhysicalCommunicationType,
          attachments: wizAttachments,
        };
        // Vedi commento gemello in buildWizChannelConfigDraft: facoltativo per
        // SEND, va scritto sia in singolo che massivo quando mappato.
        if (wizPostalAddressColumn) {
          channelConfig.physicalAddressConfig = {
            enabled: true,
            addressColumn: wizPostalAddressColumn,
            municipalityColumn: wizPostalMunicipalityColumn,
            zipColumn: wizPostalZipColumn,
            provinceColumn: wizPostalProvinceColumn,
            countryColumn: wizPostalCountryColumn,
          };
        }
      } else if (wizChannel === 'POSTAL') {
        channelConfig.subject = wizSubject;
        // Non usato per la lettera cartacea (generata da allegati, non da
        // body HTML) ma riusato come template PEC/App IO per i destinatari
        // dirottati da INAD o per la co-consegna App IO senza differenziazione
        // — omesso qui, i dirottati/App IO ricevevano solo il testo di default
        // (bug reale: buildWizChannelConfigDraft lo salva in bozza, questo
        // ramo lo perdeva al lancio per il replace completo di channelConfig).
        channelConfig.body = wizBody;
        channelConfig.attachments = wizAttachments;
        channelConfig.postalServiceType = wizPostalServiceType;
        channelConfig.postalReturnReceipt = wizPostalReturnReceipt;
        channelConfig.postalColorPrint = wizPostalColorPrint;
        channelConfig.postalDuplex = wizPostalDuplex;
        if (wizPostalServiceType.startsWith('Agol')) {
          channelConfig.postalAgolTipoNotificante = wizPostalAgolTipoNotificante;
          channelConfig.postalAgolSecondoTentativo = wizPostalAgolSecondoTentativo;
          channelConfig.postalAgolNomeNotificante = wizPostalAgolNomeNotificante;
          channelConfig.postalAgolNumeroCronologico = wizPostalAgolNumeroCronologico;
          if (wizPostalIdCoverPage) channelConfig.postalIdCoverPage = wizPostalIdCoverPage;
        }
        if (wizPostalCodiceContratto) {
          channelConfig.postalCodiceContratto = wizPostalCodiceContratto;
        }
        channelConfig.physicalAddressConfig = {
          enabled: true,
          addressColumn: wizPostalAddressColumn,
          municipalityColumn: wizPostalMunicipalityColumn,
          zipColumn: wizPostalZipColumn,
          provinceColumn: wizPostalProvinceColumn,
          countryColumn: wizPostalCountryColumn,
        };
        if (wizPostalUserDataColumn) {
          channelConfig.userDataColumn = wizPostalUserDataColumn;
        }
      }

      if ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none') {
        const defaultSvc = ioServices.find(s => s.id === wizAppIoServiceId) || ioServices.find(s => s.isDefault) || ioServices[0];
        if (defaultSvc) {
          channelConfig.secondaryChannels = [{
            channel: 'APP_IO',
            mode: wizAppIoMode,
            ioServiceId: defaultSvc.id,
            ...(wizAppIoDifferentiate ? { subjectOverride: wizAppIoSubjectOverride, bodyOverride: wizAppIoBodyOverride } : {}),
          }];
        }
      }

      if (wizChannel !== 'SEND') {
        channelConfig.protocolla = wizProtocolla || groupForcesProtocol();
      }

      // Sempre impostato, qualunque canale: backend legge wizSingleMode per
      // decidere se saltare il check INAD bulk (inadCheckEnabled = !isWizSingleMode
      // in campaigns.service.ts) — se assente qui, un invio singolo PEC/POSTAL/EMAIL
      // rilanciato da questa funzione veniva trattato come bulk, con INAD che
      // dirottava il canale (bug reale: raccomandata AR dirottata su PEC).
      channelConfig.wizSingleMode = wizSingleMode;

      if (wizPaymentEnabled) {
        channelConfig.paymentConfig = {
          enabled: true,
          amountColumn: wizPaymentAmountCol,
          amountType: wizPaymentAmountType,
          noticeNumberColumn: wizPaymentNoticeCol,
          dueDateColumn: wizPaymentDueDateCol || null,
          payeeFiscalCodeType: wizPaymentPayeeType,
          payeeFiscalCodeStatic: wizPaymentPayeeType === 'static' ? wizPaymentPayeeStatic : null,
          payeeFiscalCodeColumn: wizPaymentPayeeType === 'column' ? wizPaymentPayeeCol : null,
        };
      }

      if (wizPecReserveMailConfigId) {
        channelConfig.pecReserveMailConfigId = wizPecReserveMailConfigId;
      }
      if (wizMapping.codice_fiscale) {
        channelConfig.csvMapping = wizMapping;
      }
      // La PATCH sostituisce channelConfig per intero: senza lo stato wizard
      // un lancio BLOCCATO (firma, allegati…) lascia una bozza che "Riprendi"
      // apre dal passo 1 senza CSV (bug reale). Stesse chiavi lette da handleResumeDraft.
      const draftCfg = buildWizChannelConfigDraft(wizStep);
      for (const key of ['wizStep', 'wizRowCount', 'wizSingleMode', 'wizCsvFilename', 'wizCsvHasHeaders']) {
        if (draftCfg[key] !== undefined) channelConfig[key] = draftCfg[key];
      }

      let campaignObj: { id: string };
      if (wizCampaignId) {
        const patchRes = await apiFetch(`/campaigns/${wizCampaignId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc || wizSubject || wizName,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
          }),
        });
        if (!patchRes.ok) throw new Error('Errore durante l\'aggiornamento della bozza');
        campaignObj = { id: wizCampaignId };
      } else {
        const res = await apiFetch(`/campaigns`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: wizName,
            description: wizDesc || wizSubject || wizName,
            channelType: wizChannel,
            channelConfig,
            isLegalValue: isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue || groupForcesLegalValue(),
            groupId: wizGroupId ?? undefined,
          }),
        });
        if (!res.ok) throw new Error('Errore durante la creazione della campagna');
        campaignObj = await res.json();
      }

      if (!(await ensureWizSingleAttachmentsUploaded(campaignObj.id))) return;

      const blob = buildNormalizedRecipientsCsvBlob();

      setWizUploadProgress({ label: 'Caricamento destinatari', loaded: 0, total: blob.size });
      const uploadData = await uploadFileInChunks(
        `${ADMIN_API_BASE}/campaigns/${campaignObj.id}/recipients/upload`,
        token!,
        blob,
        'normalized_recipients.csv',
        (loaded) => setWizUploadProgress(p => (p ? { ...p, loaded } : p)),
        () => setWizUploadProgress({ label: 'Elaborazione destinatari in corso', loaded: blob.size, total: blob.size }),
      );
      setWizUploadProgress(null);
      if (uploadData?.blocked) {
        throw new Error(uploadData.message || 'Errore durante il caricamento dei destinatari.');
      }

      // Nota: l'upload degli allegati PDF/ZIP personalizzati NON avviene più qui —
      // è stato spostato al passo dedicato del wizard (Step 5 "Upload Allegati",
      // handleWizUploadAttachments) che gira PRIMA di arrivare a questo riepilogo,
      // in modo che gli allegati siano già sul server quando serve un "Avvia Test".

      const launchRes = await apiFetch(`/campaigns/${campaignObj.id}/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(forceUnsignedAttachments ? { forceUnsignedAttachments: true } : {}),
      });

      if (!launchRes.ok) {
        const errBody = await launchRes.json().catch(() => null);
        throw new Error(errBody?.message || 'Errore durante il lancio della campagna.');
      }

      // launch() risponde 200 anche quando blocca il lancio (allegati mancanti):
      // il reverse proxy di produzione intercetta le risposte non-2xx e ne
      // sostituisce il body con una pagina HTML propria, rendendo illeggibile
      // il messaggio di errore — vedi campaigns.service.ts::launch().
      const launchData = await launchRes.json().catch(() => null);
      if (launchData?.blocked) {
        throw new Error(launchData.message || 'Impossibile avviare la campagna.');
      }

      if (launchData?.signatureWarning) {
        alert(`Attenzione: ${launchData.signatureWarning}`);
      }

      const hasNextBucket = wizGroupChannels.length > 0 && wizGroupIndex < wizGroupChannels.length - 1;
      if (hasNextBucket) {
        const justLaunchedChannel = wizChannel;
        const nextIndex = wizGroupIndex + 1;
        const nextChannel = wizGroupChannels[nextIndex];
        setWizGroupIndex(nextIndex);
        setWizSubject('');
        setWizBody('');
        // syncManualBucket costruisce già il CSV/allegati/bozza del prossimo
        // bucket — senza questa chiamata esplicita lo step Template si
        // apriva con "0 destinatari" (bug reale, trovato in verifica
        // browser): saltare direttamente a setWizStep senza ricostruire il
        // CSV lasciava wizValidRows vuoto per il canale successivo, mai
        // popolato perché la costruzione avveniva solo dal form (Step 1),
        // mai attraversato per i bucket 2+.
        const needsTemplateStep = nextChannel === 'EMAIL' || nextChannel === 'PEC' || nextChannel === 'APP_IO';
        // Bozza del canale successivo: nel wizard ancora aperto, oppure in
        // memoria se l'operatore è uscito dal wizard senza aprirne un altro
        // ("Riprendi" dalla Lista la riapre con il gruppo). "Procedi" solo se
        // è ancora qui; se nel frattempo è entrato in un wizard, la campagna
        // lanciata non resta modificabile (releaseLaunchedDraft).
        const stillHere = navEpoch.current === epoch;
        if (stillHere || (routeRef.current.view !== 'invio-massivo-wizard' && wizGenerationRef.current === generation)) {
          await syncManualBucket(nextChannel, wizManualRows, needsTemplateStep ? 4 : 6, true, true, wizGroupId ?? undefined);
          if (navEpoch.current === epoch) {
            alert(`Canale "${justLaunchedChannel}" del gruppo lanciato. Procedi con il prossimo canale: "${nextChannel}".`);
          } else {
            if (routeRef.current.view === 'invio-massivo-wizard') releaseLaunchedDraft(campaignObj.id);
            alert(`Canale "${justLaunchedChannel}" del gruppo lanciato. La bozza del canale "${nextChannel}" è in Lista Campagne: riprendila da lì.`);
          }
        } else {
          // Nel frattempo è stato aperto un altro wizard: non si tocca.
          releaseLaunchedDraft(campaignObj.id);
          alert(`Canale "${justLaunchedChannel}" del gruppo lanciato. Il canale "${nextChannel}" non è stato preparato perché è stato aperto un altro invio: crealo con "Nuova campagna".`);
        }
      } else {
        fetchCampaigns();
        if (navEpoch.current === epoch) {
          resetWizard();
          navigate({ view: 'dashboard' }, { origin: 'auto', intent: 'leave-wizard' });
        } else {
          releaseLaunchedDraft(campaignObj.id);
        }
        alert(
          wizGroupChannels.length > 0
            ? 'Gruppo multicanale completato: tutte le campagne sono state avviate.'
            : 'Campagna creata e avviata con successo! I messaggi sono in coda.'
        );
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert(errorMessage(err, 'Errore durante l\'invio della campagna.'));
    } finally {
      setWizSending(false);
      setWizUploadProgress(null);
    }
  };

  // Step 7: invio di un singolo destinatario di prova su una campagna già
  // creata (bozza patchata almeno fino allo step Upload Allegati, quindi
  // wizCampaignId è già valorizzato — vedi disabled del pulsante "Avvia Test").
  // extraData riusa l'intera prima riga CSV, sovrascrivendo solo le chiavi
  // colonna reali (wizMapping) con i valori del form, così i
  // placeholder %%...%% del template restano coerenti con l'anteprima.
  const handleWizTestSend = async (): Promise<void> => {
    setWizTestError(null);
    setWizTestSubmitting(true);
    try {
      if (!wizCampaignId) throw new Error('Campagna non ancora salvata.');
      if (!wizTestSendAllowed) throw new Error('Invio di prova disponibile solo per Email, PEC, App IO e per la Postalizzazione con App IO o controllo INAD attivi.');
      if (!wizTestForm.codiceFiscale.trim()) throw new Error('Codice Fiscale obbligatorio.');
      if (!(await ensureWizSingleAttachmentsUploaded(wizCampaignId))) return;

      const first = wizValidRows[0] ?? {};
      const extraData: Record<string, string> = { ...first };
      // Normalizza il nominativo con lo stesso helper usato dal lancio reale
      // (getWizRowFullName), altrimenti extraData['full_name'] resta assente
      // a meno che il CSV sorgente non abbia letteralmente una colonna
      // "full_name" — il backend (launchTestSend) legge solo quella chiave.
      extraData['full_name'] = getWizRowFullName(first);
      if (wizMapping.codice_fiscale) extraData[wizMapping.codice_fiscale] = wizTestForm.codiceFiscale;
      if (wizChannel === 'EMAIL' && wizMapping.email) extraData[wizMapping.email] = wizTestForm.email;
      if (wizChannel === 'PEC' && wizMapping.pec) extraData[wizMapping.pec] = wizTestForm.pec;

      const res = await apiFetch(`/campaigns/${wizCampaignId}/test-send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codiceFiscale: wizTestForm.codiceFiscale,
          email: wizChannel === 'EMAIL' ? wizTestForm.email : undefined,
          pec: wizChannel === 'PEC' ? wizTestForm.pec : undefined,
          extraData,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.blocked) {
        throw new Error(data.message || 'Invio di prova bloccato.');
      }
      if (!res.ok) {
        throw new Error(data?.message || 'Errore durante l\'invio di prova.');
      }

      setWizTestHistory((prev) => [
        { attemptId: data.attemptId, codiceFiscale: wizTestForm.codiceFiscale, sentAt: new Date().toISOString() },
        ...prev,
      ]);
      if (data.testCampaignId) {
        setWizTestCampaignId(data.testCampaignId);
      }
    } catch (err) {
      setWizTestError(err instanceof Error ? err.message : 'Errore durante l\'invio di prova.');
    } finally {
      setWizTestSubmitting(false);
    }
  };

  // Al ritorno dal dettaglio campagna alla lista, la riga della campagna appena
  // vista viene portata in vista ed evidenziata per qualche secondo.
  const prevViewRef = useRef(view);
  const highlightScrolledRef = useRef(false);
  useEffect(() => {
    if (prevViewRef.current === 'campaign-detail' && view === 'invio-massivo' && selectedCampaignIdRef.current) {
      highlightScrolledRef.current = false;
      setHighlightCampaignId(selectedCampaignIdRef.current);
    } else if (view !== 'invio-massivo') {
      setHighlightCampaignId(null);
    }
    prevViewRef.current = view;
  }, [view, setHighlightCampaignId, selectedCampaignIdRef]);
  useEffect(() => {
    if (!highlightCampaignId || view !== 'invio-massivo' || highlightScrolledRef.current) return;
    // La lista può arrivare dopo il cambio vista: si riprova a ogni aggiornamento.
    const row = document.querySelector(`tr[data-campaign-id="${CSS.escape(highlightCampaignId)}"]`);
    if (!row) return;
    highlightScrolledRef.current = true;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [highlightCampaignId, view, campaigns]);
  useEffect(() => {
    if (!highlightCampaignId) return;
    const t = setTimeout(() => setHighlightCampaignId(null), 4000);
    return () => clearTimeout(t);
  }, [highlightCampaignId, setHighlightCampaignId]);

  // Valori del render più recente letti da navigate: scritti in un effetto
  // (mai letti durante il render), così anche i rinvii dopo un await vedono
  // ruolo, flag IUN e wizard aggiornati invece della closure del clic.
  const navCtxRef = useRef<Pick<NavContext, 'role' | 'sendIunLookup' | 'wizardInMemory'>>({ role, sendIunLookup: 'unknown', wizardInMemory: null });
  useEffect(() => {
    navCtxRef.current = {
      role,
      sendIunLookup,
      wizardInMemory: { mode: wizSingleMode ? 'singolo' : 'massivo', campaignId: wizCampaignId },
    };
  });

  // Unico punto che cambia indirizzo e vista: decisione da resolveNavigation
  // (navigation.ts), poi epoca, cronologia, reset d'azione, scroll, route.
  // keepEpoch: solo per l'indirizzo che segue la bozza dentro lo stesso wizard
  // (nuova → bozza, bozza del canale successivo di un gruppo): il flusso di
  // salvataggio/lancio in corso resta valido e prosegue.
  // lastPushRef: ultimo push (chiavi da/a) senza altre scritture della
  // cronologia dopo; un rinvio verso la voce appena lasciata (es. dettaglio
  // non accessibile aperto dalla Lista) torna indietro invece di aggiungere
  // una seconda voce uguale.
  const lastPushRef = useRef<{ from: string; to: string } | null>(null);
  const navigate = useLatestCallback((target: Route | null, opts: { origin?: NavOrigin; intent?: NavIntent; keepEpoch?: boolean } = {}): void => {
    const origin = opts.origin ?? 'click';
    const decision = resolveNavigation(target, {
      origin,
      intent: opts.intent,
      current: routeRef.current,
      ...navCtxRef.current,
      lastPush: lastPushRef.current,
    });
    const next = decision.route;
    const prevKey = routeKey(routeRef.current);
    if (!opts.keepEpoch && (routeKey(next) !== prevKey || decision.resetWizard || decision.resetViewState)) navEpoch.current++;
    routeRef.current = next;
    const history = browserHistory();
    const path = routeToPath(next);
    if (decision.history !== 'none') lastPushRef.current = decision.history === 'push' ? { from: prevKey, to: routeKey(next) } : null;
    if (decision.history === 'push') history.push(path);
    else if (decision.history === 'replace') history.replace(path);
    // Il popstate che segue trova routeRef già allineato e non fa nulla.
    // Accettato: Avanti dopo questo rinvio riapre una volta la pagina che
    // ha fallito (la voce resta in avanti), che rinvia di nuovo.
    else if (decision.history === 'back') history.back();
    else if (origin === 'boot') {
      // Stessa route ma indirizzo non canonico (es. /impostazioni/personalizzazione, slash finale).
      const cur = history.current();
      if (cur.pathname + cur.hash !== path) history.replace(path);
    }
    if (decision.resetWizard) {
      wizard.resetWizard();
      if (next.view === 'invio-massivo-wizard' && 'wizardMode' in next && next.wizardMode === 'singolo') setWizSingleMode(true);
    }
    // Reset di stato d'ingresso: solo entrando da un'azione, mai con Indietro/Avanti.
    if (decision.resetViewState) {
      if (next.view === 'audit-logs') memory.audit.reset();
      else if (next.view === 'cerca-domicilio') memory.cercaDomicilio.reset();
    }
    if (decision.scrollTop) window.scrollTo(0, 0);
    setRoute(next);
    if (origin === 'click' && routeKey(next) === prevKey) setSameRouteClick(n => n + 1);
    // Clic su un link alla campagna già aperta: la route non cambia, quindi
    // l'effetto del dettaglio non riparte; si aggiornano i dati (stessa
    // campagna: filtri e pagina restano).
    if (origin === 'click' && next.view === 'campaign-detail' && routeKey(next) === prevKey && token) {
      void detail.loadCampaignDetail(next.campaignId, navEpoch.current);
    }
  });

  // Indietro/Avanti: solo route dall'indirizzo + epoca, nessuno stato dalla closure.
  useEffect(() => {
    const history = browserHistory();
    return history.onPop(() => {
      lastPushRef.current = null;
      const cur = history.current();
      const parsed = pathToRoute(cur.pathname, cur.hash);
      const next: Route = parsed ?? { view: 'dashboard' };
      // Eccezione voluta a "la history si scrive solo via navigate": indirizzo
      // sconosciuto o non canonico (es. /impostazioni/xyz, slash finale) ->
      // replace con la forma canonica, senza nuova voce.
      if (!isCanonicalPath(cur.pathname, cur.hash)) history.replace(routeToPath(next));
      if (routeKey(next) === routeKey(routeRef.current)) return;
      routeRef.current = next;
      navEpoch.current++;
      setRoute(next);
    });
  }, []);

  // Ogni cambio di route (navigate o Indietro/Avanti) chiude le finestre
  // globali della shell: Abbinamento OCR da CSV (non durante la scrittura:
  // resta aperta con l'esito), menu tag destinatari, sidebar mobile. Il
  // Dettaglio Notifica si chiude da sé (NotificationDetailProvider).
  const currentRouteKey = routeKey(route);
  useEffect(() => {
    if (!ocrImportWritingRef.current) setOcrImportOpen(false);
    setRecipientsTagsMenuOpen(false);
    setSidebarOpen(false);
  }, [currentRouteKey]);

  // Titolo della scheda: vista (dettaglio: nome campagna), ente, prodotto.
  const titleCampaignName = detailRouteId && campaign?.id === detailRouteId ? campaign.name : null;
  useEffect(() => {
    document.title = documentTitle(view, { ente: brandName === DEFAULT_BRAND_NAME ? null : brandName, campaignName: titleCampaignName });
  }, [view, brandName, titleCampaignName]);

  // Correzione d'avvio dell'indirizzo (route sconosciuta, vista non permessa,
  // forma non canonica), una volta per token: all'avvio con sessione e dopo
  // ogni login. Navigate in un effetto: vedi l'elenco sopra le guardie di vista.
  const bootCorrectedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!token || bootCorrectedFor.current === token) return;
    bootCorrectedFor.current = token;
    const cur = browserHistory().current();
    navigate(pathToRoute(cur.pathname, cur.hash), { origin: 'boot' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una volta per token; navigate legge ruolo e route dai ref aggiornati
  }, [token]);

  // Tutti i dati del dettaglio campagna (chiamato da loadCampaignDetail).
  // Ogni fetch scrive solo se la campagna è ancora quella aperta
  // (isCurrentCampaign); il rinvio su 404 controlla anche l'epoca.
  const fetchCampaignData = async (id: string, epoch: number): Promise<void> => {
    void fetchResendLatestJob(id);
    fetchFailureGroups(id);
    fetchChannelBreakdown(id);
    fetchEffectiveChannelBreakdown(id);
    fetchCampaignSendStageCounts(id);
    fetchSendStatusBreakdown(id);
    fetchPostalStatusBreakdown(id);
    fetchPostalDeliveryStatusBreakdown(id);
    fetchMaggioliSummary(id);
    fetchCampaignCost(id);
    fetchCampaignCostSavings(id);
    fetchCampaignPaymentTotal(id);
    fetchDownloadCombinationStats(id);
    fetchRecipientsFilterOptions(id);
    await fetchCampaignDetail(id, epoch);
  };

  // Dettaglio campagna: carica a ogni ingresso sulla route (clic, Indietro/
  // Avanti, refresh, link diretto dopo il login). Guardia idempotente contro la
  // doppia esecuzione di StrictMode; azzerata uscendo, così il rientro ricarica.
  const detailLoadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!detailRouteId || !token) { detailLoadedFor.current = null; return; }
    const key = `${detailRouteId}|${token}`;
    if (detailLoadedFor.current === key) return;
    detailLoadedFor.current = key;
    void loadCampaignDetail(detailRouteId, navEpoch.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger: route + token; i caricatori non sono memoizzati
  }, [detailRouteId, token]);

  // Un lancio multicanale (stesso group_id) conta come UNA campagna in
  // lista — conteggi sommati, stato peggiore vince, canale = elenco dei
  // canali coinvolti. Opera sull'elenco COMPLETO prima di filtro/ricerca/
  // paginazione, così il raggruppamento è corretto indipendentemente da
  // quale pagina/filtro l'operatore sta guardando (findAll() backend non
  // pagina comunque, nessun cambio lato server oltre group_id).
  const CAMPAIGN_STATUS_SEVERITY: Record<Campaign['status'], number> = {
    failed: 6, running: 5, checking_inad: 4, queued: 3, draft: 2, completed: 1, cancelled: 0,
  };

  const aggregateCampaignGroups = (source: Campaign[]): Campaign[] => {
    const byGroup = new Map<string, Campaign[]>();
    const ungrouped: Campaign[] = [];
    for (const c of source) {
      if (!c.groupId) { ungrouped.push(c); continue; }
      const list = byGroup.get(c.groupId) || [];
      list.push(c);
      byGroup.set(c.groupId, list);
    }

    const aggregates: Campaign[] = [];
    for (const members of byGroup.values()) {
      if (members.length === 1) { ungrouped.push(members[0]); continue; }
      const sorted = [...members].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      const primary = sorted[0];
      const worstStatus = sorted.reduce((worst, m) =>
        CAMPAIGN_STATUS_SEVERITY[m.status] > CAMPAIGN_STATUS_SEVERITY[worst] ? m.status : worst, sorted[0].status);
      aggregates.push({
        ...primary,
        status: worstStatus,
        totalRecipients: sorted.reduce((sum, m) => sum + m.totalRecipients, 0),
        sentCount: sorted.reduce((sum, m) => sum + m.sentCount, 0),
        failedCount: sorted.reduce((sum, m) => sum + m.failedCount, 0),
        isGroupAggregate: true,
        groupMemberIds: sorted.map(m => m.id),
        groupChannels: Array.from(new Set(sorted.map(m => m.channelType))),
        groupActionMember: sorted.find(m => m.status === worstStatus),
        // Bozza multicanale: lo stato firma è quello del membro SEND.
        signatureState: sorted.find(m => m.channelType === 'SEND' && m.status === 'draft')?.signatureState ?? null,
      });
    }

    return [...ungrouped, ...aggregates].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  };

  const getFilteredCampaigns = (): Campaign[] => {
    let result = aggregateCampaignGroups(campaigns);

    if (campaignSearch.trim()) {
      const q = campaignSearch.trim().toLowerCase();
      result = result.filter(c =>
        c.name.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
      );
    }

    if (campaignStatusFilter) {
      result = result.filter(c => campaignDisplayStatus(c) === campaignStatusFilter);
    }

    if (campaignAuthorFilter) {
      result = result.filter(c => c.createdBy === campaignAuthorFilter);
    }

    if (campaignStartDate) {
      const startMs = new Date(`${campaignStartDate}T00:00:00`).getTime();
      result = result.filter(c => new Date(c.createdAt).getTime() >= startMs);
    }

    if (campaignEndDate) {
      const endMs = new Date(`${campaignEndDate}T23:59:59.999`).getTime();
      result = result.filter(c => new Date(c.createdAt).getTime() <= endMs);
    }

    if (campaignTaxonomyFilter) {
      result = result.filter(c => {
        // Aggregato multicanale: la tassonomia è quella del membro SEND.
        const send = c.isGroupAggregate
          ? campaigns.find(m => c.groupMemberIds?.includes(m.id) && m.channelType === 'SEND')
          : c.channelType === 'SEND' ? c : undefined;
        return send !== undefined && campaignTaxonomyKey(send) === campaignTaxonomyFilter;
      });
    }

    if (campaignTypeFilter) {
      result = result.filter(c => {
        // Aggregato multicanale (stesso group_id): channelConfig del solo
        // membro "primary" non basta a classificare il sottotipo postale di
        // OGNI membro — match più permissivo sul solo canale, ignorando la
        // distinzione Ordinaria/AR per questo caso raro.
        if (c.isGroupAggregate && c.groupChannels) {
          return campaignTypeFilter.startsWith('POSTAL')
            ? c.groupChannels.includes('POSTAL')
            : (c.groupChannels as string[]).includes(campaignTypeFilter);
        }
        return campaignTypeKey(c) === campaignTypeFilter;
      });
    }

    return result;
  };

  // Affianca ogni campagna di prova (isTest) alla propria bozza madre nell'elenco,
  // stesso pattern di raggruppamento adiacente usato per i template gemelli
  // (getGroupedTemplates) — senza questo, una campagna di prova appare come riga
  // scollegata e indistinguibile altrove nell'elenco, con solo un link testuale
  // a collegarla alla madre.
  const getGroupedCampaigns = (sourceList: Campaign[] = campaigns): Campaign[] => {
    const list: Campaign[] = [];
    const visited = new Set<string>();
    for (const c of sourceList) {
      if (visited.has(c.id)) continue;
      if (c.isTest && c.parentCampaignId) {
        const parent = sourceList.find(x => x.id === c.parentCampaignId && !visited.has(x.id));
        if (parent) {
          visited.add(parent.id);
          visited.add(c.id);
          list.push(parent, c);
          continue;
        }
      } else {
        const child = sourceList.find(x => x.isTest && x.parentCampaignId === c.id && !visited.has(x.id));
        if (child) {
          visited.add(c.id);
          visited.add(child.id);
          list.push(c, child);
          continue;
        }
      }
      visited.add(c.id);
      list.push(c);
    }
    return list;
  };

  const fetchChannelBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/channel-stats`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setChannelBreakdown(data.breakdown);
    } catch {
      // Non bloccante: la pagina dettaglio resta usabile senza il breakdown.
    }
  };

  const fetchEffectiveChannelBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/effective-channel-stats`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setEffectiveChannelBreakdown(data.breakdown);
    } catch {
      // Non bloccante: la pagina dettaglio resta usabile senza il breakdown.
    }
  };

  const fetchCampaignSendStageCounts = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/send-stage-counts`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignSendStageCounts(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra a stadi.
    }
  };

  const fetchSendStatusBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/send-status-breakdown`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setSendStatusBreakdown(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra.
    }
  };

  // Mai nel polling da 5 s: ricalcola gli esiti di tutta la campagna.
  const fetchMaggioliSummary = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/maggioli-export-summary`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setMaggioliSummary(data);
    } catch {
      // Non bloccante: senza riepilogo il bottone non compare.
    }
  };

  const fetchPostalStatusBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/postal-status-breakdown`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setPostalStatusBreakdown(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra.
    }
  };

  const fetchPostalDeliveryStatusBreakdown = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/postal-delivery-status-breakdown`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setPostalDeliveryStatusBreakdown(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza la barra.
    }
  };

  const fetchCampaignCost = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/cost`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignCost(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza il costo.
    }
  };

  const fetchCampaignCostSavings = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/cost-savings`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignCostSavings(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza il risparmio.
    }
  };

  const fetchCampaignPaymentTotal = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/payment-total`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setCampaignPaymentTotal(data);
    } catch {
      // Non bloccante: il dettaglio campagna resta usabile senza il totale PagoPA.
    }
  };

  const RECIPIENTS_PAGE_SIZE = 50;

  const handlePageChange = (newPage: number) => {
    setRecipientsPageNum(newPage);
    if (selectedCampaignId) {
      fetchRecipientsPage(
        selectedCampaignId,
        newPage,
        recipientsSearch,
        recipientsStatusFilter,
        recipientsDeliveryStatusFilter,
        recipientsTagsFilter,
        recipientsDownloadFilter,
        recipientsPostalDeliveryStatusFilter,
        recipientsSortBy,
        recipientsSortDir,
      );
    }
  };

  const handleSortRecipients = (col: string) => {
    let nextDir: 'ASC' | 'DESC' = 'ASC';
    if (recipientsSortBy === col) {
      nextDir = recipientsSortDir === 'ASC' ? 'DESC' : 'ASC';
    }
    setRecipientsSortBy(col);
    setRecipientsSortDir(nextDir);
    if (selectedCampaignId) {
      fetchRecipientsPage(
        selectedCampaignId,
        recipientsPageNum,
        recipientsSearch,
        recipientsStatusFilter,
        recipientsDeliveryStatusFilter,
        recipientsTagsFilter,
        recipientsDownloadFilter,
        recipientsPostalDeliveryStatusFilter,
        col,
        nextDir,
      );
    }
  };

  const fetchRecipientsPage = async (
    campaignId: string,
    page: number = recipientsPageNum,
    search: string = recipientsSearch,
    statusFilter: string = recipientsStatusFilter,
    deliveryStatusFilter: string = recipientsDeliveryStatusFilter,
    tagsFilter: string[] = recipientsTagsFilter,
    downloadFilter: string = recipientsDownloadFilter,
    postalDeliveryStatusFilter: string = recipientsPostalDeliveryStatusFilter,
    sortBy: string = recipientsSortBy,
    sortDir: string = recipientsSortDir,
    downloadChannelFilter: string = recipientsDownloadChannelFilter,
    resentFilter: string = recipientsResentFilter,
  ) => {
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(RECIPIENTS_PAGE_SIZE) });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (deliveryStatusFilter) params.set('deliveryStatus', deliveryStatusFilter);
      if (postalDeliveryStatusFilter) params.set('postalDeliveryStatus', postalDeliveryStatusFilter);
      if (tagsFilter.length > 0) params.set('tags', tagsFilter.join(','));
      if (downloadFilter) params.set('hasDownload', downloadFilter);
      if (downloadChannelFilter) params.set('downloadChannels', downloadChannelFilter);
      if (resentFilter) params.set('resent', resentFilter);
      if (sortBy) params.set('sortBy', sortBy);
      if (sortDir) params.set('sortDir', sortDir);
      const res = await apiFetch(`/campaigns/${campaignId}/stats/recipients?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(campaignId)) return;
      setRecipientsPage(data);
    } catch {
      // Non bloccante: la tabella resta sullo stato precedente.
    }
  };

  const fetchRecipientsFilterOptions = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/stats/recipients/filter-options`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(campaignId)) return;
      setRecipientsFilterOptions(data);
    } catch {
      // Non bloccante: le select filtro restano vuote.
    }
  };

  const fetchDownloadCombinationStats = async (id: string) => {
    try {
      const res = await apiFetch(`/campaigns/${id}/download-combination-stats`);
      if (!res.ok) return;
      const data = await res.json();
      if (!isCurrentCampaign(id)) return;
      setDownloadCombinations(data.combinations && data.combinations.length > 0 ? data.combinations : null);
      setPostalNoDigitalDownloaded(data.postalNoDigitalDownloaded ?? 0);
    } catch {
      // Non bloccante.
    }
  };

  const fetchOnlineCount = async () => {
    try {
      const res = await apiFetch('/presence/online');
      if (res.ok) {
        const data = await res.json();
        setOnlineCount(data.count);
      }
      if (role === 'admin') {
        const usersRes = await apiFetch('/presence/online-users');
        if (usersRes.ok) setOnlineUsers(await usersRes.json());
      }
    } catch {
      // silenzioso: badge informativo, mai stato di errore visibile
    }
  };

  const fetchRecentActivity = async () => {
    setRecentActivityLoading(true);
    setRecentActivityError(null);
    try {
      const res = await apiFetch('/campaigns/recent-activity');
      if (!res.ok) throw new Error('Impossibile caricare le campagne recenti.');
      setRecentActivityCampaigns(await res.json());
    } catch (err) {
      if (!(err instanceof ApiAuthError)) setRecentActivityError('Impossibile caricare le campagne recenti.');
    } finally {
      setRecentActivityLoading(false);
    }
  };

  const handleLaunchCampaign = async () => {
    if (!campaign) return;
    if (!confirm(`Sei sicuro di voler lanciare la campagna "${campaign.name}"? L'invio ai destinatari avverrà asincronamente.`)) {
      return;
    }
    setLaunching(true);
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/launch`, {
        method: 'POST',
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.message || 'Errore durante il lancio della campagna');
      }
      // launch() risponde 200 anche quando blocca (vedi handleWizLaunch): senza
      // questo controllo un lancio bloccato veniva mostrato come riuscito.
      const launchData = await res.json().catch(() => null);
      if (launchData?.blocked) {
        throw new Error(launchData.message || 'Impossibile avviare la campagna.');
      }
      alert('Campagna lanciata con successo!');
      await fetchCampaignDetail(campaign.id);
      await fetchCampaigns();
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert(errorMessage(err));
    } finally {
      setLaunching(false);
    }
  };

  const handleRetryInadCheck = async (campaignId: string) => {
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/inad-check/retry`, { method: 'POST' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Errore durante il riavvio della verifica INAD');
      }
      await fetchCampaignDetail(campaignId);
      const statusData = await fetchInadStatus(campaignId);
      if (statusData && statusData.batches.some((b) => !b.done && b.state !== 'DISPONIBILE')) {
        const states = statusData.batches
          .map((b) => (b.state === 'PRESA_IN_CARICO' ? 'Presa in carico' : 'In elaborazione'))
          .join(', ');
        alert(`Verifica riprovata. INAD (AgID) sta ancora elaborando la richiesta (${states}). La campagna procederà automaticamente non appena INAD renderà disponibili i dati.`);
      }
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err));
    }
  };

  const handleSkipInadCheck = async (campaignId: string) => {
    if (!confirm('Saltare la verifica INAD e procedere con i canali configurati?')) return;
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/inad-check/skip`, { method: 'POST' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Errore durante il salto della verifica INAD');
      }
      await fetchCampaignDetail(campaignId);
      await fetchCampaigns();
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      alert(errorMessage(err));
    }
  };

  const handleCancelCampaign = async () => {
    if (!campaign) return;
    if (!confirm(`Annullare la campagna "${campaign.name}"? I messaggi già inviati NON verranno toccati, ma quelli ancora in coda saranno eliminati e non potranno più essere inviati. L'operazione è irreversibile.`)) {
      return;
    }
    setCancelling(true);
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/cancel`, {
        method: 'POST',
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.message || 'Errore durante l\'annullamento della campagna');
      }
      const data = await res.json();
      alert(`Campagna annullata. Destinatari rimossi dalla coda: ${data.cancelled}.`);
      await fetchCampaignDetail(campaign.id);
      await fetchCampaigns();
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  const openContentCorrection = (campaign: { channelConfig?: CampaignChannelConfig }) => {
    setContentCorrectionSubject((campaign.channelConfig?.subject as string) || '');
    setContentCorrectionBody((campaign.channelConfig?.body as string) || '');
    setContentCorrectionError(null);
    setContentCorrectionOpen(true);
  };

  const handleSaveContentCorrection = async (campaignId: string) => {
    setContentCorrectionSaving(true);
    setContentCorrectionError(null);
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/content`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: contentCorrectionSubject, body: contentCorrectionBody }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setContentCorrectionError(body.message || 'Errore durante il salvataggio');
        return;
      }
      setContentCorrectionOpen(false);
      await fetchCampaignDetail(campaignId);
    } catch {
      setContentCorrectionError('Errore di connessione durante il salvataggio');
    } finally {
      setContentCorrectionSaving(false);
    }
  };

  // Cap deve combaciare con MAX_BULK_RESEND_SIZE lato backend
  // (campaign-content-correction.service.ts) — fix review finale #5: a
  // differenza del retry bulk (solo DB), il branch App IO qui fa fino a 2
  // chiamate HTTP esterne per destinatario, un batch grande rischia il
  // timeout del reverse proxy davanti al backend in produzione.
  const MAX_RESEND_BY_OUTCOME_SIZE = 100;

  const handleResendByOutcome = async (campaignId: string, outcome: 'both' | 'inadDiverted', _count: number) => {
    setResendingOutcome(outcome);
    try {
      // 'inadDiverted' non è una categoria di classifyChannelOutcome (è un
      // flag INAD indipendente, vedi getChannelBreakdown) — per questa
      // categoria l'elenco destinatari si ottiene filtrando lato client
      // sui destinatari con inadCheck.diverted true, non dal nuovo endpoint
      // recipients-by-channel-outcome (che copre solo le 5 categorie
      // primaryOnly/both/appIoOnly/appIoDespitePrimaryFail/neither).
      //
      // Il conteggio va calcolato QUI, prima della conferma operatore — il
      // parametro `count`/`_count` passato dalla JSX è il totale sull'INTERA
      // campagna (channelBreakdown.*), ma per 'inadDiverted' l'elenco reale
      // usato sotto è filtrato lato client sulla sola pagina/riga
      // attualmente caricata in `recipientsPage` (max 50, ed eventualmente
      // ulteriormente ristretta da un filtro ricerca/stato attivo
      // sull'operatore) — mostrare il totale campagna nella conferma
      // prometterebbe un numero diverso da quello davvero agito (fix review
      // finale #6).
      let recipientIds: string[] = [];
      if (outcome === 'both') {
        const res = await apiFetch(`/campaigns/${campaignId}/recipients-by-channel-outcome?outcome=both`);
        const body = await res.json();
        recipientIds = body.recipientIds || [];
      } else {
        recipientIds = (recipientsPage?.items || [])
          .filter((r) => r.inadCheck?.diverted)
          .map((r) => r.id);
      }
      if (recipientIds.length === 0) {
        alert('Nessun destinatario trovato per questa categoria.');
        return;
      }
      if (!confirm(`Rimandare il contenuto corretto a ${recipientIds.length} destinatari? Il canale primario POSTAL/SEND non verrà mai ripetuto.`)) return;

      // Il backend cappa a MAX_RESEND_BY_OUTCOME_SIZE per chiamata (costo I/O
      // esterno per-destinatario verso PagoPA, vedi CLAUDE.md sui bulk dietro
      // il reverse proxy) — sopra soglia si spezza in blocchi sequenziali,
      // mai in parallelo (evita di sommergere PagoPA/il proxy), sommando gli
      // esiti invece di fallire l'intera operazione.
      let resent = 0, skipped = 0, errored = 0;
      for (let i = 0; i < recipientIds.length; i += MAX_RESEND_BY_OUTCOME_SIZE) {
        const chunk = recipientIds.slice(i, i + MAX_RESEND_BY_OUTCOME_SIZE);
        const res = await apiFetch(`/campaigns/${campaignId}/resend-content`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipientIds: chunk }),
        });
        const results: Array<{ result: 'resent' | 'skipped' | 'error' }> = await res.json();
        resent += results.filter((r) => r.result === 'resent').length;
        skipped += results.filter((r) => r.result === 'skipped').length;
        errored += results.filter((r) => r.result === 'error').length;
      }
      alert(`Rimandati: ${resent}. Saltati: ${skipped}. Errori: ${errored}.`);
    } catch {
      alert('Errore durante il resend.');
    } finally {
      setResendingOutcome(null);
    }
  };

  // Link vero: href reale (Ctrl/Maiusc/clic centrale li gestisce il browser),
  // clic semplice navigazione interna. `after` = effetti extra del clic semplice.
  const linkProps = useCallback((target: Route, opts: { origin?: NavOrigin; intent?: NavIntent; after?: () => void } = {}) => ({
    href: routeToPath(target),
    onClick: (e: React.MouseEvent) => {
      if (!isPlainClick(e)) return;
      e.preventDefault();
      navigate(target, { origin: opts.origin, intent: opts.intent });
      opts.after?.();
    },
  }), [navigate]);

  // Contesto per shell e viste: identità stabili per i callback, valore nuovo
  // solo quando cambia uno dei dati esposti.
  const [{ captureEpoch }] = useState(() => makeEpoch(navEpoch));
  const currentRoute = useCallback(() => routeRef.current, []);
  const appCtx = useMemo<AppContextValue>(() => ({
    token, role, username, displayName, canUsePostal, canSelectPostal, handleLogout, apiFetch,
    route, view, navigate, linkProps, currentRoute, captureEpoch,
    brandName, brandLogoUrl, brandSubtitle, backendStatus, appVersion, isLdapMock, sendIunLookup,
    openGuida, guidaLink, config, wizard, detail, campaignsStore, memory, domicileVerif, sameRouteClick,
  }), [
    token, role, username, displayName, canUsePostal, canSelectPostal, handleLogout, apiFetch,
    route, view, navigate, linkProps, currentRoute, captureEpoch,
    brandName, brandLogoUrl, brandSubtitle, backendStatus, appVersion, isLdapMock, sendIunLookup,
    openGuida, guidaLink, config, wizard, detail, campaignsStore, memory, domicileVerif, sameRouteClick,
  ]);

  // Render Guest Login View
  if (!token) {
    return (
      <div className="login-page-wrapper">
        <div className="login-glow-1"></div>
        <div className="login-glow-2"></div>
        <div className="login-card">
          <div className="login-header">
            <div className="login-logo-container">
              {brandLogoUrl ? (
                <img src={brandLogoUrl} alt={brandName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              ) : (
                <Building2 />
              )}
            </div>
            <h1 className="login-title">{brandName}</h1>
            <p className="login-subtitle">{brandSubtitle || 'Amministrazione & Gestione Invii'}</p>
            <span className="login-product">
              <img src="/favicon.svg" alt="" width={20} height={20} />
              ComunicaPA
            </span>
          </div>
          <div className="login-body">
            {backendStatus === 'offline' && (
              <div className="login-error-alert" role="alert">
                <AlertTriangle /> Backend non raggiungibile. Attendere l'avvio dello stack o verificare i log.
              </div>
            )}
            <form onSubmit={handleLogin}>
              {loginError && (
                <div className="login-error-alert" role="alert">
                  <AlertTriangle /> {loginError}
                </div>
              )}
              <div className="login-form-group">
                <label className="login-label" htmlFor="username">Utente (sAMAccountName)</label>
                <div className="login-input-wrapper">
                  <input
                    type="text"
                    id="username"
                    className="login-input"
                    placeholder="Es: admin, operator"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    required
                  />
                  <span className="login-input-icon"><User /></span>
                </div>
              </div>
              <div className="login-form-group">
                <label className="login-label" htmlFor="password">Password AD/LDAP</label>
                <div className="login-input-wrapper">
                  <input
                    type="password"
                    id="password"
                    className="login-input"
                    placeholder="••••••••"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                  />
                  <span className="login-input-icon"><Lock /></span>
                </div>
              </div>
              <button
                type="submit"
                className="login-button"
                disabled={loginLoading}
              >
                {loginLoading ? (
                  <>
                    <Loader2 className="icon-spin" /> Accesso in corso...
                  </>
                ) : (
                  <>
                    Accedi con Active Directory
                  </>
                )}
              </button>
            </form>
          </div>
          {isLdapMock && (
            <div className="login-footer">
              <div className="login-footer-text">
                Sviluppo locale: usa <code className="login-footer-code">admin/admin</code> o <code className="login-footer-code">operator/operator</code>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Task 7: pronto per "Avvia Test" (step6) — per SEND/POSTAL richiede che l'allegato
  // atteso per il primo record CSV (quello usato dal test-send) sia tra i file
  // effettivamente caricati sul server allo step5.
  const wizTestAttachmentReady = wizSingleMode
    ? true
    : (wizChannel !== 'SEND' && wizChannel !== 'POSTAL'
      ? true
      : wizAttachments.every((entry) => {
          const expectedFilename = wizValidRows[0]?.[entry.key];
          return expectedFilename && (wizUploadedAttachmentFiles?.includes(expectedFilename) ?? false);
        }));

  // Render Shell Layout for Authenticated Users
  return (
    <AppContext value={appCtx}>
    <div className="bo-shell-root">
      {/* Sidebar navigation */}
      <aside className="bo-sidebar">
        <a className="bo-sidebar-brand" style={{ cursor: 'pointer', color: 'inherit', textDecoration: 'none' }} {...linkProps({ view: 'dashboard' })}>
          <span className="bo-sidebar-brand-mark">
            {brandLogoUrl ? (
              <img src={brandLogoUrl} alt={config.entityName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            ) : (
              <Building2 className="bo-brand-logo-fallback text-warning" />
            )}
          </span>
          <span className="bo-sidebar-brand-copy">
            <span className="bo-sidebar-brand-title">{config.entityName}</span>
            <span className="bo-sidebar-brand-subtitle">{config.subtitle}</span>
          </span>
        </a>

        <nav className="bo-nav" onClick={() => setSidebarOpen(false)}>
          <div className="bo-nav-section-title">Operativo</div>
          <a
            className={`bo-nav-item ${view === 'dashboard' ? 'is-active' : ''}`}
            {...linkProps({ view: 'dashboard' })}
          >
            <LineChartIcon />
            <span>Dashboard</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'invio-massivo-wizard' && wizSingleMode ? 'is-active' : ''}`}
            {...linkProps({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' }, { intent: 'new-wizard' })}
          >
            <Send />
            <span>Invio Manuale</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'invio-massivo-wizard' && !wizSingleMode ? 'is-active' : ''}`}
            {...linkProps({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'new-wizard' })}
          >
            <Mails />
            <span>Invio Massivo</span>
          </a>
          <a
            className={`bo-nav-item ${(view === 'invio-massivo' || view === 'campaign-detail') ? 'is-active' : ''}`}
            {...linkProps({ view: 'invio-massivo' })}
          >
            <List />
            <span>Lista Campagne</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'notifiche-ricerca' ? 'is-active' : ''}`}
            {...linkProps({ view: 'notifiche-ricerca' })}
          >
            <Search />
            <span>Ricerca Notifiche</span>
          </a>
          {sendIunLookup === 'yes' && (
            <a
              className={`bo-nav-item ${view === 'ricerca-iun-send' ? 'is-active' : ''}`}
              {...linkProps({ view: 'ricerca-iun-send' })}
            >
              <FileSearch />
              <span>Ricerca IUN SEND</span>
            </a>
          )}

          <div className="bo-nav-section-title">Utility</div>
          <a
            className={`bo-nav-item ${view === 'statistiche' ? 'is-active' : ''}`}
            {...linkProps({ view: 'statistiche' })}
          >
            <PieChartIcon />
            <span>Statistiche</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'cerca-domicilio' ? 'is-active' : ''}`}
            {...linkProps({ view: 'cerca-domicilio' })}
          >
            <MapPin />
            <span>Verifica Anagrafica</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'verifica-domicili' ? 'is-active' : ''}`}
            {...linkProps({ view: 'verifica-domicili' })}
          >
            <UserCheck />
            <span>Verifica Domicili Digitali</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'template-dashboard' ? 'is-active' : ''}`}
            {...linkProps({ view: 'template-dashboard' })}
          >
            <FileText />
            <span>Template</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'arricchimento' ? 'is-active' : ''}`}
            {...linkProps({ view: 'arricchimento' })}
          >
            <Sparkles />
            <span>Arricchimento Tracciati</span>
          </a>

          <div className="bo-nav-section-title">Sistema</div>
          {role === 'admin' && (
            <a
              className={`bo-nav-item ${view === 'impostazioni' ? 'is-active' : ''}`}
              href={routeToPath({ view: 'impostazioni', settingsTab: lastSettingsTab === 'personalizzazione' ? null : lastSettingsTab })}
              onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); navigate({ view: 'impostazioni', settingsTab: lastSettingsTab === 'personalizzazione' ? null : lastSettingsTab }); }}
            >
              <SlidersHorizontal />
              <span>Impostazioni</span>
            </a>
          )}
          <a
            className={`bo-nav-item ${view === 'audit-logs' ? 'is-active' : ''}`}
            {...linkProps({ view: 'audit-logs' })}
          >
            <History />
            <span>Registro Attività</span>
          </a>
          <a
            className={`bo-nav-item ${view === 'guida' ? 'is-active' : ''}`}
            {...linkProps({ view: 'guida', guidaAnchor: null })}
          >
            <HelpCircle />
            <span>Guida</span>
          </a>
        </nav>

        <div className="bo-sidebar-meta mt-auto">
          <span className={`bo-sidebar-status-dot ${backendStatus}`}></span>
          <span className={`bo-sidebar-meta-label ${backendStatus === 'offline' ? 'offline' : ''}`}>
            {backendStatus === 'online' ? 'Online' : backendStatus === 'offline' ? 'Offline' : 'Verifica...'}
            {import.meta.env.DEV ? ' (Dev Mode)' : ''}
          </span>
          {appVersion && (
            <a
              className="bo-sidebar-version"
              href="https://github.com/Comune-di-Montesilvano/ComunicaPA"
              target="_blank"
              rel="noopener noreferrer"
              title="Repository GitHub ComunicaPA"
            >
              <ExternalLink className="me-1" size={14} />{appVersion}
            </a>
          )}
        </div>
      </aside>

      {/* Backdrop mobile: chiude la sidebar toccando fuori */}
      <button
        type="button"
        className="bo-sidebar-backdrop"
        aria-label="Chiudi menu"
        onClick={() => setSidebarOpen(false)}
      ></button>

      {/* Topbar */}
      <header className="bo-topbar">
        <button
          type="button"
          className="bo-topbar-hamburger"
          aria-label={sidebarOpen ? 'Chiudi menu' : 'Apri menu'}
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((o) => !o)}
        >
          <Menu />
        </button>
        {/* Nome campagna libero fino a 255 caratteri: una riga sola, troncato con
            i puntini (testo intero nel tooltip), così Guida e azioni restano visibili. */}
        <h2
          className="bo-topbar-title h5 mb-0 text-dark fw-bold"
          title={view === 'campaign-detail' && campaign?.name ? `Lista Campagne / ${campaign.name}` : undefined}
        >
          {view === 'dashboard' && 'Dashboard'}
          {view === 'invio-massivo' && 'Lista Campagne'}
          {view === 'invio-massivo-wizard' && (wizSingleMode ? 'Wizard Invio Singolo' : 'Wizard Nuova Campagna')}
          {view === 'statistiche' && 'Statistiche e Andamento'}
          {view === 'notifiche-ricerca' && 'Ricerca Notifiche'}
          {view === 'template-dashboard' && 'Template'}
          {view === 'arricchimento' && 'Arricchimento Tracciati'}
          {view === 'impostazioni' && 'Impostazioni di Sistema'}
          {view === 'audit-logs' && 'Registro Attività'}
          {view === 'guida' && 'Guida'}
          {view === 'reinvio-esito' && 'Reinvio con indirizzi aggiornati'}
          {view === 'campaign-detail' && (
            <>
              <button type="button" className="btn btn-sm btn-outline-secondary bo-topbar-back" onClick={() => navigate({ view: 'invio-massivo' })} title="Torna a Lista Campagne">
                <ArrowLeft size={14} aria-hidden="true" />Lista Campagne
              </button>
              {campaign?.name || '...'}
            </>
          )}
        </h2>
        {view !== 'guida' && guidaLink(
          view === 'invio-massivo-wizard'
            ? (wizSingleMode ? GUIDA_WIZARD_SINGOLO : GUIDA_WIZARD_MASSIVO)
            : (GUIDA_PER_VISTA[view] ?? ''),
        )}

        <div className="bo-topbar-actions ms-auto d-flex align-items-center gap-3">
          <span className="bo-topbar-product">
            <img src="/favicon.svg" alt="" width={22} height={22} />
            ComunicaPA
          </span>
          <div className="d-flex align-items-center gap-2">
            <span className="user-initials-avatar" style={{ width: '28px', height: '28px', fontSize: '10px' }}>
              {(displayName || username)?.slice(0, 2).toUpperCase()}
            </span>
            <div className="d-none d-md-block" style={{ lineHeight: 1.1 }}>
              <div className="small fw-bold text-dark">{displayName || username}</div>
              <div className="small text-muted text-uppercase" style={{ fontSize: '9px' }}>{role}</div>
            </div>
          </div>
          <button
            onClick={() => handleLogout('voluntary')}
            className="btn btn-outline-danger btn-sm border-0 px-2"
          >
            <LogOut /> Logout
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="bo-content">
        <div className="bo-content-inner">
        <NotificationDetailProvider apiRef={notifDetailApi}>

          {/* VIEW: DASHBOARD */}
          {view === 'dashboard' && (
            <DashboardView
              apiFetch={apiFetch}
              formatEuroCents={formatEuroCents}
              userName={displayName || username || ''}
              entityName={config.entityName}
              onlineCount={onlineCount}
              onlineUserNames={role === 'admin' ? onlineUsers.map((u) => u.displayName) : []}
              engines={engines}
              sendStageCounts={sendStageCounts}
              campaigns={campaigns}
              recent={recentActivityCampaigns}
              recentLoading={recentActivityLoading}
              recentError={recentActivityError}
              onRefreshRecent={fetchRecentActivity}
              onNewCampaign={() => navigate(wizCampaignId ? { view: 'invio-massivo-wizard', draftId: wizCampaignId } : { view: 'invio-massivo-wizard', draftId: null, wizardMode: wizSingleMode ? 'singolo' : 'massivo' })}
              onSearch={() => navigate({ view: 'notifiche-ricerca' })}
              onOpenStatistics={() => navigate({ view: 'statistiche' })}
              onOpenCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }}
              onOpenEngines={() => navigate({ view: 'impostazioni', settingsTab: 'motori' })}
              onSeeAllCampaigns={() => navigate({ view: 'invio-massivo' })}
              isAdmin={role === 'admin'}
              onOpenNotification={openNotificationDetail}
            />
          )}

              {/* VIEW: INVIO MASSIVO */}
          {view === 'invio-massivo' && (() => {
            const filtered = getFilteredCampaigns();
            const grouped = getGroupedCampaigns(filtered);
            const totalItems = grouped.length;
            const totalPages = Math.ceil(totalItems / CAMPAIGN_PAGE_SIZE) || 1;
            const currentPage = Math.min(campaignPage, totalPages);
            const paginated = grouped.slice((currentPage - 1) * CAMPAIGN_PAGE_SIZE, currentPage * CAMPAIGN_PAGE_SIZE);

            return (
              <div className="row g-4">
                <div className="col-12">
                  <div className="card shadow-sm h-100">
                    <div className="card-header bg-white py-3 border-bottom d-flex justify-content-between align-items-center">
                      <h3 className="h6 mb-0 fw-bold text-dark"><List className="me-2 text-primary" />Lista Campagne</h3>
                      <div className="d-flex align-items-center gap-2">
                        <button className="btn btn-sm btn-primary" onClick={() => navigate({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'new-wizard' })}>
                          <Wand2 className="me-1" /> Crea Nuova Campagna (Wizard)
                        </button>
                        <button className="btn btn-outline-secondary btn-sm border-0" onClick={fetchCampaigns}><RefreshCw /></button>
                      </div>
                    </div>

                    {/* Filter Bar: Search, Stato, Autore, Tipo campagna, Date Range */}
                    <div className="p-3 border-bottom bg-light-subtle">
                      <div className="row g-2 align-items-center">
                        <div className="col-md-3">
                          <div className="input-group input-group-sm">
                            <span className="input-group-text bg-white border-end-0">
                              <Search size={14} className="text-muted" />
                            </span>
                            <input
                              type="text"
                              className="form-control border-start-0 ps-0"
                              placeholder="Cerca per nome o ID…"
                              value={campaignSearch}
                              onChange={(e) => {
                                setCampaignSearch(e.target.value);
                                setCampaignPage(1);
                              }}
                            />
                            {campaignSearch && (
                              <button
                                className="btn btn-outline-secondary border-start-0"
                                type="button"
                                onClick={() => {
                                  setCampaignSearch('');
                                  setCampaignPage(1);
                                }}
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="col-md-3 col-6">
                          <select
                            className="form-select form-select-sm"
                            value={campaignStatusFilter}
                            onChange={(e) => {
                              setCampaignStatusFilter(e.target.value);
                              setCampaignPage(1);
                            }}
                          >
                            <option value="">Stato: tutti</option>
                            {Array.from(new Set(campaigns.map(campaignDisplayStatus)))
                              .sort((a, b) => (STATUS_META[a]?.label ?? a).localeCompare(STATUS_META[b]?.label ?? b))
                              .map((st) => (
                                <option key={st} value={st}>{STATUS_META[st]?.label ?? st}</option>
                              ))}
                          </select>
                        </div>
                        <div className="col-md-3 col-6">
                          <select
                            className="form-select form-select-sm"
                            value={campaignAuthorFilter}
                            onChange={(e) => {
                              setCampaignAuthorFilter(e.target.value);
                              setCampaignPage(1);
                            }}
                          >
                            <option value="">Autore: tutti</option>
                            {Array.from(
                              new Map(campaigns.map((c) => [c.createdBy, c.createdByDisplayName || c.createdBy] as const)),
                            )
                              .sort((a, b) => a[1].localeCompare(b[1]))
                              .map(([user, label]) => (
                                <option key={user} value={user}>{label}</option>
                              ))}
                          </select>
                        </div>
                        <div className="col-md-3 col-6">
                          <select
                            className="form-select form-select-sm"
                            value={campaignTypeFilter}
                            onChange={(e) => {
                              setCampaignTypeFilter(e.target.value);
                              // La tassonomia vale solo per SEND: un altro tipo la azzera.
                              if (e.target.value && e.target.value !== 'SEND') setCampaignTaxonomyFilter('');
                              setCampaignPage(1);
                            }}
                          >
                            <option value="">Tipo campagna: tutti</option>
                            {Array.from(new Set(campaigns.map((c) => campaignTypeKey(c))))
                              .sort((a, b) => campaignTypeLabel(a).localeCompare(campaignTypeLabel(b)))
                              .map((key) => (
                                <option key={key} value={key}>{campaignTypeLabel(key)}</option>
                              ))}
                          </select>
                        </div>
                        {(() => {
                          // Solo tassonomie presenti in elenco (più "non indicata" se c'è una SEND senza).
                          const keys = Array.from(new Set(campaigns.filter((c) => c.channelType === 'SEND').map(campaignTaxonomyKey)));
                          if (keys.length === 0 || (campaignTypeFilter && campaignTypeFilter !== 'SEND')) return null;
                          return (
                            <div className="col-md-3 col-6">
                              <select
                                className="form-select form-select-sm"
                                aria-label="Tassonomia SEND"
                                value={campaignTaxonomyFilter}
                                onChange={(e) => {
                                  setCampaignTaxonomyFilter(e.target.value);
                                  setCampaignPage(1);
                                }}
                              >
                                <option value="">Tassonomia SEND: tutte</option>
                                {keys
                                  .sort((a, b) => (a === CAMPAIGN_TAXONOMY_NONE ? 1 : b === CAMPAIGN_TAXONOMY_NONE ? -1 : a.localeCompare(b)))
                                  .map((k) => (
                                    <option key={k} value={k}>{sendTaxonomyLabel(k === CAMPAIGN_TAXONOMY_NONE ? null : k)}</option>
                                  ))}
                              </select>
                            </div>
                          );
                        })()}
                        <div className="col-md-3 col-6">
                          <div className="input-group input-group-sm">
                            <span className="input-group-text bg-white small text-muted">Da:</span>
                            <input
                              type="date"
                              className="form-control"
                              value={campaignStartDate}
                              onChange={(e) => {
                                setCampaignStartDate(e.target.value);
                                setCampaignPage(1);
                              }}
                            />
                          </div>
                        </div>
                        <div className="col-md-3 col-6">
                          <div className="input-group input-group-sm">
                            <span className="input-group-text bg-white small text-muted">A:</span>
                            <input
                              type="date"
                              className="form-control"
                              value={campaignEndDate}
                              onChange={(e) => {
                                setCampaignEndDate(e.target.value);
                                setCampaignPage(1);
                              }}
                            />
                          </div>
                        </div>
                        {(campaignSearch || campaignTypeFilter || campaignTaxonomyFilter || campaignStatusFilter || campaignAuthorFilter || campaignStartDate || campaignEndDate) && (
                          <div className="col-md-3 text-end">
                            <button
                              className="btn btn-sm btn-link text-decoration-none text-muted p-0 small"
                              onClick={() => {
                                setCampaignSearch('');
                                setCampaignTypeFilter('');
                                setCampaignTaxonomyFilter('');
                                setCampaignStatusFilter('');
                                setCampaignAuthorFilter('');
                                setCampaignStartDate('');
                                setCampaignEndDate('');
                                setCampaignPage(1);
                              }}
                              title="Resetta tutti i filtri"
                            >
                              Reset
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="card-body p-0">
                      {dashboardError && (
                        <div className="alert alert-danger m-3">{dashboardError}</div>
                      )}
                      {loadingCampaigns && campaigns.length === 0 ? (
                        <div className="text-center py-5">
                          <Loader2 className="icon-spin text-primary mb-2" size={32} />
                          <div>Caricamento campagne...</div>
                        </div>
                      ) : totalItems === 0 ? (
                        <div className="text-center py-5 text-muted">
                          {campaigns.length === 0 ? 'Nessuna campagna presente.' : 'Nessuna campagna corrisponde ai filtri impostati.'}
                        </div>
                      ) : (
                        <div className="table-responsive">
                          <table className="table table-hover align-middle mb-0" style={{ fontSize: '0.84rem' }}>
                            <thead className="table-light">
                              <tr>
                                <th>Nome</th>
                                <th>Canale</th>
                                <th className="text-center">Destinatari</th>
                                <th className="text-center">Stato</th>
                                <th>Creata il</th>
                                <th className="text-end">Azioni</th>
                              </tr>
                            </thead>
                            <tbody>
                              {paginated.map((c) => {
                                const isParentOfPair = !c.isTest && grouped.some(x => x.isTest && x.parentCampaignId === c.id);
                                const isChildOfPair = c.isTest && !!c.parentCampaignId && grouped.some(x => x.id === c.parentCampaignId);
                                const pairStyle: React.CSSProperties = (isParentOfPair || isChildOfPair) ? { backgroundColor: '#f4f7fc' } : {};
                                const pairBorderLeft = (isParentOfPair || isChildOfPair) ? '3px solid var(--bs-primary, #0066cc)' : undefined;
                                const cellStyle: React.CSSProperties = {
                                  borderBottom: isParentOfPair ? 'none' : undefined,
                                  borderTop: isChildOfPair ? 'none' : undefined,
                                };

                                if (isChildOfPair) {
                                  return (
                                    <tr key={c.id} data-campaign-id={c.id} className={highlightCampaignId === c.id ? 'highlight-row' : undefined} style={{ cursor: 'pointer', ...pairStyle }} onClick={() => { navigate({ view: 'campaign-detail', campaignId: c.id }); }}>
                                      <td
                                        colSpan={6}
                                        className="text-primary"
                                        style={{ ...cellStyle, borderLeft: pairBorderLeft, paddingLeft: '1.5rem', paddingTop: '0.4rem', paddingBottom: '0.5rem' }}
                                      >
                                        <span title="Campagna di prova"><Reply className="text-muted me-2" style={{ transform: 'scaleX(-1)', opacity: 0.6 }} /></span>
                                        <span className="fw-bold">{c.name}</span>
                                        <span className="badge bg-warning text-dark ms-2">TEST</span>
                                        <span className="text-muted small ms-2">— vedi dettaglio test</span>
                                      </td>
                                    </tr>
                                  );
                                }

                                return (
                                  <tr key={c.id} data-campaign-id={c.id} className={highlightCampaignId === c.id ? 'highlight-row' : undefined} style={{ cursor: 'pointer', ...pairStyle }} onClick={() => { navigate({ view: 'campaign-detail', campaignId: c.id }); }}>
                                    <td className="fw-bold text-primary" style={{ ...cellStyle, borderLeft: pairBorderLeft }}>
                                      {isParentOfPair && <span title="Collegata a una campagna di prova"><Link className="text-primary me-2" /></span>}
                                      {c.name}
                                      {c.isTest && (
                                        <span className="badge bg-warning text-dark ms-2" title="Campagna di prova, collegata a una bozza">
                                          TEST
                                        </span>
                                      )}
                                      <div>
                                        <span className="badge bg-light text-muted border fw-normal mt-1" title="Creata da">
                                          {c.createdByDisplayName || c.createdBy}
                                        </span>
                                      </div>
                                    </td>
                                    <td style={cellStyle}>
                                      {c.isGroupAggregate && c.groupChannels ? (
                                        <div className="d-flex gap-1 flex-wrap">
                                          {c.groupChannels.map(ch => <ChannelBadge key={ch} channel={ch} />)}
                                        </div>
                                      ) : (
                                        <ChannelBadge
                                          channel={c.channelType}
                                          extra={c.channelType === 'POSTAL' ? postalBadgeExtra(c.channelConfig) : (c.channelConfig?.['serviceName'] as string | undefined)}
                                        />
                                      )}
                                    </td>
                                    <td className="text-center fw-bold" style={cellStyle}>{c.totalRecipients}</td>
                                    <td className="text-center" style={cellStyle}>
                                      <StatusBadge status={campaignDisplayStatus(c)} />
                                      {(c.status === 'running' || c.status === 'queued') && (
                                        <div className="small text-muted mt-1">{c.sentCount} / {c.totalRecipients}</div>
                                      )}
                                    </td>
                                    <td className="text-muted" style={cellStyle}>{new Date(c.createdAt).toLocaleDateString('it-IT')}</td>
                                    <td className="text-end" style={cellStyle} onClick={(e) => e.stopPropagation()}>
                                    <div className="d-flex justify-content-end align-items-center gap-1 flex-nowrap">
                                      {c.status === 'draft' && (
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1"
                                          title="Riprendi wizard campagna"
                                          onClick={() => { navigate({ view: 'invio-massivo-wizard', draftId: (c.groupActionMember ?? c).id }); }}
                                        >
                                          <Pencil /> Riprendi
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                                        title="Duplica campagna in un nuovo wizard"
                                        onClick={() => handleDuplicateCampaign(c.id)}
                                      >
                                        <Copy /> Duplica
                                      </button>
                                      {(role === 'admin' || c.createdBy === username) && (
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                                          disabled={campaignDeleteLocked(c.groupActionMember ?? c)}
                                          title={campaignDeleteLocked(c.groupActionMember ?? c) ? 'Campagna a valore legale: non eliminabile dopo l\'avvio' : 'Elimina campagna definitivamente'}
                                          onClick={() => {
                                            const target = c.groupActionMember ?? c;
                                            handleDeleteCampaign(
                                              target.id,
                                              c.groupActionMember ? `${target.name} (solo canale ${getChannelMeta(target.channelType).label})` : target.name,
                                              target.status,
                                            );
                                          }}
                                        >
                                          <Trash2 /> Elimina
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Pagination Footer */}
                    {totalItems > CAMPAIGN_PAGE_SIZE && (
                      <div className="card-footer bg-white border-top d-flex flex-column flex-md-row justify-content-between align-items-center gap-3 py-3 px-4">
                        <span className="small text-muted">
                          Mostrati <strong>{((currentPage - 1) * CAMPAIGN_PAGE_SIZE) + 1}</strong> - <strong>{Math.min(currentPage * CAMPAIGN_PAGE_SIZE, totalItems)}</strong> di <strong>{totalItems}</strong> campagne
                        </span>
                        <nav aria-label="Navigazione pagine campagne">
                          <ul className="pagination pagination-sm mb-0">
                            <li className={`page-item ${currentPage === 1 ? 'disabled' : ''}`}>
                              <button
                                className="page-link border-0 rounded-circle me-1"
                                onClick={() => setCampaignPage(p => Math.max(p - 1, 1))}
                                disabled={currentPage === 1}
                              >
                                <ChevronLeft size={16} />
                              </button>
                            </li>
                            {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => {
                              const isNear = Math.abs(p - currentPage) <= 2;
                              const isEdge = p === 1 || p === totalPages;
                              if (!isNear && !isEdge) return null;
                              return (
                                <li key={p} className={`page-item ${currentPage === p ? 'active' : ''}`}>
                                  <button
                                    className={`page-link border-0 rounded-circle mx-1 ${
                                      currentPage === p ? 'bg-primary text-white' : 'text-dark bg-transparent'
                                    }`}
                                    onClick={() => setCampaignPage(p)}
                                  >
                                    {p}
                                  </button>
                                </li>
                              );
                            })}
                            <li className={`page-item ${currentPage >= totalPages ? 'disabled' : ''}`}>
                              <button
                                className="page-link border-0 rounded-circle ms-1"
                                onClick={() => setCampaignPage(p => Math.min(p + 1, totalPages))}
                                disabled={currentPage >= totalPages}
                              >
                                <ChevronRight size={16} />
                              </button>
                            </li>
                          </ul>
                        </nav>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* VIEW: WIZARD INVIO MASSIVO */}
          {view === 'invio-massivo-wizard' && draftRouteId !== null && wizLoadingDraft === draftRouteId && (
            <div className="card shadow-sm bg-white p-4 text-center text-muted" role="status">
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Caricamento bozza…
            </div>
          )}
          {view === 'invio-massivo-wizard' && !(draftRouteId !== null && wizLoadingDraft === draftRouteId) && (
            <div className="card shadow-sm bg-white p-4">
              {/* Step Navigation Indicators */}
              <div className="d-flex justify-content-between align-items-center mb-4 border-bottom pb-3">
                <div className="d-flex align-items-center gap-2">
                  <h3 className="h5 mb-0 fw-bold text-dark"><Wand2 className="me-2 text-primary" />Procedura Guidata Campagna</h3>
                </div>
                <div className="d-flex gap-2">
                  <button className="btn btn-outline-primary btn-sm" onClick={handleSaveWizardDraft} disabled={wizDraftSaving}>
                    <Save className="me-1" />{wizDraftSaving ? 'Salvataggio...' : 'Salva bozza'}
                  </button>
                  <button className="btn btn-outline-secondary btn-sm" onClick={() => {
                    // Wizard mai salvato: la sua voce esce dalla cronologia (replace).
                    navigate({ view: 'invio-massivo' }, wizCampaignId ? undefined : { origin: 'auto', intent: 'leave-wizard' });
                    setWizCampaignId(null);
                  }}>
                    <X className="me-1" /> Annulla
                  </button>
                </div>
              </div>

              {/* Steps Progress Header — clickable when already visited */}
              <div className="d-flex justify-content-between mb-4 text-center" style={{ fontSize: '0.82rem' }}>
                {(wizSingleMode
                  ? (wizSingleNeedsTemplateStep
                      ? [
                          { n: 1, label: '1. Dettagli & Destinatario' },
                          { n: 4, label: '2. Template' },
                          { n: 6, label: '3. Anteprima e Invio' },
                        ]
                      : [
                          { n: 1, label: '1. Dettagli & Destinatario' },
                          { n: 6, label: '2. Anteprima e Invio' },
                        ])
                  : [
                      { n: 1, label: '1. Dettagli & Canale' },
                      { n: 2, label: '2. Caricamento File' },
                      { n: 3, label: '3. Mappatura & Validazione' },
                      { n: 4, label: '4. Template & Anteprima' },
                      { n: 5, label: '5. Upload Allegati' },
                      { n: 6, label: '6. Anteprima e Invio' },
                    ]
                ).map(({ n, label }) => {
                  const isBackward = n < wizStep;
                  const isMaxReached = n <= wizMaxReachedStep;
                  const forwardGateApplies = n >= 4;
                  const structureUnchanged =
                    wizLastSyncedHeaders !== null &&
                    JSON.stringify(wizCsvHeaders) === JSON.stringify(wizLastSyncedHeaders) &&
                    JSON.stringify(wizMapping) === JSON.stringify(wizLastSyncedMapping);

                  const clickable = isBackward || (isMaxReached && (!forwardGateApplies || structureUnchanged));

                  return (
                    <div
                      key={n}
                      className={`col pb-2 border-bottom-2 ${
                        wizStep === n
                          ? 'border-primary fw-bold text-primary border-bottom'
                          : clickable
                          ? 'border-success text-success fw-semibold border-bottom'
                          : n <= wizMaxReachedStep
                          ? 'border-secondary text-muted border-bottom opacity-75'
                          : 'text-muted'
                      }`}
                      style={{
                        cursor: clickable ? 'pointer' : n <= wizMaxReachedStep ? 'not-allowed' : 'default',
                        userSelect: 'none',
                        transition: 'color 0.15s'
                      }}
                      onClick={async () => {
                        if (n < wizStep) {
                          setWizStep(n);
                        } else if (clickable) {
                          if (wizSingleMode && wizStep === 1) {
                            // In modalità singola solo handleWizSingleSubmit ricostruisce il
                            // CSV/allegati/mappatura sintetici dai campi del form (Step 1) —
                            // syncWizDraftAndRecipients da solo non lo fa. Senza passare da qui,
                            // un click in avanti sulla tab-bar dopo un'edit allo Step 1 perdeva
                            // silenziosamente la modifica (finding 3 review finale).
                            await handleWizManualSubmit(n);
                          } else {
                            await syncAndGoToStep(n);
                          }
                        }
                      }}
                      title={
                        wizStep === n
                          ? undefined
                          : clickable
                          ? `Vai al passo ${n}`
                          : n <= wizMaxReachedStep
                          ? 'Le colonne del file sono cambiate — ripassa dalla Mappatura per confermare'
                          : undefined
                      }
                    >
                      {wizStep !== n && clickable && <Check className="me-1" style={{ fontSize: '0.7rem' }} />}
                      {wizStep !== n && n <= wizMaxReachedStep && !clickable && <Lock className="me-1" style={{ fontSize: '0.7rem' }} />}
                      {label}
                    </div>
                  );
                })}
              </div>

              {wizStep === 1 && wizSingleMode && (
                <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
                  <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom">
                    <div>
                      <h4 className="h5 fw-bold text-dark mb-1">Passo 1: Dettagli & Destinatario</h4>
                      <p className="small text-muted mb-0">Configura i dati anagrafici, il canale di invio e gli allegati per questo specifico destinatario.</p>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                      <button
                        className="btn btn-outline-primary px-3 fw-medium d-flex align-items-center gap-2"
                        onClick={() => commitCurrentManualRow()}
                        disabled={!singleCf.trim() || isManualRowFormInvalid}
                        title={isManualRowFormInvalid ? 'Completa correttamente i dati del destinatario' : undefined}
                      >
                        <Plus size={16} /> Aggiungi destinatario
                      </button>
                      <button
                        className="btn btn-primary px-4 fw-medium d-flex align-items-center gap-2"
                        onClick={() => handleWizManualSubmit()}
                        disabled={
                          (wizManualRows.length === 0 && (!singleCf.trim() || isManualRowFormInvalid)) ||
                          (wizManualRows.length >= 1 && !wizName.trim()) ||
                          (wizManualRows.length + (singleCf.trim() ? 1 : 0) >= 2 && isAutoSingleName(wizName))
                        }
                      >
                        Conferma e Invia <ArrowRight size={16} />
                      </button>
                    </div>
                  </div>

                  {wizManualRows.length >= 1 && (
                    <div className="mb-3" style={{ maxWidth: '420px' }}>
                      <label className="form-label small fw-bold">Nome della Campagna *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="Es: Ordinanza 123/2026 — lotto SEND"
                        value={wizName}
                        onChange={e => setWizName(e.target.value)}
                        required
                      />
                      <div className="form-text small text-muted">
                        Da quando aggiungi più di un destinatario, il nome campagna va scelto a mano (come per l'invio massivo).
                      </div>
                      {wizManualRows.length + (singleCf.trim() ? 1 : 0) >= 2 && isAutoSingleName(wizName) && (
                        <div className="form-text small text-danger">
                          Con più destinatari non è un invio singolo: cambia il nome della campagna.
                        </div>
                      )}
                    </div>
                  )}

                  {wizManualRows.length >= 20 && (
                    <div className="alert alert-warning d-flex align-items-start gap-2 mb-3">
                      <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                      <div>
                        Hai già {wizManualRows.length} destinatari in lista. Per lotti di queste dimensioni conviene il caricamento da CSV (più veloce da correggere/riverificare) — puoi comunque continuare ad aggiungere righe da qui se preferisci.
                      </div>
                    </div>
                  )}

                  {(() => {
                    const hasDiverted = wizManualRows.some(r => manualRowEffectiveChannel(r) !== r.channel);
                    const hasNonPec = wizManualRows.some(r => manualRowEffectiveChannel(r) !== 'PEC');
                    if (!hasDiverted || !hasNonPec) return null;
                    return (
                      <div className="alert alert-warning d-flex align-items-start gap-2 mb-3">
                        <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                        <div>
                          Il lotto ha destinatari con domicili digitali eterogenei (alcuni dirottati da INAD su PEC, altri no) — valuta SEND: gestisce entrambi i casi in un solo canale, senza dividere il lancio in più bucket.
                        </div>
                      </div>
                    );
                  })()}

                  {wizManualRows.length > 0 && (
                    <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                      <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">
                        Destinatari aggiunti ({wizManualRows.length})
                      </h5>
                      <div className="table-responsive">
                        <table className="table table-sm align-middle mb-0">
                          <thead>
                            <tr>
                              <th>CF/P.IVA</th>
                              <th>Nominativo</th>
                              <th>Canale effettivo</th>
                              <th>Allegato</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {wizManualRows.map(row => (
                              <tr key={row.id}>
                                <td className="font-monospace small">{row.cf}</td>
                                <td>{[row.surname, row.firstName].filter(Boolean).join(' ')}</td>
                                <td>
                                  {manualRowEffectiveChannel(row) !== row.channel ? (
                                    <span className="badge bg-info-subtle text-info-emphasis">Dirottato su PEC (INAD)</span>
                                  ) : (
                                    <span className="text-muted small">{row.channel}</span>
                                  )}
                                </td>
                                <td>
                                  {wizSingleAttachmentSlots.length === 0 ? (
                                    <span className="text-muted small">—</span>
                                  ) : (
                                    wizSingleAttachmentSlots.map(slot => (
                                      <div key={slot.id} className="d-flex align-items-center gap-1 mb-1">
                                        <span className="small text-muted" style={{ minWidth: '90px' }}>{slot.label}:</span>
                                        {row.attachmentOverrides[slot.id] ? (
                                          <span className="small text-success">{row.attachmentOverrides[slot.id].name}</span>
                                        ) : (
                                          <span className="small text-muted">comune</span>
                                        )}
                                        <input
                                          type="file"
                                          accept=".pdf"
                                          className="form-control form-control-sm"
                                          style={{ maxWidth: '160px' }}
                                          onChange={(e) => setManualRowOverride(row.id, slot.id, e.target.files?.[0] || null)}
                                        />
                                      </div>
                                    ))
                                  )}
                                </td>
                                <td className="text-end">
                                  <button type="button" className="btn btn-sm btn-outline-secondary me-1" onClick={() => startEditManualRow(row)}>
                                    <Pencil size={14} />
                                  </button>
                                  <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeManualRow(row.id)}>
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* SEZIONE 1: Dati Destinatario (A tutta larghezza) */}
                  <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                    <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Dati Destinatario</h5>
                    <div className="row g-3 align-items-end">
                      <div className="col-md-6">
                        <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_cf">
                          Codice Fiscale / P.IVA <span className="text-danger">*</span>
                        </label>
                        <div className="input-group">
                          <span className="input-group-text bg-light border-end-0"><Contact size={16} className="text-muted" /></span>
                          <input
                            type="text"
                            id="s_cf"
                            className="form-control border-start-0 ps-0 fw-semibold"
                            placeholder="Inserisci CF o P.IVA"
                            maxLength={16}
                            style={{ letterSpacing: '0.5px' }}
                            value={singleCf}
                            onChange={(e) => {
                              const v = e.target.value.toUpperCase();
                              setSingleCf(v);
                              if (wizManualRows.length === 0) {
                                const fullName = [singleSurname.trim(), singleFirstName.trim()].filter(Boolean).join(' ');
                                setWizName(fullName ? `Invio singolo a ${fullName}` : (v ? `Invio singolo a ${v}` : ''));
                              }
                              if (v !== singleAnprCheckedCf) {
                                setSingleInadForced(false);
                                setSingleInadAddress('');
                                setSingleAppIoActive(false);
                                setWizAppIoMode('none');
                                setSingleRegistroImpreseNoPec(false);
                              }
                            }}
                          />
                          <button
                            className="btn btn-outline-primary fw-medium"
                            type="button"
                            disabled={!isValidCfOrPiva(singleCf) || singleAnprLoading}
                            onClick={runWizAnprCheck}
                          >
                            {singleAnprLoading ? <Loader2 className="icon-spin me-1" size={16} /> : null}
                            Carica dati PDND
                          </button>
                        </div>
                      </div>
                      <div className="col-md-3">
                        <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_surname">
                          Cognome / Ragione Sociale <span className="text-danger">*</span>
                        </label>
                        <input
                          type="text"
                          id="s_surname"
                          className="form-control"
                          placeholder="Cognome o Società"
                          value={singleSurname}
                          onChange={(e) => {
                            const v = e.target.value;
                            setSingleSurname(v);
                            if (wizManualRows.length === 0) {
                              const fullName = [v.trim(), singleFirstName.trim()].filter(Boolean).join(' ');
                              setWizName(fullName ? `Invio singolo a ${fullName}` : (singleCf ? `Invio singolo a ${singleCf}` : ''));
                            }
                          }}
                        />
                      </div>
                      <div className="col-md-3">
                        <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_firstname">
                          Nome
                        </label>
                        <input
                          type="text"
                          id="s_firstname"
                          className="form-control"
                          placeholder="Nome"
                          value={singleFirstName}
                          onChange={(e) => {
                            const v = e.target.value;
                            setSingleFirstName(v);
                            if (wizManualRows.length === 0) {
                              const fullName = [singleSurname.trim(), v.trim()].filter(Boolean).join(' ');
                              setWizName(fullName ? `Invio singolo a ${fullName}` : (singleCf ? `Invio singolo a ${singleCf}` : ''));
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Resto delle impostazioni disposto sotto a due colonne */}
                  <div className="row g-3">
                    {/* COLONNA SINISTRA: Canale e Configurazione */}
                    <div className="col-lg-7">
                      <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                        <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Canale di Invio e Configurazione</h5>
                        
                        <div className="mb-3">
                          <label className="form-label small fw-bold text-dark mb-1">Canale di Invio Principale *</label>
                          <select
                            className="form-select"
                            value={wizChannel}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                              const newChan = e.target.value as Campaign['channelType'];
                              setWizChannel(newChan);
                              setWizMailConfigId(prev => {
                                if (prev) return prev;
                                const defaultCfg = mailConfigs.find(c => c.type === newChan && c.active && c.isDefault)
                                  ?? mailConfigs.find(c => c.type === newChan && c.active);
                                return defaultCfg?.id || '';
                              });
                              if (newChan === 'SEND') setWizProtocolla(true);
                              if (newChan !== 'SEND' && newChan !== 'APP_IO' && wizAppIoMode === 'none') {
                                setWizPaymentEnabled(false);
                              }
                              if (!isFirstRowOfChannel(newChan)) applyManualChannelConfig(newChan);
                            }}
                          >
                            {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
                              .filter(key => !singleInadForced || key === 'PEC' || key === 'SEND')
                              .filter(key => key !== 'POSTAL' || canSelectPostal)
                              .map(key => (
                                <option key={key} value={key}>
                                  {getChannelMeta(key).label}
                                </option>
                              ))}
                          </select>
                          {singleInadForced && (
                            <div className="alert alert-success border-0 bg-success-subtle text-success py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                              <CheckCircle2 size={16} />
                              <span>
                                {wizChannel === 'SEND'
                                  ? `Domicilio digitale INAD trovato (${singleInadAddress}): invio impostato su SEND.`
                                  : `Domicilio digitale INAD trovato (${singleInadAddress}): canale limitato a PEC o SEND.`}
                              </span>
                            </div>
                          )}
                          {singleRegistroImpreseNoPec && (
                            <div className="alert alert-warning border-0 bg-warning-subtle text-warning-emphasis py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                              <AlertTriangle size={16} />
                              <span>
                                Nessuna PEC trovata su Registro Imprese per questa Partita IVA. Indirizzo sede
                                camerale compilato automaticamente: seleziona il canale POSTAL o SEND per usarlo.
                              </span>
                            </div>
                          )}
                        </div>

                        {wizChannel === 'EMAIL' && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_email">
                              Indirizzo Email <span className="text-danger">*</span>
                            </label>
                            <input
                              type="email"
                              id="s_email"
                              className="form-control"
                              placeholder="esempio@dominio.it"
                              value={singleEmail}
                              onChange={(e) => setSingleEmail(e.target.value)}
                            />
                            {singleEmail.trim() && !isValidEmailFormat(singleEmail) && (
                              <div className="form-text text-danger small mt-1">Formato e-mail non valido.</div>
                            )}
                          </div>
                        )}
                        {wizChannel === 'PEC' && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1" htmlFor="s_pec">
                              Indirizzo PEC <span className="text-danger">*</span>
                            </label>
                            <input
                              type="email"
                              id="s_pec"
                              className="form-control"
                              placeholder="esempio@pec.it"
                              value={singlePec}
                              disabled={singleInadForced}
                              onChange={(e) => setSinglePec(e.target.value)}
                            />
                            {singlePec.trim() && !isValidEmailFormat(singlePec) && (
                              <div className="form-text text-danger small mt-1">Formato PEC non valido.</div>
                            )}
                          </div>
                        )}

                        {!isFirstRowOfChannel(wizChannel) && (
                          <div className="form-text small text-muted mb-3">
                            Configurazione già impostata per questo canale (prima riga aggiunta) — verrà riusata.
                          </div>
                        )}

                        {(wizChannel === 'EMAIL' || wizChannel === 'PEC') && isFirstRowOfChannel(wizChannel) && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1">Server di Invio / Mittente *</label>
                            <SearchableSelect
                              className="form-select"
                              value={wizMailConfigId}
                              onChange={setWizMailConfigId}
                              placeholder="-- Seleziona Configurazione Mittente --"
                              options={mailConfigs
                                .filter(c => c.type === wizChannel && c.active)
                                .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
                            />
                            {mailConfigs.filter(c => c.type === wizChannel && c.active).length === 0 && (
                              <div className="form-text text-danger small mt-1">
                                Attenzione: non ci sono configurazioni attive per il canale {wizChannel}. Creane una nelle impostazioni.
                              </div>
                            )}
                          </div>
                        )}

                        {wizChannel === 'APP_IO' && isFirstRowOfChannel(wizChannel) && (
                          <div className="mb-3">
                            <label className="form-label small fw-bold text-dark mb-1">Servizio App IO Associato *</label>
                            <SearchableSelect
                              className="form-select"
                              value={wizAppIoServiceId}
                              onChange={setWizAppIoServiceId}
                              placeholder="-- Seleziona Servizio App IO --"
                              options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                            />
                          </div>
                        )}

                        {wizChannel === 'SEND' && isFirstRowOfChannel(wizChannel) && (
                          <div className="d-flex flex-column gap-3">
                            <div>
                              <label className="form-label small fw-bold text-dark mb-1">Tassonomia SEND *</label>
                              <SearchableSelect
                                className="form-select"
                                value={wizTaxonomyCode}
                                onChange={setWizTaxonomyCode}
                                placeholder="-- Seleziona tassonomia --"
                                options={config.sendTaxonomies
                                  .filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N'))
                                  .map(t => ({ value: t.code, label: `${t.label} - ${t.code}`, isDefault: t.isDefault }))}
                              />
                              {config.sendTaxonomies.filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N')).length === 0 && (
                                <div className="form-text text-danger small mt-1">
                                  Nessuna tassonomia {wizPaymentEnabled ? 'con pagamento (P)' : 'senza pagamento (N)'} abilitata. Configurale in Impostazioni → SEND.
                                </div>
                              )}
                            </div>
                            <div>
                              <label className="form-label small fw-bold text-dark mb-1">Tipo comunicazione fisica (fallback se la consegna digitale fallisce)</label>
                              <select
                                className="form-select"
                                value={wizPhysicalCommunicationType}
                                onChange={e => setWizPhysicalCommunicationType(e.target.value as 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890')}
                              >
                                <option value="AR_REGISTERED_LETTER">Raccomandata A/R</option>
                                <option value="REGISTERED_LETTER_890">Notifica ex L.890/1982</option>
                              </select>
                            </div>
                          </div>
                        )}

                        {wizChannel === 'POSTAL' && isFirstRowOfChannel(wizChannel) && (() => {
                          const activeProvider = postalProviders.find((p) => p.active);
                          const enabledTypes = activeProvider?.enabledServiceTypes ?? [];
                          const contrattiPerTipo = activeProvider?.contratti.filter((c) => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
                          const resolvedContract = wizPostalServiceType ? resolvePostalContract(contrattiPerTipo, wizPostalCodiceContratto) : 'none';
                          return (
                            <div className="row g-3">
                              {!activeProvider && (
                                <div className="col-12">
                                  <div className="alert alert-warning small mb-0">
                                    Nessun provider di postalizzazione attivo — configuralo e testalo in Impostazioni → Postalizzazione prima di lanciare questa campagna.
                                  </div>
                                </div>
                              )}
                              <div className={contrattiPerTipo.length > 0 ? 'col-md-6' : 'col-md-12'}>
                                <label className="form-label small fw-bold text-dark mb-1">Tipo di invio *</label>
                                <select className="form-select" value={wizPostalServiceType} required disabled={enabledTypes.length === 0}
                                  onChange={(e) => {
                                    const st = e.target.value;
                                    setWizPostalServiceType(st);
                                    setWizPostalCodiceContratto('');
                                    if (st.startsWith('Agol')) setWizProtocolla(true);
                                  }}>
                                  <option value="">Seleziona…</option>
                                  {enabledTypes.map((st) => <option key={st} value={st}>{postalServiceTypeLabel(st)}</option>)}
                                </select>
                                {activeProvider && enabledTypes.length === 0 && (
                                  <div className="form-text small text-warning mt-1">Nessuna tipologia abilitata — esegui il Test del provider in Impostazioni.</div>
                                )}
                                {wizPostalServiceType && POSTAL_SERVICE_TYPE_META[wizPostalServiceType] && (
                                  <div className="form-text small text-muted mt-1">{POSTAL_SERVICE_TYPE_META[wizPostalServiceType].description}</div>
                                )}
                              </div>
                              {contrattiPerTipo.length > 0 && (
                                <div className="col-md-6">
                                  <label className="form-label small fw-bold text-dark mb-1">Contratto {contrattiPerTipo.length > 1 ? '*' : ''}</label>
                                  <select className="form-select" value={wizPostalCodiceContratto} required={contrattiPerTipo.length > 1}
                                    onChange={(e) => setWizPostalCodiceContratto(e.target.value)}>
                                    {contrattiPerTipo.length > 1 && <option value="">Seleziona…</option>}
                                    {contrattiPerTipo.map((c) => (
                                      <option key={c.codiceContratto} value={c.codiceContratto}>{c.descrizione} ({c.codiceContratto})</option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              {wizPostalServiceType && resolvedContract === 'none' && (
                                <div className="col-12">
                                  <div className="alert alert-warning py-2 small mt-2 mb-0">
                                    <AlertCircle className="me-1" size={16} />
                                    Nessun contratto configurato per questo Servizio: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                                  </div>
                                </div>
                              )}
                              {resolvedContract !== 'none' && !resolvedContract.estero && (
                                <div className="col-12">
                                  <div className="alert alert-warning py-2 small mt-2 mb-0">
                                    <AlertCircle className="me-1" size={16} />
                                    Il contratto configurato per questo Servizio non supporta l'estero: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                                  </div>
                                </div>
                              )}
                              {wizPostalServiceType.startsWith('Raccomandata') && (
                                <div className="col-12">
                                  <div className="form-check">
                                    <input className="form-check-input" type="checkbox" id="wizSinglePostalAR"
                                      checked={wizPostalReturnReceipt} onChange={(e) => setWizPostalReturnReceipt(e.target.checked)} />
                                    <label className="form-check-label small fw-medium" htmlFor="wizSinglePostalAR">Ricevuta di ritorno (AR)</label>
                                  </div>
                                </div>
                              )}
                              {wizPostalServiceType.startsWith('Agol') && (
                                <div className="col-12">
                                  <div className="form-text small text-muted mb-0">Ricevuta di ritorno (AR) sempre inclusa per Atto Giudiziario: obbligatoria per legge, non disattivabile.</div>
                                </div>
                              )}
                              <div className="col-6">
                                <div className="form-check">
                                  <input className="form-check-input" type="checkbox" id="wizSinglePostalColor"
                                    checked={wizPostalColorPrint} onChange={(e) => setWizPostalColorPrint(e.target.checked)} />
                                  <label className="form-check-label small fw-medium" htmlFor="wizSinglePostalColor">Stampa a colori</label>
                                </div>
                              </div>
                              <div className="col-6">
                                <div className="form-check">
                                  <input className="form-check-input" type="checkbox" id="wizSinglePostalDuplex"
                                    checked={wizPostalDuplex} onChange={(e) => setWizPostalDuplex(e.target.checked)} />
                                  <label className="form-check-label small fw-medium" htmlFor="wizSinglePostalDuplex">Fronte-retro</label>
                                </div>
                              </div>
                              {wizPostalServiceType.startsWith('Agol') && (
                                <div className="col-12 border-top pt-3 mt-1">
                                  <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>Opzioni Atto Giudiziario</label>
                                  <div className="row g-2">
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Tipologia secondo tentativo di recapito</label>
                                      <select className="form-select" value={wizPostalAgolSecondoTentativo} onChange={(e) => setWizPostalAgolSecondoTentativo(e.target.value as typeof wizPostalAgolSecondoTentativo)}>
                                        <option value="NonRichiedere">Non utilizzato</option>
                                        <option value="Concordato">Concordato</option>
                                        <option value="Automatico">Automatico</option>
                                      </select>
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Tipologia notificante</label>
                                      <select className="form-select" value={wizPostalAgolTipoNotificante} onChange={(e) => setWizPostalAgolTipoNotificante(e.target.value as typeof wizPostalAgolTipoNotificante)}>
                                        <option value="NonUtilizzato">Non utilizzato</option>
                                        <option value="UfficialeGiudiziario">Ufficiale giudiziario</option>
                                        <option value="Procuratore">Procuratore</option>
                                        <option value="ParteIstante">Parte istante</option>
                                      </select>
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Nome notificante</label>
                                      <input type="text" className="form-control" value={wizPostalAgolNomeNotificante} onChange={(e) => setWizPostalAgolNomeNotificante(e.target.value)} placeholder="Inserisci qui il nome del notificante" />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Numero cronologico atto</label>
                                      <input type="text" className="form-control" value={wizPostalAgolNumeroCronologico} onChange={(e) => setWizPostalAgolNumeroCronologico(e.target.value)} placeholder="Inserisci qui il numero cronologico registrato per questo atto" />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark mb-1">ID Cover Page</label>
                                      <input type="text" className="form-control" value={wizPostalIdCoverPage} onChange={(e) => setWizPostalIdCoverPage(e.target.value)} placeholder="ID cover page da portale GlobalCom (opzionale)" />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {needsWizSinglePhysicalAddress && (
                          <div className="mt-3 pt-3 border-top">
                            <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>
                              Indirizzo Fisico{wizChannel === 'SEND' ? ' (fallback consegna digitale)' : ''}
                            </label>
                            <div className="row g-2">
                            <div className="col-md-7">
                              <label className="form-label small fw-bold text-dark mb-1">Indirizzo (via e civico) *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Es: Via Roma 12"
                                value={singleAddress}
                                onChange={(e) => setSingleAddress(e.target.value)}
                              />
                            </div>
                            <div className="col-md-5">
                              <label className="form-label small fw-bold text-dark mb-1">Comune *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Comune"
                                value={singleMunicipality}
                                onChange={(e) => setSingleMunicipality(e.target.value)}
                              />
                            </div>
                            <div className="col-md-3">
                              <label className="form-label small fw-bold text-dark mb-1">CAP *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Es: 65015"
                                maxLength={5}
                                value={singleZip}
                                onChange={(e) => setSingleZip(e.target.value)}
                              />
                              {singleZip.trim() && !isValidCap(singleZip) && (
                                <div className="form-text text-danger small mt-1">CAP non valido (5 cifre).</div>
                              )}
                            </div>
                            <div className="col-md-3">
                              <label className="form-label small fw-bold text-dark mb-1">Provincia *</label>
                              <input
                                type="text"
                                className="form-control"
                                placeholder="Es: PE"
                                maxLength={2}
                                value={singleProvince}
                                onChange={(e) => setSingleProvince(e.target.value.toUpperCase())}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold">
                                Paese
                                {singleAnprCheckedCf === singleCf && singleCountry !== 'Italia' && (
                                  <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-2">Compilato da AIRE</span>
                                )}
                              </label>
                              <select
                                className="form-select form-select-sm"
                                value={singleCountry}
                                onChange={(e) => setSingleCountry(e.target.value)}
                              >
                                {/* Se l'autofill AIRE ha restituito una dicitura Paese che non
                                    combacia con nessuna voce di COUNTRIES (es. apostrofo tipografico
                                    diverso, dicitura non censita), singleCountry resta comunque
                                    valorizzato con la stringa grezza ANPR — senza questa option
                                    extra il <select> ricadrebbe silenziosamente sulla prima voce
                                    (Italia), mostrando "Italia" mentre lo stato React contiene
                                    ancora il valore estero: un destinatario estero apparirebbe/si
                                    comporterebbe come domestico. Operatore deve verificare a mano. */}
                                {singleCountry !== 'Italia' && !(COUNTRIES as readonly string[]).includes(singleCountry) && (
                                  <option value={singleCountry}>{singleCountry} (non riconosciuto — verificare)</option>
                                )}
                                {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                              </select>
                            </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Allegati */}
                      <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                        <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">
                          {wizManualRows.length >= 1 ? 'Allegati (comune a tutte le righe)' : 'Allegati'}
                          {(wizChannel === 'SEND' || wizChannel === 'POSTAL') && <span className="text-danger"> *</span>}
                        </h5>
                        {wizManualRows.length >= 1 && (
                          <p className="small text-muted mb-2">
                            Questi file si applicano di default a ogni destinatario del lotto. Puoi caricare un file diverso per una singola riga già aggiunta dalla tabella sottostante (colonna "Allegato").
                          </p>
                        )}

                        {wizChannel === 'SEND' && (
                          <div className="alert alert-info d-flex align-items-start gap-2 mb-3">
                            <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                            <div>
                              I file devono essere firmati digitalmente in formato <strong>PAdES</strong> (firma integrata nel PDF stesso — il formato prodotto dalla maggior parte dei software di firma su documenti .pdf). Il formato .p7m non è utilizzabile su SEND. Un allegato non firmato correttamente viene rilevato dalla verifica automatica dopo il caricamento.
                            </div>
                          </div>
                        )}

                        {wizSingleAttachmentSlots.map((slot, idx) => (
                          // align-items-start: la riga del nome file sotto l'input allunga la
                          // colonna centrale, con "center" nome e cestino scendono a metà.
                          <div className="row g-2 mb-2 align-items-start" key={slot.id}>
                            <div className="col-md-4">
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                placeholder={`Nome allegato ${idx + 1}`}
                                value={slot.label}
                                onChange={(e) => updateWizSingleAttachmentSlot(slot.id, { label: e.target.value })}
                              />
                            </div>
                            <div className="col-md-6">
                              <input
                                type="file"
                                accept=".pdf"
                                className="form-control form-control-sm"
                                onChange={(e) => updateWizSingleAttachmentSlot(slot.id, { file: e.target.files?.[0] || null })}
                              />
                              {/* <input type="file"> non riflette mai un file preselezionato
                                  (limite nativo browser) — al remount (navigazione step
                                  avanti/indietro) torna sempre "Nessun file selezionato"
                                  anche se slot.file in stato è ancora corretto. Mostriamo
                                  il nome dallo stato per non dare l'impressione che sia
                                  andato perso. */}
                              {slot.file && (
                                <div className="form-text small text-success mb-0 d-flex align-items-center gap-1" title={slot.file.name}>
                                  <CheckCircle2 size={12} className="flex-shrink-0" />
                                  <span className="text-truncate" style={{ minWidth: 0 }}>{slot.file.name}</span>
                                </div>
                              )}
                            </div>
                            <div className="col-md-2 text-end">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                onClick={() => removeWizSingleAttachmentSlot(slot.id)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}

                        <div className="mt-2">
                          <button type="button" className="btn btn-sm btn-outline-primary px-3" onClick={addWizSingleAttachmentSlot}>
                            + Aggiungi allegato
                          </button>
                          <div className="form-text small text-muted mt-1">
                            Il caricamento effettivo dei file avviene al momento dell'invio o del test.
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* COLONNA DESTRA: Opzioni di Invio */}
                    <div className="col-lg-5">
                      {/* Opzioni di Invio */}
                      <div className="card shadow-sm border-0 rounded-3 p-3 mb-3 bg-white">
                        <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-2">Opzioni di Invio</h5>

                        {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && (
                          <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                            <div className="card-body p-2">
                              <div className="d-flex align-items-center gap-2 mb-2">
                                <img src={EMBEDDED_LOGOS.APP_IO} alt="App IO" style={{ height: '22px', width: 'auto' }} />
                                <h6 className="fw-bold text-dark mb-0 small">Co-consegna su App IO</h6>
                              </div>
                              {/* La disponibilità reale (checkProfile) si verifica solo al momento
                                  dell'invio — mai gatare la sola VISIBILITÀ dell'opzione al pre-check
                                  "Carica dati PDND" (stesso principio già in uso per il wizard massivo,
                                  dove App IO parallela/esclusiva è sempre selezionabile a prescindere).
                                  Il banner sotto resta solo un'informazione, se già disponibile. */}
                              {singleAppIoActive ? (
                                <div className="alert alert-success border-0 bg-success-subtle text-success py-2 px-3 small d-flex align-items-center gap-2 mb-3">
                                  <CheckCircle2 size={16} />
                                  <span>Servizio App IO attivo per questo destinatario.</span>
                                </div>
                              ) : (
                                <div className="alert alert-secondary border-0 py-2 px-3 small d-flex align-items-center gap-2 mb-3">
                                  <Info size={16} />
                                  <span>Attivazione App IO non verificata per questo destinatario — in modalità Parallela l'invio su {channelLabel(wizChannel)} avviene comunque, App IO solo se il destinatario risulta effettivamente registrato al momento dell'invio.</span>
                                </div>
                              )}
                              <div className="mb-0">
                                <label className="form-label small">Modalità Co-consegna</label>
                                <select
                                  className="form-select form-select-sm"
                                  value={wizAppIoMode}
                                  onChange={e => {
                                    const mode = e.target.value as 'none' | 'parallel' | 'exclusive';
                                    setWizAppIoMode(mode);
                                    if (mode === 'none') setWizPaymentEnabled(false);
                                  }}
                                >
                                  <option value="none">Disabilitata (Invia solo via {channelLabel(wizChannel)})</option>
                                  <option value="parallel" disabled={ioServicesLoaded && ioServices.length === 0}>Parallela (Invia sia via {channelLabel(wizChannel)} che via App IO)</option>
                                  <option value="exclusive" disabled={ioServicesLoaded && ioServices.length === 0}>Esclusiva (Invia su App IO, ripiega su {channelLabel(wizChannel)} se non registrato)</option>
                                </select>
                                {ioServicesLoaded && ioServices.length === 0 && (
                                  <div className="form-text small text-muted">Nessun servizio App IO configurato: co-consegna non disponibile (Impostazioni → App IO).</div>
                                )}
                              </div>
                              {wizAppIoMode !== 'none' && (
                                <div className="mt-3">
                                  <label className="form-label small fw-bold text-dark mb-1">Servizio App IO *</label>
                                  <SearchableSelect
                                    className="form-select"
                                    value={wizAppIoServiceId}
                                    onChange={setWizAppIoServiceId}
                                    placeholder="-- Seleziona Servizio App IO --"
                                    options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                                  />
                                  {!wizAppIoServiceId && (
                                    <div className="form-text small text-danger">Seleziona il servizio App IO oppure imposta la co-consegna su Disabilitata per proseguire.</div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                          <div className="card-body p-2">
                            <div className="d-flex align-items-center gap-2 mb-2">
                              <Stamp className="text-secondary" size={18} />
                              <h6 className="fw-bold text-dark mb-0 small">Protocollazione</h6>
                            </div>
                            <div className="form-check mb-0">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id="wiz_single_protocolla"
                                checked={wizProtocolla}
                                disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                                onChange={(e) => setWizProtocolla(e.target.checked)}
                              />
                              <label className="form-check-label small fw-bold text-dark mb-0" htmlFor="wiz_single_protocolla">
                                Protocolla questo invio
                              </label>
                            </div>
                            {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) && (
                              <div className="alert alert-info border-0 bg-info-subtle text-info py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                                <Info size={16} />
                                <span>
                                  {wizChannel === 'SEND'
                                    ? 'Obbligatorio per SEND: ogni invio viene registrato sul Protocollo Informatico.'
                                    : 'Obbligatorio per Atto Giudiziario: ogni invio viene registrato sul Protocollo Informatico.'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                          <div className="card-body p-2">
                            <div className="d-flex align-items-center gap-2 mb-2">
                              <ShieldCheck className="text-secondary" size={18} />
                              <h6 className="fw-bold text-dark mb-0 small">Valore legale</h6>
                            </div>
                            <div className="form-check mb-0">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id="wiz_single_legal_value"
                                checked={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue}
                                disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                                onChange={(e) => setWizIsLegalValue(e.target.checked)}
                              />
                              <label className="form-check-label small fw-bold text-dark mb-0" htmlFor="wiz_single_legal_value">
                                Campagna a valore legale
                              </label>
                            </div>
                            {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) ? (
                              <div className="alert alert-info border-0 bg-info-subtle text-info py-2 px-3 small d-flex align-items-center gap-2 mt-2 mb-0">
                                <Info size={16} />
                                <span>Sempre attivo per {wizChannel === 'SEND' ? 'SEND' : 'Atto Giudiziario'}: non potrà essere eliminata.</span>
                              </div>
                            ) : (
                              <div className="form-text small text-muted mb-0">Se attiva, la campagna non potrà mai essere eliminata (anche a invio completato).</div>
                            )}
                          </div>
                        </div>

                        {(wizChannel === 'SEND' || wizChannel === 'APP_IO' || wizAppIoMode !== 'none') && (
                          <div className="card border-0 rounded-3 mb-2 shadow-sm" style={{ background: '#f8f9fc' }}>
                            <div className="card-body p-2">
                              <div className="d-flex align-items-center gap-2 mb-2">
                                <CreditCard className="text-secondary" size={18} />
                                <h6 className="fw-bold text-dark mb-0 small">Pagamenti pagoPA</h6>
                              </div>
                              <div className="form-check mb-0">
                                <input
                                  type="checkbox"
                                  className="form-check-input"
                                  id="wiz_single_payment_enabled"
                                  checked={wizPaymentEnabled}
                                  onChange={e => setWizPaymentEnabled(e.target.checked)}
                                />
                                <label className="form-check-label small fw-bold text-dark mb-0" htmlFor="wiz_single_payment_enabled">
                                  Integrazione pagamenti pagoPA
                                </label>
                              </div>
                              {wizPaymentEnabled && (
                                <div className="mt-2 ps-2 border-start border-3 border-light">
                                  <div className="mb-2">
                                    <label className="form-label small fw-bold text-dark mb-1">IUV <span className="text-danger">*</span></label>
                                    <input
                                      type="text"
                                      className="form-control"
                                      placeholder="Codice Avviso"
                                      value={singlePaymentIuv}
                                      onChange={(e) => setSinglePaymentIuv(e.target.value)}
                                    />
                                  </div>
                                  <div className="row g-2">
                                    <div className="col-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Importo (€) <span className="text-danger">*</span></label>
                                      <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Es: 15.00"
                                        value={singlePaymentImporto}
                                        onChange={(e) => setSinglePaymentImporto(e.target.value)}
                                      />
                                    </div>
                                    <div className="col-6">
                                      <label className="form-label small fw-bold text-dark mb-1">Scadenza</label>
                                      <input
                                        type="date"
                                        className="form-control"
                                        value={singlePaymentScadenza}
                                        onChange={(e) => setSinglePaymentScadenza(e.target.value)}
                                      />
                                    </div>
                                  </div>
                                  {wizPaymentEnabled && (!singlePaymentIuv.trim() || !singlePaymentImporto.trim()) && (
                                    <div className="form-text small text-danger mt-1">
                                      IUV e Importo sono obbligatori: senza entrambi il pagamento pagoPA non viene allegato al messaggio.
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2 d-flex justify-content-end gap-2">
                    <button
                      className="btn btn-outline-primary px-3 fw-medium d-flex align-items-center gap-2"
                      onClick={() => commitCurrentManualRow()}
                      disabled={!singleCf.trim() || isManualRowFormInvalid}
                      title={isManualRowFormInvalid ? 'Completa correttamente i dati del destinatario' : undefined}
                    >
                      <Plus size={16} /> Aggiungi destinatario
                    </button>
                    <button
                      className="btn btn-primary px-4 fw-medium d-flex align-items-center gap-2"
                      onClick={() => handleWizManualSubmit()}
                      disabled={
                        (wizManualRows.length === 0 && (!singleCf.trim() || isManualRowFormInvalid)) ||
                        (wizManualRows.length >= 1 && !wizName.trim()) ||
                          (wizManualRows.length + (singleCf.trim() ? 1 : 0) >= 2 && isAutoSingleName(wizName))
                      }
                    >
                      Conferma e Invia <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 1: DETTAGLI & CANALE */}
              {wizStep === 1 && !wizSingleMode && (
                <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3">Passo 1: Dettagli della Campagna & Canale Principale</h4>

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-end">
                    <button
                      className="btn btn-primary"
                      onClick={() => setWizStep(2)}
                      disabled={
                        !wizName ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && !wizMailConfigId) ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && !wizAppIoServiceId) ||
                        (wizChannel === 'APP_IO' && !wizAppIoServiceId) ||
                        (wizChannel === 'POSTAL' && !wizPostalServiceType) ||
                        (wizChannel === 'SEND' && !wizTaxonomyCode)
                      }
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>

                  <div className="mb-3">
                    <label className="form-label small fw-bold">Nome della Campagna *</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Es: Avviso TARI 2026"
                      value={wizName}
                      onChange={e => setWizName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="mb-3">
                    <label className="form-label small fw-semibold text-muted">Descrizione / Note Interne</label>
                    <textarea
                      className="form-control form-control-sm"
                      rows={3}
                      placeholder="Es: Invio massivo TARI acconto per i cittadini residenti..."
                      value={wizDesc}
                      onChange={e => setWizDesc(e.target.value)}
                    ></textarea>
                  </div>
                  <div className="mb-3">
                    <label className="form-label small fw-bold">Canale di Invio Principale *</label>
                    <select
                      className="form-select form-select-sm"
                      value={wizChannel}
                      onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                        const newChan = e.target.value as Campaign['channelType'];
                        setWizChannel(newChan);
                        setWizMailConfigId(prev => {
                          if (prev) return prev;
                          const defaultCfg = mailConfigs.find(c => c.type === newChan && c.active && c.isDefault)
                            ?? mailConfigs.find(c => c.type === newChan && c.active);
                          return defaultCfg?.id || '';
                        });
                        if (newChan === 'SEND') setWizProtocolla(true);
                      }}
                    >
                      {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
                        .filter(key => key !== 'POSTAL' || canSelectPostal)
                        .map(key => (
                          <option key={key} value={key}>{getChannelMeta(key).label}</option>
                        ))}
                    </select>
                  </div>

                  <div className="form-check mb-3">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="wiz_protocolla"
                      checked={wizProtocolla}
                      disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                      onChange={(e) => setWizProtocolla(e.target.checked)}
                    />
                    <label className="form-check-label small" htmlFor="wiz_protocolla">
                      Protocolla questo invio
                      {wizChannel === 'SEND' && (
                        <span className="text-muted"> (obbligatorio per SEND: ogni invio viene registrato sul Protocollo Informatico prima della trasmissione)</span>
                      )}
                      {wizChannel === 'POSTAL' && wizPostalServiceType.startsWith('Agol') && (
                        <span className="text-muted"> (obbligatorio per Atto Giudiziario: ogni invio viene registrato sul Protocollo Informatico prima della trasmissione)</span>
                      )}
                    </label>
                  </div>

                  <div className="form-check mb-3">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="wiz-legal-value"
                      checked={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue}
                      disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
                      onChange={(e) => setWizIsLegalValue(e.target.checked)}
                    />
                    <label className="form-check-label small fw-bold" htmlFor="wiz-legal-value">
                      Campagna a valore legale
                      {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) && (
                        <span className="text-muted"> (sempre attivo per {wizChannel === 'SEND' ? 'SEND' : 'Atto Giudiziario'}: non può essere eliminata)</span>
                      )}
                    </label>
                    <div className="form-text small text-muted">Se attiva, la campagna non potrà mai essere eliminata (anche a invio completato).</div>
                  </div>

                  <div className="form-check mb-3">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="wiz-payment-enabled"
                      checked={wizPaymentEnabled}
                      onChange={e => {
                        setWizPaymentEnabled(e.target.checked);
                        // La lista tassonomie si rifiltra su P/N in base a questo toggle:
                        // una tassonomia già selezionata per lo stato precedente può non
                        // essere più valida, va fatta riselezionare.
                        setWizTaxonomyCode('');
                      }}
                    />
                    <label className="form-check-label small fw-bold" htmlFor="wiz-payment-enabled" style={{ cursor: 'pointer' }}>
                      Integrazione pagamenti pagoPA
                    </label>
                    <div className="form-text small text-muted">Il mapping delle colonne CSV per importo/avviso/CF ente si configura allo step 3.</div>
                  </div>

                  {wizChannel === 'SEND' && (
                    <>
                      <div className="mb-3">
                        <label className="form-label small fw-bold">Tassonomia SEND *</label>
                        <SearchableSelect
                          className="form-select form-select-sm"
                          value={wizTaxonomyCode}
                          onChange={setWizTaxonomyCode}
                          placeholder="-- Seleziona tassonomia --"
                          options={config.sendTaxonomies
                            .filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N'))
                            .map(t => ({ value: t.code, label: `${t.label} - ${t.code}`, isDefault: t.isDefault }))}
                        />
                        {config.sendTaxonomies.filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N')).length === 0 && (
                          <div className="form-text text-danger small">
                            Nessuna tassonomia {wizPaymentEnabled ? 'con pagamento (P)' : 'senza pagamento (N)'} abilitata. Configurale in Impostazioni → SEND.
                          </div>
                        )}
                      </div>

                      <div className="mb-3">
                        <label className="form-label small fw-bold">Tipo comunicazione fisica (fallback se la consegna digitale fallisce)</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizPhysicalCommunicationType}
                          onChange={e => setWizPhysicalCommunicationType(e.target.value as 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890')}
                        >
                          <option value="AR_REGISTERED_LETTER">Raccomandata A/R</option>
                          <option value="REGISTERED_LETTER_890">Notifica ex L.890/1982</option>
                        </select>
                        <div className="alert alert-info small mt-2 mb-0">
                          Il costo del cartaceo si applica solo se la consegna digitale fallisce del tutto, e varia per regione/zona di recapito.
                          In generale la <strong>raccomandata A/R</strong> è più economica della <strong>890</strong> a parità di peso.
                          Consulta il <a href="https://notifichedigitali.pagopa.it/static/documents/Prezzi%20Ente%202024.pdf" target="_blank" rel="noreferrer">listino ufficiale aggiornato</a> per le tariffe esatte del tuo lotto/regione.
                        </div>
                      </div>
                    </>
                  )}

                  {wizChannel === 'POSTAL' && (() => {
                    const activeProvider = postalProviders.find((p) => p.active);
                    const enabledTypes = activeProvider?.enabledServiceTypes ?? [];
                    const contrattiPerTipo = activeProvider?.contratti.filter((c) => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
                    const resolvedContract = wizPostalServiceType ? resolvePostalContract(contrattiPerTipo, wizPostalCodiceContratto) : 'none';
                    return (
                    <div className="row g-3 mb-3">
                      {!activeProvider && (
                        <div className="col-12">
                          <div className="alert alert-warning small mb-0">
                            Nessun provider di postalizzazione attivo — configuralo e testalo in Impostazioni → Postalizzazione prima di lanciare questa campagna.
                          </div>
                        </div>
                      )}
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Tipo di invio *</label>
                        <select className="form-select" value={wizPostalServiceType} required disabled={enabledTypes.length === 0}
                          onChange={(e) => {
                            const st = e.target.value;
                            setWizPostalServiceType(st);
                            setWizPostalCodiceContratto('');
                            if (st.startsWith('Agol')) setWizProtocolla(true);
                          }}>
                          <option value="">Seleziona…</option>
                          {enabledTypes.map((st) => <option key={st} value={st}>{postalServiceTypeLabel(st)}</option>)}
                        </select>
                        {activeProvider && enabledTypes.length === 0 && (
                          <div className="form-text small text-warning">Nessuna tipologia abilitata — esegui il Test del provider in Impostazioni.</div>
                        )}
                        {wizPostalServiceType && POSTAL_SERVICE_TYPE_META[wizPostalServiceType] && (
                          <div className="form-text small text-muted">{POSTAL_SERVICE_TYPE_META[wizPostalServiceType].description}</div>
                        )}
                      </div>
                      {wizPostalServiceType.startsWith('Raccomandata') && (
                        <div className="col-md-4 d-flex align-items-end">
                          <div className="form-check">
                            <input className="form-check-input" type="checkbox" id="wizPostalAR"
                              checked={wizPostalReturnReceipt} onChange={(e) => setWizPostalReturnReceipt(e.target.checked)} />
                            <label className="form-check-label small" htmlFor="wizPostalAR">Ricevuta di ritorno (AR)</label>
                          </div>
                        </div>
                      )}
                      {wizPostalServiceType.startsWith('Agol') && (
                        <div className="col-md-4 d-flex align-items-end">
                          <div className="form-text small text-muted mb-0">AR sempre inclusa per Atto Giudiziario (obbligatoria per legge).</div>
                        </div>
                      )}
                      <div className="col-md-4 d-flex align-items-end">
                        <div className="form-check">
                          <input className="form-check-input" type="checkbox" id="wizPostalColor"
                            checked={wizPostalColorPrint} onChange={(e) => setWizPostalColorPrint(e.target.checked)} />
                          <label className="form-check-label small" htmlFor="wizPostalColor">Stampa a colori</label>
                        </div>
                      </div>
                      <div className="col-md-4 d-flex align-items-end">
                        <div className="form-check">
                          <input className="form-check-input" type="checkbox" id="wizPostalDuplex"
                            checked={wizPostalDuplex} onChange={(e) => setWizPostalDuplex(e.target.checked)} />
                          <label className="form-check-label small" htmlFor="wizPostalDuplex">Fronte-retro</label>
                        </div>
                      </div>
                      {contrattiPerTipo.length > 0 && (
                        <div className="col-md-4">
                          <label className="form-label small fw-bold">Contratto {contrattiPerTipo.length > 1 ? '*' : ''}</label>
                          <select className="form-select" value={wizPostalCodiceContratto} required={contrattiPerTipo.length > 1}
                            onChange={(e) => setWizPostalCodiceContratto(e.target.value)}>
                            {contrattiPerTipo.length > 1 && <option value="">Seleziona…</option>}
                            {contrattiPerTipo.map((c) => (
                              <option key={c.codiceContratto} value={c.codiceContratto}>{c.descrizione} ({c.codiceContratto})</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {wizPostalServiceType && resolvedContract === 'none' && (
                        <div className="col-12">
                          <div className="alert alert-warning py-2 small mt-2 mb-0">
                            <AlertCircle className="me-1" size={16} />
                            Nessun contratto configurato per questo Servizio: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                          </div>
                        </div>
                      )}
                      {resolvedContract !== 'none' && !resolvedContract.estero && (
                        <div className="col-12">
                          <div className="alert alert-warning py-2 small mt-2 mb-0">
                            <AlertCircle className="me-1" size={16} />
                            Il contratto configurato per questo Servizio non supporta l'estero: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
                          </div>
                        </div>
                      )}
                      {wizPostalServiceType.startsWith('Agol') && (
                        <div className="col-12 border-top pt-3 mt-1">
                          <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>Opzioni Atto Giudiziario</label>
                          <div className="row g-2">
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Tipologia secondo tentativo di recapito</label>
                              <select className="form-select" value={wizPostalAgolSecondoTentativo} onChange={(e) => setWizPostalAgolSecondoTentativo(e.target.value as typeof wizPostalAgolSecondoTentativo)}>
                                <option value="NonRichiedere">Non utilizzato</option>
                                <option value="Concordato">Concordato</option>
                                <option value="Automatico">Automatico</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Tipologia notificante</label>
                              <select className="form-select" value={wizPostalAgolTipoNotificante} onChange={(e) => setWizPostalAgolTipoNotificante(e.target.value as typeof wizPostalAgolTipoNotificante)}>
                                <option value="NonUtilizzato">Non utilizzato</option>
                                <option value="UfficialeGiudiziario">Ufficiale giudiziario</option>
                                <option value="Procuratore">Procuratore</option>
                                <option value="ParteIstante">Parte istante</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Nome notificante</label>
                              <input type="text" className="form-control" value={wizPostalAgolNomeNotificante} onChange={(e) => setWizPostalAgolNomeNotificante(e.target.value)} placeholder="Inserisci qui il nome del notificante" />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Numero cronologico atto</label>
                              <input type="text" className="form-control" value={wizPostalAgolNumeroCronologico} onChange={(e) => setWizPostalAgolNumeroCronologico(e.target.value)} placeholder="Inserisci qui il numero cronologico registrato per questo atto" />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">ID Cover Page</label>
                              <input type="text" className="form-control" value={wizPostalIdCoverPage} onChange={(e) => setWizPostalIdCoverPage(e.target.value)} placeholder="ID cover page da portale GlobalCom (opzionale)" />
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="col-12">
                        <div className="form-text small text-muted mb-0">
                          <Info className="me-1" />
                          Il mapping delle colonne CSV per indirizzo destinatario (e il riferimento facoltativo per il gestionale tributi) si configura al Passo 3, dopo il caricamento del file.
                        </div>
                      </div>
                    </div>
                    );
                  })()}

                  {(wizChannel === 'EMAIL' || wizChannel === 'PEC') && (
                    <div className="mb-3">
                      <label className="form-label small fw-bold">Server di Invio / Mittente *</label>
                      <SearchableSelect
                        className="form-select form-select-sm"
                        value={wizMailConfigId}
                        onChange={setWizMailConfigId}
                        placeholder="-- Seleziona Configurazione Mittente --"
                        options={mailConfigs
                          .filter(c => c.type === wizChannel && c.active)
                          .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
                      />
                      {mailConfigs.filter(c => c.type === wizChannel && c.active).length === 0 && (
                        <div className="form-text text-danger small">
                          Attenzione: non ci sono configurazioni attive per il canale {wizChannel}. Creane una nelle impostazioni.
                        </div>
                      )}
                    </div>
                  )}

                  {(wizChannel === 'EMAIL' || wizChannel === 'POSTAL' || wizChannel === 'APP_IO') && (
                    <div className="mb-3">
                      <label className="form-label small fw-bold">Mittente PEC di riserva (verifica domicilio digitale)</label>
                      <SearchableSelect
                        className="form-select form-select-sm"
                        value={wizPecReserveMailConfigId}
                        onChange={setWizPecReserveMailConfigId}
                        placeholder="-- Nessuno --"
                        options={mailConfigs
                          .filter(c => c.type === 'PEC' && c.active)
                          .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
                      />
                      <div className="form-text small text-muted">
                        Usato solo se un destinatario risulta avere un domicilio digitale attivo — verificato su INAD per i codici fiscali persona fisica, su Registro Imprese per le Partite IVA: l'invio a quel destinatario passa automaticamente su PEC.
                      </div>
                    </div>
                  )}

                  {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && (
                    <div className="card mb-3 border-light shadow-sm" style={{ background: '#f8f9fc' }}>
                      <div className="card-body p-3">
                        <h6 className="small fw-bold text-dark mb-3"><Smartphone className="me-2 text-primary" />Co-consegna su App IO</h6>
                        <div className="mb-3">
                          <label className="form-label small">Modalità Co-consegna</label>
                          <select
                            className="form-select form-select-sm"
                            value={wizAppIoMode}
                            onChange={e => setWizAppIoMode(e.target.value as AppIoCoDeliveryMode)}
                          >
                            <option value="none">Disabilitata (Invia solo via {channelLabel(wizChannel)})</option>
                            <option value="parallel" disabled={ioServicesLoaded && ioServices.length === 0}>Parallela (Invia sia via {channelLabel(wizChannel)} che via App IO)</option>
                            <option value="exclusive" disabled={ioServicesLoaded && ioServices.length === 0}>Esclusiva (Invia su App IO se il cittadino è registrato, altrimenti ripiega su {channelLabel(wizChannel)})</option>
                          </select>
                          {ioServicesLoaded && ioServices.length === 0 && (
                            <div className="form-text small text-muted">Nessun servizio App IO configurato: co-consegna non disponibile (Impostazioni → App IO).</div>
                          )}
                        </div>
                        {wizAppIoMode !== 'none' && (
                          <div className="mb-0">
                            <label className="form-label small fw-bold">Servizio App IO *</label>
                            <SearchableSelect
                              className="form-select form-select-sm"
                              value={wizAppIoServiceId}
                              onChange={setWizAppIoServiceId}
                              placeholder="-- Seleziona Servizio App IO --"
                              options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                            />
                            {!wizAppIoServiceId && (
                              <div className="form-text small text-danger">Seleziona il servizio App IO oppure imposta la co-consegna su Disabilitata per proseguire.</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {wizChannel === 'APP_IO' && (
                    <div className="mb-4">
                      <label className="form-label small fw-bold text-dark">Servizio App IO Associato *</label>
                      <SearchableSelect
                        className="form-select form-select-sm"
                        value={wizAppIoServiceId}
                        onChange={setWizAppIoServiceId}
                        placeholder="-- Seleziona Servizio App IO --"
                        options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                      />
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-end">
                    <button
                      className="btn btn-primary"
                      onClick={() => setWizStep(2)}
                      disabled={
                        !wizName ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC') && !wizMailConfigId) ||
                        ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && !wizAppIoServiceId) ||
                        (wizChannel === 'APP_IO' && !wizAppIoServiceId) ||
                        (wizChannel === 'POSTAL' && !wizPostalServiceType) ||
                        (wizChannel === 'SEND' && !wizTaxonomyCode)
                      }
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: CARICAMENTO FILE (o DESTINATARIO in wizSingleMode) */}
              {wizStep === 2 && !wizSingleMode && (
                <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3">Passo 2: Caricamento File Destinatari (CSV)</h4>

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(1)}>
                      <ArrowLeft className="me-1" /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(3);
                      }}
                      disabled={!wizCsvFile}
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>

                  <div className="p-4 border rounded bg-light text-center mb-4">
                    <FileSpreadsheet className="text-muted mb-3" size={32} />
                    <p className="small text-muted mb-3">Seleziona il file CSV contenente l'elenco dei destinatari della campagna.</p>
                    {wizCsvFile ? (
                      <div className="d-flex flex-column align-items-center mt-3">
                        <div className="badge bg-success p-2 mb-2">
                          <CheckCircle2 className="me-1" /> {wizCsvFile.name} ({wizCsvRows.length} righe rilevate)
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger px-2"
                          onClick={() => {
                            setWizCsvFile(null);
                            setWizCsvHeaders([]);
                            setWizCsvRows([]);
                            setWizMapping({ codice_fiscale: '', full_name: '', full_name_2: '', email: '', pec: '', subject: '', externalId: '' });
                            setWizAttachments([]);
                            const input = document.getElementById('wiz_csv_input') as HTMLInputElement;
                            if (input) input.value = '';
                          }}
                        >
                          <Trash2 className="me-1" /> Rimuovi file
                        </button>
                      </div>
                    ) : (
                      <input
                        type="file"
                        id="wiz_csv_input"
                        accept=".csv"
                        className="form-control form-control-sm mx-auto"
                        style={{ maxWidth: '350px' }}
                        onChange={handleWizCsvChange}
                      />
                    )}
                    <div className="form-check d-flex justify-content-center gap-2 mt-3">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        id="wiz_csv_headers"
                        checked={wizCsvHasHeaders}
                        onChange={e => {
                          const checked = e.target.checked;
                          setWizCsvHasHeaders(checked);
                          if (wizCsvFile) {
                            parseCsvFile(wizCsvFile, checked);
                          }
                        }}
                      />
                      <label className="form-check-label small text-muted" htmlFor="wiz_csv_headers">
                        Il file CSV contiene una riga di intestazione (Header)
                      </label>
                    </div>
                  </div>



                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(1)}>
                      <ArrowLeft className="me-1" /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(3);
                      }}
                      disabled={!wizCsvFile}
                    >
                      Avanti <ArrowRight className="ms-1" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: MAPPATURA & VALIDAZIONE */}
              {wizStep === 3 && (
                <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3">Passo 3: Associazione Colonne CSV & Validazione Formale</h4>

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(2)}>
                      <ArrowLeft className="me-1" /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(4);
                      }}
                      disabled={
                        wizValidRows.length === 0
                        || ((wizChannel === 'POSTAL' || wizChannel === 'SEND') && (!wizPostalAddressColumn || !wizPostalMunicipalityColumn))
                        || ((wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizAttachments.filter(a => a.key).length === 0)
                      }
                    >
                      Procedi a Template <ArrowRight className="ms-1" />
                    </button>
                  </div>

                  <div className="border border-primary rounded-3 p-3 mb-4" style={{ background: '#eef6ff', borderWidth: '2px' }}>
                    <label className="form-label fw-bold text-primary d-flex align-items-center gap-2 mb-1">
                      <Tag size={16} /> External ID (Opzionale)
                    </label>
                    <select
                      className="form-select form-select-sm"
                      value={wizMapping.externalId}
                      onChange={e => handleWizMappingChange('externalId', e.target.value)}
                    >
                      <option value="">-- Nessuna colonna (o auto-rilevata da tracciato arricchito) --</option>
                      {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                    </select>
                    <div className="form-text small text-muted">Identificativo custom mostrato negli export (es. OCR notifica). Se il CSV ha una colonna "external_id" viene rilevata automaticamente. Suggerito: OCR Maggioli o un campo gestionale univoco.</div>
                  </div>

                  <div className="row g-3 mb-4">
                    <div className="col-md-6">
                      <label className="form-label small fw-bold">Codice Fiscale { (wizChannel === 'APP_IO' || wizChannel === 'SEND') ? '*' : '(Consigliato)' }</label>
                      <select
                        className="form-select form-select-sm"
                        value={wizMapping.codice_fiscale}
                        onChange={e => handleWizMappingChange('codice_fiscale', e.target.value)}
                        required={wizChannel === 'APP_IO' || wizChannel === 'SEND'}
                      >
                        <option value="">-- Seleziona Colonna CF --</option>
                        {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                      </select>
                    </div>

                    <div className="col-md-6">
                      <label className="form-label small fw-bold">Nominativo (Cognome o Completo) *</label>
                      <select
                        className="form-select form-select-sm"
                        value={wizMapping.full_name}
                        onChange={e => handleWizMappingChange('full_name', e.target.value)}
                        required
                      >
                        <option value="">-- Seleziona Colonna Cognome/Completo --</option>
                        {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                      </select>
                    </div>

                    <div className="col-md-6">
                      <label className="form-label small fw-semibold text-muted">Nominativo (Nome - Opzionale)</label>
                      <select
                        className="form-select form-select-sm"
                        value={wizMapping.full_name_2}
                        onChange={e => handleWizMappingChange('full_name_2', e.target.value)}
                      >
                        <option value="">-- Seleziona Colonna Nome (Opzionale) --</option>
                        {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                      </select>
                    </div>

                    {wizChannel === 'EMAIL' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo E-mail *</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizMapping.email}
                          onChange={e => handleWizMappingChange('email', e.target.value)}
                          required
                        >
                          <option value="">-- Seleziona Colonna Email --</option>
                          {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                        </select>
                      </div>
                    )}

                    {wizChannel === 'PEC' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo PEC *</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizMapping.pec}
                          onChange={e => handleWizMappingChange('pec', e.target.value)}
                          required
                        >
                          <option value="">-- Seleziona Colonna PEC --</option>
                          {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                        </select>
                      </div>
                    )}

                    {wizChannel === 'SEND' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-semibold text-muted">Oggetto (per destinatario - Opzionale)</label>
                        <select
                          className="form-select form-select-sm"
                          value={wizMapping.subject}
                          onChange={e => handleWizMappingChange('subject', e.target.value)}
                        >
                          <option value="">-- Usa template unico (Passo 4) --</option>
                          {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                        </select>
                        <div className="form-text small text-muted">Se una riga ha questa colonna vuota, viene usato l'Oggetto generico del Passo 4.</div>
                      </div>
                    )}

                    <div className="col-12">
                      <label className="form-label small fw-semibold text-muted">
                        Allegati (uno o più, con etichetta){(wizChannel === 'SEND' || wizChannel === 'POSTAL') ? ' *' : ''}
                      </label>
                      {(wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizAttachments.filter(a => a.key).length === 0 && (
                        <div className="alert alert-warning py-2 small mb-2">
                          <AlertTriangle className="me-1" />
                          Almeno un allegato è obbligatorio per {channelLabel(wizChannel)}: senza non si può proseguire.
                        </div>
                      )}
                      {wizAttachments.map((a, idx) => {
                        const usedElsewhere = wizAttachments.filter((_, i) => i !== idx).map(x => x.key);
                        const availableKeys = wizCsvHeaders.filter(h => h === a.key || !usedElsewhere.includes(h));
                        return (
                          <div key={idx} className="border rounded p-2 mb-2" style={{ background: '#fafbfc' }}>
                            <div className="d-flex align-items-start gap-2">
                              <div className="flex-grow-1">
                                <label className="form-label small mb-1">Allegato {idx + 1}: colonna file (%%allegato{idx + 1}%%)</label>
                                <select
                                  className="form-select form-select-sm"
                                  value={a.key}
                                  onChange={(e) => {
                                    const key = e.target.value;
                                    setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, key } : x)));
                                  }}
                                >
                                  <option value="">-- Seleziona Colonna Allegato --</option>
                                  {availableKeys.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                                </select>
                              </div>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger mt-4"
                                title="Rimuovi allegato"
                                onClick={() => setWizAttachments(prev => prev.filter((_, i) => i !== idx))}
                              >
                                <X />
                              </button>
                            </div>

                            <div className="mt-2">
                              <label className="form-label small mb-1">Etichetta</label>
                              <div className="d-flex gap-2 mb-2">
                                <div className="form-check form-check-inline mb-0">
                                  <input
                                    type="radio"
                                    className="form-check-input"
                                    id={`wiz-attach-label-fixed-${idx}`}
                                    name={`wiz-attach-label-type-${idx}`}
                                    checked={!a.labelColumn}
                                    onChange={() => setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, labelColumn: undefined } : x)))}
                                  />
                                  <label className="form-check-label small" htmlFor={`wiz-attach-label-fixed-${idx}`}>Testo fisso</label>
                                </div>
                                <div className="form-check form-check-inline mb-0">
                                  <input
                                    type="radio"
                                    className="form-check-input"
                                    id={`wiz-attach-label-column-${idx}`}
                                    name={`wiz-attach-label-type-${idx}`}
                                    checked={!!a.labelColumn}
                                    onChange={() => setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, labelColumn: x.labelColumn || wizCsvHeaders[0] || '' } : x)))}
                                  />
                                  <label className="form-check-label small" htmlFor={`wiz-attach-label-column-${idx}`}>Da colonna CSV (varia per destinatario)</label>
                                </div>
                              </div>
                              {a.labelColumn ? (
                                <select
                                  className="form-select form-select-sm"
                                  value={a.labelColumn}
                                  onChange={(e) => {
                                    const labelColumn = e.target.value;
                                    setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, labelColumn } : x)));
                                  }}
                                >
                                  <option value="">-- Seleziona Colonna Etichetta --</option>
                                  {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  placeholder="Etichetta (es: Tassa, Ruolo)"
                                  value={a.label}
                                  onChange={(e) => {
                                    const label = e.target.value;
                                    setWizAttachments(prev => prev.map((x, i) => (i === idx ? { ...x, label } : x)));
                                  }}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => setWizAttachments(prev => [...prev, { key: '', label: '' }])}
                      >
                        <Plus className="me-1" />Aggiungi allegato
                      </button>
                      <div className="form-text small text-muted mt-1">
                        Ordine di aggiunta = %%allegato1%%, %%allegato2%%, ... nel template. Etichetta obbligatoria per usare il blocco "Elenco Allegati".
                      </div>
                    </div>
                  </div>

                  {wizPaymentEnabled && (wizChannel === 'APP_IO' || wizChannel === 'SEND' || (wizAppIoMode && wizAppIoMode !== 'none')) && (
                    <div className="card border-light shadow-sm mb-4" style={{ background: '#f8f9fc' }}>
                      <div className="card-body p-3">
                        <h6 className="small fw-bold text-dark mb-3">
                          <CreditCard className="me-2 text-primary" />Integrazione Pagamenti pagoPA (Opzionale)
                        </h6>

                        {
                          <div className="row g-2">
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Colonna Importo *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentAmountCol}
                                onChange={e => setWizPaymentAmountCol(e.target.value)}
                                required
                              >
                                <option value="">-- Seleziona Colonna Importo --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Formato Importo *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentAmountType}
                                onChange={e => setWizPaymentAmountType(e.target.value as 'cents' | 'euro')}
                                required
                              >
                                <option value="euro">Euro (es: 120.50)</option>
                                <option value="cents">Centesimi di Euro (es: 12050)</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold">Colonna Codice Avviso / IUV *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentNoticeCol}
                                onChange={e => setWizPaymentNoticeCol(e.target.value)}
                                required
                              >
                                <option value="">-- Seleziona Colonna IUV --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small">Colonna Data Scadenza (Opzionale)</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentDueDateCol}
                                onChange={e => setWizPaymentDueDateCol(e.target.value)}
                              >
                                <option value="">-- Nessuna Scadenza --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                            </div>

                            <div className="col-md-6">
                              <label className="form-label small">Ente Creditore *</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPaymentPayeeType}
                                onChange={e => setWizPaymentPayeeType(e.target.value as 'static' | 'column')}
                                required
                              >
                                <option value="static">Codice Fiscale Fisso</option>
                                <option value="column">Colonna Dinamica dal CSV</option>
                              </select>
                            </div>

                            <div className="col-md-6">
                              {wizPaymentPayeeType === 'static' ? (
                                <>
                                  <label className="form-label small fw-bold">Codice Fiscale Ente Creditore</label>
                                  <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    placeholder="Codice Fiscale Ente (es: 00223344556)"
                                    value={wizPaymentPayeeStatic}
                                    onChange={e => setWizPaymentPayeeStatic(e.target.value)}
                                  />
                                  <div className="form-text small text-muted">Lascia vuoto se l'Ente Creditore è lo stesso Ente che invia questa comunicazione.</div>
                                </>
                              ) : (
                                <>
                                  <label className="form-label small fw-bold">Colonna Codice Fiscale Ente *</label>
                                  <select
                                    className="form-select form-select-sm"
                                    value={wizPaymentPayeeCol}
                                    onChange={e => setWizPaymentPayeeCol(e.target.value)}
                                    required
                                  >
                                    <option value="">-- Seleziona Colonna CF Ente --</option>
                                    {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                                  </select>
                                </>
                              )}
                            </div>
                          </div>
                        }
                      </div>
                    </div>
                  )}

                  {(wizChannel === 'POSTAL' || wizChannel === 'SEND') && (
                    <div className="card border-light shadow-sm mb-4" style={{ background: '#f8f9fc' }}>
                      <div className="card-body p-3">
                        <h6 className="small fw-bold text-dark mb-3">
                          <MapPin className="me-2 text-primary" />
                          {wizChannel === 'POSTAL'
                            ? 'Indirizzo Destinatario (Postalizzazione)'
                            : 'Indirizzo Destinatario (SEND)'}
                        </h6>
                        {wizChannel === 'SEND' && (
                          <div className="form-text small text-muted mb-2">
                            Obbligatorio per SEND: PN lo usa per spedire la raccomandata quando il destinatario non ha un domicilio digitale. I record senza via, città o provincia (per l'Italia) vengono esclusi dal controllo formale.
                          </div>
                        )}
                        <div className="row g-2">
                          <div className="col-md-6">
                            <label className="form-label small fw-bold">Colonna Indirizzo *</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalAddressColumn}
                              onChange={e => setWizPostalAddressColumn(e.target.value)}
                              required
                            >
                              <option value="">-- Seleziona Colonna Indirizzo --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small fw-bold">Colonna Città *</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalMunicipalityColumn}
                              onChange={e => setWizPostalMunicipalityColumn(e.target.value)}
                              required={wizChannel === 'POSTAL'}
                            >
                              <option value="">-- Seleziona Colonna Città --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small">Colonna CAP (Opzionale)</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalZipColumn}
                              onChange={e => setWizPostalZipColumn(e.target.value)}
                            >
                              <option value="">-- Seleziona Colonna CAP --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small">Colonna Provincia * (indirizzi italiani)</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalProvinceColumn}
                              onChange={e => setWizPostalProvinceColumn(e.target.value)}
                            >
                              <option value="">-- Seleziona Colonna Provincia --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small fw-semibold">Colonna Paese (facoltativa)</label>
                            <select
                              className="form-select form-select-sm"
                              value={wizPostalCountryColumn}
                              onChange={(e) => setWizPostalCountryColumn(e.target.value)}
                            >
                              <option value="">-- Nessuna (indirizzo sempre domestico) --</option>
                              {wizCsvHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                            </select>
                            <div className="form-text small">Se non mappata, tutti i destinatari sono trattati come domestici (Italia).</div>
                          </div>
                          {wizChannel === 'POSTAL' && (
                            <div className="col-md-6">
                              <label className="form-label small">Colonna riferimento gestionale tributi (Opzionale)</label>
                              <select
                                className="form-select form-select-sm"
                                value={wizPostalUserDataColumn}
                                onChange={e => setWizPostalUserDataColumn(e.target.value)}
                              >
                                <option value="">-- Nessuna --</option>
                                {wizCsvHeaders.map(h => <option key={h} value={h}>{wizColumnOptionLabel(h)}</option>)}
                              </select>
                              <div className="form-text small text-muted">Riportato in UserData1 su GlobalCom per riconciliazione col gestionale tributi (es. Maggioli).</div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Validation Panel */}
                  <div className="p-3 border rounded bg-light mb-4">
                    <h5 className="small fw-bold mb-2"><CheckCheck className="text-success me-1" size={16} />Validazione Formale dei Campi</h5>
                    <p className="small text-muted mb-3">Verrà verificata la sintassi di E-mail, PEC e Codice Fiscale{(wizChannel === 'SEND' || wizChannel === 'POSTAL') ? ", e la presenza dell'indirizzo," : ''} per escludere record malformati.</p>
                    <button className="btn btn-sm btn-outline-success" onClick={handleWizValidation}>
                      <Shield className="me-1" size={16} /> Esegui Controllo e Valida
                    </button>

                    {wizValidationErrors.length > 0 && (
                      <div className="mt-3">
                        <div className="alert alert-warning py-2 small mb-3 d-flex justify-content-between align-items-center">
                          <div>
                            <AlertTriangle className="me-1" size={16} /> Trovati <strong>{wizValidationErrors.length}</strong> errori di validazione formale! I record con errori verranno esclusi dall'invio.
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger fw-bold ms-3"
                            style={{ fontSize: '0.8rem' }}
                            onClick={downloadErrorsCsv}
                          >
                            <Download className="me-1" size={16} /> Scarica Righe Errate (CSV)
                          </button>
                        </div>
                        <div className="table-responsive" style={{ maxHeight: '200px' }}>
                          <table className="table table-striped table-sm align-middle mb-0" style={{ fontSize: '0.78rem' }}>
                            <thead className="table-dark">
                              <tr>
                                <th>Riga</th>
                                <th>Campo</th>
                                <th>Valore Rilevato</th>
                                <th>Errore Riscontrato</th>
                              </tr>
                            </thead>
                            <tbody>
                              {wizValidationErrors.map((err, idx) => (
                                <tr key={idx} className="table-danger-light">
                                  <td className="fw-bold">{err.row}</td>
                                  <td className="fw-bold">{err.field}</td>
                                  <td className="text-danger fw-mono">{err.val || 'VUOTO'}</td>
                                  <td>{err.err}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {wizValidRows.length > 0 && wizValidationErrors.length === 0 && wizValidationWarnings.length === 0 && (
                      <div className="alert alert-success py-2 small mt-3 mb-0">
                        <CheckCircle2 className="me-1" size={16} /> Tutti i {wizValidRows.length} record sono formalmente corretti e pronti per il passo successivo!
                      </div>
                    )}

                    {wizValidationWarnings.length > 0 && (
                      <div className="mt-3">
                        <div className="alert alert-warning py-2 small mb-3 d-flex justify-content-between align-items-center">
                          <div>
                            <AlertCircle className="me-1" size={16} /> <strong>{wizValidationWarnings.length}</strong> record con formato CF/P.IVA non standard: verranno inclusi nell'invio ma potrebbero non essere abbinati correttamente.
                          </div>
                        </div>
                        <div className="table-responsive" style={{ maxHeight: '180px' }}>
                          <table className="table table-striped table-sm align-middle mb-0" style={{ fontSize: '0.78rem' }}>
                            <thead className="table-warning">
                              <tr>
                                <th>Riga</th>
                                <th>Campo</th>
                                <th>Valore Rilevato</th>
                                <th>Avviso</th>
                              </tr>
                            </thead>
                            <tbody>
                              {wizValidationWarnings.map((w, idx) => (
                                <tr key={idx}>
                                  <td className="fw-bold">{w.row}</td>
                                  <td className="fw-bold">{w.field}</td>
                                  <td className="text-warning fw-mono">{w.val || 'VUOTO'}</td>
                                  <td>{w.warn}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {wizValidRows.length > 0 && wizValidationErrors.length > 0 && (
                      <div className="alert alert-info py-2 small mt-3 mb-0">
                        <Info className="me-1" size={16} /> Record validi pronti: <strong>{wizValidRows.length}</strong> su {wizCsvRows.length}.
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(2)}>
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={async () => {
                        await syncAndGoToStep(4);
                      }}
                      disabled={
                        wizValidRows.length === 0
                        || ((wizChannel === 'POSTAL' || wizChannel === 'SEND') && (!wizPostalAddressColumn || !wizPostalMunicipalityColumn))
                        || ((wizChannel === 'SEND' || wizChannel === 'POSTAL') && wizAttachments.filter(a => a.key).length === 0)
                      }
                    >
                      Procedi a Template <ArrowRight className="ms-1" size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: TEMPLATE & ANTEPRIMA */}
              {wizStep === 4 && (
                <>
                  {wizGroupChannels.length > 0 && (
                    <div className="alert alert-info d-flex align-items-center gap-2 mb-3">
                      <Info size={16} />
                      <div>
                        Lancio multicanale: canale <strong>{wizChannel}</strong> ({wizGroupIndex + 1} di {wizGroupChannels.length}) — {wizGroupChannels.join(', ')}.
                      </div>
                    </div>
                  )}
                  <div className="mb-3 pb-3 border-bottom d-flex justify-content-between">
                    <button className="btn btn-outline-secondary" onClick={() => setWizStep(wizSingleMode ? 1 : 3)}>
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={handleWizAdvanceToStep5}
                      disabled={
                        wizDraftSaving || (
                          wizChannel === 'POSTAL' && wizAppIoMode === 'none' && !((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)
                            ? false
                            : (
                                !wizSubject ||
                                ((wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode))) && isWizBodyEmpty(wizBody)) ||
                                wizAppIoBodyLenInvalid ||
                                wizAppIoSubjectLenInvalid ||
                                wizSubjectHasAttachmentPlaceholder ||
                                wizSendSubjectLenInvalid ||
                                wizSendSubjectColumnTooLong > 0 ||
                                wizPrimaryBodyMissingAttachmentPlaceholder ||
                                wizAppIoBodyMissingAttachmentPlaceholder ||
                                ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && wizAppIoDifferentiate && (!wizAppIoSubjectOverride || !wizAppIoBodyOverride))
                              )
                        )
                      }
                    >
                      {wizDraftSaving ? <><Loader2 className="icon-spin me-1" size={16} /> Salvataggio...</> : <>Riepilogo <ArrowRight className="ms-1" size={16} /></>}
                    </button>
                  </div>
                <div className="row g-4">
                  <div className="col-lg-6 border-end">
                    <h4 className="h6 fw-bold text-dark mb-3">{wizChannel === 'SEND' ? `Passo ${wizDisplayStep(4, wizSingleMode)}: Oggetto della Comunicazione` : `Passo ${wizDisplayStep(4, wizSingleMode)}: Scrittura Template & Jolly Fields`}</h4>

                    {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO' || (wizChannel === 'POSTAL' && (config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)) && templates.filter(t => t.type === 'MAIL').length > 0 && (
                      <div className="mb-3">
                        <label className="form-label small">Carica da template</label>
                        <select
                          className="form-select form-select-sm"
                          value=""
                          onChange={e => {
                            const t = templates.find(x => x.id === e.target.value);
                            if (t) {
                              setWizSubject(t.subject);
                              setWizBody(t.bodyHtml);
                            }
                          }}
                        >
                          <option value="">-- Seleziona template --</option>
                          {templates.filter(t => t.type === 'MAIL').map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="mb-3">
                      <label className="form-label small fw-bold">Oggetto della Comunicazione (Template)</label>
                      <input
                        ref={subjectInputRef}
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="Es: Avviso Scadenza TARI 2026 - %%nominativo%%"
                        value={wizSubject}
                        onChange={e => setWizSubject(e.target.value)}
                        onFocus={() => setWizLastFocusedField('subject')}
                        required
                      />
                      {wizSubjectHasAttachmentPlaceholder && (
                        <div className="alert alert-warning py-2 small mt-2 mb-0">
                          <AlertTriangle className="me-1" size={16} />
                          L'oggetto non può contenere i segnaposto degli allegati (<code>%%elenco_allegati%%</code>, <code>%%allegatoN%%</code>): vanno inseriti nel testo del messaggio.
                        </div>
                      )}
                      {wizChannel === 'SEND' && (
                        <div className={`form-text small ${wizSendSubjectLenInvalid ? 'text-danger' : 'text-muted'}`}>
                          {wizSubject.length}/{SEND_SUBJECT_MAX} caratteri: SEND rifiuta oggetti più lunghi. I segnaposto vengono sostituiti all'invio e possono allungarlo.
                        </div>
                      )}
                      {wizSendSubjectColumnTooLong > 0 && (
                        <div className="alert alert-warning py-2 small mt-2 mb-0">
                          <AlertTriangle className="me-1" size={16} />
                          Nella colonna «{wizMapping.subject}» {wizSendSubjectColumnTooLong === 1 ? '1 riga ha' : `${wizSendSubjectColumnTooLong} righe hanno`} un oggetto oltre {SEND_SUBJECT_MAX} caratteri: SEND le rifiuterebbe. Accorcia l'oggetto nel file o scegli un'altra colonna al Passo 3.
                        </div>
                      )}
                    </div>

                    {wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)) && (
                      <>
                        <div className="mb-3">
                          <label className="form-label small fw-bold">Corpo del Messaggio (Template)</label>
                          <TemplateEditor
                            value={wizBody}
                            onChange={setWizBody}
                            systemPlaceholders={[
                              ...(wizAttachments.length > 0 ? [{ label: 'Elenco Allegati', token: '%%elenco_allegati%%' }] : []),
                              ...wizAttachments.map((a, idx) => ({ label: `Link: ${a.label || (a.labelColumn ? `da colonna ${a.labelColumn}` : `Allegato ${idx + 1}`)}`, token: `%%allegato${idx + 1}%%` })),
                              { label: 'Nominativo', token: '%%nominativo%%' },
                              { label: 'Codice Fiscale', token: '%%codice_fiscale%%' },
                              ...(wizProtocolla ? [{ label: 'Numero di Protocollo', token: '%%numero_protocollo%%' }] : []),
                              ...(wizPaymentEnabled && wizPaymentNoticeCol ? [{ label: 'pagoPA: Numero Avviso', token: `%%${wizPaymentNoticeCol}%%` }] : []),
                              ...(wizPaymentEnabled && wizPaymentAmountCol ? [{ label: 'pagoPA: Importo', token: `%%${wizPaymentAmountCol}%%` }] : []),
                              ...(wizPaymentEnabled && wizPaymentDueDateCol ? [{ label: 'pagoPA: Data Scadenza', token: `%%${wizPaymentDueDateCol}%%` }] : []),
                              ...(wizPaymentEnabled && wizPaymentPayeeType === 'column' && wizPaymentPayeeCol ? [{ label: 'pagoPA: Codice Fiscale Ente', token: `%%${wizPaymentPayeeCol}%%` }] : []),
                            ]}
                            csvPlaceholders={wizCsvHeaders
                              .filter(h => {
                                const isMappedToSystem =
                                  h === wizMapping.codice_fiscale ||
                                  h === wizMapping.full_name ||
                                  h === wizMapping.full_name_2 ||
                                  h === wizMapping.email ||
                                  h === wizMapping.pec ||
                                  h === wizMapping.subject ||
                                  h === wizMapping.externalId ||
                                  (wizPaymentEnabled && (
                                    h === wizPaymentNoticeCol ||
                                    h === wizPaymentAmountCol ||
                                    h === wizPaymentDueDateCol ||
                                    (wizPaymentPayeeType === 'column' && h === wizPaymentPayeeCol)
                                  )) ||
                                  wizAttachments.some(a => a.key === h);
                                return !isMappedToSystem;
                              })
                              .map(h => ({ label: `Colonna: ${h}`, token: `%%${h}%%` }))
                            }
                            wizLastFocusedField={wizLastFocusedField}
                            onInsertSubjectToken={insertTokenIntoSubject}
                            onFocusEditor={() => setWizLastFocusedField('body')}
                          />
                        </div>

                        {wizAppIoSubjectLenInvalid && (
                          <div className="alert alert-warning py-2 small mb-0">
                            <AlertTriangle className="me-1" size={16} />
                            L'oggetto per App IO deve essere lungo tra {APP_IO_SUBJECT_MIN} e {APP_IO_SUBJECT_MAX} caratteri
                            (attuale: {wizAppIoSubjectLen}). PagoPA rifiuta messaggi più corti o più lunghi.
                          </div>
                        )}
                        {wizAppIoBodyLenInvalid && (
                          <div className="alert alert-warning py-2 small mb-0">
                            <AlertTriangle className="me-1" size={16} />
                            Il testo per App IO deve essere lungo tra {APP_IO_MARKDOWN_MIN} e {APP_IO_MARKDOWN_MAX} caratteri
                            (attuale: {wizAppIoBodyLen}). PagoPA rifiuta messaggi più corti o più lunghi.
                          </div>
                        )}
                        {wizPrimaryBodyMissingAttachmentPlaceholder && (
                          <div className="alert alert-warning py-2 small mb-0">
                            <AlertTriangle className="me-1" size={16} />
                            Ci sono {wizAttachmentCount} allegato/i configurato/i ma il template non contiene
                            il blocco "Elenco Allegati" né tutti i link singoli corrispondenti — usa i token
                            nella toolbar sopra per inserirli, altrimenti il destinatario non potrà scaricarli.
                          </div>
                        )}
                      </>
                    )}

                    {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
                      <div className="card mt-3 border-light shadow-sm" style={{ background: '#f8f9fc' }}>
                        <div className="card-body p-3">
                          <h6 className="small fw-bold text-dark mb-3"><Smartphone className="me-2 text-primary" size={16} />Co-consegna su App IO</h6>
                          {wizChannel === 'POSTAL' && ((!config.inadCheckEnabled && !wizPecReserveMailConfigId) || wizSingleMode) ? (
                            <div className="form-text small text-muted mb-2">
                              La lettera cartacea non ha un formato riutilizzabile per una notifica push: oggetto e testo App IO vanno definiti a parte.
                            </div>
                          ) : (
                            <div className="form-check mb-2">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id="wiz-appio-differentiate"
                                checked={wizAppIoDifferentiate}
                                onChange={e => setWizAppIoDifferentiate(e.target.checked)}
                              />
                              <label className="form-check-label small" htmlFor="wiz-appio-differentiate">
                                Differenzia oggetto e testo per App IO (altrimenti usa lo stesso {wizChannel === 'POSTAL' ? 'della PEC' : `di ${channelLabel(wizChannel)}`})
                              </label>
                            </div>
                          )}
                          {wizAppIoDifferentiate && (
                            <>
                              {templates.filter(t => t.type === 'APP_IO').length > 0 && (
                                <div className="mb-2">
                                  <label className="form-label small">Carica da template</label>
                                  <select
                                    className="form-select form-select-sm"
                                    value=""
                                    onChange={e => {
                                      const t = templates.find(x => x.id === e.target.value);
                                      if (t) {
                                        setWizAppIoSubjectOverride(t.subject);
                                        setWizAppIoBodyOverride(t.bodyMarkdown);
                                      }
                                    }}
                                  >
                                    <option value="">-- Seleziona template App IO --</option>
                                    {templates.filter(t => t.type === 'APP_IO').map(t => (
                                      <option key={t.id} value={t.id}>{t.name}</option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              <div className="mb-2">
                                <label className="form-label small fw-bold">Oggetto App IO *</label>
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  value={wizAppIoSubjectOverride}
                                  onChange={e => setWizAppIoSubjectOverride(e.target.value)}
                                  placeholder="Es: Avviso TARI - %%nominativo%%"
                                  required
                                />
                              </div>
                              <div className="mb-0">
                                <label className="form-label small fw-bold">Testo App IO * (markdown)</label>
                                <textarea
                                  className="form-control form-control-sm"
                                  rows={3}
                                  value={wizAppIoBodyOverride}
                                  onChange={e => setWizAppIoBodyOverride(e.target.value)}
                                  placeholder="Testo dedicato per il messaggio App IO..."
                                  required
                                />
                              </div>
                              {wizAppIoBodyMissingAttachmentPlaceholder && (
                                <div className="alert alert-warning py-2 small mb-0 mt-2">
                                  <AlertTriangle className="me-1" size={16} />
                                  Ci sono {wizAttachmentCount} allegato/i configurato/i ma il testo App IO
                                  differenziato non contiene "Elenco Allegati" né tutti i link singoli —
                                  il destinatario non potrà scaricarli dalla notifica App IO.
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                      <button className="btn btn-outline-secondary" onClick={() => setWizStep(wizSingleMode ? 1 : 3)}>
                        <ArrowLeft className="me-1" size={16} /> Indietro
                      </button>
                      <button
                        className="btn btn-primary"
                        onClick={handleWizAdvanceToStep5}
                        disabled={
                          wizDraftSaving || (
                            wizChannel === 'POSTAL' && wizAppIoMode === 'none' && !((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode)
                              ? false
                              : (
                                  !wizSubject ||
                                  ((wizChannel !== 'SEND' && (wizChannel !== 'POSTAL' || ((config.inadCheckEnabled || !!wizPecReserveMailConfigId) && !wizSingleMode))) && isWizBodyEmpty(wizBody)) ||
                                  wizAppIoBodyLenInvalid ||
                                  wizAppIoSubjectLenInvalid ||
                                  wizSubjectHasAttachmentPlaceholder ||
                                  wizSendSubjectLenInvalid ||
                                  wizSendSubjectColumnTooLong > 0 ||
                                  wizPrimaryBodyMissingAttachmentPlaceholder ||
                                  wizAppIoBodyMissingAttachmentPlaceholder ||
                                  ((wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && wizAppIoDifferentiate && (!wizAppIoSubjectOverride || !wizAppIoBodyOverride))
                                )
                          )
                        }
                      >
                        {wizDraftSaving ? <><Loader2 className="icon-spin me-1" size={16} /> Salvataggio...</> : <>Riepilogo <ArrowRight className="ms-1" size={16} /></>}
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Live Preview with Paging */}
                  <WizRecipientPreviewPanel
                    wizValidRows={wizValidRows}
                    wizPreviewIndex={wizPreviewIndex}
                    setWizPreviewIndex={setWizPreviewIndex}
                    wizPreviewResult={wizPreviewResult}
                    wizPreviewLoading={wizPreviewLoading}
                    wizPreviewChannelTab={wizPreviewChannelTab}
                    setWizPreviewChannelTab={setWizPreviewChannelTab}
                    wizChannel={wizChannel}
                    wizAppIoMode={wizAppIoMode}
                    wizMapping={wizMapping}
                    settInadCheckEnabled={config.inadCheckEnabled}
                    wizPecReserveMailConfigId={wizPecReserveMailConfigId}
                    wizSingleMode={wizSingleMode}
                    wizPdfFiles={wizPdfFiles}
                  />
                </div>
                </>
              )}

              {/* STEP 5: UPLOAD ALLEGATI */}
              {/* Difensivo: in modalità singola questo step non esiste nella step-bar
                  ([1,4,6]) — irraggiungibile a fix di handleWizAdvanceToStep5 applicato,
                  ma guardia aggiuntiva per non renderlo mai raggiungibile in futuro. */}
              {!wizSingleMode && wizStep === 5 && (() => {
                const expectedSet = new Set<string>();
                wizValidRows.forEach(row => {
                  wizAttachments.forEach(entry => {
                    const val = row[entry.key];
                    if (val) {
                      expectedSet.add(val);
                    }
                  });
                });

                const isAvantiDisabled = wizSending || (
                  wizAttachmentProgress !== null &&
                  wizAttachmentProgress.expected > 0 &&
                  wizAttachmentProgress.present < wizAttachmentProgress.expected
                );

                return (
                  <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                    <h4 className="h6 fw-bold text-dark mb-3"><Paperclip className="text-warning me-2" size={16} />Passo 5: Upload Allegati</h4>

                    {wizChannel === 'SEND' && (
                      <div className="alert alert-info d-flex align-items-start gap-2 mb-3">
                        <AlertCircle size={16} className="mt-1 flex-shrink-0" />
                        <div>
                          I file devono essere firmati digitalmente in formato <strong>PAdES</strong> (firma integrata nel PDF stesso — il formato prodotto dalla maggior parte dei software di firma su documenti .pdf). Il formato .p7m non è utilizzabile su SEND. Un allegato non firmato correttamente viene rilevato dalla verifica automatica dopo il caricamento.
                        </div>
                      </div>
                    )}

                    <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                      <button
                        className="btn btn-outline-secondary"
                        onClick={() => setWizStep(4)}
                        disabled={wizSending}
                      >
                        <ArrowLeft className="me-1" size={16} /> Indietro
                      </button>
                      <div className="d-flex gap-2">
                        <button
                          className="btn btn-outline-warning"
                          onClick={handleWizUploadAttachments}
                          disabled={wizSending || wizPdfFiles.length === 0}
                        >
                          {wizSending ? (
                            <>
                              <Loader2 className="icon-spin me-1" size={16} />
                              {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Caricamento...'}
                            </>
                          ) : (
                            <><Upload className="me-1" size={16} /> Carica Allegati</>
                          )}
                        </button>
                        <button
                          className="btn btn-primary"
                          onClick={async () => {
                            await syncAndGoToStep(6);
                          }}
                          disabled={isAvantiDisabled}
                        >
                          Avanti <ArrowRight className="ms-1" size={16} />
                        </button>
                      </div>
                    </div>

                    <p className="small text-muted mb-3">
                      Carica gli allegati configurati al Passo 3 sul server prima di procedere al riepilogo.
                      Necessario anche per poter usare "Avvia Test" al passo successivo.
                    </p>

                    <div className="card shadow-sm border-warning mb-4">
                      <div className="card-header bg-warning-subtle py-2">
                        <h5 className="card-title small fw-bold mb-0 text-warning-emphasis">
                          <Paperclip className="me-1" size={16} /> Carica gli Allegati PDF per questa Spedizione
                        </h5>
                      </div>
                      <div className="card-body p-3">
                        <p className="small text-muted mb-2">
                          Seleziona o trascina qui i file PDF degli avvisi individuali (es. estratti dal desktop) oppure
                          un unico file ZIP che li contiene tutti (consigliato per molti destinatari).
                          Il nome del file PDF deve corrispondere a quello indicato nella colonna mappata del CSV.
                        </p>
                        <input
                          id="wiz_pdf_input"
                          type="file"
                          accept=".pdf,.zip"
                          multiple
                          className="form-control form-control-sm"
                          onChange={e => setWizPdfFiles(Array.from(e.target.files || []))}
                        />
                        <div className="form-text small text-muted">Puoi selezionare e caricare più file PDF o uno ZIP contemporaneamente.</div>
                        {wizPdfFiles.length > 0 && (
                          <div className="badge bg-primary mt-2 p-2 w-100 text-start">
                            <FileText className="me-1" size={16} /> {wizPdfFiles.length} allegati pronti per il caricamento
                          </div>
                        )}
                      </div>
                    </div>

                    {wizUploadProgress && (
                      <div className="mb-3">
                        <div className="d-flex justify-content-between small text-muted mb-1">
                          <span>{wizUploadProgress.label}...</span>
                          <span>
                            {(wizUploadProgress.loaded / (1024 * 1024)).toFixed(1)} / {(wizUploadProgress.total / (1024 * 1024)).toFixed(1)} MB
                            {' '}({wizUploadProgress.total > 0 ? Math.round((wizUploadProgress.loaded / wizUploadProgress.total) * 100) : 0}%)
                          </span>
                        </div>
                        <div className="progress" style={{ height: '8px' }}>
                          <div
                            className="progress-bar"
                            role="progressbar"
                            style={{ width: `${wizUploadProgress.total > 0 ? Math.min(100, (wizUploadProgress.loaded / wizUploadProgress.total) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {wizAttachmentProgress && wizAttachmentProgress.expected > 0 && (
                      <div className="mb-3">
                        <div className="d-flex justify-content-between small text-muted mb-1">
                          <span>Allegati: {wizAttachmentProgress.present} di {wizAttachmentProgress.expected} presenti</span>
                          <span>
                            {wizAttachmentProgress.expected > 0 ? Math.round((wizAttachmentProgress.present / wizAttachmentProgress.expected) * 100) : 0}%
                          </span>
                        </div>
                        <div className="progress" style={{ height: '8px' }}>
                          <div
                            className="progress-bar bg-success"
                            role="progressbar"
                            style={{ width: `${wizAttachmentProgress.expected > 0 ? Math.min(100, (wizAttachmentProgress.present / wizAttachmentProgress.expected) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {expectedSet.size > 0 && (() => {
                      const expectedList = Array.from(expectedSet);
                      const filteredList = expectedList.filter(filename => {
                        const isPresent = wizUploadedAttachmentFiles?.includes(filename) ?? false;
                        const matchesSearch = filename.toLowerCase().includes(wizAttachmentSearch.toLowerCase());
                        if (wizAttachmentFilter === 'present') return isPresent && matchesSearch;
                        if (wizAttachmentFilter === 'missing') return !isPresent && matchesSearch;
                        return matchesSearch;
                      });

                      const totalPresent = expectedList.filter(f => wizUploadedAttachmentFiles?.includes(f)).length;
                      const totalMissing = expectedList.length - totalPresent;

                      return (
                        <div className="card shadow-sm mt-3 mb-4">
                          <div className="card-header bg-light py-2 d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
                            <h6 className="card-title small fw-bold mb-0 text-dark">
                              <List className="me-1 text-primary" size={16} /> Verifica Allegati Richiesti ({expectedList.length})
                            </h6>
                            <div className="d-flex gap-2">
                              <div className="btn-group btn-group-xs" style={{ fontSize: '0.75rem' }}>
                                <button
                                  type="button"
                                  className={`btn btn-xs btn-outline-secondary py-0 px-2 ${wizAttachmentFilter === 'all' ? 'active' : ''}`}
                                  onClick={() => setWizAttachmentFilter('all')}
                                >
                                  Tutti
                                </button>
                                <button
                                  type="button"
                                  className={`btn btn-xs btn-outline-success py-0 px-2 ${wizAttachmentFilter === 'present' ? 'active' : ''}`}
                                  onClick={() => setWizAttachmentFilter('present')}
                                >
                                  Caricati ({totalPresent})
                                </button>
                                <button
                                  type="button"
                                  className={`btn btn-xs btn-outline-danger py-0 px-2 ${wizAttachmentFilter === 'missing' ? 'active' : ''}`}
                                  onClick={() => setWizAttachmentFilter('missing')}
                                >
                                  Mancanti ({totalMissing})
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className="p-2 border-bottom bg-light">
                            <div className="input-group input-group-sm">
                              <span className="input-group-text bg-white border-end-0">
                                <Search className="text-muted" size={16} />
                              </span>
                              <input
                                type="text"
                                placeholder="Cerca file per nome..."
                                className="form-control border-start-0"
                                value={wizAttachmentSearch}
                                onChange={e => setWizAttachmentSearch(e.target.value)}
                              />
                              {wizAttachmentSearch && (
                                <button
                                  className="btn btn-outline-secondary"
                                  type="button"
                                  onClick={() => setWizAttachmentSearch('')}
                                >
                                  <X size={16} />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="card-body p-0" style={{ maxHeight: '200px', overflowY: 'auto' }}>
                            <ul className="list-group list-group-flush small">
                              {filteredList.length === 0 ? (
                                <li className="list-group-item text-center text-muted py-3">
                                  Nessun allegato corrisponde ai criteri di ricerca.
                                </li>
                              ) : (
                                filteredList.slice(0, 50).map(filename => {
                                  const isPresent = wizUploadedAttachmentFiles?.includes(filename) ?? false;
                                  return (
                                    <li key={filename} className="list-group-item d-flex justify-content-between align-items-center py-2">
                                      <span className="text-truncate" style={{ maxWidth: '80%' }}>
                                        <FileText className="me-2 text-danger" size={16} /> {filename}
                                      </span>
                                      {isPresent ? (
                                        <span className="badge bg-success-subtle text-success border border-success">
                                          <Check className="me-1" size={16} /> Caricato
                                        </span>
                                      ) : (
                                        <span className="badge bg-danger-subtle text-danger border border-danger">
                                          <X className="me-1" size={16} /> Mancante
                                        </span>
                                      )}
                                    </li>
                                  );
                                })
                              )}
                            </ul>
                          </div>
                          {filteredList.length > 50 && (
                            <div className="card-footer bg-light text-center text-muted small py-1 border-top">
                              Mostrati i primi 50 di {filteredList.length} allegati filtrati. Usa la ricerca per raffinare.
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                      <button
                        className="btn btn-outline-secondary"
                        onClick={() => setWizStep(4)}
                        disabled={wizSending}
                      >
                        <ArrowLeft className="me-1" size={16} /> Indietro
                      </button>
                      <div className="d-flex gap-2">
                        <button
                          className="btn btn-outline-warning"
                          onClick={handleWizUploadAttachments}
                          disabled={wizSending || wizPdfFiles.length === 0}
                        >
                          {wizSending ? (
                            <>
                              <Loader2 className="icon-spin me-1" size={16} />
                              {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Caricamento...'}
                            </>
                          ) : (
                            <><Upload className="me-1" size={16} /> Carica Allegati</>
                          )}
                        </button>
                        <button
                          className="btn btn-primary"
                          onClick={async () => {
                            await syncAndGoToStep(6);
                          }}
                          disabled={isAvantiDisabled}
                        >
                          Avanti <ArrowRight className="ms-1" size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* STEP 6: ANTEPRIMA E INVIO */}
              {wizStep === 6 && (
                <div>
                  <h4 className="h6 fw-bold text-dark mb-3"><CheckCircle2 className="text-success me-2" size={16} />Passo {wizDisplayStep(6, wizSingleMode)}: Anteprima e Invio</h4>

                  {wizGroupChannels.length > 0 && (
                    <div className="alert alert-info d-flex align-items-center gap-2 mb-3">
                      <Info size={16} />
                      <div>
                        Lancio multicanale: canale <strong>{wizChannel}</strong> ({wizGroupIndex + 1} di {wizGroupChannels.length}) — {wizGroupChannels.join(', ')}.
                      </div>
                    </div>
                  )}

                  {wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && (
                    <SignaturePanel
                      apiFetch={apiFetch}
                      token={token!}
                      adminApiBase={ADMIN_API_BASE}
                      campaignId={wizCampaignId}
                      status={wizSignatureJobStatus}
                      canReadAttachments={wizAccess?.canReadAttachments ?? true}
                      canEditSigner={role === 'admin' || (!!wizAccess && wizAccess.createdBy === username)}
                      signerUsername={wizAccess?.signerUsername ?? null}
                      signerDisplayName={wizAccess?.signerDisplayName ?? null}
                      onSignerChanged={() => setWizCampaignAccessReload((n) => n + 1)}
                    />
                  )}

                  <div className="mb-4 pb-3 border-bottom d-flex justify-content-between">
                    <button
                      className="btn btn-outline-secondary"
                      onClick={() => setWizStep(wizSingleMode ? (wizSingleNeedsTemplateStep ? 4 : 1) : 5)}
                      disabled={wizSending}
                    >
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <div className="d-flex gap-2">
                      {wizTestSendAllowed && (
                        <button
                          type="button"
                          className="btn btn-outline-primary"
                          onClick={async () => {
                            // Unica transizione forward del wizard che non sincronizzava prima di
                            // navigare: se l'operatore modifica l'oggetto/testo a step4, torna
                            // indietro da step6 e preme "Avvia Test" senza mai ripassare da un
                            // bottone "Avanti", il test veniva lanciato con il channelConfig
                            // ancora persistito (stale) mentre l'anteprima mostrava già il nuovo
                            // valore in locale — invio disallineato dalla preview.
                            await syncAndGoToStep(7);
                          }}
                          disabled={wizSending || !wizCampaignId || !wizTestAttachmentReady}
                          title={!wizCampaignId ? (wizSingleMode ? 'Completa prima il Passo 1 (Allegati)' : 'Completa prima il passo Upload Allegati') : (!wizTestAttachmentReady ? `Allegato mancante per il primo destinatario — verifica il Passo ${wizSingleMode ? 1 : 5}` : undefined)}
                        >
                          <TestTube className="me-1" size={16} />Avvia Test
                        </button>
                      )}
                      <button
                        className="btn btn-success"
                        onClick={handleWizLaunch}
                        disabled={wizSending || (wizSingleMode && !wizSingleNeedsTemplateStep && (!wizSubject.trim() || wizSendSubjectLenInvalid)) || (wizChannel === 'SEND' && !wizSingleMode && (!wizSignatureJobStatus || wizSignatureJobStatus.status !== 'done'))}
                      >
                        {wizSending ? (
                          <>
                            <Loader2 className="icon-spin me-1" size={16} />
                            {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Spedizione in corso...'}
                          </>
                        ) : (
                          <><Send className="me-1" size={16} />Conferma ed Avvia Campagna</>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="border rounded bg-light p-4 mb-4" style={{ fontSize: '0.9rem' }}>
                    <div className="mb-2"><strong>Nome Campagna:</strong> {wizName}</div>
                    <div className="mb-2"><strong>Canale di Trasmissione:</strong> {wizChannel}</div>
                    {wizSingleMode && !wizSingleNeedsTemplateStep && (
                      <div className="mb-3">
                        <label className="form-label small fw-bold mb-1" htmlFor="wiz_single_final_subject">
                          Oggetto della Comunicazione <span className="text-danger">*</span>
                        </label>
                        <input
                          id="wiz_single_final_subject"
                          type="text"
                          className="form-control form-control-sm"
                          style={{ maxWidth: '480px' }}
                          placeholder="Es: Avviso Scadenza TARI 2026"
                          value={wizSubject}
                          onChange={e => setWizSubject(e.target.value)}
                          aria-invalid={wizSendSubjectLenInvalid || undefined}
                        />
                        {wizChannel === 'SEND' && (
                          <div className={`form-text small ${wizSendSubjectLenInvalid ? 'text-danger' : 'text-muted'}`}>
                            {wizSubject.length}/{SEND_SUBJECT_MAX} caratteri: SEND rifiuta oggetti più lunghi.
                          </div>
                        )}
                      </div>
                    )}
                    <div className="mb-2"><strong>File Destinatari:</strong> {wizCsvFile?.name} (<strong>{wizValidRows.length}</strong> record pronti per l'invio)</div>
                    {wizValidationErrors.length > 0 && (
                      <div className="mb-2 text-warning">
                        <AlertTriangle className="me-1" size={16} /> {wizValidationErrors.length} righe verranno escluse perché non hanno superato i controlli formali.
                      </div>
                    )}
                    {wizPdfFiles.length > 0 && (
                      <div className="mb-2 text-primary">
                        <Paperclip className="me-1" size={16} /> Allegati PDF caricati: <strong>{wizPdfFiles.length} file</strong>
                      </div>
                    )}
                    {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && wizAppIoMode !== 'none' && (
                      <div className="mb-2 text-success">
                        <Smartphone className="me-1" size={16} /> Co-delivery App IO configurata ({wizAppIoMode === 'exclusive' ? 'esclusiva' : 'invio parallelo per utenti abilitati'})
                      </div>
                    )}
                    <div className="mt-3 pt-3 border-top">
                      {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'APP_IO') ? (() => {
                        // Nessun allegato configurato esplicitamente (wizAttachments vuoto):
                        // stesso fallback legacy del backend (resolveCustomAttachmentFilename,
                        // attachment.service.ts) — scansiona la riga corrente e usa la prima
                        // colonna il cui valore termina in .pdf, etichetta fissa allineata al
                        // testo generato da processTemplate per questo stesso caso.
                        const currentRow = wizValidRows[wizPreviewIndex];
                        let effectiveAttachments = wizAttachments;
                        if (effectiveAttachments.length === 0 && currentRow) {
                          const legacyKey = Object.keys(currentRow).find(
                            k => currentRow[k]?.toLowerCase().endsWith('.pdf')
                          );
                          if (legacyKey) {
                            effectiveAttachments = [{ key: legacyKey, label: 'Documento principale.pdf' }];
                          }
                        }
                        return (
                          <div className="row g-3">
                            <WizRecipientPreviewPanel
                              wizValidRows={wizValidRows}
                              wizPreviewIndex={wizPreviewIndex}
                              setWizPreviewIndex={setWizPreviewIndex}
                              wizPreviewResult={wizPreviewResult}
                              wizPreviewLoading={wizPreviewLoading}
                              wizPreviewChannelTab={wizPreviewChannelTab}
                              setWizPreviewChannelTab={setWizPreviewChannelTab}
                              wizChannel={wizChannel}
                              wizAppIoMode={wizAppIoMode}
                              wizMapping={wizMapping}
                              settInadCheckEnabled={config.inadCheckEnabled}
                              wizSingleMode={wizSingleMode}
                              wizPdfFiles={wizPdfFiles}
                              fullWidth={effectiveAttachments.length === 0 || !currentRow}
                              widthClass="col-lg-5"
                            />
                            {effectiveAttachments.length > 0 && currentRow && (
                              <div className="col-lg-7">
                                {effectiveAttachments.map((entry, idx) => (
                                  <WizAttachmentInlinePreview
                                    key={entry.key || idx}
                                    campaignId={wizCampaignId}
                                    row={currentRow}
                                    attachmentEntry={entry}
                                    apiFetch={apiFetch}
                                    bordered={false}
                                    singleMode={wizSingleMode}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })() : (
                        <WizAddressAttachmentPreviewPanel
                          wizValidRows={wizValidRows}
                          wizPreviewIndex={wizPreviewIndex}
                          setWizPreviewIndex={setWizPreviewIndex}
                          wizPostalAddressColumn={wizPostalAddressColumn}
                          wizPostalMunicipalityColumn={wizPostalMunicipalityColumn}
                          wizPostalZipColumn={wizPostalZipColumn}
                          wizPostalProvinceColumn={wizPostalProvinceColumn}
                          wizAttachments={wizAttachments}
                          campaignId={wizCampaignId}
                          apiFetch={apiFetch}
                          singleMode={wizSingleMode}
                        />
                      )}
                    </div>
                  </div>

                  {wizChannel === 'SEND' && !wizSingleMode && wizCampaignId && (
                    <SignaturePanel
                      apiFetch={apiFetch}
                      token={token!}
                      adminApiBase={ADMIN_API_BASE}
                      campaignId={wizCampaignId}
                      status={wizSignatureJobStatus}
                      canReadAttachments={wizAccess?.canReadAttachments ?? true}
                      canEditSigner={role === 'admin' || (!!wizAccess && wizAccess.createdBy === username)}
                      signerUsername={wizAccess?.signerUsername ?? null}
                      signerDisplayName={wizAccess?.signerDisplayName ?? null}
                      onSignerChanged={() => setWizCampaignAccessReload((n) => n + 1)}
                    />
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button
                      className="btn btn-outline-secondary"
                      onClick={() => setWizStep(wizSingleMode ? (wizSingleNeedsTemplateStep ? 4 : 1) : 5)}
                      disabled={wizSending}
                    >
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <div className="d-flex gap-2">
                      {wizTestSendAllowed && (
                        <button
                          type="button"
                          className="btn btn-outline-primary"
                          onClick={async () => {
                            // Unica transizione forward del wizard che non sincronizzava prima di
                            // navigare: se l'operatore modifica l'oggetto/testo a step4, torna
                            // indietro da step6 e preme "Avvia Test" senza mai ripassare da un
                            // bottone "Avanti", il test veniva lanciato con il channelConfig
                            // ancora persistito (stale) mentre l'anteprima mostrava già il nuovo
                            // valore in locale — invio disallineato dalla preview.
                            await syncAndGoToStep(7);
                          }}
                          disabled={wizSending || !wizCampaignId || !wizTestAttachmentReady}
                          title={!wizCampaignId ? (wizSingleMode ? 'Completa prima il Passo 1 (Allegati)' : 'Completa prima il passo Upload Allegati') : (!wizTestAttachmentReady ? `Allegato mancante per il primo destinatario — verifica il Passo ${wizSingleMode ? 1 : 5}` : undefined)}
                        >
                          <TestTube className="me-1" size={16} />Avvia Test
                        </button>
                      )}
                      <button
                        className="btn btn-success"
                        onClick={handleWizLaunch}
                        disabled={wizSending || (wizSingleMode && !wizSingleNeedsTemplateStep && (!wizSubject.trim() || wizSendSubjectLenInvalid)) || (wizChannel === 'SEND' && !wizSingleMode && (!wizSignatureJobStatus || wizSignatureJobStatus.status !== 'done'))}
                      >
                        {wizSending ? (
                          <>
                            <Loader2 className="icon-spin me-1" size={16} />
                            {wizUploadProgress ? `${wizUploadProgress.label}...` : 'Spedizione in corso...'}
                          </>
                        ) : (
                          <><Send className="me-1" size={16} />Conferma ed Avvia Campagna</>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {wizStep === 7 && wizTestSendAllowed && (
                <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                  <h4 className="h6 fw-bold text-dark mb-3"><TestTube className="text-primary me-2" size={16} />Invio di prova</h4>
                  <p className="small text-muted mb-4">
                    Modifica Codice Fiscale{(wizChannel === 'EMAIL' || wizChannel === 'PEC') ? ' e destinazione' : ''} per
                    verificare l'esito reale dell'invio prima di lanciare la campagna. L'invio di prova usa il primo record
                    del CSV caricato come base, sovrascrivendo solo i campi qui sotto.
                  </p>
                  {wizChannel === 'POSTAL' && (
                    <div className="alert alert-info small d-flex gap-2 mb-3">
                      <Info size={16} className="flex-shrink-0 mt-1" />
                      <div>
                        La prova sulla Postalizzazione <strong>non spedisce la raccomandata</strong>: arriva solo
                        {wizPostalTestAppIo && wizPostalTestInad ? ' su App IO o via PEC, se il Codice Fiscale ha un domicilio digitale su INAD.' : wizPostalTestAppIo ? ' su App IO: usa un Codice Fiscale con App IO attivo.' : ' via PEC: usa un Codice Fiscale con un domicilio digitale su INAD.'}
                      </div>
                    </div>
                  )}

                  <div className="row g-3 mb-3">
                    <div className="col-md-6">
                      <label className="form-label small fw-bold">Codice Fiscale *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={wizTestForm.codiceFiscale}
                        onChange={(e) => setWizTestForm((prev) => ({ ...prev, codiceFiscale: e.target.value.toUpperCase() }))}
                      />
                    </div>

                    {wizChannel === 'EMAIL' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo E-mail *</label>
                        <input
                          type="email"
                          className="form-control form-control-sm"
                          value={wizTestForm.email}
                          onChange={(e) => setWizTestForm((prev) => ({ ...prev, email: e.target.value }))}
                        />
                      </div>
                    )}

                    {wizChannel === 'PEC' && (
                      <div className="col-md-6">
                        <label className="form-label small fw-bold">Indirizzo PEC *</label>
                        <input
                          type="email"
                          className="form-control form-control-sm"
                          value={wizTestForm.pec}
                          onChange={(e) => setWizTestForm((prev) => ({ ...prev, pec: e.target.value }))}
                        />
                      </div>
                    )}

                  </div>

                  {wizTestError && (
                    <div className="alert alert-danger py-2 small">{wizTestError}</div>
                  )}

                  <div className="mt-4 pt-3 border-top d-flex justify-content-between">
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={() => setWizStep(6)}
                      disabled={wizTestSubmitting}
                    >
                      <ArrowLeft className="me-1" size={16} /> Indietro
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleWizTestSend}
                      disabled={wizTestSubmitting || !wizTestForm.codiceFiscale.trim()}
                    >
                      {wizTestSubmitting ? (
                        <><Loader2 className="icon-spin me-1" size={16} />Invio...</>
                      ) : (
                        <><Send className="me-1" size={16} />Invia</>
                      )}
                    </button>
                  </div>

                  {wizTestHistory.length > 0 && (
                    <div className="mt-4 pt-3 border-top">
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <h6 className="small fw-bold text-dark mb-0">Invii di prova in questa sessione</h6>
                        {wizTestCampaignId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => { navigate({ view: 'campaign-detail', campaignId: wizTestCampaignId }); }}
                            title="La campagna di prova riusa lo stesso destinatario tra invii successivi: qui vedi lo storico completo, non solo quello di questa sessione"
                          >
                            <ExternalLink className="me-1" size={16} />Vedi dettaglio test
                          </button>
                        )}
                      </div>
                      <ul className="list-unstyled small mb-0">
                        {wizTestHistory.map((h) => (
                          <li key={h.attemptId} className="mb-1">
                            <CheckCircle2 className="text-success me-1" size={16} />
                            <strong>{h.codiceFiscale}</strong> — {new Date(h.sentAt).toLocaleString('it-IT')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* VIEW: STATISTICHE */}
          {view === 'statistiche' && (
            <StatisticsView apiFetch={apiFetch} onOpenCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }} formatEuroCents={formatEuroCents} />
          )}

          {view === 'notifiche-ricerca' && <NotificationSearchView />}

          {ocrImportOpen && (campaign || ocrImportBusy || ocrImportDone) && (
            <div className="modal d-block" tabIndex={-1} style={{ backgroundColor: 'rgba(0,0,0,0.5)' }} {...ocrImportBackdrop}>
              <div className="modal-dialog modal-lg">
                <div className="modal-content">
                  <div className="modal-header">
                    <h5 className="modal-title">Abbina OCR da CSV</h5>
                    <button type="button" className="btn-close" aria-label="Chiudi" disabled={ocrImportBusy} onClick={() => setOcrImportOpen(false)} />
                  </div>
                  <div className="modal-body">
                    <p className="small text-muted">
                      Carica un CSV con il codice fiscale / partita IVA e il codice OCR dell'atto. L'OCR viene scritto come External ID sui destinatari che non lo hanno; i valori già presenti non vengono toccati, salvo scegliere di sovrascrivere quelli diversi. Un codice fiscale presente più volte nella campagna, o con OCR diversi nel CSV, viene saltato.
                    </p>
                    <input type="file" accept=".csv,text/csv" className="form-control mb-3" disabled={ocrImportBusy} onChange={(e) => handleOcrImportFile(e.target.files?.[0])} />
                    {ocrImportCsv && (
                      <>
                        <div className="row g-2 mb-3">
                          <div className="col-md-6">
                            <label className="form-label small fw-semibold" htmlFor="ocr_col_cf">Colonna codice fiscale / P.IVA</label>
                            <select id="ocr_col_cf" className="form-select form-select-sm" value={ocrImportCols.cf} disabled={ocrImportBusy || ocrImportDone} onChange={(e) => { setOcrImportCols({ ...ocrImportCols, cf: Number(e.target.value) }); setOcrImportPreview(null); }}>
                              <option value={-1}>— scegli —</option>
                              {ocrImportCsv.headers.map((h, i) => <option key={i} value={i}>{h || `Colonna ${i + 1}`}</option>)}
                            </select>
                          </div>
                          <div className="col-md-6">
                            <label className="form-label small fw-semibold" htmlFor="ocr_col_ocr">Colonna OCR</label>
                            <select id="ocr_col_ocr" className="form-select form-select-sm" value={ocrImportCols.ocr} disabled={ocrImportBusy || ocrImportDone} onChange={(e) => { setOcrImportCols({ ...ocrImportCols, ocr: Number(e.target.value) }); setOcrImportPreview(null); }}>
                              <option value={-1}>— scegli —</option>
                              {ocrImportCsv.headers.map((h, i) => <option key={i} value={i}>{h || `Colonna ${i + 1}`}</option>)}
                            </select>
                          </div>
                        </div>
                        <p className="small text-muted mb-2">{ocrImportCsv.rows.length} righe nel file.</p>
                        <div className="form-check mb-2">
                          <input id="ocr_overwrite" type="checkbox" className="form-check-input" checked={ocrImportOverwrite} disabled={ocrImportBusy || ocrImportDone} onChange={(e) => { setOcrImportOverwrite(e.target.checked); setOcrImportPreview(null); }} />
                          <label className="form-check-label small" htmlFor="ocr_overwrite">Sovrascrivi gli OCR già presenti diversi da quelli del CSV</label>
                        </div>
                      </>
                    )}
                    {ocrImportBusy && !ocrImportPreview && (
                      <p className="small text-muted mb-0 d-flex align-items-center"><Loader2 className="icon-spin me-1" size={14} />Calcolo anteprima…</p>
                    )}
                    {ocrImportPreview && (
                      <div className={`alert ${ocrImportDone ? 'alert-success' : 'alert-info'} small mb-0`}>
                        <strong>{ocrImportDone ? `OCR scritto su ${ocrImportPreview.daScrivere} destinatari.` : `Da scrivere: ${ocrImportPreview.daScrivere} destinatari.`}</strong>
                        <ul className="mb-0 mt-1">
                          <li>Già presenti (uguali): {ocrImportPreview.giaPresenti}</li>
                          {ocrImportOverwrite
                            ? <li>Già presenti con OCR diverso ({ocrImportDone ? 'sovrascritti' : 'da sovrascrivere'}, compresi sopra): {ocrImportPreview.sovrascritti ?? 0}</li>
                            : <li>Già presenti con OCR diverso (non toccati): {ocrImportPreview.diversi}</li>}
                          <li>Codice fiscale non presente nella campagna: {ocrImportPreview.nonTrovati}</li>
                          <li>Codice fiscale ripetuto nella campagna: {ocrImportPreview.ambiguiCampagna}</li>
                          <li>Codice fiscale con OCR diversi nel CSV: {ocrImportPreview.ambiguiCsv}</li>
                          <li>Righe senza CF o con OCR non valido (meno di 16 caratteri): {ocrImportPreview.nonValidi}</li>
                          <li>Destinatari della campagna ancora senza OCR {ocrImportDone ? '' : 'dopo l\'abbinamento'}: {ocrImportPreview.senzaOcrDopo}</li>
                        </ul>
                      </div>
                    )}
                  </div>
                  <div className="modal-footer">
                    <button type="button" className="btn btn-outline-secondary" disabled={ocrImportBusy} onClick={() => setOcrImportOpen(false)}>Chiudi</button>
                    {!ocrImportDone && (
                      <>
                        <button type="button" className="btn btn-primary" disabled={ocrImportBusy || !ocrImportPreview || ocrImportPreview.daScrivere === 0} onClick={() => handleOcrImportRun(false)}>
                          {ocrImportBusy ? <Loader2 className="icon-spin me-1" size={14} /> : null}Scrivi OCR
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {view === 'ricerca-iun-send' && sendIunLookup === 'unknown' && (
            <div className="text-center text-muted py-5"><Loader2 className="icon-spin me-1" size={16} />Caricamento…</div>
          )}
          {view === 'ricerca-iun-send' && sendIunLookup === 'yes' && (
            <SendIunLookupView
              apiFetch={apiFetch}
              canDownloadNotifiedDocuments={role === 'admin'}
              renderSendStatus={(status) => <SendStatusBadge status={status} />}
              sendStatusLabel={(status) => SEND_STATUS_META[status]?.label ?? status}
            />
          )}

          {view === 'reinvio-esito' && resendJobId && (
            <ResendScanView
              key={resendJobId}
              apiFetch={apiFetch}
              jobId={resendJobId}
              onBackToCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }}
              onOpenDraft={(id) => { navigate({ view: 'invio-massivo-wizard', draftId: id }); }}
            />
          )}

          {view === 'arricchimento' && (
            <div className="stx" style={{ maxWidth: '1100px', margin: '0 auto' }}>
              <div className="stx-card">
                <div className="stx-card-head">
                  <h3 className="stx-card-title"><Sparkles size={16} />Nuovo arricchimento</h3>
                  <span className="stx-card-hint">Tracciato Maggioli · rubrica.csv o pag_indice.csv + cartella allegati/</span>
                </div>
                <div className="stx-card-body">
                  <p className="stx-note" style={{ marginTop: 0, marginBottom: '0.75rem', alignItems: 'flex-start' }}>
                    <Info size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      I PDF vengono analizzati per estrarre indirizzi e dati PagoPA; al termine scarichi il CSV arricchito o
                      crei direttamente una bozza di campagna. Tracciato spezzato in più ZIP? Selezionali insieme: vengono
                      uniti in un unico tracciato (stesso formato e stesse colonne, altrimenti il caricamento viene bloccato).
                    </span>
                  </p>
                  <label
                    className={`stx-drop ${enrichDragOver ? 'is-over' : ''} ${enrichFiles.length > 0 ? 'has-files' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setEnrichDragOver(true); }}
                    onDragLeave={() => setEnrichDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setEnrichDragOver(false);
                      const zips = Array.from(e.dataTransfer.files || []).filter((f) => f.name.toLowerCase().endsWith('.zip'));
                      if (zips.length > 0) setEnrichFiles(zips);
                    }}
                  >
                    <input
                      type="file"
                      accept=".zip"
                      multiple
                      className="visually-hidden"
                      onChange={(e) => setEnrichFiles(Array.from(e.target.files || []))}
                    />
                    <FileArchive size={26} />
                    {enrichFiles.length === 0 ? (
                      <>
                        <strong>Trascina qui gli ZIP del tracciato</strong>
                        <span>oppure clicca per sceglierli · uno o più pezzi dello stesso tracciato</span>
                      </>
                    ) : (
                      <>
                        <strong>{enrichFiles.length === 1 ? '1 file selezionato' : `${enrichFiles.length} file selezionati`} · {(enrichFiles.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(1)} MB</strong>
                        <span className="stx-drop-files">
                          {enrichFiles.map((f) => <span key={f.name}>{f.name}</span>)}
                        </span>
                        <span>clicca per cambiare selezione</span>
                      </>
                    )}
                  </label>
                  <div className="stx-upload-bar">
                    <div className="form-check mb-0">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        id="enrichSearchPaymentsCheck"
                        checked={enrichSearchPayments}
                        onChange={(e) => setEnrichSearchPayments(e.target.checked)}
                      />
                      <label className="form-check-label small" htmlFor="enrichSearchPaymentsCheck">
                        Cerca dati PagoPA / pagamenti nei PDF
                      </label>
                    </div>
                    <button
                      className="btn btn-primary btn-sm d-inline-flex align-items-center text-nowrap px-3"
                      type="button"
                      disabled={enrichFiles.length === 0 || enrichUploading}
                      onClick={handleEnrichUpload}
                    >
                      {enrichUploading ? (
                        <><Loader2 className="icon-spin me-1" size={15} />Caricamento {enrichUploadProgress}%…</>
                      ) : (
                        <><Play className="me-1" size={15} />Avvia arricchimento</>
                      )}
                    </button>
                  </div>
                  {enrichUploading && (
                    <div className="stx-bar-track" style={{ marginTop: '0.6rem' }}>
                      <div className="stx-bar-fill" style={{ width: `${enrichUploadProgress}%`, background: 'var(--bo-accent, #17324d)' }} />
                    </div>
                  )}
                  {enrichError && <div className="alert alert-danger small mt-3 mb-0">{enrichError}</div>}
                </div>
              </div>

              <div className="stx-card">
                <div className="stx-card-head">
                  <h3 className="stx-card-title"><History size={16} />Job di arricchimento</h3>
                  <span className="stx-card-hint">{enrichJobs.length === 1 ? '1 job' : `${enrichJobs.length} job`} · conservati fino alla scadenza della retention</span>
                </div>
                {enrichJobs.length === 0 && <div className="stx-card-body"><div className="stx-empty">Nessun job presente. Carica uno ZIP qui sopra per iniziare.</div></div>}
                {enrichJobs.map((job) => {
                  // "2 file: A.zip, B.zip" (merge multi-ZIP) → titolo + elenco pezzi.
                  const multi = /^(\d+) file: (.*)$/.exec(job.sourceFilename);
                  const pieces = multi ? multi[2].split(', ') : [job.sourceFilename];
                  const progress = job.totalRecords > 0 ? Math.min(100, Math.round((job.processedRecords / job.totalRecords) * 100)) : 0;
                  const status =
                    job.status === 'done' ? { label: 'Completato', tone: 'is-ok' }
                      : job.status === 'failed' ? { label: 'Fallito', tone: 'is-bad' }
                        : job.status === 'processing' ? { label: job.totalRecords > 0 ? `In elaborazione · ${progress}%` : 'Preparazione file…', tone: 'is-run' }
                          : { label: 'In coda', tone: 'is-idle' };
                  const unresolvedCount = job.warningCount > 0
                    ? splitWarningGroupsByResolution(job.warnings || [], enrichWarningResolution[job.id] || {}).unresolved.length
                    : 0;
                  const converting = job.campaignConversionStatus === 'pending' || job.campaignConversionStatus === 'processing';
                  return (
                  <div key={job.id} className={`stx-job ${enrichDetailJobId === job.id ? 'is-open' : ''}`}>
                    <div className="stx-job-head">
                      <div className="stx-job-icon"><FileArchive size={18} /></div>
                      <div className="stx-job-main">
                        <div className="stx-job-title" title={pieces.join('\n')}>
                          {multi ? `${multi[1]} ZIP uniti · ${pieces[0]}${pieces.length > 1 ? ` + ${pieces.length - 1}` : ''}` : job.sourceFilename}
                        </div>
                        <div className="stx-job-meta">
                          <span>{new Date(job.createdAt).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                          {job.totalRecords > 0 && <span>{job.totalRecords.toLocaleString('it-IT')} righe</span>}
                          {job.warningCount > 0 && <span>{job.warningCount.toLocaleString('it-IT')} avvisi</span>}
                          {job.searchPayments === false && <span>senza ricerca PagoPA</span>}
                        </div>
                      </div>
                      <span className={`stx-status ${status.tone}`}>{status.label}</span>
                    </div>

                    {job.status === 'processing' && job.totalRecords > 0 && (
                      <div className="stx-job-progress" title={`${job.processedRecords}/${job.totalRecords} righe`}>
                        <div className="stx-bar-track"><div className="stx-bar-fill" style={{ width: `${progress}%`, background: '#2a78d6' }} /></div>
                        <small>{job.processedRecords.toLocaleString('it-IT')} / {job.totalRecords.toLocaleString('it-IT')} righe</small>
                      </div>
                    )}
                    {job.status === 'failed' && job.errorMessage && (
                      <div className="stx-job-error"><XCircle size={14} />{job.errorMessage}</div>
                    )}

                    {job.campaignId && (
                      <div className="stx-job-links">
                        <span className="stx-job-links-label">Bozze create</span>
                        {job.secondaryCampaignId ? (
                          <>
                            <button type="button" className="stx-link-chip" onClick={() => { navigate({ view: 'campaign-detail', campaignId: job.campaignId! }); }}>
                              <CreditCard size={13} />Con PagoPA<ChevronRight size={13} />
                            </button>
                            <button type="button" className="stx-link-chip" onClick={() => { navigate({ view: 'campaign-detail', campaignId: job.secondaryCampaignId! }); }}>
                              <FileText size={13} />Senza PagoPA<ChevronRight size={13} />
                            </button>
                          </>
                        ) : (
                          <button type="button" className="stx-link-chip" onClick={() => { navigate({ view: 'campaign-detail', campaignId: job.campaignId! }); }}>
                            <Megaphone size={13} />Campagna<ChevronRight size={13} />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="stx-job-actions">
                      {job.status === 'done' && (
                        converting ? (
                          <button className="btn btn-sm btn-primary d-inline-flex align-items-center text-nowrap" type="button" disabled>
                            <Loader2 className="icon-spin me-1" size={15} />Creazione bozza…
                          </button>
                        ) : (
                          <button
                            className="btn btn-sm btn-primary d-inline-flex align-items-center text-nowrap"
                            type="button"
                            onClick={() => handleEnrichCreateCampaignOpen(job)}
                            title={job.campaignId ? 'Crea una nuova bozza indipendente dagli stessi dati arricchiti (es. per rilanciare dopo una campagna con impostazione sbagliata)' : undefined}
                          >
                            <Plus className="me-1" size={15} />{job.campaignId ? 'Nuova bozza' : 'Crea bozza campagna'}
                          </button>
                        )
                      )}
                      {job.status === 'done' && (
                        <div className="btn-group" role="group" aria-label="Scarica risultato">
                          <button className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center text-nowrap" type="button" onClick={() => downloadEnrichResult(job.id, 'csv')}>
                            <FileSpreadsheet className="me-1" size={15} />CSV
                          </button>
                          <button className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center text-nowrap" type="button" onClick={() => downloadEnrichResult(job.id, 'zip')}>
                            <FileArchive className="me-1" size={15} />ZIP
                          </button>
                        </div>
                      )}
                      {job.status === 'done' && (
                        <button className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center text-nowrap" type="button" onClick={() => handleEnrichRegenerateCsv(job.id)}
                          title="Rigenera il CSV applicando le correzioni salvate">
                          <RotateCw className="me-1" size={15} />Rigenera CSV
                        </button>
                      )}
                      {(job.status === 'done' || job.status === 'processing') && job.warnings.some((w) => w.message.startsWith('Estrazione fallita:')) && (
                        <button
                          className="btn btn-sm btn-outline-warning d-inline-flex align-items-center text-nowrap"
                          type="button"
                          onClick={() => handleEnrichRetryFailedPdfs(job.id)}
                          title={
                            job.status === 'processing'
                              ? "Accoda le righe con 'Estrazione fallita' per essere rielaborate dal job dopo il passaggio principale — nessuna rilavorazione delle righe buone"
                              : "Job già completato: nessun modo automatico di rielaborare solo le righe fallite — correggi a mano via 'Correggi dati' o rilancia l'intero job"
                          }
                        >
                          <RotateCcw className="me-1" size={15} />Riprova righe fallite
                        </button>
                      )}
                      {job.warningCount > 0 && (
                        <button
                          className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${enrichDetailJobId === job.id ? 'btn-secondary' : unresolvedCount > 0 ? 'btn-outline-warning' : 'btn-outline-secondary'}`}
                          type="button"
                          aria-expanded={enrichDetailJobId === job.id}
                          onClick={() => openEnrichWarnings(job.id)}
                        >
                          {unresolvedCount > 0 ? <AlertTriangle className="me-1" size={15} /> : <CheckCircle2 className="me-1" size={15} />}
                          {enrichDetailJobId === job.id ? 'Nascondi avvisi' : unresolvedCount > 0 ? `${unresolvedCount} avvisi da gestire` : 'Avvisi gestiti'}
                        </button>
                      )}
                      {role === 'admin' && (
                        <button
                          className="btn btn-sm btn-outline-danger d-inline-flex align-items-center text-nowrap stx-push-right"
                          type="button"
                          onClick={() => handleEnrichDelete(job.id)}
                          title={job.status === 'processing' ? 'Elimina forzando un job rimasto bloccato in elaborazione' : 'Elimina job e file'}
                        >
                          <Trash2 className="me-1" size={15} />
                          {job.status === 'processing' ? 'Elimina (forza)' : 'Elimina'}
                        </button>
                      )}
                    </div>

                    <div className="stx-job-panels">
                    {enrichDetailJobId === job.id && (() => {
                      const jobResolution = enrichWarningResolution[job.id] || {};
                      const { unresolved, resolved } = splitWarningGroupsByResolution(job.warnings || [], jobResolution);
                      // Più warning sulla stessa riga/PDF (es. "Indirizzo non
                      // estratto" + "Città mancante" + "Provincia mancante")
                      // vanno accorpati in un solo <li> con un solo form
                      // "Correggi indirizzo" — altrimenti il form si ripete
                      // identico una volta per warning sulla stessa riga.
                      // Riga card: "problema" (riga/pdf/badge stato, in
                      // grassetto) separato visivamente dalla "descrizione"
                      // (messaggio grezzo, sotto, più piccolo/muted) — prima
                      // era tutto sulla stessa riga senza distinzione.
                      const renderWarningRow = (g: { row: number; pdf: string; messages: string[] }) => {
                        const committed = job.status === 'done' || g.row <= (job.checkpointRow ?? 0);
                        const resolution = jobResolution[g.pdf];
                        const editingThisRow = enrichAddressEditJobId === job.id && enrichAddressEditPdf === g.pdf;
                        return (
                          <li key={g.pdf} className="mb-2 pb-2 border-bottom">
                            <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                              <span className="badge bg-light text-dark border font-monospace">Riga {g.row}</span>
                              <span className="fw-bold small font-monospace">{g.pdf}</span>
                              {resolution === 'corrected' && (
                                <span className="badge bg-success-subtle text-success-emphasis border">
                                  <CheckCircle2 className="me-1" size={12} />Corretto
                                </span>
                              )}
                              {resolution === 'dismissed' && (
                                <span className="badge bg-secondary-subtle text-secondary-emphasis border">
                                  <EyeOff className="me-1" size={12} />Ignorato
                                </span>
                              )}
                            </div>
                            <div className="small text-muted mb-2">{g.messages.join(' | ')}</div>
                            <div className="d-flex align-items-center gap-2 flex-wrap">
                              <button
                                className="btn btn-sm btn-outline-primary"
                                type="button"
                                disabled={!committed}
                                title={committed ? '' : 'In attesa di checkpoint (salvataggio ogni 100 righe)'}
                                onClick={() => openEnrichAddressEdit(job.id, g.pdf)}
                              >
                                <Pencil className="me-1" size={14} />
                                {resolution === 'corrected' ? 'Modifica correzione' : 'Correggi dati'}
                              </button>
                              {!resolution && (
                                <button
                                  className="btn btn-sm btn-outline-secondary"
                                  type="button"
                                  disabled={!committed}
                                  title="Segna come ok senza modificare i dati (es. falso positivo)"
                                  onClick={() => handleEnrichDismissWarning(job.id, g.pdf)}
                                >
                                  <EyeOff className="me-1" size={14} />Ignora
                                </button>
                              )}
                            </div>
                            {editingThisRow && (
                              <div className="border rounded p-3 mt-2 bg-light">
                                <h6 className="small fw-bold mb-2">Correggi dati — {enrichAddressEditPdf}</h6>
                                {enrichAddressEditLoading ? (
                                  <div className="small text-muted"><Loader2 className="icon-spin me-1" size={16} />Caricamento...</div>
                                ) : (
                                  <>
                                    <div className="mb-2 small text-muted">CF: {enrichAddressEditCf || '—'}</div>
                                    <button
                                      className="btn btn-sm btn-outline-primary mb-3"
                                      type="button"
                                      disabled={!isValidCfOrPiva(enrichAddressEditFields['codice_fiscale'] || '') || enrichAddressEditAnprLoading}
                                      onClick={runEnrichAddressAnprCheck}
                                    >
                                      {enrichAddressEditAnprLoading ? (
                                        <><Loader2 className="icon-spin me-1" size={16} />Verifica in corso...</>
                                      ) : /^\d{11}$/.test((enrichAddressEditFields['codice_fiscale'] || '').trim()) ? (
                                        'Carica da Registro Imprese'
                                      ) : (
                                        'Carica da ANPR'
                                      )}
                                    </button>
                                    {/* Form dinamico: tutte le colonne del job (indirizzo + dati pagamento/rate
                                        inclusi) — caso PDF illeggibile, nessun dato estratto, l'operatore deve
                                        poter compilare tutto a mano, non solo l'indirizzo. */}
                                    <div className="row g-2 mb-2">
                                      {enrichAddressEditHeaders
                                        .filter((h) => h !== 'allegato')
                                        .map((h) => (
                                          <div className="col-md-3" key={h}>
                                            <label className="form-label small fw-bold">{enrichHeaderLabel(h)}</label>
                                            <input
                                              type="text"
                                              className="form-control form-control-sm"
                                              value={enrichAddressEditFields[h] ?? ''}
                                              onChange={(e) => setEnrichAddressEditFields((f) => ({ ...f, [h]: e.target.value }))}
                                            />
                                          </div>
                                        ))}
                                    </div>
                                    {enrichAddressEditError && <div className="alert alert-danger small">{enrichAddressEditError}</div>}
                                    <div className="d-flex gap-2">
                                      <button className="btn btn-sm btn-primary" type="button" disabled={enrichAddressEditSaving} onClick={handleSaveEnrichAddress}>
                                        {enrichAddressEditSaving ? <><Loader2 className="icon-spin me-1" size={16} />Salvataggio...</> : 'Salva correzione'}
                                      </button>
                                      <button className="btn btn-sm btn-outline-secondary" type="button" disabled={enrichAddressEditSaving} onClick={closeEnrichAddressEdit}>
                                        Annulla
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      };
                      // Raggruppa per TIPO di avviso (PagoPa/Indirizzo/CF/PDF/Altro),
                      // ogni categoria collassabile col proprio contatore — prima
                      // era un'unica lista piatta, difficile scorrere con decine
                      // di avvisi misti.
                      const renderCategorySections = (groups: Array<{ row: number; pdf: string; messages: string[] }>, sectionKey: string) => {
                        const byCategory = groupEnrichWarningsByCategory(groups);
                        return byCategory.map(({ category, groups: catGroups }) => {
                          const openKey = `${job.id}__${sectionKey}__${category.key}`;
                          const isOpen = enrichWarningCategoryOpen[openKey] !== false; // default aperto
                          const Icon = category.icon;
                          return (
                            <div key={category.key} className="mb-3">
                              <button
                                type="button"
                                className="btn btn-sm btn-light border d-inline-flex align-items-center gap-2 mb-2"
                                onClick={() => setEnrichWarningCategoryOpen((prev) => ({ ...prev, [openKey]: !isOpen }))}
                              >
                                <Icon size={14} />
                                <span className="fw-bold">{category.label}</span>
                                <span className={`badge ${category.badgeClass}`}>{catGroups.length}</span>
                                <span className="text-muted small">{isOpen ? 'Nascondi' : 'Mostra'}</span>
                              </button>
                              {isOpen && (
                                <ul className="list-unstyled ps-2">
                                  {catGroups.map((g) => renderWarningRow(g))}
                                </ul>
                              )}
                            </div>
                          );
                        });
                      };
                      return (
                        <div className="mt-2">
                          {job.warnings && job.warnings.length > 0 ? (
                            <>
                              {unresolved.length > 0 ? (
                                renderCategorySections(unresolved, 'unresolved')
                              ) : resolved.length > 0 ? (
                                <div className="fst-italic text-success small">Tutti gli avvisi sono stati sistemati.</div>
                              ) : null}
                              {resolved.length > 0 && (
                                <div className="mt-2">
                                  <button
                                    className="btn btn-sm btn-link p-0 text-muted"
                                    type="button"
                                    onClick={() => setEnrichResolvedSectionOpen((prev) => ({ ...prev, [job.id]: !prev[job.id] }))}
                                  >
                                    {enrichResolvedSectionOpen[job.id] ? 'Nascondi' : 'Mostra'} risolti ({resolved.length})
                                  </button>
                                  {enrichResolvedSectionOpen[job.id] && (
                                    <div className="mt-2">
                                      {renderCategorySections(resolved, 'resolved')}
                                    </div>
                                  )}
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="fst-italic text-muted small">Sincronizzazione avvisi in corso...</div>
                          )}
                        </div>
                      );
                    })()}

                    {enrichLiveLogs[job.id]?.length > 0 && (
                      <div className="border rounded p-3 mt-2 bg-light">
                        <h6 className="small fw-bold mb-2">
                          Log elaborazione {enrichStreamingJobId === job.id && <span className="badge bg-info-subtle text-info-emphasis ms-1">live</span>}
                        </h6>
                        {enrichLiveLogs[job.id].map((entry, i) =>
                          entry.type === 'stage' ? (
                            <div key={i} className="small text-primary fst-italic mb-1">{entry.message}</div>
                          ) : entry.detail === 'full' ? (
                            <div key={i} className="border rounded p-2 mb-2 bg-white">
                              <strong className="small">Riga {entry.row} — {entry.pdf}</strong>
                              <pre className="small mb-0 mt-1" style={{ whiteSpace: 'pre-wrap' }}>
                                {JSON.stringify(entry.payload, null, 2)}
                              </pre>
                            </div>
                          ) : entry.payload?.errore ? (
                            <div key={i} className="small text-danger fw-bold">
                              Riga {entry.row} — {entry.pdf}: {String(entry.payload.errore)}
                            </div>
                          ) : Array.isArray(entry.payload?.warnings) ? (
                            <div key={i} className="small text-warning">
                              Riga {entry.row} — {entry.pdf}: {(entry.payload.warnings as string[]).join(' | ')}
                            </div>
                          ) : (
                            <div key={i} className="small text-muted">
                              Riga {entry.row} — {entry.pdf}: {JSON.stringify(entry.payload)}
                            </div>
                          ),
                        )}
                      </div>
                    )}

                    {enrichCreateCampaignJobId === job.id && (
                      <div className="border rounded p-3 mt-2 bg-light">
                        <div className="mb-2">
                          <label className="form-label small fw-bold">Nome campagna</label>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={enrichCampaignName}
                            onChange={(e) => setEnrichCampaignName(e.target.value)}
                          />
                        </div>
                        <div className="mb-2">
                          <label className="form-label small fw-bold">Canale</label>
                          <select
                            className="form-select form-select-sm"
                            value={enrichCampaignChannel}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEnrichCampaignChannel(e.target.value as Campaign['channelType'])}
                          >
                            {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
                              .filter(k => k !== 'POSTAL' || canSelectPostal)
                              .map(k => (
                                <option key={k} value={k}>{getChannelMeta(k).label}</option>
                              ))}
                          </select>
                        </div>
                        {job.missingPaymentCount > 0 && (
                          <div className="alert alert-warning small mb-2">
                            <strong>{job.missingPaymentCount}</strong> destinatari senza dati PagoPa (probabile saldo zero) — probabilmente serve un testo diverso per loro.
                            <div className="form-check mt-1">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                id={`enrichSplitPaymentCheck-${job.id}`}
                                checked={enrichSplitMissingPayment}
                                onChange={(e) => setEnrichSplitMissingPayment(e.target.checked)}
                              />
                              <label className="form-check-label" htmlFor={`enrichSplitPaymentCheck-${job.id}`}>
                                Separa in una bozza dedicata (potrai scrivere un template diverso per loro)
                              </label>
                            </div>
                          </div>
                        )}
                        {enrichCampaignError && <div className="alert alert-danger small">{enrichCampaignError}</div>}
                        <div className="d-flex gap-2">
                          <button
                            className="btn btn-sm btn-primary"
                            type="button"
                            disabled={!enrichCampaignName.trim() || enrichCampaignSubmitting}
                            onClick={handleEnrichCreateCampaignConfirm}
                          >
                            {enrichCampaignSubmitting ? (
                              <><Loader2 className="icon-spin me-1" size={16} />Creazione...</>
                            ) : (
                              'Crea bozza'
                            )}
                          </button>
                          <button
                            className="btn btn-sm btn-outline-secondary"
                            type="button"
                            onClick={handleEnrichCreateCampaignCancel}
                            disabled={enrichCampaignSubmitting}
                          >
                            Annulla
                          </button>
                        </div>
                      </div>
                    )}
                    </div>

                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VIEW: IMPOSTAZIONI (solo admin: un operatore ci arriva solo con Indietro, e viene rinviato) */}
          {view === 'impostazioni' && role === 'admin' && (
            <div>
              {backendStatus === 'offline' && (
                <div className="alert alert-danger d-flex align-items-center gap-2 mb-3">
                  <AlertTriangle size={16} />
                  <strong>Backend non raggiungibile</strong> — le impostazioni mostrate potrebbero non essere aggiornate. Si ricaricano automaticamente appena la connessione torna disponibile.
                </div>
              )}
              {settingsSavedMessage && (
                <div className={`alert ${settingsSavedMessage.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-3`} style={{ position: 'fixed', top: '70px', right: '20px', zIndex: 2000, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
                  {settingsSavedMessage.error ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                  <strong>{settingsSavedMessage.text}</strong>
                </div>
              )}

              <div className="row g-3">
                <div className="col-lg-3">
                  <nav className="nav imp-nav flex-column border rounded bg-white" aria-label="Sezioni impostazioni">
                    {/* Personalizzazione — voce fissa non canale */}
                    <span className="imp-section-title">Generale</span>
                    <button
                      type="button"
                      className={`nav-link border-0 text-start bg-transparent d-flex align-items-center gap-2 ${activeSettingsTab === 'personalizzazione' ? 'active' : ''}`}
                      onClick={() => selectSettingsTab('personalizzazione')}
                    >
                      <Building2 size={16} style={{ flexShrink: 0 }} />
                      <span>Personalizzazione</span>
                    </button>

                    {/* Tutte le altre voci — guidate da SETTINGS_NAV */}
                    {SETTINGS_NAV.map((item, idx) => {
                      if ('section' in item) {
                        return <span key={`sec-${idx}`} className="imp-section-title">{item.section}</span>;
                      }
                      const isActive = activeSettingsTab === item.tab;
                      const handleClick = () => selectSettingsTab(item.tab);
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.tab}
                          type="button"
                          className={`nav-link border-0 text-start bg-transparent d-flex align-items-center gap-2 ${isActive ? 'active' : ''}`}
                          onClick={handleClick}
                        >
                          {item.logoSrc ? (
                            <img src={item.logoSrc} alt={item.label} style={{ height: item.logoHeight ?? 16, width: 'auto', flexShrink: 0 }} />
                          ) : Icon ? (
                            <Icon size={16} style={{ flexShrink: 0 }} />
                          ) : null}
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </nav>

                </div>

                <div className="col-lg-9">
                  <div className="card shadow-sm bg-white">
                    <div className="card-header bg-white py-3 border-bottom">
                      <h3 className="h6 mb-0 fw-bold text-dark">
                        {activeSettingsTab === 'personalizzazione' && 'Personalizzazione dell\'Ente'}
                        {activeSettingsTab === 'smtp' && 'Mail Server (SMTP) - Configurazione'}
                        {activeSettingsTab === 'pec' && 'PEC Server - Configurazione'}
                        {activeSettingsTab === 'app-io' && 'Configurazione Servizi App IO'}
                        {activeSettingsTab === 'pdnd' && 'Client PDND (Piattaforma Digitale Nazionale Dati)'}
                        {activeSettingsTab === 'send' && 'Integrazione SEND (Digital Delivery)'}
                        {activeSettingsTab === 'inad' && 'Integrazione INAD (Indice Nazionale Domicili Digitali)'}
                        {activeSettingsTab === 'anpr' && 'Integrazione ANPR (C002 - Comunicazione, C019 - Esistenza in Vita)'}
                        {activeSettingsTab === 'protocollo' && 'Connettore Protocollo Informatico'}
                        {activeSettingsTab === 'postalizzazione' && 'Postalizzazione Cartacea Istituzionale'}
                        {activeSettingsTab === 'external-api' && 'API Esterne — Caricamento Puntuale'}
                        {activeSettingsTab === 'firma-remota' && 'Firma remota Aruba - Firma allegati SEND'}
                        {activeSettingsTab === 'oidc' && 'SPID / CIE (OIDC) - Autenticazione Cittadini'}
                        {activeSettingsTab === 'motori' && 'Motori di Invio — Stato Code BullMQ'}
                      </h3>
                    </div>
                    <div className="card-body p-4">
                      <form onSubmit={handleSaveSettings}>
                        
                        {/* TAB: PERSONALIZZAZIONE */}
                        {activeSettingsTab === 'personalizzazione' && (
                          <div>
                            <div className="mb-3">
                              <label className="form-label small fw-bold text-dark" htmlFor="entity_name">Nome dell'Amministrazione Pubblica</label>
                              <input
                                type="text"
                                id="entity_name"
                                className="form-control form-control-sm"
                                value={settEntityName}
                                onChange={(e) => setSettEntityName(e.target.value)}
                                required
                              />
                              <div className="form-text small text-muted">Verrà mostrato nell'intestazione visiva dei portali e nei PDF generati.</div>
                            </div>
                            <div className="mb-3">
                              <label className="form-label small fw-semibold text-muted" htmlFor="sett_sub">Sottotitolo Hub</label>
                              <input
                                type="text"
                                id="sett_sub"
                                className="form-control form-control-sm"
                                value={settSubtitle}
                                onChange={(e) => setSettSubtitle(e.target.value)}
                              />
                            </div>
                            <div className="mb-3">
                              <label className="form-label">Logo ente (PNG/JPG/SVG, max 2 MB)</label>
                              <input type="file" className="form-control" accept="image/png,image/jpeg,image/svg+xml"
                                onChange={(e) => e.target.files?.[0] && handleUploadBranding('logo', e.target.files[0])} />
                              <input
                                type="text"
                                className="form-control form-control-sm mt-2"
                                placeholder="…oppure URL esterno, es. https://cdn.ente.it/logo.png"
                                value={settLogoValue}
                                onChange={(e) => setSettLogoValue(e.target.value)}
                              />
                              <div className="form-text small text-muted">In alternativa all'upload puoi indicare un URL https:// (salva con "Salva impostazioni").</div>
                            </div>
                            <div className="mb-3">
                              <label className="form-label">Favicon portale cittadini (ICO/PNG/SVG, max 2 MB)</label>
                              <input type="file" className="form-control" accept="image/x-icon,image/png,image/svg+xml"
                                onChange={(e) => e.target.files?.[0] && handleUploadBranding('favicon', e.target.files[0])} />
                              <input
                                type="text"
                                className="form-control form-control-sm mt-2"
                                placeholder="…oppure URL esterno, es. https://cdn.ente.it/favicon.ico"
                                value={settFaviconValue}
                                onChange={(e) => setSettFaviconValue(e.target.value)}
                              />
                              <div className="form-text small text-muted">Usata solo nel portale cittadini; il backoffice mantiene l'icona ComunicaPA. In alternativa all'upload puoi indicare un URL https:// (salva con "Salva impostazioni").</div>
                            </div>
                            <div className="mb-3">
                              <label className="form-label">Conservazione allegati (giorni)</label>
                              <input type="number" min={1} className="form-control" value={settRetentionDays}
                                onChange={(e) => setSettRetentionDays(e.target.value)} />
                            </div>
                            <div className="mb-3">
                              <label className="form-label">Retention job arricchimento (giorni)</label>
                              <input type="number" min={1} className="form-control" value={settEnrichmentRetentionDays}
                                onChange={(e) => setSettEnrichmentRetentionDays(e.target.value)} />
                            </div>
                            <div className="mb-3">
                              <label className="form-label small fw-semibold">
                                Abbreviazioni denominazione destinatario (POSTAL/SEND)
                              </label>
                              <textarea
                                className={`form-control font-monospace small ${settDenominazioneAbbreviationsError ? 'is-invalid' : ''}`}
                                rows={4}
                                value={settDenominazioneAbbreviationsText}
                                onChange={(e) => setSettDenominazioneAbbreviationsText(e.target.value)}
                              />
                              {settDenominazioneAbbreviationsError && (
                                <div className="invalid-feedback">{settDenominazioneAbbreviationsError}</div>
                              )}
                              <div className="form-text small">
                                JSON: {'[{"pattern": "testo da abbreviare", "replacement": "abbreviazione"}]'}. Applicato prima
                                di troncare un nome destinatario troppo lungo per Denominazione1/2 GlobalCom (44 char) o
                                denomination SEND (88 char) — es. dicitura legale eredi.
                              </div>
                            </div>
                          </div>
                        )}

                        {/* TAB: SMTP — rendered outside the form (see below) */}

                        {/* TAB: PEC — rendered outside the form (see below) */}

                        {/* TAB: APP IO — rendered outside the form (see below) */}

                        {/* TAB: SEND */}
                        {activeSettingsTab === 'pdnd' && (
                          <div>
                            <div className="alert alert-info small mb-3">
                              Client PDND condiviso: le credenziali qui sotto vengono usate da tutte le
                              integrazioni PDND (SEND, INAD, ANPR, Registro Imprese). Ogni integrazione ha
                              il proprio Purpose ID configurato nella sua scheda dedicata.
                            </div>
                            {([
                              { label: 'Collaudo (UAT)', prefix: 'test' as const,
                                tokenUrl: settPdndTestTokenUrl, setTokenUrl: setSettPdndTestTokenUrl,
                                audience: settPdndTestAudience, setAudience: setSettPdndTestAudience,
                                clientId: settPdndTestClientId, setClientId: setSettPdndTestClientId,
                                kid: settPdndTestKid, setKid: setSettPdndTestKid,
                                privateKey: settPdndTestPrivateKey, setPrivateKey: setSettPdndTestPrivateKey },
                              { label: 'Produzione', prefix: 'prod' as const,
                                tokenUrl: settPdndProdTokenUrl, setTokenUrl: setSettPdndProdTokenUrl,
                                audience: settPdndProdAudience, setAudience: setSettPdndProdAudience,
                                clientId: settPdndProdClientId, setClientId: setSettPdndProdClientId,
                                kid: settPdndProdKid, setKid: setSettPdndProdKid,
                                privateKey: settPdndProdPrivateKey, setPrivateKey: setSettPdndProdPrivateKey },
                            ]).map((e) => (
                              <fieldset key={e.prefix} className="border rounded p-3 mb-3">
                                <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_tokenurl`}>Token endpoint PDND</label>
                                  <input
                                    type="text"
                                    id={`pdnd_${e.prefix}_tokenurl`}
                                    className="form-control form-control-sm"
                                    value={e.tokenUrl}
                                    onChange={(ev) => e.setTokenUrl(ev.target.value)}
                                  />
                                </div>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_audience`}>Audience client_assertion</label>
                                  <input
                                    type="text"
                                    id={`pdnd_${e.prefix}_audience`}
                                    className="form-control form-control-sm"
                                    value={e.audience}
                                    onChange={(ev) => e.setAudience(ev.target.value)}
                                  />
                                </div>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_clientid`}>Client ID PDND</label>
                                  <input
                                    type="text"
                                    id={`pdnd_${e.prefix}_clientid`}
                                    className="form-control form-control-sm"
                                    value={e.clientId}
                                    onChange={(ev) => e.setClientId(ev.target.value)}
                                  />
                                </div>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_kid`}>Key ID (kid)</label>
                                  <input
                                    type="text"
                                    id={`pdnd_${e.prefix}_kid`}
                                    className="form-control form-control-sm"
                                    value={e.kid}
                                    onChange={(ev) => e.setKid(ev.target.value)}
                                  />
                                </div>
                                <div className="mb-1">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`pdnd_${e.prefix}_privatekey`}>Chiave privata (PEM)</label>
                                  <textarea
                                    id={`pdnd_${e.prefix}_privatekey`}
                                    className="form-control form-control-sm font-monospace"
                                    rows={4}
                                    placeholder="-----BEGIN PRIVATE KEY-----"
                                    value={e.privateKey}
                                    onChange={(ev) => e.setPrivateKey(ev.target.value)}
                                  />
                                  <div className="form-text small text-muted">Cifrata a riposo. Lasciare il valore mascherato per non sovrascriverla, oppure incollarne una tua.</div>
                                  <label className="btn btn-outline-secondary btn-sm mt-2 mb-0">
                                    Importa da file (.pem/.priv)
                                    <input
                                      type="file"
                                      accept=".pem,.priv,.key,text/plain"
                                      hidden
                                      onChange={(ev) => {
                                        const f = ev.target.files?.[0];
                                        if (f) handleImportPdndPrivateKeyFile(e.prefix, f);
                                        ev.target.value = '';
                                      }}
                                    />
                                  </label>
                                  <div className="form-text small text-muted">Carica una chiave generata altrove (es. via openssl): sostituisce il campo sopra, poi va salvata con "Salva impostazioni".</div>
                                </div>
                                <div className="mt-2 d-flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm"
                                    disabled={settPdndGeneratingKey === e.prefix}
                                    onClick={() => handleGeneratePdndKeypair(e.prefix)}
                                  >
                                    {settPdndGeneratingKey === e.prefix ? 'Generazione…' : 'Genera nuova coppia di chiavi RSA'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm"
                                    onClick={() => handleExportPdndPublicKey(e.prefix)}
                                  >
                                    Esporta chiave pubblica
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm"
                                    onClick={() => handleExportPdndPrivateKey(e.prefix)}
                                  >
                                    Esporta chiave privata
                                  </button>
                                  <div className="form-text small text-muted w-100">"Genera" crea una nuova coppia e salva subito la privata. "Esporta pubblica" ricava la pubblica da quella già salvata sul server (funziona in ogni momento, non solo dopo "Genera"). "Esporta privata" scarica in chiaro quella salvata: usala solo per backup.</div>
                                </div>
                                {settPdndGeneratedPubKey?.env === e.prefix && (
                                  <div className="alert alert-success mt-3 mb-0">
                                    <div className="fw-bold small mb-1">Chiave pubblica generata — caricala ora su PDND, non verrà mostrata di nuovo:</div>
                                    <textarea
                                      readOnly
                                      className="form-control form-control-sm font-monospace"
                                      rows={6}
                                      value={settPdndGeneratedPubKey.pem}
                                      onFocus={(ev) => ev.target.select()}
                                    />
                                  </div>
                                )}

                                <hr className="my-3" />
                                <button
                                  type="button"
                                  className="btn btn-outline-primary btn-sm"
                                  disabled={settPdndTesting === e.prefix}
                                  onClick={() => handleValidatePdndClient(e.prefix)}
                                >
                                  {settPdndTesting === e.prefix ? 'Verifica in corso…' : 'Verifica configurazione (locale)'}
                                </button>
                                <div className="form-text small text-muted">Salva le impostazioni e verifica in locale che i campi siano compilati e la chiave privata sia valida. PDND rilascia voucher solo per client+finalità insieme: il test reale va fatto dal tab del servizio (SEND/INAD/Registro Imprese).</div>
                                {settPdndTestResult?.env === e.prefix && (
                                  <div className={`alert ${settPdndTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                    {settPdndTestResult.message}
                                  </div>
                                )}
                              </fieldset>
                            ))}
                          </div>
                        )}

                        {activeSettingsTab === 'send' && (
                          <div>
                            <div className="mb-4">
                              <label className="form-label small fw-bold text-dark" htmlFor="send_env">Ambiente attivo</label>
                              <select
                                id="send_env"
                                className="form-select form-select-sm"
                                style={{ maxWidth: 260 }}
                                value={settSendEnvironment}
                                onChange={(e) => setSettSendEnvironment(e.target.value as 'collaudo' | 'produzione')}
                              >
                                <option value="collaudo">Collaudo (UAT)</option>
                                <option value="produzione">Produzione</option>
                              </select>
                              <div className="form-text small text-muted">Determina quale set di credenziali sotto viene usato per l'invio reale.</div>
                            </div>

                            <div className="mb-4">
                              <label className="form-label small fw-bold text-dark" htmlFor="send_sender_taxid">Codice Fiscale / P.IVA Ente (senderTaxId)</label>
                              <input
                                type="text"
                                id="send_sender_taxid"
                                className="form-control form-control-sm"
                                style={{ maxWidth: 260 }}
                                value={settSendSenderTaxId}
                                onChange={(e) => setSettSendSenderTaxId(e.target.value)}
                                maxLength={11}
                              />
                              <div className="form-text small text-muted">11 cifre, obbligatorio nel payload SEND come mittente.</div>
                            </div>

                            <div className="form-check form-switch mb-4">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                role="switch"
                                id="send_require_signed"
                                checked={settSendRequireSignedAttachments}
                                onChange={(e) => setSettSendRequireSignedAttachments(e.target.checked)}
                              />
                              <label className="form-check-label small fw-semibold" htmlFor="send_require_signed">
                                Firma digitale obbligatoria sugli allegati
                              </label>
                              <div className="form-text small text-muted">
                                Se attivo, un allegato senza firma digitale valida blocca sempre l'avvio: invio massivo (senza "procedi comunque"),
                                Invio Manuale e API esterne. Se spento, l'invio massivo chiede conferma e gli altri mostrano solo un avviso.
                              </div>
                            </div>

                            <div className="mb-3">
                              <label className="form-label small fw-bold text-dark" htmlFor="send_entity_type">Tipologia Ente</label>
                              <select
                                id="send_entity_type"
                                className="form-select form-select-sm"
                                style={{ maxWidth: 340 }}
                                value={settSendEntityType}
                                onChange={(e) => { setSettSendEntityType(e.target.value); setWizAddTaxonomyCode(''); }}
                              >
                                <option value="">-- Seleziona tipologia ente --</option>
                                {SEND_ENTITY_TYPES.map(et => (
                                  <option key={et.code} value={et.code}>{et.code} - {et.label}</option>
                                ))}
                              </select>
                              <div className="form-text small text-muted">Filtra le tassonomie ufficiali selezionabili qui sotto. Un ente ha di norma una sola tipologia.</div>
                            </div>

                            <div className="mb-4">
                              <label className="form-label small fw-bold text-dark">Tassonomie SEND abilitate</label>
                              <div className="form-text small text-muted mb-2">
                                Codici a 7 caratteri dalla <a href="https://developer.pagopa.it/it/send/guides/knowledge-base/v2.5/tassonomia-send" target="_blank" rel="noreferrer">tabella ufficiale SEND</a>.
                                Termina per "P" se prevede pagamento, "N" se no.
                              </div>
                              <div className="d-flex gap-2 mb-3">
                                <SearchableSelect
                                  className="form-select form-select-sm"
                                  value={wizAddTaxonomyCode}
                                  onChange={setWizAddTaxonomyCode}
                                  placeholder="-- Scegli tassonomia da elenco ufficiale --"
                                  options={SEND_TAXONOMY_CATALOG
                                    .filter(t => !settSendEntityType || t.entityType === settSendEntityType)
                                    .filter(t => !settSendTaxonomies.some(row => row.code === t.code))
                                    .map(t => ({ value: t.code, label: `${t.title} - ${t.code}` }))}
                                />
                                <button
                                  type="button"
                                  className="btn btn-outline-primary btn-sm text-nowrap"
                                  disabled={!wizAddTaxonomyCode}
                                  onClick={() => {
                                    const entry = SEND_TAXONOMY_CATALOG.find(t => t.code === wizAddTaxonomyCode);
                                    if (!entry) return;
                                    if (settSendTaxonomies.some(row => row.code === entry.code)) {
                                      setWizAddTaxonomyCode('');
                                      return;
                                    }
                                    setSettSendTaxonomies(prev => [...prev, { code: entry.code, label: entry.title }]);
                                    setWizAddTaxonomyCode('');
                                  }}
                                >
                                  + Aggiungi da elenco
                                </button>
                              </div>
                              {wizAddTaxonomyCode && (
                                <div className="form-text small text-muted mb-2">
                                  {SEND_TAXONOMY_CATALOG.find(t => t.code === wizAddTaxonomyCode)?.description}
                                </div>
                              )}
                              <div className="form-text small text-muted mb-2">
                                Codice non in elenco? Compila il <a href="https://tassonomia-send.limesurvey.net/638616?newtest=Y&lang=it" target="_blank" rel="noreferrer">questionario ufficiale</a> e inseriscilo qui sotto a mano.
                              </div>
                              {settSendTaxonomies.map((t, idx) => (
                                <div key={idx} className="d-flex gap-2 mb-2 align-items-center">
                                  <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    style={{ maxWidth: 120 }}
                                    placeholder="Codice"
                                    value={t.code}
                                    maxLength={7}
                                    onChange={(e) => setSettSendTaxonomies(prev => prev.map((row, i) => i === idx ? { ...row, code: e.target.value.toUpperCase() } : row))}
                                  />
                                  <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    placeholder="Etichetta descrittiva"
                                    value={t.label}
                                    onChange={(e) => setSettSendTaxonomies(prev => prev.map((row, i) => i === idx ? { ...row, label: e.target.value } : row))}
                                  />
                                  {!t.isDefault && (
                                    <button
                                      type="button"
                                      className="btn btn-outline-primary btn-sm text-nowrap"
                                      title="Imposta come predefinita (per il proprio gruppo con/senza pagamento)"
                                      onClick={() => {
                                        const suffix = t.code.slice(-1);
                                        setSettSendTaxonomies(prev => prev.map((row, i) => {
                                          if (i === idx) return { ...row, isDefault: true };
                                          if (row.code.slice(-1) === suffix) return { ...row, isDefault: false };
                                          return row;
                                        }));
                                      }}
                                    >
                                      <Star size={14} />
                                    </button>
                                  )}
                                  {t.isDefault && (
                                    <span className="badge bg-primary text-nowrap">Predefinita</span>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-outline-danger btn-sm"
                                    onClick={() => setSettSendTaxonomies(prev => prev.filter((_, i) => i !== idx))}
                                  >
                                    Rimuovi
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                onClick={() => setSettSendTaxonomies(prev => [...prev, { code: '', label: '' }])}
                              >
                                + Aggiungi tassonomia
                              </button>
                            </div>

                            {([
                              { label: 'Collaudo (UAT)', prefix: 'test' as const,
                                baseUrl: settSendTestBaseUrl, setBaseUrl: setSettSendTestBaseUrl,
                                apiKey: settSendTestApiKey, setApiKey: setSettSendTestApiKey,
                                lookupApiKey: settSendTestLookupApiKey, setLookupApiKey: setSettSendTestLookupApiKey,
                                purposeId: settSendTestPurposeId, setPurposeId: setSettSendTestPurposeId,
                                group: settSendTestGroup, setGroup: setSettSendTestGroup },
                              { label: 'Produzione', prefix: 'prod' as const,
                                baseUrl: settSendProdBaseUrl, setBaseUrl: setSettSendProdBaseUrl,
                                apiKey: settSendProdApiKey, setApiKey: setSettSendProdApiKey,
                                lookupApiKey: settSendProdLookupApiKey, setLookupApiKey: setSettSendProdLookupApiKey,
                                purposeId: settSendProdPurposeId, setPurposeId: setSettSendProdPurposeId,
                                group: settSendProdGroup, setGroup: setSettSendProdGroup },
                            ]).map((e) => (
                              <fieldset key={e.prefix} className="border rounded p-3 mb-3">
                                <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_baseurl`}>Base URL API SEND</label>
                                  <input
                                    type="text"
                                    id={`send_${e.prefix}_baseurl`}
                                    className="form-control form-control-sm"
                                    value={e.baseUrl}
                                    onChange={(ev) => e.setBaseUrl(ev.target.value)}
                                  />
                                </div>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_apikey`}>API Key</label>
                                  <input
                                    type="password"
                                    id={`send_${e.prefix}_apikey`}
                                    className="form-control form-control-sm"
                                    value={e.apiKey}
                                    onChange={(ev) => e.setApiKey(ev.target.value)}
                                  />
                                  <div className="form-text small text-muted">Emessa dal portale self-care di PN (Piattaforma Notifiche) — header x-api-key, richiesta insieme al voucher PDND su ogni chiamata.</div>
                                </div>
                                <div className="mb-3">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_lookupapikey`}>API Key ricerca IUN (opzionale)</label>
                                  <input
                                    type="password"
                                    id={`send_${e.prefix}_lookupapikey`}
                                    className="form-control form-control-sm"
                                    value={e.lookupApiKey}
                                    onChange={(ev) => e.setLookupApiKey(ev.target.value)}
                                  />
                                  <div className="form-text small text-muted">Chiave separata, usata solo dal menu "Ricerca IUN SEND" per trovare e aprire notifiche dal numero di protocollo, anche inviate dal portale SEND o da altri gestionali. Creala in self-care PN senza gruppi, così vede le notifiche di tutti gli uffici; non usare la chiave di invio. Vuota = funzione non disponibile.</div>
                                </div>
                                <div className="mb-1">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_purposeid`}>Purpose ID</label>
                                  <input
                                    type="text"
                                    id={`send_${e.prefix}_purposeid`}
                                    className="form-control form-control-sm"
                                    value={e.purposeId}
                                    onChange={(ev) => e.setPurposeId(ev.target.value)}
                                  />
                                  <div className="form-text small text-muted">Usato per ottenere il voucher PDND (header Authorization), richiesto insieme alla API Key sopra. Le credenziali del client PDND (client ID, kid, chiave privata) si configurano nella scheda "Client PDND".</div>
                                </div>
                                <div className="mb-1">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`send_${e.prefix}_group`}>Gruppo PN (opzionale)</label>
                                  <div className="d-flex gap-2 mb-2">
                                    <button
                                      type="button"
                                      className="btn btn-outline-secondary btn-sm text-nowrap"
                                      disabled={settSendGroupsLoading === e.prefix}
                                      onClick={() => handleLoadSendGroups(e.prefix)}
                                    >
                                      {settSendGroupsLoading === e.prefix ? 'Carico…' : 'Carica gruppi'}
                                    </button>
                                    {settSendGroups[e.prefix].length > 0 && (
                                      <select
                                        className="form-select form-select-sm"
                                        value={e.group}
                                        onChange={(ev) => e.setGroup(ev.target.value)}
                                      >
                                        <option value="">-- Nessun gruppo --</option>
                                        {settSendGroups[e.prefix].map(g => (
                                          <option key={g.id} value={g.id}>{g.name} — {g.description}</option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                  {settSendGroupsError[e.prefix] && (
                                    <div className="alert alert-danger mt-0 mb-2 small" style={{ wordBreak: 'break-word' }}>
                                      {settSendGroupsError[e.prefix]}
                                    </div>
                                  )}
                                  <input
                                    type="text"
                                    id={`send_${e.prefix}_group`}
                                    className="form-control form-control-sm"
                                    value={e.group}
                                    onChange={(ev) => e.setGroup(ev.target.value)}
                                  />
                                  <div className="form-text small text-muted">Necessario solo se l'account PN è associato a più gruppi utenti — PN rifiuta l'invio senza specificarlo in quel caso ("Specify a group in cx_groups=..."). Può diventare obbligatorio da un giorno all'altro se viene aggiunto un secondo gruppo all'account lato PN, senza alcuna modifica qui. "Carica gruppi" può dare 403 anche con API Key valida per l'invio (non è legato al numero di gruppi) — se succede, inserisci l'id a mano: compare comunque nel messaggio di errore di un invio fallito per questo motivo. Lascia vuoto se l'account ha un solo gruppo. Dopo aver scelto/incollato il valore, ricordati di salvare con "Salva Impostazioni" in fondo alla pagina — selezionarlo qui non basta.</div>
                                </div>
                                <hr className="my-3" />
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={settSendTesting === e.prefix}
                                  onClick={() => handleTestSendConnection(e.prefix)}
                                >
                                  {settSendTesting === e.prefix ? 'Test in corso…' : 'Test connessione (API Key + voucher PDND)'}
                                </button>
                                <div className="form-text small text-muted">Salva le impostazioni e prova una chiamata reale a PN con API Key + voucher PDND (client PDND + Purpose ID SEND).</div>
                                {settSendTestResult?.env === e.prefix && (
                                  <div className={`alert ${settSendTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                    {settSendTestResult.message}
                                  </div>
                                )}
                              </fieldset>
                            ))}
                          </div>
                        )}

                        {activeSettingsTab === 'inad' && (
                          <div>
                            <div className="alert alert-warning small mb-3">
                              Interrogazione singola disponibile (solo ambiente Produzione). La logica
                              di scelta canale in base al domicilio digitale eletto non è ancora
                              implementata.
                            </div>
                            <div className="form-check form-switch mb-3">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                role="switch"
                                id="inad_check_enabled"
                                checked={settInadCheckEnabled}
                                onChange={(e) => setSettInadCheckEnabled(e.target.checked)}
                              />
                              <label className="form-check-label small fw-semibold" htmlFor="inad_check_enabled">
                                Attiva verifica domicilio digitale (INAD + Registro Imprese per le Partite IVA) per le campagne (tranne SEND)
                              </label>
                            </div>
                            {([
                              { label: 'Collaudo (UAT)', prefix: 'test' as const,
                                purposeId: settInadTestPurposeId, setPurposeId: setSettInadTestPurposeId },
                              { label: 'Produzione', prefix: 'prod' as const,
                                purposeId: settInadProdPurposeId, setPurposeId: setSettInadProdPurposeId },
                            ]).map((e) => (
                              <fieldset key={e.prefix} className="border rounded p-3 mb-3">
                                <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                                <div className="mb-1">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`inad_${e.prefix}_purposeid`}>Purpose ID</label>
                                  <input
                                    type="text"
                                    id={`inad_${e.prefix}_purposeid`}
                                    className="form-control form-control-sm"
                                    value={e.purposeId}
                                    onChange={(ev) => e.setPurposeId(ev.target.value)}
                                  />
                                </div>
                                <hr className="my-3" />
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={settInadTesting === e.prefix}
                                  onClick={() => handleTestInadConnection(e.prefix)}
                                >
                                  {settInadTesting === e.prefix ? 'Test in corso…' : 'Test connessione (voucher PDND)'}
                                </button>
                                <div className="form-text small text-muted">Salva le impostazioni e prova a ottenere un voucher PDND reale con client PDND + Purpose ID INAD.</div>
                                {settInadTestResult?.env === e.prefix && (
                                  <div className={`alert ${settInadTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                    {settInadTestResult.message}
                                  </div>
                                )}
                                {e.prefix === 'prod' && (
                                  <>
                                    <hr className="my-3" />
                                    <label className="form-label small fw-semibold text-muted" htmlFor="inad_extract_cf">Codice Fiscale</label>
                                    <input
                                      type="text"
                                      id="inad_extract_cf"
                                      className="form-control form-control-sm mb-2"
                                      value={settInadExtractCf}
                                      onChange={(ev) => setSettInadExtractCf(ev.target.value.toUpperCase())}
                                      placeholder="RSSMRA80A01H501U"
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-outline-primary btn-sm"
                                      disabled={settInadExtracting || !settInadExtractCf.trim()}
                                      onClick={handleExtractInad}
                                    >
                                      {settInadExtracting ? 'Interrogazione in corso…' : 'Interroga domicilio digitale'}
                                    </button>
                                    {settInadExtractResult && (
                                      <div className={`alert ${settInadExtractResult.success ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                        {!settInadExtractResult.success && (settInadExtractResult.message || 'Errore sconosciuto')}
                                        {settInadExtractResult.success && settInadExtractResult.found === false && 'Nessun domicilio digitale associato a questo Codice Fiscale.'}
                                        {settInadExtractResult.success && settInadExtractResult.found && settInadExtractResult.data && (
                                          <ul className="mb-0 ps-3">
                                            {settInadExtractResult.data.digitalAddress.map((d, i) => (
                                              <li key={i}>
                                                {d.digitalAddress}
                                                {d.practicedProfession ? ` (${d.practicedProfession})` : ''}
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </div>
                                    )}
                                  </>
                                )}
                              </fieldset>
                            ))}
                            <hr className="my-4" />
                            <div className="alert alert-info small mb-3">
                              Per le Partite IVA (11 cifre) la verifica del domicilio digitale passa dal
                              Registro Imprese via PDND, non da INAD.
                            </div>
                            {([
                              { label: 'Collaudo (UAT)', prefix: 'test' as const,
                                purposeId: settRegistroImpreseTestPurposeId, setPurposeId: setSettRegistroImpreseTestPurposeId },
                              { label: 'Produzione', prefix: 'prod' as const,
                                purposeId: settRegistroImpreseProdPurposeId, setPurposeId: setSettRegistroImpreseProdPurposeId },
                            ]).map((e) => (
                              <fieldset key={`registro-imprese-${e.prefix}`} className="border rounded p-3 mb-3">
                                <legend className="float-none w-auto px-2 small fw-bold text-dark">Registro Imprese — {e.label}</legend>
                                <div className="mb-1">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`registro_imprese_${e.prefix}_purposeid`}>Purpose ID</label>
                                  <input
                                    type="text"
                                    id={`registro_imprese_${e.prefix}_purposeid`}
                                    className="form-control form-control-sm"
                                    value={e.purposeId}
                                    onChange={(ev) => e.setPurposeId(ev.target.value)}
                                  />
                                </div>
                                <hr className="my-3" />
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={settRegistroImpreseTesting === e.prefix}
                                  onClick={() => handleTestRegistroImpreseConnection(e.prefix)}
                                >
                                  {settRegistroImpreseTesting === e.prefix ? 'Test in corso…' : 'Test connessione (voucher PDND)'}
                                </button>
                                <div className="form-text small text-muted">Salva le impostazioni e prova a ottenere un voucher PDND reale con client PDND + Purpose ID Registro Imprese.</div>
                                {settRegistroImpreseTestResult?.env === e.prefix && (
                                  <div className={`alert ${settRegistroImpreseTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                    {settRegistroImpreseTestResult.message}
                                  </div>
                                )}
                              </fieldset>
                            ))}
                            <fieldset className="border rounded p-3">
                              <legend className="float-none w-auto px-2 small fw-bold text-dark">Interroga Codice Fiscale/Partita IVA (Produzione)</legend>
                              <div className="form-text small text-muted mb-2">La ricerca avviene per Codice Fiscale — di norma coincide con la Partita IVA, ma non sempre (es. enti pubblici, cooperative).</div>
                              <input
                                type="text"
                                id="registro_imprese_dettaglio_piva"
                                className="form-control form-control-sm mb-2"
                                value={settRegistroImpreseDettaglioPiva}
                                onChange={(ev) => setSettRegistroImpreseDettaglioPiva(ev.target.value)}
                                placeholder="01234567890"
                              />
                              <button
                                type="button"
                                className="btn btn-outline-primary btn-sm"
                                disabled={settRegistroImpreseDettaglioLoading || !settRegistroImpreseDettaglioPiva.trim()}
                                onClick={handleTestRegistroImpreseDettaglio}
                              >
                                {settRegistroImpreseDettaglioLoading ? 'Interrogazione in corso…' : 'Interroga Registro Imprese'}
                              </button>
                              {settRegistroImpreseDettaglioResult && (
                                <div className={`alert ${settRegistroImpreseDettaglioResult.success ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                  {!settRegistroImpreseDettaglioResult.success && (settRegistroImpreseDettaglioResult.message || 'Errore sconosciuto')}
                                  {settRegistroImpreseDettaglioResult.success && settRegistroImpreseDettaglioResult.found === false && 'Nessuna impresa trovata: ricerca per Codice Fiscale, se diverso dalla Partita IVA inserita riprovare con il CF.'}
                                  {settRegistroImpreseDettaglioResult.success && settRegistroImpreseDettaglioResult.found && (
                                    <div className="d-flex flex-column gap-1">
                                      {settRegistroImpreseDettaglioResult.denominazione && <span className="fw-semibold">{settRegistroImpreseDettaglioResult.denominazione}</span>}
                                      <span>PEC: {settRegistroImpreseDettaglioResult.pec || 'non disponibile'}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </fieldset>
                          </div>
                        )}

                        {activeSettingsTab === 'anpr' && (
                          <div>
                            <div className="alert alert-warning small mb-3">
                              Interrogazione disponibile solo in ambiente Produzione. Richiede lo stesso
                              client PDND già configurato nella tab "Client PDND" (kid/chiave privata) —
                              qui vanno impostati i Purpose ID: C002 (Servizio di Comunicazione),
                              C019 (Accertamento Esistenza in Vita) e le due elaborazioni massive usate da
                              Verifica Domicili (accertamento ID unico nazionale ed esistenza in vita),
                              finalità PDND distinte. Le opzioni ANPR della Verifica Domicili compaiono
                              solo se il relativo Purpose ID è impostato.
                            </div>
                            {([
                              { label: 'C002 - Servizio di Comunicazione', key: 'c002' as const,
                                purposeId: settAnprC002PurposeId, setPurposeId: setSettAnprC002PurposeId },
                              { label: 'C019 - Accertamento Esistenza in Vita', key: 'c019' as const,
                                purposeId: settAnprC019PurposeId, setPurposeId: setSettAnprC019PurposeId },
                              { label: 'Elaborazione massiva - Accertamento ID unico nazionale (C030)', key: 'massivo-id' as const,
                                purposeId: settAnprMassivoIdPurposeId, setPurposeId: setSettAnprMassivoIdPurposeId },
                              { label: 'Elaborazione massiva - Verifica esistenza in vita (C007)', key: 'massivo-vita' as const,
                                purposeId: settAnprMassivoVitaPurposeId, setPurposeId: setSettAnprMassivoVitaPurposeId },
                            ]).map((e) => (
                              <fieldset key={e.key} className="border rounded p-3 mb-3">
                                <legend className="float-none w-auto px-2 small fw-bold text-dark">{e.label}</legend>
                                <div className="mb-1">
                                  <label className="form-label small fw-semibold text-muted" htmlFor={`anpr_${e.key}_purposeid`}>Purpose ID</label>
                                  <input
                                    type="text"
                                    id={`anpr_${e.key}_purposeid`}
                                    className="form-control form-control-sm"
                                    value={e.purposeId}
                                    onChange={(ev) => e.setPurposeId(ev.target.value)}
                                  />
                                </div>
                                <hr className="my-3" />
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={settAnprTesting === e.key}
                                  onClick={() => handleTestAnprConnection(e.key)}
                                >
                                  {settAnprTesting === e.key ? 'Test in corso…' : 'Test connessione (voucher PDND)'}
                                </button>
                                <div className="form-text small text-muted">Salva le impostazioni e prova a ottenere un voucher PDND reale con client PDND + Purpose ID.</div>
                                {settAnprTestResult?.key === e.key && (
                                  <div className={`alert ${settAnprTestResult.ok ? 'alert-success' : 'alert-danger'} mt-2 mb-0 small`} style={{ wordBreak: 'break-word' }}>
                                    {settAnprTestResult.message}
                                  </div>
                                )}
                              </fieldset>
                            ))}
                            <fieldset className="border rounded p-3">
                              <legend className="float-none w-auto px-2 small fw-bold text-dark">Tracciamento (Agid-JWT-TrackingEvidence)</legend>
                              <div className="mb-2">
                                <label className="form-label small fw-semibold text-muted" htmlFor="anpr_tracking_location">User Location</label>
                                <input
                                  type="text"
                                  id="anpr_tracking_location"
                                  className="form-control form-control-sm"
                                  value={settAnprTracingUserLocation}
                                  onChange={(ev) => setSettAnprTracingUserLocation(ev.target.value)}
                                />
                              </div>
                              <div className="mb-1">
                                <label className="form-label small fw-semibold text-muted" htmlFor="anpr_tracking_loa">LoA (Level of Assurance)</label>
                                <input
                                  type="text"
                                  id="anpr_tracking_loa"
                                  className="form-control form-control-sm"
                                  value={settAnprTracingLoA}
                                  onChange={(ev) => setSettAnprTracingLoA(ev.target.value)}
                                />
                              </div>
                              <div className="form-text small text-muted">Condiviso tra C002 e C019 (stesso claim Agid-JWT-TrackingEvidence). Valori di default non ancora verificati contro un ambiente PDND reale.</div>
                            </fieldset>
                          </div>
                        )}

                        {/* TAB: PROTOCOLLO */}
                        {activeSettingsTab === 'protocollo' && (
                          <div className="row g-3">
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="proto_provider">Provider Protocollo</label>
                              <select
                                id="proto_provider"
                                className="form-select form-select-sm"
                                value={settProtoProvider}
                                onChange={(e) => setSettProtoProvider(e.target.value)}
                              >
                                <option value="tinn">TINN (Affari Generali)</option>
                              </select>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="proto_url">URL Protocollazione</label>
                              <input
                                type="text"
                                id="proto_url"
                                className="form-control form-control-sm"
                                value={settProtoUrl}
                                onChange={(e) => setSettProtoUrl(e.target.value)}
                                placeholder="https://protows01.esempio.it/"
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_codice_ente">Codice Ente</label>
                              <input
                                type="text"
                                id="proto_codice_ente"
                                className="form-control form-control-sm"
                                value={settProtoCodiceEnte}
                                onChange={(e) => setSettProtoCodiceEnte(e.target.value)}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_user">Username</label>
                              <input
                                type="text"
                                id="proto_user"
                                className="form-control form-control-sm"
                                value={settProtoUser}
                                onChange={(e) => setSettProtoUser(e.target.value)}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_pass">Password</label>
                              <input
                                type="password"
                                id="proto_pass"
                                className="form-control form-control-sm"
                                value={settProtoPass}
                                onChange={(e) => setSettProtoPass(e.target.value)}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_gerarchia">Gerarchia di Classificazione (Codice Titolario)</label>
                              <input
                                type="text"
                                id="proto_gerarchia"
                                className="form-control form-control-sm"
                                value={settProtoCodiceTitolario}
                                onChange={(e) => setSettProtoCodiceTitolario(e.target.value)}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_codice_amm">Codice Amministrazione (Classifica)</label>
                              <input
                                type="text"
                                id="proto_codice_amm"
                                className="form-control form-control-sm"
                                value={settProtoCodiceAmministrazione}
                                onChange={(e) => setSettProtoCodiceAmministrazione(e.target.value)}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_unita_org">Unità Organizzativa</label>
                              <input
                                type="text"
                                id="proto_unita_org"
                                className="form-control form-control-sm"
                                value={settProtoUnitaOrganizzativa}
                                onChange={(e) => setSettProtoUnitaOrganizzativa(e.target.value)}
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-semibold text-muted" htmlFor="proto_mittente">Denominazione Mittente (Ente)</label>
                              <input
                                type="text"
                                id="proto_mittente"
                                className="form-control form-control-sm"
                                value={settProtoMittenteDenominazione}
                                onChange={(e) => setSettProtoMittenteDenominazione(e.target.value)}
                                placeholder="Es: Comune di Esempio"
                              />
                            </div>
                          </div>
                        )}

                        {/* TAB: POSTALIZZAZIONE */}
                        {activeSettingsTab === 'postalizzazione' && renderPostalProvidersTab()}

                        {activeSettingsTab === 'external-api' && renderExternalClientsTab()}

                        {/* TAB: OIDC (SPID/CIE) */}
                        {activeSettingsTab === 'firma-remota' && (
                          <div className="row g-3">
                            <div className="col-12">
                              <div className="form-text small text-muted mb-2">Firma digitale PAdES degli allegati SEND con la firma remota OTP Aruba. Utente, password e OTP si inseriscono al momento della firma e non vengono mai salvati.</div>
                              <div className="form-check form-switch">
                                <input className="form-check-input" type="checkbox" id="rs_enabled" checked={settRemoteSignEnabled} onChange={(e) => setSettRemoteSignEnabled(e.target.checked)} />
                                <label className="form-check-label small fw-bold" htmlFor="rs_enabled">Abilita "Firma con Aruba" nel wizard SEND</label>
                              </div>
                            </div>
                            <div className="col-md-8">
                              <label className="form-label small fw-bold text-dark" htmlFor="rs_wsdl">Endpoint servizio (WSDL)</label>
                              <input type="text" id="rs_wsdl" className="form-control form-control-sm" value={settRemoteSignWsdlUrl} onChange={(e) => setSettRemoteSignWsdlUrl(e.target.value)} />
                              <div className="form-text small text-muted">Servizio ARSS di Aruba. Cambiare solo per un'installazione ATP dell'ente.</div>
                            </div>
                            <div className="col-md-4">
                              <label className="form-label small fw-bold text-dark" htmlFor="rs_domain">Dominio OTP</label>
                              <input type="text" id="rs_domain" className="form-control form-control-sm" value={settRemoteSignOtpDomain} onChange={(e) => setSettRemoteSignOtpDomain(e.target.value)} />
                              <div className="form-text small text-muted"><code>firma</code> per la firma remota personale Aruba.</div>
                            </div>
                            <div className="col-md-4">
                              <label className="form-label small fw-bold text-dark" htmlFor="rs_hsm">Tipo HSM</label>
                              <input type="text" id="rs_hsm" className="form-control form-control-sm" value={settRemoteSignTypeHsm} onChange={(e) => setSettRemoteSignTypeHsm(e.target.value)} />
                            </div>
                            <div className="col-md-4">
                              <label className="form-label small fw-bold text-dark" htmlFor="rs_cert">ID certificato</label>
                              <input type="text" id="rs_cert" className="form-control form-control-sm" value={settRemoteSignCertId} onChange={(e) => setSettRemoteSignCertId(e.target.value)} />
                            </div>
                            <div className="col-12">
                              <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setRemoteSignTestOpen(true)}>
                                <PenLine size={14} className="me-1" />Prova firma
                              </button>
                              <div className="form-text small text-muted">Salva prima le impostazioni: la prova firma un PDF di test con i parametri salvati e mostra il firmatario.</div>
                            </div>
                            {remoteSignTestOpen && (
                              <RemoteSignModal apiFetch={apiFetch} mode={{ kind: 'test' }} onClose={() => setRemoteSignTestOpen(false)} />
                            )}
                          </div>
                        )}
                        {activeSettingsTab === 'oidc' && (
                          <div className="row g-3">
                            <div className="col-12">
                              <div className="form-text small text-muted mb-2">Autenticazione cittadini sul portale pubblico. Lasciare vuoto per disabilitare la verifica issuer/audience.</div>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="oidc_issuer">OIDC Issuer (Base URL)</label>
                              <input
                                type="text"
                                id="oidc_issuer"
                                className="form-control form-control-sm"
                                placeholder="https://id.provider.it"
                                value={settOidcIssuer}
                                onChange={(e) => setSettOidcIssuer(e.target.value)}
                              />
                              <div className="form-text small text-muted">URL base del provider OIDC: deve coincidere con il claim <code>iss</code> dei token rilasciati.</div>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="oidc_audience">Audience</label>
                              <input
                                type="text"
                                id="oidc_audience"
                                className="form-control form-control-sm"
                                placeholder="es. lo stesso Client ID"
                                value={settOidcAudience}
                                onChange={(e) => setSettOidcAudience(e.target.value)}
                              />
                              <div className="form-text small text-muted">Valore atteso nel claim <code>aud</code> del token (di norma il Client ID assegnato dal provider).</div>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="oidc_client_id">Client ID</label>
                              <input
                                type="text"
                                id="oidc_client_id"
                                className="form-control form-control-sm"
                                value={settOidcClientId}
                                onChange={(e) => setSettOidcClientId(e.target.value)}
                              />
                              <div className="form-text small text-muted">Identificativo del client registrato presso il provider SPID/CIE.</div>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="oidc_client_secret">Client Secret</label>
                              <input
                                type="password"
                                id="oidc_client_secret"
                                className="form-control form-control-sm"
                                value={settOidcClientSecret}
                                onChange={(e) => setSettOidcClientSecret(e.target.value)}
                              />
                              <div className="form-text small text-muted">Cifrato nel database; il valore salvato viene mostrato mascherato.</div>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="oidc_jwks_uri">JWKS URI</label>
                              <input
                                type="text"
                                id="oidc_jwks_uri"
                                className="form-control form-control-sm"
                                placeholder="https://id.provider.it/.well-known/jwks.json"
                                value={settOidcJwksUri}
                                onChange={(e) => setSettOidcJwksUri(e.target.value)}
                              />
                              <div className="form-text small text-muted">Endpoint delle chiavi pubbliche per la verifica delle firme dei token.</div>
                            </div>
                            <div className="col-md-6">
                              <label className="form-label small fw-bold text-dark" htmlFor="oidc_logout_url">OIDC Logout URL</label>
                              <input
                                type="text"
                                id="oidc_logout_url"
                                className="form-control form-control-sm"
                                placeholder="https://id.provider.it/logout"
                                value={settOidcLogoutUrl}
                                onChange={(e) => setSettOidcLogoutUrl(e.target.value)}
                              />
                              <div className="form-text small text-muted">End session endpoint del provider, usato per terminare la sessione SPID/CIE al logout.</div>
                            </div>
                            <div className="col-12">
                              <div className="border rounded p-3" style={{ background: '#fafbfc' }}>
                                <div className="form-check mb-1">
                                  <input
                                    type="checkbox"
                                    className="form-check-input"
                                    id="oidc_legal_entity_enabled"
                                    checked={settOidcLegalEntityEnabled}
                                    onChange={(e) => setSettOidcLegalEntityEnabled(e.target.checked)}
                                  />
                                  <label className="form-check-label small fw-bold text-dark" htmlFor="oidc_legal_entity_enabled">
                                    Accesso SPID per conto di un'impresa (persona giuridica)
                                  </label>
                                </div>
                                <div className="form-text small text-muted mb-2">
                                  Mostra nel portale cittadino il pulsante "Accedi per conto di un'impresa", che richiede al proxy
                                  un'identità SPID per uso professionale della persona giuridica (Avviso AgID n.18) e filtra le
                                  notifiche per P.IVA. Prima di attivarlo: nel proxy abilitare "Persona giuridica" nelle impostazioni
                                  ente e aggiungere lo scope qui sotto agli scope consentiti di questo client, altrimenti il login
                                  impresa fallisce con <code>invalid_scope</code>. Si può spegnere in qualunque momento senza deploy.
                                </div>
                                {settOidcLegalEntityEnabled && (
                                  <div style={{ maxWidth: 320 }}>
                                    <label className="form-label small fw-bold text-dark" htmlFor="oidc_legal_entity_scope">Scope persona giuridica</label>
                                    <input
                                      type="text"
                                      id="oidc_legal_entity_scope"
                                      className="form-control form-control-sm font-monospace"
                                      value={settOidcLegalEntityScope}
                                      onChange={(e) => setSettOidcLegalEntityScope(e.target.value)}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="col-12">
                              <div className="border border-primary rounded p-3 mt-2" style={{background:'#f4f8fd'}}>
                                <h6 className="small fw-bold text-dark mb-2"><Info className="me-1 text-primary" />Parametri da configurare nel proxy OIDC</h6>
                                <p className="small text-muted mb-2">Usa questi dati per registrare il client nella WebUI del proxy (es. pa-sso-proxy):</p>
                                <label className="form-label small fw-semibold text-muted mb-1">Redirect URI</label>
                                <div className="input-group input-group-sm mb-2">
                                  <input
                                    type="text"
                                    className="form-control font-monospace"
                                    readOnly
                                    value={settCitizenPublicUrl
                                      ? `${settCitizenPublicUrl.replace(/\/+$/, '')}/oidc/callback`
                                      : ''}
                                    placeholder="Imposta CITIZEN_ORIGIN nel .env del server e riavvia il backend"
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-outline-primary"
                                    title="Copia negli appunti"
                                    disabled={!settCitizenPublicUrl}
                                    onClick={() => {
                                      navigator.clipboard.writeText(`${settCitizenPublicUrl.replace(/\/+$/, '')}/oidc/callback`);
                                      setSettingsSavedMessage({ text: 'Redirect URI copiata negli appunti.', error: false });
                                      setTimeout(() => setSettingsSavedMessage(null), 3000);
                                    }}
                                  >
                                    <Copy />
                                  </button>
                                </div>
                                <div className="small">
                                  <span className="me-4"><strong>Allowed Scopes:</strong> <code>openid profile email</code></span>
                                  <span><strong>Response Type:</strong> <code>code</code> (Auth Code Flow + PKCE)</span>
                                </div>
                                <div className="form-text small text-muted mt-2">La Redirect URI deriva da <code>CITIZEN_ORIGIN</code> nel <code>.env</code> del server (bootstrap, non modificabile da qui).</div>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="mt-4 border-top pt-3 text-end">
                          <button
                            type="submit"
                            className="btn btn-primary px-4 py-2"
                            style={{ backgroundColor: 'var(--bi-navy)', border: 'none' }}
                          >
                            <Save className="me-2" />Salva Impostazioni
                          </button>
                        </div>

                      </form>

                      {/* TAB: SMTP — outside form to avoid nested form conflicts */}
                      {activeSettingsTab === 'smtp' && renderMailConfigTab('EMAIL')}

                      {/* TAB: PEC — outside form to avoid nested form conflicts */}
                      {activeSettingsTab === 'pec' && renderMailConfigTab('PEC')}

                      {/* TAB: APP IO (Multiple services creation & management) — outside form to avoid nested form conflicts */}
                      {activeSettingsTab === 'app-io' && (
                        <div>
                          <div className="border rounded bg-light p-3 mb-4">
                            <div className="d-flex justify-content-between align-items-center mb-3">
                              <h4 className="h6 mb-0 fw-bold text-dark"><List className="me-1 text-primary" />Servizi App IO Configurati</h4>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => setShowNewSvcForm(!showNewSvcForm)}
                              >
                                {showNewSvcForm ? <Minus className="me-1" /> : <Plus className="me-1" />} Nuovo Servizio
                              </button>
                            </div>

                            {showNewSvcForm && (
                              <div className="card card-body border-0 shadow-sm p-3 mb-4 bg-white">
                                <h5 className="small fw-bold text-dark border-bottom pb-2 mb-3">Crea Nuovo Servizio App IO</h5>
                                <div className="row g-3">
                                  <div className="col-md-6">
                                    <label className="form-label small fw-bold text-dark">Nome Servizio *</label>
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      placeholder="Es. Servizio TARI"
                                      value={newSvcNome}
                                      onChange={(e) => setNewSvcNome(e.target.value)}
                                      required
                                    />
                                  </div>
                                  <div className="col-md-6">
                                    <label className="form-label small fw-bold text-dark">ID Servizio App IO (IO) *</label>
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      placeholder="Es. 01ARZ3NDEKTSN4FFFSUQFW0C5"
                                      value={newSvcIdService}
                                      onChange={(e) => setNewSvcIdService(e.target.value)}
                                      required
                                    />
                                  </div>
                                  <div className="col-12">
                                    <label className="form-label small text-muted">Descrizione Servizio</label>
                                    <textarea
                                      className="form-control form-control-sm"
                                      rows={2}
                                      placeholder="Descrizione del servizio visualizzata nell'App IO..."
                                      value={newSvcDesc}
                                      onChange={(e) => setNewSvcDesc(e.target.value)}
                                    ></textarea>
                                  </div>
                                  <div className="col-md-6">
                                    <label className="form-label small fw-bold text-dark">API Key Primaria *</label>
                                    <input
                                      type="password"
                                      className="form-control form-control-sm"
                                      placeholder="API Key principale"
                                      value={newSvcApiKeyPrimaria}
                                      onChange={(e) => setNewSvcApiKeyPrimaria(e.target.value)}
                                      required
                                    />
                                  </div>
                                  <div className="col-md-6">
                                    <label className="form-label small text-muted">API Key Secondaria</label>
                                    <input
                                      type="password"
                                      className="form-control form-control-sm"
                                      placeholder="API Key backup"
                                      value={newSvcApiKeySecondaria}
                                      onChange={(e) => setNewSvcApiKeySecondaria(e.target.value)}
                                    />
                                  </div>
                                  <div className="col-md-6">
                                    <label className="form-label small text-muted">Codice Catalogo</label>
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      placeholder="Es. 000000000000000"
                                      value={newSvcCodiceCatalogo}
                                      onChange={(e) => setNewSvcCodiceCatalogo(e.target.value)}
                                    />
                                  </div>
                                  <div className="col-md-6 d-flex align-items-center">
                                    <div className="form-check mt-3">
                                      <input
                                        type="checkbox"
                                        id="svc_default"
                                        className="form-check-input"
                                        checked={newSvcIsDefault}
                                        onChange={(e) => setNewSvcIsDefault(e.target.checked)}
                                      />
                                      <label htmlFor="svc_default" className="form-check-label small" style={{ cursor: 'pointer' }}>Imposta come servizio predefinito</label>
                                    </div>
                                  </div>
                                  <div className="col-12 text-end border-top pt-2">
                                    <button type="button" className="btn btn-sm btn-success px-3" onClick={handleAddIoService}>Crea Servizio</button>
                                  </div>
                                </div>
                              </div>
                            )}

                            {editingIoService && (
                              <div className="card card-body border-0 shadow-sm p-3 mb-4 bg-white">
                                <h5 className="small fw-bold text-dark border-bottom pb-2 mb-3">Modifica Servizio App IO: {editingIoService.nome}</h5>
                                <form onSubmit={handleUpdateIoService}>
                                  <div className="row g-3">
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark">Nome Servizio *</label>
                                      <input
                                        type="text"
                                        className="form-control form-control-sm"
                                        placeholder="Es. Servizio TARI"
                                        value={editingIoService.nome}
                                        onChange={(e) => setEditingIoService({ ...editingIoService, nome: e.target.value })}
                                        required
                                      />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark">ID Servizio App IO (IO) *</label>
                                      <input
                                        type="text"
                                        className="form-control form-control-sm"
                                        placeholder="Es. 01ARZ3NDEKTSN4FFFSUQFW0C5"
                                        value={editingIoService.idService}
                                        onChange={(e) => setEditingIoService({ ...editingIoService, idService: e.target.value })}
                                        required
                                      />
                                    </div>
                                    <div className="col-12">
                                      <label className="form-label small text-muted">Descrizione Servizio</label>
                                      <textarea
                                        className="form-control form-control-sm"
                                        rows={2}
                                        placeholder="Descrizione del servizio visualizzata nell'App IO..."
                                        value={editingIoService.descrizione || ''}
                                        onChange={(e) => setEditingIoService({ ...editingIoService, descrizione: e.target.value })}
                                      ></textarea>
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small fw-bold text-dark">API Key Primaria *</label>
                                      <input
                                        type="password"
                                        className="form-control form-control-sm"
                                        placeholder="API Key principale (lascia mascherata per non modificarla)"
                                        value={editingIoService.apiKeyPrimaria}
                                        onChange={(e) => setEditingIoService({ ...editingIoService, apiKeyPrimaria: e.target.value })}
                                        required
                                      />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small text-muted">API Key Secondaria</label>
                                      <input
                                        type="password"
                                        className="form-control form-control-sm"
                                        placeholder="API Key backup"
                                        value={editingIoService.apiKeySecondaria || ''}
                                        onChange={(e) => setEditingIoService({ ...editingIoService, apiKeySecondaria: e.target.value })}
                                      />
                                    </div>
                                    <div className="col-md-6">
                                      <label className="form-label small text-muted">Codice Catalogo</label>
                                      <input
                                        type="text"
                                        className="form-control form-control-sm"
                                        placeholder="Es. 000000000000000"
                                        value={editingIoService.codiceCatalogo || ''}
                                        onChange={(e) => setEditingIoService({ ...editingIoService, codiceCatalogo: e.target.value })}
                                      />
                                    </div>
                                    <div className="col-12 text-end border-top pt-2 d-flex justify-content-end gap-2">
                                      <button type="button" className="btn btn-sm btn-outline-secondary px-3" onClick={() => setEditingIoService(null)}>Annulla</button>
                                      <button type="submit" className="btn btn-sm btn-success px-3">Salva Modifiche</button>
                                    </div>
                                  </div>
                                </form>
                              </div>
                            )}

                            {ioServices.length === 0 ? (
                              <div className="text-center py-4 text-muted bg-white border rounded">Nessun servizio App IO configurato.</div>
                            ) : (
                              <div className="table-responsive bg-white border rounded">
                                <table className="table table-striped table-sm align-middle mb-0" style={{ fontSize: '0.8rem' }}>
                                  <thead>
                                    <tr>
                                      <th>Nome</th>
                                      <th>ID Servizio (IO)</th>
                                      <th>Catalogo</th>
                                      <th className="text-end">Azioni</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {ioServices.map(s => (
                                      <React.Fragment key={s.id}>
                                        <tr>
                                          <td>
                                            <strong>{s.nome}</strong>
                                            {s.isDefault && <span className="badge bg-success ms-2">Predefinito</span>}
                                          </td>
                                          <td className="font-monospace small">{s.idService}</td>
                                          <td>{s.codiceCatalogo || <span className="text-muted">—</span>}</td>
                                          <td className="text-end">
                                            <div className="btn-group">
                                              {!s.isDefault && (
                                                <button
                                                  type="button"
                                                  className="btn btn-sm btn-outline-info border-0"
                                                  onClick={() => handleSetDefaultIoService(s.id)}
                                                  title="Imposta come predefinito"
                                                >
                                                  <Star />
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                className="btn btn-sm btn-outline-secondary border-0"
                                                onClick={() => { setEditingIoService(s); setShowNewSvcForm(false); }}
                                                title="Modifica"
                                              >
                                                <Pencil />
                                              </button>
                                              <button
                                                type="button"
                                                className="btn btn-sm btn-outline-danger border-0"
                                                onClick={() => handleDeleteIoService(s.id)}
                                                title="Elimina"
                                              >
                                                <Trash2 />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                        <tr>
                                          <td colSpan={4} className="pt-0">
                                            <form onSubmit={(e) => { e.preventDefault(); handleTestIoService(s.id); }} className="d-flex align-items-center gap-2 pb-2">
                                              <span className="text-muted small fw-semibold">Test invio:</span>
                                              <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="RSSMRA80A01H501X"
                                                required
                                                value={ioTestCf}
                                                onChange={(e) => setIoTestCf(e.target.value)}
                                                style={{ maxWidth: 200 }}
                                              />
                                              <button type="submit" className="btn btn-sm btn-outline-secondary" disabled={ioTestBusyId === s.id}>
                                                <Send /> Invia Test
                                              </button>
                                              {ioTestMsg?.id === s.id && (
                                                <span className={`small ${ioTestMsg.error ? 'text-danger' : 'text-success'}`}>{ioTestMsg.text}</span>
                                              )}
                                            </form>
                                          </td>
                                        </tr>
                                      </React.Fragment>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* TAB: MOTORI — outside form to avoid submit conflicts */}
                      {activeSettingsTab === 'motori' && (
                        <div>
                          <div className="d-flex justify-content-between align-items-center mb-4">
                            <p className="text-muted small mb-0">Stato in tempo reale delle code BullMQ. Puoi mettere in pausa o riprendere ogni motore individualmente.</p>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-2"
                              onClick={fetchEngines}
                              disabled={loadingEngines}
                            >
                              <RefreshCw className={loadingEngines ? 'icon-spin' : ''} />
                              Aggiorna
                            </button>
                          </div>

                          {enginesError && (
                            <div className="alert alert-danger d-flex align-items-center gap-2">
                              <AlertTriangle />
                              {enginesError}
                            </div>
                          )}

                          {loadingEngines && engines.length === 0 ? (
                            <div className="text-center py-5 text-muted">
                              <Loader2 className="icon-spin mb-3" size={24} />
                              <div>Caricamento stato motori...</div>
                            </div>
                          ) : (
                            <div className="d-flex flex-column gap-3">
                              {engines.map((eng) => {
                                const engMeta = getChannelMeta(eng.channel);
                                const EngIcon = engMeta.icon;
                                const total = (eng.counts?.waiting ?? 0) + (eng.counts?.active ?? 0) + (eng.counts?.delayed ?? 0);
                                const failed = eng.counts?.failed ?? 0;
                                const completed = eng.counts?.completed ?? 0;

                                return (
                                  <React.Fragment key={eng.channel}>
                                  <div className={`card border shadow-sm ${eng.paused ? 'border-warning' : failed > 0 ? 'border-danger' : 'border-light'}`}>
                                    <div className="card-body p-3">
                                      <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
                                        <div className="d-flex align-items-center gap-3">
                                          <div
                                            className={`d-flex align-items-center justify-content-center rounded ${eng.paused ? 'bg-warning' : ''}`}
                                            style={{
                                              width: 44, height: 44, flexShrink: 0,
                                              background: eng.paused ? undefined : (engMeta.logoUrl ? '#fff' : engMeta.color),
                                              border: engMeta.logoUrl && !eng.paused ? `2px solid ${engMeta.color}` : undefined,
                                            }}
                                          >
                                            {engMeta.logoUrl ? (
                                              <img
                                                src={engMeta.logoUrl}
                                                alt={engMeta.label}
                                                style={{ maxWidth: 36, maxHeight: 28, width: 'auto', height: 'auto', objectFit: 'contain', display: 'block' }}
                                              />
                                            ) : (
                                              <EngIcon size={22} className="text-white" />
                                            )}
                                          </div>
                                          <div>
                                            <div className="fw-bold text-dark">{engMeta.label}</div>
                                            <div className="text-muted small">{eng.queueName}</div>
                                          </div>
                                        </div>

                                        <div className="d-flex align-items-center gap-3">
                                          <div className="d-flex gap-3 text-center">
                                            <div>
                                              <div className="fw-bold text-primary">{eng.counts?.waiting ?? 0}</div>
                                              <div className="text-muted" style={{ fontSize: '0.7rem' }}>In Attesa</div>
                                            </div>
                                            <div>
                                              <div className="fw-bold text-info">{eng.counts?.active ?? 0}</div>
                                              <div className="text-muted" style={{ fontSize: '0.7rem' }}>Attivi</div>
                                            </div>
                                            <div>
                                              <div className="fw-bold text-secondary">{eng.counts?.delayed ?? 0}</div>
                                              <div className="text-muted" style={{ fontSize: '0.7rem' }}>In Ritardo</div>
                                            </div>
                                            <div>
                                              <div className="fw-bold text-success">{completed}</div>
                                              <div className="text-muted" style={{ fontSize: '0.7rem' }}>Completati</div>
                                            </div>
                                            <div>
                                              <div className={`fw-bold ${failed > 0 ? 'text-danger' : 'text-muted'}`}>{failed}</div>
                                              <div className="text-muted" style={{ fontSize: '0.7rem' }}>Falliti</div>
                                            </div>
                                          </div>

                                          <div>
                                            {eng.pausable === false ? (
                                              <span className={`badge ${total > 0 ? 'bg-primary' : 'bg-secondary'}`}>
                                                {total > 0 ? <><Loader2 className="icon-spin me-1" />Attivo ({total})</> : <><Check className="me-1" />Idle</>}
                                              </span>
                                            ) : eng.paused ? (
                                              <div className="d-flex flex-column align-items-center gap-1">
                                                <span className="badge bg-warning text-dark mb-1"><Pause className="me-1" />In Pausa</span>
                                                <button
                                                  type="button"
                                                  className="btn btn-sm btn-success d-flex align-items-center gap-1"
                                                  onClick={() => handleEngineAction(eng.channel, 'resume')}
                                                  disabled={loadingEngines}
                                                >
                                                  <Play /> Riprendi
                                                </button>
                                              </div>
                                            ) : (
                                              <div className="d-flex flex-column align-items-center gap-1">
                                                <span className={`badge ${total > 0 ? 'bg-primary' : 'bg-secondary'} mb-1`}>
                                                  {total > 0 ? <><Loader2 className="icon-spin me-1" />Attivo ({total})</> : <><Check className="me-1" />Idle</>}
                                                </span>
                                                <button
                                                  type="button"
                                                  className="btn btn-sm btn-outline-warning d-flex align-items-center gap-1"
                                                  onClick={() => handleEngineAction(eng.channel, 'pause')}
                                                  disabled={loadingEngines}
                                                >
                                                  <Pause /> Pausa
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      {eng.pausable !== false && (
                                      <div className="mt-2">
                                        <div className="btn-group" role="group">
                                          <button
                                            type="button"
                                            className={`btn btn-sm ${engineJobsChannel === eng.channel && engineJobsStatus === 'active' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                            onClick={() => handleViewEngineJobs(eng.channel, 'active')}
                                          >
                                            <List className="me-1" />In corso
                                          </button>
                                          <button
                                            type="button"
                                            className={`btn btn-sm ${engineJobsChannel === eng.channel && engineJobsStatus === 'waiting' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                            onClick={() => handleViewEngineJobs(eng.channel, 'waiting')}
                                          >
                                            In attesa
                                          </button>
                                          <button
                                            type="button"
                                            className={`btn btn-sm ${engineJobsChannel === eng.channel && engineJobsStatus === 'failed' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                            onClick={() => handleViewEngineJobs(eng.channel, 'failed')}
                                          >
                                            Falliti
                                          </button>
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-outline-secondary"
                                            onClick={() => handleReconcileOrphans(eng.channel)}
                                            disabled={loadingEngines}
                                            title="Ripara attempt rimasti in coda il cui job BullMQ è andato perso (es. Redis riavviato) — ri-accoda i job mancanti"
                                          >
                                            <Search className="me-1" size={14} />Job orfani
                                          </button>
                                        </div>
                                        {engineJobsChannel === eng.channel && (
                                          <div className="table-responsive">
                                            <table className="table table-sm mt-2">
                                              <thead><tr><th>Data</th><th>Job</th><th>Campagna</th><th>Destinatario</th><th>Tentativi</th><th>Motivo</th><th>Log</th></tr></thead>
                                              <tbody>
                                                {engineJobs.map(j => (
                                                  <React.Fragment key={j.jobId}>
                                                    <tr>
                                                      <td className="small text-nowrap">{new Date(j.finishedOn ?? j.timestamp).toLocaleString('it-IT')}</td>
                                                      <td className="font-monospace small">{j.jobId}</td>
                                                      <td className="small">{j.campaignName ?? <span className="text-muted fst-italic">campagna eliminata</span>}</td>
                                                      <td className="font-monospace small">{j.recipientId}</td>
                                                      <td>{j.attemptsMade}</td>
                                                      <td className="small text-danger">{j.failedReason || '—'}</td>
                                                      <td>
                                                        <button
                                                          type="button"
                                                          className="btn btn-sm btn-outline-secondary"
                                                          onClick={() => handleViewJobLogs(eng.channel, j.jobId)}
                                                          disabled={loadingJobLogs}
                                                        >
                                                          {expandedJobLogs?.jobId === j.jobId ? 'Nascondi' : 'Vedi log'}
                                                        </button>
                                                      </td>
                                                    </tr>
                                                    {expandedJobLogs?.jobId === j.jobId && (
                                                      <tr>
                                                        <td colSpan={7}>
                                                          {expandedJobLogs.logs.length === 0 ? (
                                                            <div className="text-muted small">Nessun log registrato per questo job.</div>
                                                          ) : (
                                                            <pre className="small bg-light border rounded p-2 mb-0" style={{ whiteSpace: 'pre-wrap', maxHeight: '300px', overflowY: 'auto' }}>
                                                              {expandedJobLogs.logs.join('\n')}
                                                            </pre>
                                                          )}
                                                        </td>
                                                      </tr>
                                                    )}
                                                  </React.Fragment>
                                                ))}
                                                {engineJobs.length === 0 && <tr><td colSpan={7} className="text-center text-muted">Nessun job</td></tr>}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                      </div>
                                      )}
                                    </div>
                                  </div>
                                    {eng.channel === 'POSTAL' && postalQueueHealth && (() => {
                                      const isStale = (postalQueueHealth.oldestCandidateAgeMinutes ?? 0) > 15;
                                      return (
                                        <div className={`card border shadow-sm ${isStale ? 'border-danger' : 'border-light'}`}>
                                          <div className="card-body p-3">
                                            <div className="d-flex align-items-center gap-3 mb-2">
                                              <div
                                                className="d-flex align-items-center justify-content-center rounded"
                                                style={{ width: 44, height: 44, flexShrink: 0, background: isStale ? '#fff' : '#6c757d', border: isStale ? '2px solid #dc3545' : undefined }}
                                              >
                                                <Clock size={22} className={isStale ? 'text-danger' : 'text-white'} />
                                              </div>
                                              <div>
                                                <div className="fw-bold text-dark">Verifica Stato POSTAL</div>
                                                <div className="text-muted small">Interrogazione periodica GlobalCom per lo stato di consegna (demone schedulato)</div>
                                              </div>
                                              {isStale && (
                                                <span className="badge bg-danger-subtle text-danger border border-danger-subtle ms-auto">
                                                  <AlertTriangle className="me-1" size={14} />In ritardo
                                                </span>
                                              )}
                                            </div>
                                            <div className="d-flex gap-3 text-center">
                                              <div>
                                                <div className="fw-bold text-primary">{postalQueueHealth.candidatesCount}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>In coda</div>
                                              </div>
                                              <div>
                                                <div className={`fw-bold ${isStale ? 'text-danger' : 'text-muted'}`}>
                                                  {postalQueueHealth.oldestCandidateAgeMinutes === null
                                                    ? '—'
                                                    : postalQueueHealth.oldestCandidateAgeMinutes >= 60
                                                      ? `${Math.floor(postalQueueHealth.oldestCandidateAgeMinutes / 60)}h ${postalQueueHealth.oldestCandidateAgeMinutes % 60}m`
                                                      : `${postalQueueHealth.oldestCandidateAgeMinutes} min`}
                                                </div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Più vecchio in attesa da</div>
                                              </div>
                                              <div>
                                                <div className="fw-bold text-success">{postalQueueHealth.verifiedCount}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Verificato</div>
                                              </div>
                                              <div>
                                                <div className={`fw-bold ${postalQueueHealth.errorCount > 0 ? 'text-danger' : 'text-muted'}`}>{postalQueueHealth.errorCount}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Errore</div>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })()}
                                    {eng.channel === 'POSTAL' && posteQueueHealth && (() => {
                                      const h = posteQueueHealth;
                                      const paused = !!h.blockedUntil;
                                      const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                                      const status = !h.enabled ? 'Disattivata in Impostazioni'
                                        : paused ? `Poste limita le richieste: ripresa alle ${hhmm(h.blockedUntil!)}`
                                        : h.processing ? `In corso: un controllo ogni ${h.intervalSeconds} secondi circa`
                                        : 'In attesa del prossimo giro (ogni 5 minuti)';
                                      return (
                                        <div className={`card border shadow-sm ${paused ? 'border-warning' : 'border-light'}`}>
                                          <div className="card-body p-3">
                                            <div className="d-flex align-items-center gap-3 mb-2">
                                              <div className="d-flex align-items-center justify-content-center rounded" style={{ width: 44, height: 44, flexShrink: 0, background: paused ? '#fff' : '#8E6F1F', border: paused ? '2px solid #B45309' : undefined }}>
                                                <Truck size={22} className={paused ? 'text-warning' : 'text-white'} />
                                              </div>
                                              <div>
                                                <div className="fw-bold text-dark">Verifica su Poste</div>
                                                <div className="text-muted small">{status}{h.activeCampaignRuns > 0 ? ` — ${h.activeCampaignRuns} ${h.activeCampaignRuns === 1 ? 'campagna' : 'campagne'} in verifica manuale` : ''}</div>
                                              </div>
                                              {paused && (
                                                <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle ms-auto">
                                                  <Clock className="me-1" size={14} />In pausa
                                                </span>
                                              )}
                                            </div>
                                            <div className="d-flex flex-wrap gap-3 text-center">
                                              <div>
                                                <div className="fw-bold text-primary">{h.dueNow.toLocaleString('it-IT')}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Da controllare adesso</div>
                                              </div>
                                              <div>
                                                <div className="fw-bold text-dark">{h.pending.toLocaleString('it-IT')}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>In verifica</div>
                                              </div>
                                              <div>
                                                <div className="fw-bold text-success">{h.delivered.toLocaleString('it-IT')}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Consegnate</div>
                                              </div>
                                              <div>
                                                <div className="fw-bold text-warning-emphasis">{h.returned.toLocaleString('it-IT')}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Restituite</div>
                                              </div>
                                              <div>
                                                <div className="fw-bold text-muted">{h.gaveUp.toLocaleString('it-IT')}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Concluse (90 giorni)</div>
                                              </div>
                                              <div>
                                                <div className="fw-bold text-muted">{h.lastTickAt ? hhmm(h.lastTickAt) : '—'}</div>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Ultimo giro{h.lastTickAt ? ` (${h.lastTickChecks} controlli)` : ''}</div>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })()}
                                  </React.Fragment>
                                );
                              })}

                              {sendStageCounts && (() => {
                                  const sendMeta = getChannelMeta('SEND');
                                  return (
                                    <div className="card border shadow-sm border-light">
                                      <div className="card-body p-3">
                                        <div className="d-flex align-items-center gap-3 mb-2">
                                          <div
                                            className="d-flex align-items-center justify-content-center rounded"
                                            style={{ width: 44, height: 44, flexShrink: 0, background: '#fff', border: `2px solid ${sendMeta.color}` }}
                                          >
                                            <img
                                              src={sendMeta.logoUrl}
                                              alt={sendMeta.label}
                                              style={{ maxWidth: 36, maxHeight: 28, width: 'auto', height: 'auto', objectFit: 'contain', display: 'block' }}
                                            />
                                          </div>
                                          <div>
                                            <div className="fw-bold text-dark">{sendMeta.label}</div>
                                            <div className="text-muted small">Trasmissione notifiche alla piattaforma SEND — Notifiche Digitali (demone schedulato)</div>
                                          </div>
                                        </div>
                                    <div className="d-flex gap-3 text-center">
                                      <div>
                                        <div className="fw-bold text-info">{sendStageCounts.protocollato}</div>
                                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>Protocollato (da inviare)</div>
                                      </div>
                                      <div>
                                        <div className="fw-bold text-success">{sendStageCounts.inviato}</div>
                                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>Inviato</div>
                                      </div>
                                      <div>
                                        <div className={`fw-bold ${sendStageCounts.fallito > 0 ? 'text-danger' : 'text-muted'}`}>{sendStageCounts.fallito}</div>
                                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>Fallito</div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                            </div>
                          )}
                        </div>
                      )}

                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* VIEW: AUDIT LOGS */}
          {view === 'audit-logs' && <AuditLogsView />}
          {view === 'cerca-domicilio' && <CercaDomicilioView />}
          {view === 'template-dashboard' && <TemplateView />}
          {view === 'verifica-domicili' && <VerificaDomiciliView />}

          {/* VIEW: GUIDA */}
          {view === 'guida' && <GuidaView />}

          {/* VIEW: CAMPAIGN DETAIL */}
          {view === 'campaign-detail' && (
            <div>
              {/* Il ritorno all'elenco è il link «Lista Campagne» del titolo in alto. */}

              {loadingCampaignDetail && !campaign ? (
                <div className="text-center py-5">
                  <Loader2 className="icon-spin text-primary mb-2" size={24} />
                  <div>Caricamento dati campagna...</div>
                </div>
              ) : detailError ? (
                <div className="alert alert-danger"><AlertTriangle /> {detailError}</div>
              ) : campaign ? (
                  <>
                <div className="row g-3">
                    <div className="col-12">
                  {(() => {
                    // Testata + barra dell'esito: ogni segmento è un filtro della tabella destinatari.
                    type FilterKind = 'status' | 'delivery' | 'postalDelivery';
                    const currentFilter = (kind: FilterKind) => (kind === 'status' ? recipientsStatusFilter : kind === 'delivery' ? recipientsDeliveryStatusFilter : recipientsPostalDeliveryStatusFilter);
                    const toggleFilter = (kind: FilterKind, value: string) => () => {
                      const next = currentFilter(kind) === value ? '' : value;
                      if (kind === 'status') setRecipientsStatusFilter(next);
                      else if (kind === 'delivery') setRecipientsDeliveryStatusFilter(next);
                      else setRecipientsPostalDeliveryStatusFilter(next);
                      setRecipientsPageNum(1);
                      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                      document.getElementById('cd-recipients')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
                    };
                    const seg = (key: string, label: string, count: number, tone: OutcomeTone, kind: FilterKind, value: string, color?: string): OutcomeSegment => ({
                      key, label, count, tone, color, active: currentFilter(kind) === value, onSelect: toggleFilter(kind, value),
                    });
                    let segments: OutcomeSegment[];
                    let note: React.ReactNode = null;
                    if (campaign.channelType === 'POSTAL' && (recipientsFilterOptions?.deliveryStatuses ?? []).length > 0) {
                      // Stato Documento = esito legale (conteggi dal backend, stesso valore del filtro).
                      segments = (recipientsFilterOptions?.deliveryStatuses ?? [])
                        .filter((o): o is { value: string; count: number } => typeof o !== 'string')
                        .sort((a, b) => (POSTAL_LEGAL_OUTCOME_RANK[a.value] ?? 9) - (POSTAL_LEGAL_OUTCOME_RANK[b.value] ?? 9))
                        .map((o) => {
                          const meta = POSTAL_LEGAL_OUTCOME_META[o.value];
                          return seg(o.value, meta?.label ?? o.value, o.count, meta?.tone ?? 'muted', 'delivery', o.value, meta?.color ?? stableColorForKey(o.value));
                        });
                      const posteDelivered = (postalDeliveryStatusBreakdown ?? []).find((b) => b.status === 'ConsegnatoVerificaPoste')?.count ?? 0;
                      if (posteDelivered > 0) {
                        const active = recipientsPostalDeliveryStatusFilter === 'ConsegnatoVerificaPoste';
                        note = (
                          <>
                            {posteDelivered.toLocaleString('it-IT')} {posteDelivered === 1 ? 'notifica risulta consegnata' : 'notifiche risultano consegnate'} su Poste Italiane anche se GlobalCom non lo conferma.{' '}
                            <button type="button" className="btn btn-link btn-sm" aria-pressed={active} onClick={toggleFilter('postalDelivery', 'ConsegnatoVerificaPoste')}>
                              {active ? 'Mostra tutte' : 'Mostrale'}
                            </button>
                          </>
                        );
                      }
                    } else if (campaign.channelType === 'SEND' && sendStatusBreakdown) {
                      segments = sendStatusBreakdown.map((b) => b.status === null
                        ? seg('pending', 'In attesa', b.count, 'muted', 'delivery', PENDING_DELIVERY_STATUS_SENTINEL, '#adb5bd')
                        : b.status === 'FAILED'
                          ? seg('FAILED', 'Invio fallito', b.count, 'ko', 'status', 'failed')
                          : seg(b.status, SEND_STATUS_META[b.status]?.label ?? b.status, b.count, 'progress', 'delivery', b.status, SEND_STATUS_COLORS[b.status] ?? stableColorForKey(b.status)));
                    } else if (['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) && (recipientsFilterOptions?.statuses ?? []).length > 0) {
                      // Canali digitali: gli inviati si dividono in letti (documento scaricato) e non ancora letti.
                      const DIGITAL_RANK: Record<string, number> = { read: 0, sent: 1, queued: 2, processing: 3, pending: 4, pending_review: 5, skipped: 8, failed: 9 };
                      const DIGITAL_TONE: Record<string, OutcomeTone> = { read: 'ok', sent: 'progress', failed: 'ko', skipped: 'muted' };
                      segments = (recipientsFilterOptions?.statuses ?? [])
                        .map((o) => (typeof o === 'string' ? { value: o, count: 0 } : o))
                        .sort((a, b) => (DIGITAL_RANK[a.value] ?? 6) - (DIGITAL_RANK[b.value] ?? 6))
                        .map((o) => seg(o.value, o.value === 'read' ? 'Letti' : o.value === 'sent' ? 'Inviati, non ancora letti' : (STATUS_META[o.value]?.label ?? o.value), o.count, DIGITAL_TONE[o.value] ?? 'muted', 'status', o.value));
                    } else {
                      const sent = Math.max(0, campaign.sentCount);
                      const failed = Math.max(0, campaign.failedCount);
                      segments = [
                        seg('sent', 'Inviati', sent, 'ok', 'status', 'sent'),
                        seg('failed', 'Falliti', failed, 'ko', 'status', 'failed'),
                        seg('queued', 'In coda', Math.max(0, campaign.totalRecipients - sent - failed), 'muted', 'status', 'queued'),
                      ];
                    }
                    const figures: KeyFigure[] = [];
                    if (campaignCost && (campaign.channelType === 'SEND' || campaign.channelType === 'POSTAL')) {
                      const uncalculated = campaignCost.byChannel.reduce((sum, c) => sum + c.uncalculatedCount, 0);
                      figures.push({ label: 'Costo', value: formatEuroCents(campaignCost.totalCostCents), hint: uncalculated > 0 ? `${uncalculated.toLocaleString('it-IT')} non ancora calcolati` : null });
                    }
                    if (campaignCostSavings && campaignCostSavings.totalSavingCents > 0) {
                      const sendEstimated = (campaignCostSavings.sendEstimatedCount ?? 0) > 0;
                      figures.push(campaign.channelType === 'SEND'
                        ? { label: 'Risparmio vs cartaceo', value: formatEuroCents(campaignCostSavings.totalSavingCents), hint: sendEstimated ? 'stima su ultimi 100 invii cartacei' : 'media cartaceo campagna' }
                        : { label: 'Risparmio da dirottamento', value: formatEuroCents(campaignCostSavings.totalSavingCents), hint: 'stima' });
                    }
                    if (campaignPaymentTotal?.enabled) {
                      figures.push({ label: 'Importo pagoPA', value: formatEuroCents(campaignPaymentTotal.totalAmountCents), hint: `${campaignPaymentTotal.recipientsWithPaymentCount.toLocaleString('it-IT')} avvisi` });
                    }
                    // Canali digitali: la % di scaricati coincide con il segmento "Letti".
                    // SEND: il destinatario apre la notifica su SEND, non da ComunicaPA.
                    if (downloadCombinations && !['EMAIL', 'PEC', 'APP_IO', 'SEND'].includes(campaign.channelType)) {
                      const ok = downloadCombinations.filter((c) => c.sentSuccessfully);
                      const sentOk = ok.reduce((sum, c) => sum + c.count, 0);
                      const notDl = ok.find((c) => c.channels.length === 0)?.count ?? 0;
                      if (sentOk > 0) figures.push({ label: 'Documento scaricato', value: `${Math.round(((sentOk - notDl) / sentOk) * 100)}%`, hint: `${(sentOk - notDl).toLocaleString('it-IT')} su ${sentOk.toLocaleString('it-IT')} notificati` });
                    }
                    // Niente grafici in testata: Recapito Poste, download e canale effettivo
                    // sono in «Grafici di dettaglio» (prima erano doppioni a destra dell'esito).
                    return (
                      <CampaignSummary
                        title={campaign.name}
                        meta={
                          <>
                            <ChannelBadge channel={campaign.channelType} extra={campaign.channelType === 'POSTAL' ? postalBadgeExtra(campaign.channelConfig, postalProviders.find((p) => p.active)?.enabledServiceTypes) : (campaign.channelConfig?.['serviceName'] as string | undefined)} />
                            <StatusBadge status={campaign.status} />
                            {campaignIsLegalValue(campaign) && <span className="badge bg-primary d-inline-flex align-items-center gap-1"><ShieldCheck size={14} />Valore legale</span>}
                            {campaign.isTest && <span className="badge bg-warning text-dark">TEST</span>}
                            <span>Creata da {campaign.createdByDisplayName || campaign.createdBy} il {new Date(campaign.createdAt).toLocaleDateString('it-IT')}</span>
                          </>
                        }
                        total={campaign.totalRecipients}
                        totalLabel={campaign.totalRecipients === 1 ? 'destinatario' : 'destinatari'}
                        segments={segments}
                        note={note}
                        figures={figures}
                      />
                    );
                  })()}
                    {campaign.status === 'draft' && (
                      <div className="card shadow-sm mb-4">
                        <div className="card-body text-center py-4">
                          <p className="text-muted small mb-3">
                            Il caricamento destinatari (con tutte le validazioni su formato CF, email e vincoli App IO)
                            avviene solo dal wizard guidato.
                          </p>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => { navigate({ view: 'invio-massivo-wizard', draftId: campaign.id }); }}
                          >
                            <Pencil className="me-1" /> Riprendi wizard campagna
                          </button>
                        </div>
                      </div>
                    )}

                    {pendingPecReview.length > 0 && (
                      <div className="card shadow-sm mb-4 border-warning">
                        <div className="card-header bg-warning-subtle py-3 border-bottom">
                          <h3 className="h6 mb-0 fw-bold text-dark">
                            <AlertTriangle className="me-2" />PEC difformi da verificare ({pendingPecReview.length})
                            {guidaLink('alcuni-destinatari-sono-pec-da-verificare')}
                          </h3>
                          <p className="small text-muted mb-0 mt-1">
                            Registro Imprese ha trovato una PEC diversa da quella già su file — invio bloccato finché non decidi quale usare.
                          </p>
                        </div>
                        <div className="table-responsive">
                          <table className="table table-sm mb-0 align-middle">
                            <thead>
                              <tr>
                                <th>Nominativo</th>
                                <th>Codice Fiscale</th>
                                <th>PEC su file</th>
                                <th>PEC trovata (Registro Imprese)</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {pendingPecReview.map((r) => (
                                <tr key={r.recipientId}>
                                  <td>{r.fullName || '—'}</td>
                                  <td>{r.codiceFiscale}</td>
                                  <td className="small">{r.pecOriginale || '—'}</td>
                                  <td className="small">{r.pecTrovata || '—'}</td>
                                  <td className="text-nowrap">
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-secondary me-2"
                                      disabled={pecReviewResolving === r.recipientId}
                                      onClick={() => handleResolvePecReview(campaign.id, r.recipientId, false)}
                                    >
                                      Mantieni PEC su file
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-primary"
                                      disabled={pecReviewResolving === r.recipientId}
                                      onClick={() => handleResolvePecReview(campaign.id, r.recipientId, true)}
                                    >
                                      Usa PEC trovata
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {resendLatestJob && resendLatestJob.sourceCampaignId === campaign.id && (
                      <div className={`alert ${resendLatestJob.status === 'failed' ? 'alert-danger' : 'alert-info'} d-flex align-items-center flex-wrap gap-2 py-2 mb-3`}>
                        <RotateCcw size={16} className="flex-shrink-0" />
                        <span className="small">
                          {resendLatestJob.status === 'processing' && `Verifica per il reinvio in corso: ${resendLatestJob.done} di ${resendLatestJob.total} destinatari.`}
                          {resendLatestJob.status === 'done' && (resendLatestJob.createdCampaignIds.length > 0
                            ? `Reinvio preparato: bozza «${resendLatestJob.newCampaignName}» creata.`
                            : `Verifica per il reinvio conclusa su ${resendLatestJob.total} destinatari: rivedi gli esiti e crea la bozza.`)}
                          {resendLatestJob.status === 'failed' && (resendLatestJob.errorMessage ?? 'Verifica per il reinvio non riuscita.')}
                        </span>
                        <button type="button" className="btn btn-sm btn-outline-primary ms-auto" onClick={() => { navigate({ view: 'reinvio-esito', resendJobId: resendLatestJob.id }); }}>
                          Apri verifica
                        </button>
                      </div>
                    )}

                    {resendJobHistory.length > 0 && resendJobHistory[0]!.sourceCampaignId === campaign.id && (
                      <div className="small text-muted mb-3 d-flex flex-wrap align-items-center gap-2">
                        <span>Verifiche di reinvio precedenti:</span>
                        {resendJobHistory.map((j) => (
                          <button key={j.id} type="button" className="btn btn-link btn-sm p-0" onClick={() => { navigate({ view: 'reinvio-esito', resendJobId: j.id }); }}>
                            {new Date(j.createdAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}
                            {' · '}{RESEND_JOB_STATUS_LABELS[j.status]}
                            {j.createdCampaignIds.length > 0 && ` · ${j.createdCampaignIds.length === 1 ? '1 bozza' : `${j.createdCampaignIds.length} bozze`}`}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="card shadow-sm" id="cd-recipients">
                        <div className="card-header bg-white py-3 border-bottom">
                          <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
                          <h3 className="h6 mb-0 fw-bold text-dark d-flex align-items-center">
                            <Users size={18} className="me-2" />Destinatari Caricati ({recipientsPage?.total ?? campaign.totalRecipients})
                          </h3>
                          {/* Azioni a destra del titolo: Reinvia filtrati in vista, il resto nei
                              menu Azioni ed Esporta (una voce per bottone di prima). */}
                          {(() => {
                            const hasRecipients = (campaign?.totalRecipients ?? 0) > 0;
                            const ch = campaign.channelType;
                            const canOcr = ['SEND', 'POSTAL', 'PEC'].includes(ch) && !!maggioliSummary;
                            const canPostalReset = hasRecipients && ch === 'POSTAL';
                            const canPosteCheck = hasRecipients && ch === 'POSTAL' && isPosteTrackableService(campaign.channelConfig?.postalServiceType) && (postalStatusBreakdown ?? []).some(b => b.status === 'NonConsegnato' && b.count > 0);
                            const posteRunning = !!posteRun?.running && posteRun.campaignId === campaign.id;
                            const canDlReport = hasRecipients && ch !== 'SEND' && ch !== 'POSTAL';
                            const canStateReport = hasRecipients && (ch === 'SEND' || ch === 'POSTAL');
                            const exportState = (mode: 'attuale' | 'storico') => (ch === 'SEND' ? handleExportSendReport(mode) : handleExportPostalReport(mode));
                            const canMaggioli = ['SEND', 'POSTAL', 'PEC'].includes(ch) && !!maggioliSummary && (maggioliSummary.notifiche + maggioliSummary.mancate) > 0;
                            const maggioliTitle = maggioliSummary ? `Tracciati Sicr@Web (Service Maggioli), chiave = OCR nell'External ID.${maggioliSummary.senzaOcr > 0 ? ` ${maggioliSummary.senzaOcr} esiti esclusi per OCR mancante o troppo corto.` : ''}${maggioliSummary.nonEsportabili > 0 ? ` ${maggioliSummary.nonEsportabili} ancora senza esito definitivo.` : ''}` : undefined;
                            return (
                              <div className="d-flex align-items-center flex-wrap gap-2">
                              {campaign.status !== 'draft' && campaign.canReadAttachments !== false && (recipientsPage?.total ?? 0) > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-primary d-inline-flex align-items-center text-nowrap"
                                  disabled={resendStarting}
                                  title="Riverifica su ANPR e Registro Imprese i destinatari filtrati e prepara una nuova campagna con gli indirizzi aggiornati e gli stessi documenti"
                                  onClick={() => void handleStartResend()}
                                >
                                  {resendStarting ? <Loader2 className="me-1 icon-spin" size={14} /> : <RotateCcw className="me-1" size={14} />}
                                  Reinvia filtrati ({recipientsPage?.total ?? 0})
                                </button>
                              )}
                              {posteRunning && (
                                <button
                                  className="btn btn-sm d-inline-flex align-items-center text-nowrap btn-outline-success"
                                  disabled={!!posteRun?.running && posteRun.campaignId === campaign.id}
                                  onClick={handlePosteCheckCampaign}
                                  title={posteRun?.running && posteRun.campaignId === campaign.id
                                    ? (posteRun.blockedUntil
                                        ? `Verifica su Poste in corso: ${posteRun.done} di ${posteRun.total} controllate. Poste sta limitando le richieste: ripresa automatica alle ${new Date(posteRun.blockedUntil).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`
                                        : `Verifica su Poste in corso: ${posteRun.done} di ${posteRun.total} controllate, ${posteRun.delivered} consegnate e ${posteRun.returned} restituite finora.`)
                                    : 'Controlla subito sul tracking di Poste Italiane le raccomandate che GlobalCom dà come Non consegnate (il postino può aver consegnato in un secondo passaggio). Lanciabile a qualsiasi ora, oltre al controllo automatico giornaliero.'}
                                >
                                  {posteRun?.running && posteRun.campaignId === campaign.id ? <Loader2 className="icon-spin me-1" size={14} /> : <Truck className="me-1" size={14} />}
                                  {posteRun?.running && posteRun.campaignId === campaign.id
                                    ? (posteRun.blockedUntil
                                        ? `Poste ${posteRun.done}/${posteRun.total} · pausa fino ${new Date(posteRun.blockedUntil).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
                                        : `Poste ${posteRun.done}/${posteRun.total}${posteRun.etaSeconds ? ` · ~${posteRun.etaSeconds >= 3600 ? `${Math.floor(posteRun.etaSeconds / 3600)}h${String(Math.round((posteRun.etaSeconds % 3600) / 60)).padStart(2, '0')}` : `${Math.max(1, Math.round(posteRun.etaSeconds / 60))} min`}` : ''}`)
                                    : 'Verifica su Poste'}
                                </button>
                              )}
                              {(canOcr || canPostalReset || (canPosteCheck && !posteRunning)) && (
                                <ToolbarMenu label="Azioni">
                                  {canOcr && maggioliSummary && (
                                    <button
                                      type="button"
                                      className="cd-menu-item"
                                      onClick={() => { resetOcrImport(); setOcrImportOpen(true); }}
                                      title={maggioliSummary.ocrMancanti > 0
                                        ? `${maggioliSummary.ocrMancanti} destinatari senza OCR: abbinalo da un CSV con codice fiscale/P.IVA e OCR`
                                        : 'Tutti i destinatari hanno l\'OCR: da un CSV con codice fiscale/P.IVA e OCR puoi sostituire quelli diversi'}
                                    >
                                      <Upload size={14} />Abbina OCR da CSV
                                    </button>
                                  )}
                                  {canPostalReset && (
                                    <button
                                      type="button"
                                      className="cd-menu-item"
                                      disabled={postalErrorsResetting}
                                      onClick={handleResetPostalErrorsForRecheck}
                                      title="Resetta le raccomandate in Errore che hai già corretto a mano su GlobalCom, così il ricontrollo automatico (ogni minuto) le ripesca da sole — salta quelle mai davvero arrivate a GlobalCom, per quelle serve un vero reinvio dal Dettaglio Notifica"
                                    >
                                      {postalErrorsResetting ? <Loader2 className="icon-spin" size={14} /> : <RefreshCw size={14} />}Riattiva errori GlobalCom
                                    </button>
                                  )}
                                  {canPosteCheck && !posteRunning && (
                                    <button
                                      type="button"
                                      className="cd-menu-item"
                                      onClick={handlePosteCheckCampaign}
                                      title="Controlla subito sul tracking di Poste Italiane le raccomandate che GlobalCom dà come Non consegnate (il postino può aver consegnato in un secondo passaggio). Lanciabile a qualsiasi ora, oltre al controllo automatico giornaliero."
                                    >
                                      <Truck size={14} />Verifica su Poste
                                    </button>
                                  )}
                                </ToolbarMenu>
                              )}
                              {(canDlReport || canStateReport || canMaggioli) && (
                                <ToolbarMenu label={<><Download size={14} className="me-1" aria-hidden="true" />Esporta</>}>
                                  {canDlReport && (
                                    <button type="button" className="cd-menu-item" onClick={handleExportDownloadReport}>
                                      <FileSpreadsheet size={14} />Report download (CSV)
                                    </button>
                                  )}
                                  {canStateReport && (
                                    <>
                                      <button type="button" className="cd-menu-item" onClick={() => exportState('attuale')}>
                                        <FileSpreadsheet size={14} />Stato attuale (CSV)
                                      </button>
                                      <button type="button" className="cd-menu-item" onClick={() => exportState('storico')}>
                                        <History size={14} />Storico completo (CSV)
                                      </button>
                                    </>
                                  )}
                                  {canMaggioli && maggioliSummary && (
                                    <>
                                      <button type="button" className="cd-menu-item" disabled={maggioliSummary.notifiche === 0} title={maggioliTitle} onClick={() => handleExportMaggioli('notifiche')}>
                                        <FileText size={14} />Maggioli: Notifiche ({maggioliSummary.notifiche})
                                      </button>
                                      <button type="button" className="cd-menu-item" disabled={maggioliSummary.mancate === 0} title={maggioliTitle} onClick={() => handleExportMaggioli('mancate')}>
                                        <FileText size={14} />Maggioli: Mancate ({maggioliSummary.mancate})
                                      </button>
                                    </>
                                  )}
                                </ToolbarMenu>
                              )}
                              <button
                                className="btn btn-sm d-inline-flex align-items-center text-nowrap btn-outline-secondary"
                                onClick={() => {
                                  fetchCampaignDetail(campaign.id);
                                  fetchRecipientsPage(campaign.id);
                                }}
                                title="Aggiorna esiti"
                                aria-label="Aggiorna esiti"
                              >
                                <RefreshCw size={14} />
                              </button>
                              </div>
                            );
                          })()}
                          </div>
                            {/* Ricerca, Filtri e filtri rapidi (cambiano le righe della tabella). */}
                            <div>
                              <div className="d-flex align-items-center flex-wrap gap-2">
                              <input
                                type="text"
                                className="form-control form-control-sm"
                                style={{ flex: '1 1 260px', width: 'auto', maxWidth: 420 }}
                                placeholder="Cerca per nominativo, CF, OCR o raccomandata..."
                                value={recipientsSearch}
                                onChange={(e) => { setRecipientsSearch(e.target.value); setRecipientsPageNum(1); }}
                              />
                              <button
                                type="button"
                                className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${recipientsFiltersPanelOpen ? 'btn-secondary' : 'btn-outline-secondary'}`}
                                ref={recipientsFiltersBtnRef}
                                aria-expanded={recipientsFiltersPanelOpen}
                                onClick={() => setRecipientsFiltersPanelOpen((o) => !o)}
                              >
                                <Filter className="me-1" size={14} />Filtri
                                {recipientsActiveFilterCount > 0 && (
                                  <span className="badge bg-primary rounded-pill ms-1">{recipientsActiveFilterCount}</span>
                                )}
                              </button>
                              {recipientsActiveFilterCount > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-sm d-inline-flex align-items-center text-nowrap btn-outline-danger"
                                  onClick={handleResetRecipientFilters}
                                >
                                  <X className="me-1" size={14} />Reset filtri
                                </button>
                              )}
                              {/* Filtri rapidi accanto a Filtri: cambiano le righe come il pannello. */}
                              {campaign.channelType === 'POSTAL' && (() => {
                                // Filtro rapido: GlobalCom "Non consegnato" ma consegnato secondo
                                // il tracking Poste (bucket ConsegnatoVerificaPoste del filtro
                                // Stato consegna, conteggio dalle opzioni filtro del backend).
                                const opt = (recipientsFilterOptions?.postalDeliveryStatuses ?? []).find((o) => typeof o !== 'string' && o.value === 'ConsegnatoVerificaPoste');
                                const count = opt && typeof opt !== 'string' ? opt.count : 0;
                                const active = recipientsPostalDeliveryStatusFilter === 'ConsegnatoVerificaPoste';
                                if (count === 0 && !active) return null;
                                return (
                                  <button
                                    type="button"
                                    className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${active ? 'btn-success' : 'btn-outline-success'}`}
                                    aria-pressed={active}
                                    title="Mostra solo le notifiche che GlobalCom dà come Non consegnate ma che risultano consegnate sul tracking Poste"
                                    onClick={() => {
                                      // Nessuna fetch esplicita: l'useEffect dei filtri ricarica
                                      // già a ogni cambio (stesso pattern delle checkbox Tipo invio).
                                      setRecipientsPostalDeliveryStatusFilter(active ? '' : 'ConsegnatoVerificaPoste');
                                      setRecipientsPageNum(1);
                                    }}
                                  >
                                    <CheckCircle2 className="me-1" size={14} />Discrepanze GlobalCom/Poste ({count})
                                  </button>
                                );
                              })()}
                              {campaign.channelType === 'POSTAL' && (() => {
                                // Filtro rapido "Controllati su Poste": almeno una risposta valida
                                // dal tracking, con o senza discrepanza (tag posteChecked).
                                const count = recipientsFilterOptions?.posteCheckedCount ?? 0;
                                const active = recipientsTagsFilter.includes('posteChecked');
                                if (count === 0 && !active) return null;
                                return (
                                  <button
                                    type="button"
                                    className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${active ? 'btn-info' : 'btn-outline-info'}`}
                                    aria-pressed={active}
                                    title="Mostra solo le notifiche già verificate sul tracking Poste (almeno una risposta valida), con o senza discrepanza con GlobalCom"
                                    onClick={() => {
                                      setRecipientsTagsFilter((prev) => (active ? prev.filter((t) => t !== 'posteChecked') : [...prev, 'posteChecked']));
                                      setRecipientsPageNum(1);
                                    }}
                                  >
                                    <Truck className="me-1" size={14} />Controllati su Poste ({count})
                                  </button>
                                );
                              })()}
                              {(() => {
                                // Rimandati = reinvio partito davvero in un'altra campagna (non bozza, non prova).
                                const count = recipientsFilterOptions?.resentCount ?? 0;
                                if (count === 0 && !recipientsResentFilter) return null;
                                const toggle = (v: 'yes' | 'no') => {
                                  setRecipientsResentFilter((prev) => (prev === v ? '' : v));
                                  setRecipientsPageNum(1);
                                };
                                return (
                                  <>
                                    <button
                                      type="button"
                                      className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${recipientsResentFilter === 'yes' ? 'btn-primary' : 'btn-outline-primary'}`}
                                      aria-pressed={recipientsResentFilter === 'yes'}
                                      title="Mostra solo i destinatari già rimandati con una campagna di reinvio partita"
                                      onClick={() => toggle('yes')}
                                    >
                                      <RotateCcw className="me-1" size={14} />Rimandati ({count})
                                    </button>
                                    <button
                                      type="button"
                                      className={`btn btn-sm d-inline-flex align-items-center text-nowrap ${recipientsResentFilter === 'no' ? 'btn-secondary' : 'btn-outline-secondary'}`}
                                      aria-pressed={recipientsResentFilter === 'no'}
                                      title="Nasconde i destinatari già rimandati"
                                      onClick={() => toggle('no')}
                                    >
                                      Escludi rimandati
                                    </button>
                                  </>
                                );
                              })()}
                              </div>
                            </div>
                        </div>
                      {recipientsFiltersPanelOpen && (
                        <div className="px-3 pt-2 pb-3 border-bottom bg-white">
                          <div
                            ref={recipientsFiltersBoxRef}
                            className="rounded border p-3"
                            style={{ position: 'relative', background: '#f4f7fb', boxShadow: 'inset 4px 0 0 var(--bs-primary, #0066cc)' }}
                          >
                          {recipientsFiltersCaretLeft != null && (
                            <span
                              aria-hidden="true"
                              style={{
                                position: 'absolute',
                                top: -7,
                                left: recipientsFiltersCaretLeft - 6,
                                width: 12,
                                height: 12,
                                background: '#f4f7fb',
                                borderTop: '1px solid var(--bs-border-color, #dee2e6)',
                                borderLeft: '1px solid var(--bs-border-color, #dee2e6)',
                                transform: 'rotate(45deg)',
                              }}
                            />
                          )}
                          <div className="d-flex align-items-end flex-nowrap gap-2">
                          {(() => {
                            const getSortedFilterOptions = (
                              rawList: Array<string | { value: string; count: number }> | undefined,
                              getLabel: (val: string) => string,
                            ): Array<{ value: string; label: string; count?: number }> => {
                              if (!rawList) return [];
                              return rawList
                                .map((item) => {
                                  const value = typeof item === 'string' ? item : item.value;
                                  const count = typeof item === 'object' ? item.count : undefined;
                                  const label = getLabel(value);
                                  return { value, label, count };
                                })
                                .sort((a, b) => a.label.localeCompare(b.label, 'it', { sensitivity: 'base' }));
                            };

                            const statusOptions = getSortedFilterOptions(
                              recipientsFilterOptions?.statuses,
                              // SEND: stati derivati (Protocollata / Richiesta inviata / Depositata), contati dal backend.
                              (s) => SEND_RECIPIENT_STATUS_META[s]?.label ?? STATUS_META[s]?.label ?? s,
                            );

                            const deliveryStatusOptions = getSortedFilterOptions(
                              recipientsFilterOptions?.deliveryStatuses,
                              (s) => s === PENDING_DELIVERY_STATUS_SENTINEL
                                ? (campaign.channelType === 'SEND' ? 'In attesa' : 'In corso')
                                : campaign.channelType === 'POSTAL'
                                  ? (POSTAL_LEGAL_OUTCOME_META[s]?.label ?? s)
                                  : ((campaign.channelType === 'SEND' ? SEND_STATUS_META[s]?.label : POSTAL_STATUS_META[s]?.label) ?? s),
                            );

                            const postalDeliveryStatusOptions = getSortedFilterOptions(
                              recipientsFilterOptions?.postalDeliveryStatuses,
                              (s) => s === POSTAL_DELIVERY_PENDING_SENTINEL ? 'In corso' : (POSTAL_DELIVERY_STATUS_META[s]?.label ?? s),
                            );

                            return (
                              <>
                                <div style={{ flex: '1 1 0', minWidth: 0 }}>
                                  <label className="form-label small text-muted mb-1" htmlFor="rf-status">Stato notifica</label>
                                  <select
                                    className="form-select form-select-sm"
                                    id="rf-status"
                                    value={recipientsStatusFilter}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setRecipientsStatusFilter(val);
                                      setRecipientsPageNum(1);
                                      if (selectedCampaignId) {
                                        fetchRecipientsPage(selectedCampaignId, 1, recipientsSearch, val, recipientsDeliveryStatusFilter, recipientsTagsFilter, recipientsDownloadFilter, recipientsPostalDeliveryStatusFilter, recipientsSortBy, recipientsSortDir);
                                      }
                                    }}
                                  >
                                    <option value="">Tutti</option>
                                    {statusOptions.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}{opt.count != null ? ` (${opt.count})` : ''}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                {(campaign.channelType === 'SEND' || campaign.channelType === 'POSTAL') && (
                                  <div style={{ flex: '1 1 0', minWidth: 0 }}>
                                    <label className="form-label small text-muted mb-1" htmlFor="rf-postal-status">Stato documento</label>
                                    <select
                                      className="form-select form-select-sm"
                                      id="rf-postal-status"
                                      value={recipientsDeliveryStatusFilter}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setRecipientsDeliveryStatusFilter(val);
                                        setRecipientsPageNum(1);
                                        if (selectedCampaignId) {
                                          fetchRecipientsPage(selectedCampaignId, 1, recipientsSearch, recipientsStatusFilter, val, recipientsTagsFilter, recipientsDownloadFilter, recipientsPostalDeliveryStatusFilter, recipientsSortBy, recipientsSortDir);
                                        }
                                      }}
                                    >
                                      <option value="">Tutti</option>
                                      {deliveryStatusOptions.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}{opt.count != null ? ` (${opt.count})` : ''}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                                {campaign.channelType === 'POSTAL' && postalDeliveryStatusOptions.length > 0 && (
                                  <div style={{ flex: '1 1 0', minWidth: 0 }}>
                                    <label className="form-label small text-muted mb-1" htmlFor="rf-postal-delivery">Recapito Poste</label>
                                    <select
                                      className="form-select form-select-sm"
                                      id="rf-postal-delivery"
                                      value={recipientsPostalDeliveryStatusFilter}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setRecipientsPostalDeliveryStatusFilter(val);
                                        setRecipientsPageNum(1);
                                        if (selectedCampaignId) {
                                          fetchRecipientsPage(selectedCampaignId, 1, recipientsSearch, recipientsStatusFilter, recipientsDeliveryStatusFilter, recipientsTagsFilter, recipientsDownloadFilter, val, recipientsSortBy, recipientsSortDir);
                                        }
                                      }}
                                    >
                                      <option value="">Tutti</option>
                                      {postalDeliveryStatusOptions.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}{opt.count != null ? ` (${opt.count})` : ''}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                          {campaign.channelType !== 'SEND' && (() => {
                            const tagOptions: Array<{ id: string; label: string }> = [
                              { id: 'diverted', label: 'Dirottato domicilio digitale' },
                              { id: 'primary', label: getChannelMeta(campaign.channelType).label },
                              // Anche per campagne canale primario App IO: un destinatario dirottato
                              // da INAD riceve App IO come tentativo SEPARATO in parallelo alla PEC
                              // (vedi notification.processor.ts, isPrimaryAppIoDivertedToPec) — non
                              // più un caso ridondante da escludere.
                              { id: 'appio', label: 'App IO (co-consegna)' },
                              ...(campaign.channelType === 'POSTAL' ? [{ id: 'posteChecked', label: 'Controllati su Poste' }] : []),
                            ];
                            const selectedTagLabels = tagOptions.filter((o) => recipientsTagsFilter.includes(o.id)).map((o) => o.label);
                            const tagsSummary = selectedTagLabels.length === 0
                              ? 'Tutti'
                              : selectedTagLabels.length === 1 ? selectedTagLabels[0] : `${selectedTagLabels.length} selezionati`;
                            return (
                              <div ref={recipientsTagsMenuRef} style={{ position: 'relative', flex: '1 1 0', minWidth: 0 }}>
                                <label className="form-label small text-muted mb-1" htmlFor="rf-tags">Tipo invio</label>
                                <button
                                  type="button"
                                  className="form-control form-control-sm text-start text-truncate"
                                  style={{ width: '100%', position: 'relative', paddingRight: 28 }}
                                  aria-haspopup="listbox"
                                  aria-expanded={recipientsTagsMenuOpen}
                                  id="rf-tags"
                                  title={selectedTagLabels.join(', ') || 'Tutti'}
                                  onClick={() => setRecipientsTagsMenuOpen((o) => !o)}
                                >
                                  {tagsSummary}
                                  <ChevronDown size={14} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)' }} />
                                </button>
                                {recipientsTagsMenuOpen && (
                                  <div
                                    className="bg-white border rounded shadow-sm p-2"
                                    style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 1050, minWidth: 240 }}
                                  >
                                    {tagOptions.map((opt) => (
                                      <div className="form-check py-1" key={opt.id}>
                                        <input
                                          type="checkbox"
                                          className="form-check-input"
                                          id={`recipients-tag-${opt.id}`}
                                          checked={recipientsTagsFilter.includes(opt.id)}
                                          onChange={(e) => {
                                            setRecipientsTagsFilter((prev) =>
                                              e.target.checked ? [...prev, opt.id] : prev.filter((t) => t !== opt.id),
                                            );
                                            setRecipientsPageNum(1);
                                          }}
                                        />
                                        <label className="form-check-label small" htmlFor={`recipients-tag-${opt.id}`}>{opt.label}</label>
                                      </div>
                                    ))}
                                    {recipientsTagsFilter.length > 0 && (
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-link p-0 mt-1"
                                        onClick={() => { setRecipientsTagsFilter([]); setRecipientsPageNum(1); }}
                                      >
                                        Azzera
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                          {/* Canali digitali: "con download" coincide con lo stato Letto (filtro Stato notifica). */}
                          {!['EMAIL', 'PEC', 'APP_IO', 'SEND'].includes(campaign.channelType) && (
                          <div style={{ flex: '1 1 0', minWidth: 0 }}>
                            <label className="form-label small text-muted mb-1" htmlFor="rf-download">Download</label>
                            <select
                              className="form-select form-select-sm"
                              id="rf-download"
                              value={recipientsDownloadFilter}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRecipientsDownloadFilter(val);
                                setRecipientsPageNum(1);
                                if (selectedCampaignId) {
                                  fetchRecipientsPage(selectedCampaignId, 1, recipientsSearch, recipientsStatusFilter, recipientsDeliveryStatusFilter, recipientsTagsFilter, val, recipientsPostalDeliveryStatusFilter, recipientsSortBy, recipientsSortDir);
                                }
                              }}
                            >
                              <option value="">Tutti</option>
                              <option value="yes">Con download</option>
                              <option value="no">Senza download</option>
                            </select>
                          </div>
                          )}
                          {recipientsFilterOptions?.downloadChannelCombos && recipientsFilterOptions.downloadChannelCombos.length > 0 && (
                            <div style={{ flex: '1 1 0', minWidth: 0 }}>
                              <label className="form-label small text-muted mb-1" htmlFor="rf-download-channel">Canale download</label>
                              <select
                                className="form-select form-select-sm"
                                id="rf-download-channel"
                                value={recipientsDownloadChannelFilter}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setRecipientsDownloadChannelFilter(val);
                                  setRecipientsPageNum(1);
                                  if (selectedCampaignId) {
                                    fetchRecipientsPage(selectedCampaignId, 1, recipientsSearch, recipientsStatusFilter, recipientsDeliveryStatusFilter, recipientsTagsFilter, recipientsDownloadFilter, recipientsPostalDeliveryStatusFilter, recipientsSortBy, recipientsSortDir, val);
                                  }
                                }}
                              >
                                <option value="">Tutti</option>
                                {recipientsFilterOptions.downloadChannelCombos.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.value === '__DOWNLOAD_NONE__' ? 'Non scaricato' : opt.value.split('+').map((ch) => channelLabel(ch)).join(' + ')} ({opt.count})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          </div>
                          </div>
                        </div>
                      )}
                      <div className="card-body p-0">
                        {!recipientsPage || recipientsPage.items.length === 0 ? (
                          <div className="text-center py-5 text-muted">Nessun destinatario associato a questa campagna.</div>
                        ) : (() => {
                          const hasCost = (campaignCost?.totalCostCents ?? 0) > 0;
                          return (
                          <>
                            <div className="table-responsive" style={{ maxHeight: 'max(420px, calc(100vh - 260px))', overflowY: 'auto' }}>
                              <table className="table table-sm table-striped table-hover align-middle mb-0" style={{ fontSize: '0.8rem' }}>
                                <thead className="table-light sticky-top">
                                  <tr>
                                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('alphabetical')}>
                                      <div className="d-inline-flex align-items-center gap-1">
                                        <span>Destinatario</span>
                                        {recipientsSortBy === 'alphabetical' ? (
                                          recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                        ) : (
                                          <ArrowUpDown size={12} className="text-muted opacity-50" />
                                        )}
                                      </div>
                                    </th>
                                    {/* SEND: niente colonna recapiti. Email/PEC del CSV non vanno nella richiesta a SEND,
                                        che sceglie da sé il domicilio digitale (INAD, registri, piattaforma): si vede nel Percorso del dettaglio. */}
                                    {campaign.channelType !== 'SEND' && (
                                      <th>{campaign.channelType === 'POSTAL' ? 'Domicilio digitale' : 'Contatti'}</th>
                                    )}
                                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('status')}>
                                      <div className="d-inline-flex align-items-center gap-1">
                                        <span>Stato Notifica</span>
                                        {recipientsSortBy === 'status' ? (
                                          recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                        ) : (
                                          <ArrowUpDown size={12} className="text-muted opacity-50" />
                                        )}
                                      </div>
                                    </th>
                                    {['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) && (
                                      <>
                                        <th>Inviato il</th>
                                        <th>Letto il</th>
                                        <th className="text-center">Tentativi</th>
                                        <th>Errore</th>
                                      </>
                                    )}
                                    {campaign.channelType === 'SEND' ? (
                                       <>
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('iun')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>IUN</span>
                                             {recipientsSortBy === 'iun' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('protocol')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>Protocollo</span>
                                             {recipientsSortBy === 'protocol' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('sendStatus')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>Stato SEND</span>
                                             {recipientsSortBy === 'sendStatus' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         <th title={SEND_ENTITY_DATE_HEADER_TITLE}>Notificata per l'ente</th>
                                         <th title={RECIPIENT_DATE_HEADER_TITLE}>Notificata per il destinatario{guidaLink(GUIDA_DATE_TERMINI)}</th>
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} title={SEND_STATUS_SINCE_TITLE} onClick={() => handleSortRecipients('updatedAt')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>Stato SEND dal</span>
                                             {recipientsSortBy === 'updatedAt' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         {hasCost && (
                                           <th className="text-end" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('cost')}>
                                             <div className="d-inline-flex align-items-center justify-content-end gap-1">
                                               <span>Costo Notifica</span>
                                               {recipientsSortBy === 'cost' ? (
                                                 recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                               ) : (
                                                 <ArrowUpDown size={12} className="text-muted opacity-50" />
                                               )}
                                             </div>
                                           </th>
                                         )}
                                       </>
                                     ) : campaign.channelType === 'POSTAL' ? (
                                       <>
                                         {campaign.channelConfig?.['protocolla'] && (
                                           <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('protocol')}>
                                             <div className="d-inline-flex align-items-center gap-1">
                                               <span>Protocollo</span>
                                               {recipientsSortBy === 'protocol' ? (
                                                 recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                               ) : (
                                                 <ArrowUpDown size={12} className="text-muted opacity-50" />
                                               )}
                                             </div>
                                           </th>
                                         )}
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('postalStatus')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>Stato Documento</span>
                                             {recipientsSortBy === 'postalStatus' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         <th title={RECIPIENT_DATE_HEADER_TITLE}>Notificata per il destinatario{guidaLink(GUIDA_DATE_TERMINI)}</th>
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('postalDeliveryStatus')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>Recapito Poste</span>
                                             {recipientsSortBy === 'postalDeliveryStatus' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('updatedAt')}>
                                           <div className="d-inline-flex align-items-center gap-1">
                                             <span>Aggiornato il</span>
                                             {recipientsSortBy === 'updatedAt' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         {((campaign.channelConfig?.attachments?.length ?? 0) > 0) && (
                                           <th className="text-center" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('download')}>
                                             <div className="d-inline-flex align-items-center justify-content-center gap-1">
                                               <span>Download</span>
                                               {recipientsSortBy === 'download' ? (
                                                 recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                               ) : (
                                                 <ArrowUpDown size={12} className="text-muted opacity-50" />
                                               )}
                                             </div>
                                           </th>
                                         )}
                                         {hasCost && (
                                           <th className="text-end" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('cost')}>
                                             <div className="d-inline-flex align-items-center justify-content-end gap-1">
                                               <span>Costo Notifica</span>
                                               {recipientsSortBy === 'cost' ? (
                                                 recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                               ) : (
                                                 <ArrowUpDown size={12} className="text-muted opacity-50" />
                                               )}
                                             </div>
                                           </th>
                                         )}
                                       </>
                                     ) : (
                                       <>
                                         {campaign.channelConfig?.['protocolla'] && (
                                           <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('protocol')}>
                                             <div className="d-inline-flex align-items-center gap-1">
                                               <span>Protocollo</span>
                                               {recipientsSortBy === 'protocol' ? (
                                                 recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                               ) : (
                                                 <ArrowUpDown size={12} className="text-muted opacity-50" />
                                               )}
                                             </div>
                                           </th>
                                         )}
                                         <th className="text-center" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('download')}>
                                           <div className="d-inline-flex align-items-center justify-content-center gap-1">
                                             <span>Download</span>
                                             {recipientsSortBy === 'download' ? (
                                               recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                             ) : (
                                               <ArrowUpDown size={12} className="text-muted opacity-50" />
                                             )}
                                           </div>
                                         </th>
                                         {hasCost && (
                                           <th className="text-end" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSortRecipients('cost')}>
                                             <div className="d-inline-flex align-items-center justify-content-end gap-1">
                                               <span>Costo Notifica</span>
                                               {recipientsSortBy === 'cost' ? (
                                                 recipientsSortDir === 'ASC' ? <ArrowUp size={12} className="text-primary" /> : <ArrowDown size={12} className="text-primary" />
                                               ) : (
                                                 <ArrowUpDown size={12} className="text-muted opacity-50" />
                                               )}
                                             </div>
                                           </th>
                                         )}
                                       </>
                                     )}
                                   </tr>
                                </thead>
                                <tbody>
                                  {recipientsPage.items.map((r) => {
                                    const downloadCell = ((campaign.channelConfig?.attachments?.length ?? 0) > 0) ? (
                                      <td className="text-center fw-bold">
                                        {r.downloadCount ? (
                                          <span className="text-success">
                                            <ArrowDown className="me-1" /> {r.downloadCount}
                                          </span>
                                        ) : (
                                          <span className="text-muted">—</span>
                                        )}
                                      </td>
                                    ) : null;
                                    const costCell = hasCost ? (
                                      <td className="text-end fw-mono small text-nowrap">
                                        {r.costCents !== null && r.costCents !== undefined ? (
                                          <span className="fw-semibold text-dark">
                                            € {(r.costCents / 100).toFixed(2).replace('.', ',')}
                                          </span>
                                        ) : (
                                          <span className="text-muted">—</span>
                                        )}
                                      </td>
                                    ) : null;
                                    return (
                                    <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => openNotificationDetail(r.id)}>
                                      <td>
                                        <div className="fw-bold text-dark">{r.fullName || <span className="text-muted">N/D</span>}</div>
                                        <div className="small text-muted fw-mono">{r.codiceFiscale}</div>
                                      </td>
                                      {campaign.channelType !== 'SEND' && (
                                        <td>
                                          <div className="small d-flex flex-column gap-1">
                                            {r.email && <div><Mail className="me-1" /> {r.email}</div>}
                                            {r.pec && <div className="text-primary"><MailOpen className="me-1" /> {r.pec}</div>}
                                          </div>
                                        </td>
                                      )}
                                      <td>
                                        {/* Badge in colonna allineati a sinistra: con ms-1 inline il
                                            secondo andava a capo sfalsato e più alto (button). */}
                                        <div className="d-inline-flex flex-column align-items-start gap-1">
                                          <StatusBadge status={campaign.channelType === 'SEND' ? sendRecipientDisplayStatus(r) : ['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) && r.status === 'sent' && (r.downloadCount ?? 0) > 0 ? 'read' : r.status} />
                                          {r.signatureCheck?.valid === false && (
                                            <span className="badge bg-danger-subtle text-danger border border-danger-subtle" title={r.signatureCheck.reason ?? ''}>
                                              Firma non valida
                                            </span>
                                          )}
                                          {r.resentCampaign && (
                                            <button
                                              type="button"
                                              className="badge bg-primary border-0 d-inline-flex align-items-center"
                                              style={{ cursor: 'pointer', lineHeight: 1 }}
                                              title={`Rimandato nella campagna «${r.resentCampaign.name}»: clic per aprirla`}
                                              onClick={(e) => { e.stopPropagation(); navigate({ view: 'campaign-detail', campaignId: r.resentCampaign!.id }); }}
                                            >
                                              <RotateCcw className="me-1" size={12} aria-hidden="true" />Rimandato
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                      {['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) && (
                                        <>
                                          <td className="small text-muted text-nowrap">{r.sentAt ? new Date(r.sentAt).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                                          <td className="small text-nowrap">{r.firstReadAt ? new Date(r.firstReadAt).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : <span className="text-muted">—</span>}</td>
                                          <td className="small text-center">{r.attemptsCount ?? '—'}</td>
                                          <td className="small text-danger" style={{ maxWidth: '22rem' }}>
                                            {r.lastError ? <span className="d-inline-block text-truncate" style={{ maxWidth: '22rem' }} title={r.lastError}>{r.lastError}</span> : <span className="text-muted">—</span>}
                                          </td>
                                        </>
                                      )}
                                      {campaign.channelType === 'SEND' ? (
                                        <>
                                          <td className="small fw-mono">{r.iun || '—'}</td>
                                          <td className="small">{r.protocolNumber ? `${r.protocolNumber}/${r.protocolYear}` : '—'}</td>
                                          <td className="small"><SendStatusBadge status={r.sendStatus} /></td>
                                          <LegalDateCell at={r.sendEntityLegalAt} />
                                          <LegalDateCell at={r.sendLegalAt} />
                                          <SendStatusSinceCell since={r.sendStatusSince ?? r.sendStatusUpdatedAt} lastCheckedAt={r.sendLastCheckedAt} />
                                          {costCell}
                                        </>
                                      ) : campaign.channelType === 'POSTAL' ? (
                                        // Dirottato INAD (attempt reale su PEC, non POSTAL): niente
                                        // postalStatus, mai lo avrà — "In corso" a vita altrimenti,
                                        // stesso motivo del fix sul modale Dettaglio Notifica sopra.
                                        r.inadCheck?.diverted ? (
                                          campaign.channelConfig?.['protocolla'] ? (
                                            <>
                                              <td className="small">{r.protocolNumber ? `${r.protocolNumber}/${r.protocolYear}` : '—'}</td>
                                              <td className="small"><PostalLegalOutcomeBadge outcome={r.legalOutcome} reason={r.legalOutcomeReason} postalStatus={r.postalStatus} /></td>
<LegalDateCell at={r.legalOutcome === 'delivered' ? r.legalOutcomeAt : null} />
                                              <td className="small"><span className="badge bg-info-subtle text-info-emphasis border"><MailOpen className="me-1" size={14} />Sostituito da PEC</span></td>
                                              <td className="small text-muted">—</td>
                                              {downloadCell}
                                              {costCell}
                                            </>
                                          ) : (
                                            <>
                                              <td className="small"><PostalLegalOutcomeBadge outcome={r.legalOutcome} reason={r.legalOutcomeReason} postalStatus={r.postalStatus} /></td>
<LegalDateCell at={r.legalOutcome === 'delivered' ? r.legalOutcomeAt : null} />
                                              <td className="small"><span className="badge bg-info-subtle text-info-emphasis border"><MailOpen className="me-1" size={14} />Sostituito da PEC</span></td>
                                              <td className="small text-muted">—</td>
                                              {downloadCell}
                                              {costCell}
                                            </>
                                          )
                                        ) : campaign.channelConfig?.['protocolla'] ? (
                                          <>
                                            <td className="small">{r.protocolNumber ? `${r.protocolNumber}/${r.protocolYear}` : '—'}</td>
                                            <td className="small"><PostalLegalOutcomeBadge outcome={r.legalOutcome} reason={r.legalOutcomeReason} postalStatus={r.postalStatus} /></td>
<LegalDateCell at={r.legalOutcome === 'delivered' ? r.legalOutcomeAt : null} />
                                            <td className="small"><PostalDeliveryWithPosteBadge postalStatus={r.postalStatus} postalDeliveryStatus={r.postalDeliveryStatus} postalDeliveryCode={r.postalDeliveryCode} posteVerificationStatus={r.posteVerificationStatus} posteDeliveredAt={r.posteDeliveredAt} /></td>
                                            <td className="small text-muted">{r.postalStatusUpdatedAt ? new Date(r.postalStatusUpdatedAt).toLocaleString('it-IT') : '—'}</td>
                                            {downloadCell}
                                            {costCell}
                                          </>
                                        ) : (
                                          <>
                                            <td className="small"><PostalLegalOutcomeBadge outcome={r.legalOutcome} reason={r.legalOutcomeReason} postalStatus={r.postalStatus} /></td>
<LegalDateCell at={r.legalOutcome === 'delivered' ? r.legalOutcomeAt : null} />
                                            <td className="small"><PostalDeliveryWithPosteBadge postalStatus={r.postalStatus} postalDeliveryStatus={r.postalDeliveryStatus} postalDeliveryCode={r.postalDeliveryCode} posteVerificationStatus={r.posteVerificationStatus} posteDeliveredAt={r.posteDeliveredAt} /></td>
                                            <td className="small text-muted">{r.postalStatusUpdatedAt ? new Date(r.postalStatusUpdatedAt).toLocaleString('it-IT') : '—'}</td>
                                            {downloadCell}
                                            {costCell}
                                          </>
                                        )
                                      ) : campaign.channelConfig?.['protocolla'] ? (
                                        <>
                                          <td className="small">{r.protocolNumber ? `${r.protocolNumber}/${r.protocolYear}` : '—'}</td>
                                          <td className="text-center fw-bold">
                                            {r.downloadCount ? (
                                              <span className="text-success">
                                                <ArrowDown className="me-1" /> {r.downloadCount}
                                              </span>
                                            ) : (
                                              <span className="text-muted">—</span>
                                            )}
                                          </td>
                                        </>
                                      ) : (
                                        <td className="text-center fw-bold">
                                          {r.downloadCount ? (
                                            <span className="text-success">
                                              <ArrowDown className="me-1" /> {r.downloadCount}
                                            </span>
                                          ) : (
                                            <span className="text-muted">—</span>
                                          )}
                                        </td>
                                      )}
                                    </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            <div className="d-flex justify-content-between align-items-center p-2 border-top">
                              <span className="text-muted small">
                                Pagina {recipientsPage.page} di {Math.max(1, Math.ceil(recipientsPage.total / recipientsPage.pageSize))}
                              </span>
                              <div className="btn-group btn-group-sm">
                                <button className="btn btn-outline-secondary" disabled={recipientsPageNum <= 1} onClick={() => handlePageChange(recipientsPageNum - 1)}>Precedente</button>
                                <button className="btn btn-outline-secondary" disabled={recipientsPageNum >= Math.ceil(recipientsPage.total / recipientsPage.pageSize)} onClick={() => handlePageChange(recipientsPageNum + 1)}>Successiva</button>
                              </div>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                      <details className="cd-more">
                        <summary>Grafici di dettaglio <span className="cd-more-hint">esito, stato documento, recapito, canale effettivo, costi e download</span></summary>
                        <div className="cd-more-body">
                    <div className="row g-4 mt-0">
                      <div className={['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) ? 'col-md-6' : 'col-12'}>
                        <div className="card shadow-sm h-100">
                          <div className="card-header bg-white py-3 border-bottom">
                            <h3 className="h6 mb-0 fw-bold text-dark">
                              <PieChartIcon className="me-2 text-primary" />Esito Invio
                            </h3>
                          </div>
                          <div className="card-body">
                            {(() => {
                              const OUTCOME_COLORS: Record<string, string> = {
                                'Inviati con successo': 'var(--bi-success, #198754)',
                                'Falliti': 'var(--bi-danger, #dc3545)',
                                'In coda': 'var(--bi-secondary, #6c757d)',
                              };
                              const safeSent = Math.max(0, campaign.sentCount);
                              const safeFailed = Math.max(0, campaign.failedCount);
                              const queuedCount = Math.max(0, campaign.totalRecipients - safeSent - safeFailed);
                              const pieData = [
                                { label: 'Inviati con successo', value: safeSent, color: OUTCOME_COLORS['Inviati con successo'] },
                                { label: 'Falliti', value: safeFailed, color: OUTCOME_COLORS['Falliti'] },
                                ...(queuedCount > 0 ? [{ label: 'In coda', value: queuedCount, color: OUTCOME_COLORS['In coda'] }] : []),
                              ].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

                              if (campaign.channelType !== 'POSTAL') {
                                return renderDonutCard("Esito Invio", pieData, "Nessun dato esito", true);
                              }

                              // Stato Documento = esito legale (stessi conteggi del filtro e della barra).
                              const statusPieData = (recipientsFilterOptions?.deliveryStatuses ?? [])
                                .filter((o): o is { value: string; count: number } => typeof o !== 'string' && o.count > 0)
                                .map((o) => ({
                                  label: POSTAL_LEGAL_OUTCOME_META[o.value]?.label ?? o.value,
                                  value: o.count,
                                  color: POSTAL_LEGAL_OUTCOME_META[o.value]?.color ?? stableColorForKey(o.value),
                                }))
                                .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

                              const deliveryPieData = (postalDeliveryStatusBreakdown ?? [])
                                .map((item) => ({
                                  label: item.status ? (POSTAL_DELIVERY_STATUS_META[item.status]?.label ?? item.status) : 'In corso',
                                  value: item.count,
                                  color: item.status ? (POSTAL_DELIVERY_STATUS_PIE_COLORS[item.status] ?? stableColorForKey(item.status)) : '#adb5bd',
                                }))
                                .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

                              return (
                                <div className="row g-4 align-items-stretch">
                                  <div className="col-md-4 text-center">
                                    {renderDonutCard("Esito Invio", pieData, "Nessun dato esito")}
                                  </div>
                                  <div className="col-md-4 text-center border-start">
                                    {renderDonutCard("Stato Documento", statusPieData, "Nessun dato stato documento")}
                                  </div>
                                  <div className="col-md-4 text-center border-start">
                                    {renderProgressListCard("Recapito Poste", deliveryPieData, "Nessun dato recapito poste")}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      {effectiveChannelBreakdown && Object.keys(effectiveChannelBreakdown).length > 0 && (
                      <div className="col-md-6">
                        <div className="card shadow-sm h-100">
                          <div className="card-header bg-white py-3 border-bottom">
                            <h3 className="h6 mb-0 fw-bold text-dark">
                              <PieChartIcon className="me-2 text-primary" />Canale Effettivo
                            </h3>
                          </div>
                          <div className="card-body">
                            {(() => {
                              const effectivePieData = Object.entries(effectiveChannelBreakdown)
                                .map(([key, value]) => ({
                                  label: channelLabel(key),
                                  value,
                                  color: EFFECTIVE_CHANNEL_COLORS[key] ?? stableColorForKey(key),
                                }))
                                .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
                              return renderDonutCard("Canale Effettivo", effectivePieData, "Nessun dato", true);
                            })()}
                          </div>
                        </div>
                      </div>
                      )}

                      {campaign && (campaign.channelType === 'SEND' || campaign.channelType === 'POSTAL') && campaignCost && (
                      <div className="col-md-6">
                        <div className="card shadow-sm h-100">
                          <div className="card-header bg-white py-3 border-bottom">
                            <h3 className="h6 mb-0 fw-bold text-dark"><Euro className="me-2 text-primary" size={16} />Costo Campagna</h3>
                          </div>
                          <div className="card-body">
                            <div className="text-center mb-3">
                              <span className="text-muted small d-block">Costo Totale</span>
                              <h3 className="h2 mb-0 fw-bold text-primary">{formatEuroCents(campaignCost.totalCostCents)}</h3>
                            </div>
                            {campaignCost.byChannel.map((c) => (
                              <div key={c.channel} className="d-flex justify-content-between small mb-1">
                                <span>{c.channel}</span>
                                <span>
                                  {formatEuroCents(c.totalCostCents)}
                                  {c.uncalculatedCount > 0 && <span className="text-muted ms-1">({c.uncalculatedCount} non calcolati)</span>}
                                </span>
                              </div>
                            ))}
                            {campaignCostSavings && campaignCostSavings.totalSavingCents > 0 && (
                              <div className="alert alert-success small mt-3 mb-0">
                                {campaign.channelType === 'SEND'
                                  ? <>Risparmio stimato vs cartaceo (notifiche recapitate in digitale × spedizione cartacea {(campaignCostSavings.sendEstimatedCount ?? 0) > 0 ? 'media degli ultimi 100 invii cartacei SEND — nessun cartaceo in questa campagna' : 'media di questa campagna'}): <strong>{formatEuroCents(campaignCostSavings.totalSavingCents)}</strong></>
                                  : <>Risparmio stimato da dirottamento: <strong>{formatEuroCents(campaignCostSavings.totalSavingCents)}</strong></>}
                              </div>
                            )}
                            {campaignCostSavings && campaignCostSavings.postalNotEstimableCount > 0 && (
                              <p className="text-muted small mt-2 mb-0">
                                {campaignCostSavings.postalNotEstimableCount} destinatari POSTAL dirottati — risparmio non stimabile (N/D).
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                      )}

                      {campaignPaymentTotal?.enabled && (
                      <div className="col-md-6">
                        <div className="card shadow-sm h-100">
                          <div className="card-header bg-white py-3 border-bottom">
                            <h3 className="h6 mb-0 fw-bold text-dark"><Euro className="me-2 text-primary" size={16} />Totale PagoPA</h3>
                          </div>
                          <div className="card-body">
                            <div className="text-center mb-3">
                              <span className="text-muted small d-block">Importo Totale</span>
                              <h3 className="h2 mb-0 fw-bold text-primary">{formatEuroCents(campaignPaymentTotal.totalAmountCents)}</h3>
                            </div>
                            <p className="text-muted small mb-0 text-center">
                              Somma dell'importo mappato su {campaignPaymentTotal.recipientsWithPaymentCount} destinatari
                            </p>
                          </div>
                        </div>
                      </div>
                      )}

                      {(['EMAIL', 'PEC', 'APP_IO'].includes(campaign.channelType) || (campaign.channelType === 'POSTAL' && (!!downloadCombinations || postalNoDigitalDownloaded > 0))) && (
                      // POSTAL normalmente non ha download (lettera cartacea) — ma un link di
                      // download esiste comunque per ogni destinatario (dirottato INAD su PEC,
                      // o anche un non dirottato che per caso accede al portale cittadino e
                      // scarica: backend non filtra su diverted, solo su DownloadEvent reali).
                      // Mostrare il widget solo se ci sono davvero combinazioni
                      // (downloadCombinations non null) evita una card sempre vuota sulle
                      // campagne POSTAL dove nessuno ha mai scaricato nulla.
                      <div className="col-md-6">
                        <div className="card shadow-sm h-100">
                          <div className="card-header bg-white py-3 border-bottom">
                            <h3 className="h6 mb-0 fw-bold text-dark">
                              <PieChartIcon className="me-2 text-primary" />Download per Canale
                            </h3>
                          </div>
                          <div className="card-body">
                            {downloadCombinations ? (() => {
                              // Percentuali calcolate solo sui destinatari notificati con successo
                              // (sentSuccessfully): un fallito non ha mai avuto un link da scaricare,
                              // mescolarlo nel bucket "non scaricato" renderebbe la % fuorviante su
                              // campagne con molti fallimenti (già visibili in "Esito Invio").
                              const successCombos = downloadCombinations
                                .filter((c) => c.sentSuccessfully)
                                .sort((a, b) => b.count - a.count || downloadComboLabel(a.channels).localeCompare(downloadComboLabel(b.channels)));
                              const anomalyCombos = downloadCombinations.filter((c) => !c.sentSuccessfully);
                              const sentCount = successCombos.reduce((sum, c) => sum + c.count, 0);
                              const notDownloaded = successCombos.find((c) => c.channels.length === 0)?.count ?? 0;
                              const downloaded = sentCount - notDownloaded;
                              const pct = (n: number) => (sentCount > 0 ? `${Math.round((n / sentCount) * 100)}%` : '0%');

                              const colorFor = (c: { channels: string[] }) => (c.channels.length === 0 ? '#adb5bd' : stableColorForKey(c.channels.join('+')));

                              return (
                                <>
                                  <div className="d-flex justify-content-center text-center mb-3" style={{ gap: '3rem' }}>
                                    <div>
                                      <div className="h4 mb-0 text-success">{pct(downloaded)}</div>
                                      <div className="small text-muted">Scaricati ({downloaded})</div>
                                    </div>
                                    <div>
                                      <div className="h4 mb-0 text-secondary">{pct(notDownloaded)}</div>
                                      <div className="small text-muted">Non scaricati ({notDownloaded})</div>
                                    </div>
                                  </div>
                                  {(() => {
                                    const downloadPieData = successCombos
                                      .map((c) => ({
                                        label: downloadComboLabel(c.channels),
                                        value: c.count,
                                        color: colorFor(c),
                                      }))
                                      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
                                    return renderDonutCard("Download per Canale", downloadPieData, "Nessun dato download", true);
                                  })()}
                                  {anomalyCombos.length > 0 && (
                                    <div className="alert alert-warning small mt-3 mb-0">
                                      <AlertTriangle className="me-1" />
                                      {anomalyCombos.reduce((sum, c) => sum + c.count, 0)} destinatari non notificati con successo hanno comunque scaricato l'allegato (es. link ancora valido da un tentativo precedente):
                                      <ul className="mb-0 mt-1">
                                        {anomalyCombos.map((c) => (
                                          <li key={c.channels.join('+') || 'none'}>{downloadComboLabel(c.channels)}: {c.count}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {postalNoDigitalDownloaded > 0 && (
                                    <div className="alert alert-warning small mt-3 mb-0">
                                      <AlertTriangle className="me-1" />
                                      {postalNoDigitalDownloaded} destinatari con sola lettera cartacea (nessuna co-consegna digitale App IO/dirottamento INAD) risultano comunque avere un download dal Portale Cittadino — esclusi dal grafico sopra (non avevano mai un link atteso).
                                    </div>
                                  )}
                                </>
                              );
                            })() : (
                              <>
                                <div className="text-center text-muted py-4">Nessun dato di download disponibile.</div>
                                {postalNoDigitalDownloaded > 0 && (
                                  <div className="alert alert-warning small mb-0">
                                    <AlertTriangle className="me-1" />
                                    {postalNoDigitalDownloaded} destinatari con sola lettera cartacea (nessuna co-consegna digitale App IO/dirottamento INAD) risultano comunque avere un download dal Portale Cittadino.
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      )}
                    </div>
                        </div>
                      </details>
                      <details className="cd-more cd-info">
                        <summary>Informazioni, contenuto e avanzamento <span className="cd-more-hint">ID, opzioni di stampa, testo, protocollazione, multicanale, correzione, eliminazione</span></summary>
                        <div className="cd-more-body">
                    <div className="card shadow-sm mb-4">
                      <div className="card-header bg-white py-3 border-bottom">
                        <h3 className="h6 mb-0 fw-bold text-dark"><Info className="me-2" />Metadati Campagna</h3>
                      </div>
                      <div className="card-body">
                        <div className="mb-3">
                          <label className="text-muted small fw-semibold block">ID Campagna</label>
                          <div className="fw-mono" style={{ fontSize: '0.82rem' }}>{campaign.id}</div>
                        </div>
                        <div className="mb-3">
                          <label className="text-muted small fw-semibold block">Nome</label>
                          <div className="fw-bold">
                            {campaign.name}
                            {campaign.isTest && (
                              <span className="badge bg-warning text-dark ms-2" title="Campagna di prova, collegata a una bozza">
                                TEST
                              </span>
                            )}
                            {campaign.isTest && campaign.parentCampaignId && (
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 ms-2"
                                onClick={() => { navigate({ view: 'campaign-detail', campaignId: campaign.parentCampaignId! }); }}
                              >
                                Vedi bozza madre
                              </button>
                            )}
                          </div>
                        </div>
                        {campaign.groupId && (() => {
                          const siblings = campaigns.filter(c => c.groupId === campaign.groupId && c.id !== campaign.id);
                          if (siblings.length === 0) return null;
                          return (
                            <div className="mb-3 alert alert-light border d-flex flex-column gap-1 py-2 px-2">
                              <strong className="small">Fa parte di un lancio multicanale:</strong>
                              {siblings.map(s => (
                                <a
                                  key={s.id}
                                  className="small"
                                  {...linkProps({ view: 'campaign-detail', campaignId: s.id })}
                                >
                                  {getChannelMeta(s.channelType).label} — {s.totalRecipients} destinatari — {s.status}
                                </a>
                              ))}
                            </div>
                          );
                        })()}
                        <div className="mb-3">
                          <label className="text-muted small fw-semibold block">Canale</label>
                          <div>
                            <ChannelBadge channel={campaign.channelType} extra={campaign.channelType === 'POSTAL' ? postalBadgeExtra(campaign.channelConfig, postalProviders.find((p) => p.active)?.enabledServiceTypes) : (campaign.channelConfig?.['serviceName'] as string | undefined)} />
                          </div>
                        </div>
                        {campaign.channelType === 'POSTAL' && (
                          <div className="mb-3">
                            <label className="text-muted small fw-semibold block">Opzioni di stampa</label>
                            <div className="d-flex flex-wrap gap-1">
                              <span className={`badge ${campaign.channelConfig?.['postalDuplex'] !== false ? 'bg-primary' : 'bg-secondary'}`}>
                                {campaign.channelConfig?.['postalDuplex'] !== false ? 'Stampa fronte-retro' : 'Stampa solo fronte'}
                              </span>
                              <span
                                className="badge"
                                style={
                                  campaign.channelConfig?.['postalColorPrint']
                                    ? { background: 'linear-gradient(90deg, #e53935, #fb8c00, #fdd835, #43a047, #1e88e5, #8e24aa)', color: '#fff' }
                                    : { background: '#6c757d', color: '#fff' }
                                }
                              >
                                {campaign.channelConfig?.['postalColorPrint'] ? 'Stampa a colori' : 'Stampa bianco/nero'}
                              </span>
                            </div>
                          </div>
                        )}
                        <div className="mb-3">
                          <label className="text-muted small fw-semibold block">Creata da</label>
                          <div>{campaign.createdByDisplayName || campaign.createdBy}</div>
                        </div>
                        <div className="mb-3">
                          <label className="text-muted small fw-semibold block">Stato</label>
                          <div>
                            <StatusBadge status={campaign.status} />
                          </div>
                        </div>
                        <div className="mb-3">
                          <label className="text-muted small fw-semibold block">Valore legale</label>
                          <div>
                            {campaignIsLegalValue(campaign) ? (
                              <span className="badge bg-primary d-inline-flex align-items-center gap-1">
                                <ShieldCheck size={14} /> {campaign.status === 'draft' ? 'Campagna a valore legale (Bozza)' : campaignAllFailed(campaign) ? 'Campagna a valore legale — nessun invio riuscito, eliminabile' : 'Campagna a valore legale — non eliminabile'}
                              </span>
                            ) : campaign.attachmentExpiresAt ? (
                              <span className="badge bg-secondary d-inline-flex align-items-center gap-1" title="Data in cui gli allegati verranno eliminati dalla retention automatica">
                                <Hourglass size={14} /> Allegati in scadenza il {new Date(campaign.attachmentExpiresAt).toLocaleDateString('it-IT')}
                              </span>
                            ) : (
                              <span className="text-muted small">Nessuna scadenza calcolata</span>
                            )}
                          </div>
                        </div>
                        {campaign.channelConfig?.['subject'] && (
                          <div className="mb-3">
                            <label className="text-muted small fw-semibold block">Oggetto</label>
                            <div className="p-2 bg-light border rounded small" style={{ wordBreak: 'break-all' }}>
                              {campaign.channelConfig['subject']}
                            </div>
                          </div>
                        )}
                        {typeof campaign.channelConfig?.['resendOfCampaignId'] === 'string' && (
                          <div className="mb-3 small d-flex align-items-center gap-1">
                            <RotateCcw size={14} className="text-muted" />
                            Reinvio di una campagna precedente.
                            <button
                              type="button"
                              className="btn btn-link btn-sm p-0"
                              onClick={() => { navigate({ view: 'campaign-detail', campaignId: campaign.channelConfig['resendOfCampaignId'] as string }); }}
                            >
                              Apri la campagna originale
                            </button>
                          </div>
                        )}
                        {campaign.channelConfig?.['body'] ? (
                          <div className="mb-3">
                            <label className="text-muted small fw-semibold block">Testo Messaggio</label>
                            <div
                              className="p-2 bg-light border rounded small"
                              style={{ whiteSpace: 'pre-wrap', maxHeight: '180px', overflowY: 'auto' }}
                              dangerouslySetInnerHTML={{ __html: campaign.channelConfig['body'] }}
                            />
                          </div>
                        ) : campaign.description ? (
                          <div className="mb-3">
                            <label className="text-muted small fw-semibold block">Descrizione Campagna</label>
                            <div className="p-2 bg-light border rounded small" style={{ whiteSpace: 'pre-wrap' }}>
                              {campaign.description}
                            </div>
                          </div>
                        ) : null}

                        {(campaign.status === 'running' || campaign.status === 'completed' || campaign.status === 'queued' || campaign.status === 'cancelled') && (() => {
                          const safeSentCount = Math.max(0, campaign.sentCount);
                          const safeFailedCount = Math.max(0, campaign.failedCount);
                          const totalProcessed = Math.min(campaign.totalRecipients, safeSentCount + safeFailedCount);
                          return (
                            <div className="mt-4 border-top pt-3">
                              <h4 className="small fw-bold mb-2">Stato dell'Invio ({totalProcessed} / {campaign.totalRecipients})</h4>
                              <div className="progress mb-2" style={{ height: '10px' }}>
                                <div
                                  className="progress-bar bg-success"
                                  role="progressbar"
                                  style={{ width: `${campaign.totalRecipients ? (safeSentCount / campaign.totalRecipients) * 100 : 0}%` }}
                                ></div>
                                <div
                                  className="progress-bar bg-danger"
                                  role="progressbar"
                                  style={{ width: `${campaign.totalRecipients ? (safeFailedCount / campaign.totalRecipients) * 100 : 0}%` }}
                                ></div>
                              </div>
                              <div className="d-flex justify-content-between small text-muted">
                                <span><Check className="text-success" /> Successo: {safeSentCount}</span>
                                <span><X className="text-danger" /> Errori: {safeFailedCount}</span>
                              </div>
                            </div>
                          );
                        })()}

                        {campaign.channelType === 'SEND' && sendStatusBreakdown && (
                          <div className="mt-4 border-top pt-3">
                            <h4 className="small fw-bold mb-2">
                              <BarChart3 className="me-1 text-primary" />Andamento Invio SEND
                            </h4>
                            <ChannelStatusBar breakdown={sendStatusBreakdown} meta={SEND_STATUS_META} pendingLabel="In attesa" />
                          </div>
                        )}

                        {campaign.channelType !== 'SEND' && campaign.channelConfig?.['protocolla'] === true && campaignSendStageCounts && (
                          <div className="mt-4 border-top pt-3">
                            <h4 className="small fw-bold mb-2">
                              <Stamp className="me-1 text-primary" />Stato Protocollazione
                            </h4>
                            <div className="d-flex gap-3 text-center small">
                              <div>
                                <div className="fw-bold text-secondary">{campaignSendStageCounts.queued}</div>
                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>In attesa protocollo</div>
                              </div>
                              <div>
                                <div className="fw-bold text-info">{campaignSendStageCounts.protocollato}</div>
                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Protocollato (in attesa invio)</div>
                              </div>
                              <div>
                                <div className="fw-bold text-success">{campaignSendStageCounts.inviato}</div>
                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Inviato</div>
                              </div>
                              <div>
                                <div className={`fw-bold ${campaignSendStageCounts.fallito > 0 ? 'text-danger' : 'text-muted'}`}>{campaignSendStageCounts.fallito}</div>
                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Fallito</div>
                              </div>
                            </div>
                          </div>
                        )}

                        {campaign.channelType === 'POSTAL' && postalStatusBreakdown && (
                          <div className="mt-4 border-top pt-3">
                            <h4 className="small fw-bold mb-2">
                              <BarChart3 className="me-1 text-primary" />Andamento Invio POSTAL
                            </h4>
                            <ChannelStatusBar breakdown={postalStatusBreakdown} meta={POSTAL_STATUS_META} pendingLabel="In corso" colorMap={POSTAL_STATUS_PIE_COLORS} />
                          </div>
                        )}

                        {['completed', 'failed', 'cancelled'].includes(campaign.status) && (
                          <div className="mt-4 border-top pt-3">
                            <div className="d-flex justify-content-between align-items-center mb-2">
                              <h4 className="small fw-bold mb-0"><Pencil className="me-1 text-primary" size={16} />Contenuto (Oggetto/Testo)</h4>
                              {!contentCorrectionOpen && (
                                <button className="btn btn-sm btn-outline-secondary" type="button" onClick={() => openContentCorrection(campaign)}>
                                  Correggi
                                </button>
                              )}
                            </div>
                            {contentCorrectionOpen ? (
                              <div className="border rounded p-3 bg-light">
                                <div className="mb-2">
                                  <label className="form-label small fw-bold">Oggetto</label>
                                  <input type="text" className="form-control form-control-sm" value={contentCorrectionSubject}
                                    onChange={(e) => setContentCorrectionSubject(e.target.value)} />
                                </div>
                                <div className="mb-2">
                                  <label className="form-label small fw-bold">Testo</label>
                                  <textarea className="form-control form-control-sm" rows={4} value={contentCorrectionBody}
                                    onChange={(e) => setContentCorrectionBody(e.target.value)} />
                                </div>
                                {contentCorrectionError && <div className="alert alert-danger small">{contentCorrectionError}</div>}
                                <div className="d-flex gap-2">
                                  <button className="btn btn-sm btn-primary" type="button" disabled={contentCorrectionSaving}
                                    onClick={() => handleSaveContentCorrection(campaign.id)}>
                                    {contentCorrectionSaving ? <><Loader2 className="icon-spin me-1" size={16} />Salvataggio...</> : 'Salva correzione'}
                                  </button>
                                  <button className="btn btn-sm btn-outline-secondary" type="button" disabled={contentCorrectionSaving}
                                    onClick={() => setContentCorrectionOpen(false)}>
                                    Annulla
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="small text-muted">
                                <div><strong>Oggetto:</strong> {(campaign.channelConfig?.subject as string) || <em>vuoto</em>}</div>
                              </div>
                            )}
                            {Array.isArray(campaign.channelConfig?.contentHistory) && campaign.channelConfig.contentHistory.length > 0 && (
                              <details className="mt-2 small">
                                <summary className="text-muted" style={{ cursor: 'pointer' }}>Storico contenuto ({campaign.channelConfig.contentHistory.length} versioni precedenti)</summary>
                                <ul className="list-unstyled mt-2">
                                  {campaign.channelConfig.contentHistory.map((h, i) => (
                                    <li key={i} className="border-bottom pb-1 mb-1">
                                      <div className="text-muted">{new Date(h.changedAt).toLocaleString('it-IT')} — {h.changedBy}</div>
                                      <div><strong>Oggetto:</strong> {h.subject || <em>vuoto</em>}</div>
                                      <div><strong>Testo:</strong> {h.body || <em>vuoto</em>}</div>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>
                        )}

                        {channelBreakdown && (() => {
                          // "Rimanda a questi" ha senso solo se il contenuto è
                          // stato CORRETTO dopo l'invio originale (il conferma
                          // dialog parla esplicitamente di "contenuto
                          // corretto", vedi handleResendByOutcome) — con
                          // subject/body invariati il resend è comunque
                          // no-op lato backend (gate firma SHA-256, vedi
                          // notification.processor.ts/resendSafe), ma
                          // mostrare comunque il tasto è fuorviante (sembra
                          // promettere un secondo invio reale). contentHistory
                          // si popola solo quando un salvataggio di
                          // correzione cambia davvero subject/body.
                          const hasContentCorrection = Array.isArray(campaign.channelConfig?.contentHistory) && campaign.channelConfig.contentHistory.length > 0;
                          // Le 5 righe di esito App IO hanno senso solo se un canale
                          // secondario App IO è davvero configurato — altrimenti sono
                          // sempre 0 e vanno lette come "non applicabile", non come
                          // "App IO fallito per tutti" (ambiguità reale segnalata
                          // dall'operatore). "Maggiori di 0" per non mostrare righe
                          // vuote quando App IO è configurato ma ancora nessun esito.
                          const showAppIoRows = channelBreakdown.appIoMode !== 'none';
                          const appIoModeLabel = channelBreakdown.appIoMode === 'parallel' ? 'Parallela' : channelBreakdown.appIoMode === 'exclusive' ? 'Esclusiva' : 'Nessuna';
                          const anyRowVisible =
                            (showAppIoRows && (channelBreakdown.primaryOnly > 0 || channelBreakdown.both > 0 || channelBreakdown.appIoOnly > 0 || channelBreakdown.appIoDespitePrimaryFail > 0 || channelBreakdown.neither > 0)) ||
                            channelBreakdown.inadCheckRan;
                          return (
                          <div className="mt-4 border-top pt-3">
                            <h4 className="small fw-bold mb-2">
                              <Smartphone className="me-1 text-primary" />Dettaglio Consegna Multicanale
                            </h4>
                            <div className="small text-muted mb-2">
                              <div>Modalità consegna App IO: <strong>{appIoModeLabel}</strong></div>
                              <div>Verifica domicilio digitale (INAD/Registro Imprese): <strong>{channelBreakdown.inadCheckRan ? 'Eseguita' : 'Non eseguita'}</strong></div>
                            </div>
                            {!anyRowVisible && (
                              <div className="small text-muted fst-italic">Nessun destinatario ancora classificato.</div>
                            )}
                            <div className="small">
                              {showAppIoRows && channelBreakdown.primaryOnly > 0 && (
                                <div className="d-flex justify-content-between mb-1">
                                  <span><Mail className="text-muted me-1" />Solo {channelLabel(campaign.channelType)}</span>
                                  <span className="fw-bold">{channelBreakdown.primaryOnly}</span>
                                </div>
                              )}
                              {showAppIoRows && channelBreakdown.both > 0 && (
                                <div className="d-flex justify-content-between align-items-center mb-1">
                                  <span><CheckCheck className="text-success me-1" />Anche App IO (parallela)</span>
                                  <span className="d-flex align-items-center gap-2">
                                    <span className="fw-bold">{channelBreakdown.both}</span>
                                    {hasContentCorrection && (
                                      <button className="btn btn-sm btn-link p-0" type="button"
                                        disabled={resendingOutcome === 'both'}
                                        onClick={() => handleResendByOutcome(campaign.id, 'both', channelBreakdown.both)}>
                                        {resendingOutcome === 'both' ? 'Invio...' : `Rimanda a questi ${channelBreakdown.both}`}
                                      </button>
                                    )}
                                  </span>
                                </div>
                              )}
                              {showAppIoRows && channelBreakdown.appIoOnly > 0 && (
                                <div className="d-flex justify-content-between mb-1">
                                  <span><Smartphone className="text-success me-1" />Solo App IO (esclusiva)</span>
                                  <span className="fw-bold">{channelBreakdown.appIoOnly}</span>
                                </div>
                              )}
                              {showAppIoRows && channelBreakdown.appIoDespitePrimaryFail > 0 && (
                                <div className="d-flex justify-content-between mb-1">
                                  <span><AlertTriangle className="text-warning me-1" />App IO riuscito, primario fallito</span>
                                  <span className="fw-bold">{channelBreakdown.appIoDespitePrimaryFail}</span>
                                </div>
                              )}
                              {showAppIoRows && channelBreakdown.neither > 0 && (
                                <div className="d-flex justify-content-between mb-1">
                                  <span><X className="text-danger me-1" />Nessuno dei due (fallito)</span>
                                  <span className="fw-bold">{channelBreakdown.neither}</span>
                                </div>
                              )}
                              {channelBreakdown.inadCheckRan && (
                                <div className="d-flex justify-content-between align-items-center">
                                  <span><ShieldCheck className="text-primary me-1" />Dirottato su PEC (domicilio digitale)</span>
                                  <span className="d-flex align-items-center gap-2">
                                    <span className="fw-bold">{channelBreakdown.inadDiverted}</span>
                                    {channelBreakdown.inadDiverted > 0 && hasContentCorrection && (
                                      <button className="btn btn-sm btn-link p-0" type="button"
                                        disabled={resendingOutcome === 'inadDiverted'}
                                        onClick={() => handleResendByOutcome(campaign.id, 'inadDiverted', channelBreakdown.inadDiverted)}>
                                        {resendingOutcome === 'inadDiverted' ? 'Invio...' : `Rimanda a questi ${channelBreakdown.inadDiverted}`}
                                      </button>
                                    )}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                          );
                        })()}

                        {failureGroups.length > 0 && (
                          <div className="mt-4 border-top pt-3">
                            <h4 className="small fw-bold mb-2 text-danger">
                              <AlertTriangle className="me-1" />
                              Destinatari con invio fallito ({failureGroups.reduce((sum, g) => sum + g.count, 0)}) — raggruppati per motivo
                              {guidaLink('alcuni-destinatari-risultano-fallito')}
                            </h4>
                            {failureGroups.length > 1 && (
                              <div className="mb-2">
                                <button
                                  className="btn btn-sm btn-primary"
                                  disabled={retryingGroup !== null}
                                  onClick={() => handleRetryGroup(null)}
                                >
                                  <RotateCw className="me-1" />
                                  {retryingGroup === RETRY_ALL_FAILED_KEY
                                    ? 'Rimetto in coda...'
                                    : `Rimetti in coda tutti i falliti (${failureGroups.reduce((sum, g) => sum + g.count, 0)})`}
                                </button>
                              </div>
                            )}
                            <div className="table-responsive" style={{ maxHeight: 300, overflowY: 'auto' }}>
                              <table className="table table-sm" style={{ tableLayout: 'fixed', minWidth: 480 }}>
                                <colgroup>
                                  <col style={{ width: '60%' }} />
                                  <col style={{ width: '15%' }} />
                                  <col style={{ width: '25%' }} />
                                </colgroup>
                                <thead><tr><th>MOTIVO ERRORE</th><th className="text-end">DESTINATARI</th><th></th></tr></thead>
                                <tbody>
                                  {failureGroups.map((g) => (
                                    <tr key={g.errorMessage}>
                                      <td className="text-break small text-danger">{g.errorMessage}</td>
                                      <td className="text-end fw-bold small">{g.count}</td>
                                      <td className="text-end">
                                        <button
                                          className="btn btn-sm btn-outline-primary"
                                          disabled={retryingGroup !== null}
                                          onClick={() => handleRetryGroup(g)}
                                        >
                                          <RotateCw className="me-1" />
                                          {retryingGroup === g.errorMessage ? 'Rimetto in coda...' : 'Rimetti in coda tutti'}
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {retryBulkStatus && (
                              <div className="small mt-2">
                                {retryBulkStatus.status === 'done' ? (
                                  <span className="text-success">
                                    <CheckCircle2 className="me-1" size={14} />
                                    {retryBulkStatus.requeuedCount} destinatari rimessi in coda su {retryBulkStatus.totalCount}
                                    {retryBulkStatus.failed.length > 0 ? `, ${retryBulkStatus.failed.length} non ritentabili` : ''}
                                  </span>
                                ) : retryBulkStatus.status === 'failed' ? (
                                  <span className="text-danger">
                                    <AlertTriangle className="me-1" size={14} />
                                    Job fallito: {retryBulkStatus.errorMessage || 'errore sconosciuto'}
                                  </span>
                                ) : (
                                  <span className="text-muted">
                                    <Loader2 className="icon-spin me-1" size={14} />
                                    Rimessa in coda in corso: {retryBulkStatus.processedCount}/{retryBulkStatus.totalCount}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="mt-4 border-top pt-3">
                          {campaign.status === 'draft' && (
                            <button
                              className="btn btn-success w-100 py-2 fw-semibold"
                              disabled={campaign.totalRecipients === 0 || launching}
                              onClick={handleLaunchCampaign}
                            >
                              {launching ? (
                                <><Loader2 className="icon-spin me-2" />Lancio in corso...</>
                              ) : (
                                <><Rocket className="me-2" />Lancia Campagna</>
                              )}
                            </button>
                          )}
                          {campaign.status === 'queued' && (role === 'admin' || campaign.createdBy === username) && (
                            <button
                              className="btn btn-outline-danger w-100 py-2 fw-semibold"
                              disabled={cancelling}
                              onClick={handleCancelCampaign}
                            >
                              {cancelling ? (
                                <><Loader2 className="icon-spin me-2" />Annullamento in corso...</>
                              ) : (
                                <><Ban className="me-2" />Annulla Campagna</>
                              )}
                            </button>
                          )}
                          {campaign.status === 'checking_inad' && (
                            <div className="alert alert-info border border-info rounded p-3 mb-3">
                              <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                                <div className="d-flex align-items-center gap-2 fw-semibold text-primary">
                                  <Loader2 className="icon-spin" size={18} />
                                  <span>Verifica domicilio digitale (INAD/Registro Imprese, AgID/PDND) in corso…</span>
                                  {guidaLink('la-campagna-resta-in-verifica-inad')}
                                </div>
                                <div className="d-flex align-items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1"
                                    onClick={() => fetchInadStatus(campaign.id)}
                                    disabled={loadingInadStatus}
                                  >
                                    <RefreshCw className={loadingInadStatus ? 'icon-spin' : ''} size={14} />
                                    Aggiorna stato live
                                  </button>
                                  <button className="btn btn-sm btn-outline-secondary" onClick={() => handleRetryInadCheck(campaign.id)}>
                                    Riprova verifica
                                  </button>
                                  <button className="btn btn-sm btn-outline-warning" onClick={() => handleSkipInadCheck(campaign.id)}>
                                    Salta verifica e procedi
                                  </button>
                                  {(role === 'admin' || campaign.createdBy === username) && (
                                    <button className="btn btn-sm btn-outline-danger" disabled={cancelling} onClick={handleCancelCampaign}>
                                      Annulla campagna
                                    </button>
                                  )}
                                </div>
                              </div>

                              {inadStatusInfo && (
                                <div className="bg-white rounded border p-3 mt-2 shadow-sm">
                                  <div className="d-flex justify-content-between align-items-center small text-muted mb-2 pb-2 border-bottom flex-wrap gap-2">
                                    <span>
                                      Richiesta inviata il: <strong>{inadStatusInfo.requestedAt ? new Date(inadStatusInfo.requestedAt).toLocaleString('it-IT') : 'Recente'}</strong>
                                    </span>
                                    <span>
                                      Stato Batch INAD: <strong>{inadStatusInfo.completedBatches} su {inadStatusInfo.totalBatches} completati</strong>
                                    </span>
                                    {inadStatusInfo.pivaTotal > 0 && (
                                      <span>
                                        Stato Partite IVA (Registro Imprese): <strong>{inadStatusInfo.pivaCompleted} su {inadStatusInfo.pivaTotal} completate</strong>
                                      </span>
                                    )}
                                  </div>
                                  {inadStatusInfo.batches.length > 0 ? (
                                    <div className="d-flex flex-column gap-2">
                                      {inadStatusInfo.batches.map((b, idx) => (
                                        <div
                                          key={b.id || idx}
                                          className="d-flex justify-content-between align-items-center p-2 rounded bg-light border-start border-4"
                                          style={{ borderColor: b.done || b.state === 'DISPONIBILE' ? '#198754' : b.error ? '#dc3545' : '#ffc107' }}
                                        >
                                          <div className="small">
                                            <span className="fw-bold text-dark">Batch {idx + 1}</span> ({b.recipientCount} destinatari)
                                            <div className="font-monospace text-muted" style={{ fontSize: '0.75rem' }}>ID Batch INAD: {b.id}</div>
                                          </div>
                                          <div>
                                            {b.done || b.state === 'DISPONIBILE' ? (
                                              <span className="badge bg-success d-inline-flex align-items-center gap-1">
                                                <Check size={12} /> DISPONIBILE (Pronto)
                                              </span>
                                            ) : b.error ? (
                                              <span className="badge bg-danger d-inline-flex align-items-center gap-1" title={b.error}>
                                                <AlertTriangle size={12} /> ERRORE
                                              </span>
                                            ) : (
                                              <span className="badge bg-warning text-dark d-inline-flex align-items-center gap-1">
                                                <Loader2 className="icon-spin" size={12} />{' '}
                                                {b.state === 'PRESA_IN_CARICO' ? 'Presa in carico' : 'In elaborazione'}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <div className="small text-muted text-center py-1">Inizializzazione batch INAD in corso...</div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                          {campaign.totalRecipients === 0 && campaign.status === 'draft' && (
                            <div className="alert alert-warning small p-2 mt-2 mb-0">
                              <Info /> Carica un file CSV di destinatari per poter lanciare la campagna.
                            </div>
                          )}
                          {(role === 'admin' || campaign.createdBy === username) && (
                            <button
                              className="btn btn-outline-danger w-100 py-2 fw-semibold mt-2"
                              disabled={campaignDeleteLocked(campaign)}
                              title={campaignDeleteLocked(campaign) ? 'Campagna a valore legale: non eliminabile dopo l\'avvio' : undefined}
                              onClick={() => handleDeleteCampaign(campaign.id, campaign.name, campaign.status)}
                            >
                              <Trash2 className="me-2" />Elimina Campagna
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                        </div>
                      </details>
                  </div>
                </div>
                  </>
              ) : null}
            </div>
          )}

        </NotificationDetailProvider>
        </div>
      </main>

      {newVersionAvailable && (
        <div
          className="position-fixed bottom-0 end-0 m-3 p-3 bg-dark text-white rounded shadow-lg d-flex align-items-center gap-3"
          style={{ zIndex: 9999, maxWidth: '440px', border: '1px solid #0d6efd' }}
        >
          <div className="small">
            <div className="fw-bold text-warning d-flex align-items-center gap-1 mb-1">
              <RefreshCw size={14} className="icon-spin" /> Nuova versione di ComunicaPA ({newVersionAvailable})
            </div>
            <div>Lo stack è stato aggiornato. Ricarica la pagina per applicare i nuovi menu e aggiornamenti.</div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary text-nowrap fw-semibold"
            onClick={() => window.location.reload()}
          >
            Ricarica Ora
          </button>
        </div>
      )}

      {unsignedDecision && (
        <UnsignedDecisionModal
          apiFetch={apiFetch}
          campaignId={unsignedDecision.campaignId}
          status={unsignedDecision.status}
          arubaEnabled={unsignedDecision.arubaEnabled}
          signatureRequired={unsignedDecision.signatureRequired}
          onDecision={unsignedDecision.resolve}
        />
      )}
    </div>
    </AppContext>
  );
}
