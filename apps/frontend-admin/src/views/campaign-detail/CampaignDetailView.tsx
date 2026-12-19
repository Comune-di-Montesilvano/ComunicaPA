// Dettaglio campagna (/campagne/:id): riepilogo, grafici, destinatari, azioni.
// Stato e fetch nello store del dettaglio (useCampaignDetailStore, vivo anche
// a vista smontata); qui solo finestre, flag d'azione e polling della vista.

import React, { useState, useEffect, useRef } from 'react';
import { CampaignSummary, type OutcomeSegment, type OutcomeTone, type KeyFigure } from '../../components/campaign-detail/CampaignSummary';
import { ToolbarMenu } from '../../components/campaign-detail/ToolbarMenu';
import { RESEND_JOB_STATUS_LABELS, buildResendFilters } from '../../resend-scan';
import { isPosteTrackableService } from '@comunicapa/shared-types';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Mail, MailOpen, Smartphone, HelpCircle, Hourglass, Truck, Ban, X, Clock, RotateCcw, Loader2, Download, Check,
  RotateCw, CheckCircle2, XCircle, AlertTriangle, Trash2, Pencil, PieChart as PieChartIcon, FileSpreadsheet,
  FileText, History, Info, RefreshCw, CheckCheck, Upload, Filter, Stamp, BarChart3, ShieldCheck, Rocket,
  ArrowDown, ArrowUp, ArrowUpDown, Users, Euro, ChevronDown,
} from 'lucide-react';
import { CHANNELS_REGISTRY, getChannelMeta, channelLabel } from '../../data/channels';
import { routeKey } from '../../routes';
import { GUIDA_DATE_TERMINI } from '../../guida';
import { errorMessage } from '../../error-message';
import { SEND_RECIPIENT_STATUS_META, sendRecipientDisplayStatus } from '../../send-recipient-status';
import { ActionError, rethrowAction } from '../../action-error';
import { ApiAuthError } from '../../api';
import { notify } from '../../notify';
import { STATUS_META, SEND_STATUS_META, POSTAL_STATUS_META, POSTAL_DELIVERY_STATUS_META, postalBadgeExtra, formatEuroCents, SEND_STATUS_SINCE_TITLE } from '../../format';
import type { CampaignChannelConfig } from '../../stores/campaigns';
import { useRubberBand } from '../../lib/use-rubber-band';
import { rowStagger, useRowsAnimation } from '../../lib/use-rows-animation';
import { useSkeletonHandoff } from '../../lib/use-skeleton-handoff';
import { ChannelBadge, StatusBadge, SendStatusBadge, SendStatusSinceCell, PostalDeliveryStatusBadge } from '../../ui/badges';
import { useApp, useNotificationDetail } from '../../app-context';
import { campaignAllFailed, campaignDeleteLocked, campaignIsLegalValue, deleteCampaignPrompt, handleDeleteCampaign } from '../../campaign-actions';
import { ActionButton } from '../../components/ui/ActionButton';
import { ConfirmButton } from '../../components/ui/ConfirmButton';
import { browserStorage, pushRecent } from '../../lib/local-memory';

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
    if (!status) return 'var(--bo-data-silver)';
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
  delivered: { label: 'Consegnato', badge: 'bg-success-subtle text-success-emphasis border', color: 'var(--bo-data-green)', tone: 'ok', icon: CheckCircle2 },
  not_delivered: { label: 'Non consegnato', badge: 'bg-danger-subtle text-danger-emphasis border', color: 'var(--bo-data-red)', tone: 'ko', icon: XCircle },
  in_progress: { label: 'In corso', badge: 'bg-light text-dark border', color: 'var(--bo-data-silver)', tone: 'muted', icon: Clock },
  no_legal_value: { label: 'Senza valore legale (solo App IO)', badge: 'bg-info-subtle text-info-emphasis border', color: 'var(--bo-data-cyan)', tone: 'alt', icon: Smartphone },
  no_ar: { label: 'Senza AR', badge: 'bg-secondary-subtle text-secondary-emphasis border', color: 'var(--bo-data-grey)', tone: 'muted', icon: HelpCircle },
  unclassified: { label: 'Non classificato', badge: 'bg-secondary-subtle text-secondary-emphasis border', color: 'var(--bo-data-grey)', tone: 'muted', icon: HelpCircle },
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
// Avviso del bottone «Rimanda a questi N»: l'elenco destinatari si calcola
// all'armo e lo stesso elenco viene agito alla conferma (chiave campagna:categoria);
// la voce si toglie alla conferma o al disarmo senza conferma (onDisarm).
const resendOutcomePending = new Map<string, Promise<string[]>>();
function ResendOutcomeWarning({ ids }: { ids: Promise<string[]> }): React.JSX.Element {
  const [n, setN] = useState<number | 'error' | null>(null);
  useEffect(() => {
    let live = true;
    ids.then((l) => { if (live) setN(l.length); }, () => { if (live) setN('error'); });
    return () => { live = false; };
  }, [ids]);
  if (n === null) return <>Conto i destinatari…</>;
  if (n === 'error') return <>Errore durante il resend.</>;
  if (n === 0) return <>Nessun destinatario trovato per questa categoria.</>;
  return <>{`Rimandare il contenuto corretto a ${n} destinatari? Il canale primario POSTAL/SEND non verrà mai ripetuto.`}</>;
}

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
  IN_VALIDATION: 'var(--bo-data-grey)',
  ACCEPTED: 'var(--bo-data-cyan)',
  DELIVERING: 'var(--bo-data-yellow)',
  DELIVERED: 'var(--bo-data-blue)',
  VIEWED: 'var(--bo-data-green)',
  EFFECTIVE_DATE: 'var(--bo-data-teal)',
  PAID: 'var(--bo-data-indigo)',
  UNREACHABLE: 'var(--bo-data-orange)',
  REFUSED: 'var(--bo-data-red)',
  RETURNED_TO_SENDER: 'var(--bo-data-pink)',
  CANCELLED: 'var(--bo-data-silver)',
};

const POSTAL_STATUS_PIE_COLORS: Record<string, string> = {
  FAILED: 'var(--bo-data-red)',
  Accettato: 'var(--bo-data-grey)',
  Sospeso: 'var(--bo-data-grey)',
  Verificato: 'var(--bo-data-cyan)',
  Normalizzazione: 'var(--bo-data-yellow)',
  Inviato: 'var(--bo-data-cyan)',
  Elaborato: 'var(--bo-data-cyan)',
  AttesaStampa: 'var(--bo-data-cyan)',
  Confermato: 'var(--bo-data-blue)',
  Rimandato: 'var(--bo-data-yellow)',
  Consegnato: 'var(--bo-data-green)',
  NonConsegnato: 'var(--bo-data-red)',
  ConsegnaParziale: 'var(--bo-data-yellow)',
  Errore: 'var(--bo-data-red)',
  Eliminato: 'var(--bo-data-grey)',
};

const POSTAL_DELIVERY_STATUS_PIE_COLORS: Record<string, string> = {
  FAILED: 'var(--bo-data-red)',
  AppIoSostituito: 'var(--bo-data-cyan)',
  DirottatoAPec: 'var(--bo-data-indigo)',
  NonTracciato: 'var(--bo-data-silver)',
  ConsegnatoVerificaPoste: 'var(--bo-data-teal)',
  'Accettato online': 'var(--bo-data-cyan)',
  'Consegnato': 'var(--bo-data-green)',
  'Consegnato a persona abilitata': 'var(--bo-data-green)',
  'Consegnato CAF': 'var(--bo-data-green)',
  'Assente': 'var(--bo-data-yellow)',
  'Assente – avviso lasciato': 'var(--bo-data-yellow)',
  'Giacenza': 'var(--bo-data-yellow)',
  'In lavorazione': 'var(--bo-data-cyan)',
  'Rifiuto': 'var(--bo-data-red)',
  'Sconosciuto': 'var(--bo-data-red)',
  'Trasferito': 'var(--bo-data-red)',
  'Deceduto': 'var(--bo-data-grey)',
  'Consegnato a Domicilio': 'var(--bo-data-green)',
  'Consegnato a Sportello': 'var(--bo-data-green)',
  'Consegnato in Digitale': 'var(--bo-data-green)',
  'Compiuta Giacenza': 'var(--bo-data-green)',
  'Invio Rifiutato': 'var(--bo-data-green)',
  'In giacenza': 'var(--bo-data-yellow)',
};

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
            <text x="50%" y="44%" textAnchor="middle" dominantBaseline="middle" className="fw-bold" style={{ fontSize: '1.2rem', fill: 'var(--bo-ink-1)' }}>
              {topPct}%
            </text>
            <text x="50%" y="62%" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: '0.65rem', fill: 'var(--bo-ink-3)', fontWeight: 600 }}>
              {topItem?.label ? shortCenterLabel(topItem.label) : ''}
            </text>
            <Tooltip contentStyle={PIE_TOOLTIP_STYLE} formatter={(val, name) => [`${val} (${total > 0 ? Math.round((Number(val) / total) * 100) : 0}%)`, name || 'Quantità']} />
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
              <div className="progress" style={{ height: 4, borderRadius: 2, backgroundColor: 'var(--bo-neutral-soft)' }}>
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
              <div className="progress" style={{ height: 4, borderRadius: 2, backgroundColor: 'var(--bo-neutral-soft)' }}>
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

// Tooltip predefinito di recharts (fondo #fff, bordo #ccc) con i ruoli del tema.
const PIE_TOOLTIP_STYLE: React.CSSProperties = { backgroundColor: 'var(--bo-tooltip-bg)', borderColor: 'var(--bo-chart-tip-line)' };
const PIE_COLORS = ['var(--bo-data-navy)', 'var(--bo-tone-plum)', 'var(--bo-data-gold)', 'var(--bo-tone-green)', 'var(--bo-data-primary)'];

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

export function CampaignDetailView(): React.JSX.Element {
  const { role, username, apiFetch, route, navigate, linkProps, guidaLink, config, detail, campaignsStore } = useApp();
  const { postalProviders } = config;
  const { campaigns, fetchCampaigns } = campaignsStore;
  const { openNotificationDetail } = useNotificationDetail();
  const {
    selectedCampaignId, campaign, loadingCampaignDetail, detailError, failureGroups, retryingGroup,
    setRetryingGroup, setRetryBulkJobId, retryBulkStatus, setRetryBulkStatus, pendingPecReview,
    setPendingPecReview, recipientsPage, recipientsSearch, setRecipientsSearch, recipientsPageNum,
    setRecipientsPageNum, recipientsStatusFilter, setRecipientsStatusFilter, recipientsDeliveryStatusFilter,
    setRecipientsDeliveryStatusFilter, recipientsPostalDeliveryStatusFilter,
    setRecipientsPostalDeliveryStatusFilter, recipientsSortBy, setRecipientsSortBy, recipientsSortDir,
    setRecipientsSortDir, recipientsTagsFilter, setRecipientsTagsFilter, recipientsDownloadFilter,
    setRecipientsDownloadFilter, recipientsDownloadChannelFilter, setRecipientsDownloadChannelFilter,
    recipientsResentFilter, setRecipientsResentFilter, recipientsFiltersPanelOpen,
    setRecipientsFiltersPanelOpen, recipientsFilterOptions, channelBreakdown, effectiveChannelBreakdown,
    campaignSendStageCounts, sendStatusBreakdown, postalStatusBreakdown, maggioliSummary,
    postalDeliveryStatusBreakdown, campaignCost, campaignCostSavings, campaignPaymentTotal,
    downloadCombinations, postalNoDigitalDownloaded, resendLatestJob, resendJobHistory,
    posteRun, setPosteRun, inadStatusInfo, loadingInadStatus, fetchResendLatestJob, fetchCampaignDetail,
    fetchPendingPecReview, fetchInadStatus, fetchFailureGroups, fetchChannelBreakdown,
    fetchEffectiveChannelBreakdown, fetchCampaignSendStageCounts, fetchSendStatusBreakdown,
    fetchPostalStatusBreakdown, fetchPostalDeliveryStatusBreakdown, fetchCampaignCost,
    fetchCampaignCostSavings, fetchCampaignPaymentTotal, fetchRecipientsPage, fetchRecipientsFilterOptions,
    fetchDownloadCombinationStats, launching, setLaunching, cancelling, setCancelling, resendingOutcome,
    setResendingOutcome, resendStarting, setResendStarting, setOcrImportOpen,
  } = detail;
  // Apertura riuscita: la campagna va in testa a "Aperte di recente" della
  // dashboard (memoria locale per operatore, solo id e nome).
  const openedCampaignName = campaign && campaign.id === selectedCampaignId ? campaign.name : null;
  useEffect(() => {
    if (!selectedCampaignId || openedCampaignName === null || !username) return;
    const st = browserStorage();
    if (st) pushRecent(st, username, { id: selectedCampaignId, name: openedCampaignName }, new Date());
  }, [selectedCampaignId, openedCampaignName, username]);
  const [postalErrorsResetting, setPostalErrorsResetting] = useState(false);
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
  const [contentCorrectionOpen, setContentCorrectionOpen] = useState(false);
  const [contentCorrectionSubject, setContentCorrectionSubject] = useState('');
  const [contentCorrectionBody, setContentCorrectionBody] = useState('');
  const [contentCorrectionSaving, setContentCorrectionSaving] = useState(false);
  const [contentCorrectionError, setContentCorrectionError] = useState<string | null>(null);

  const startResendPrompt = () =>
    `Riverificare ${recipientsPage?.total ?? 0} destinatari su ANPR (persone) e Registro Imprese (imprese) per preparare il reinvio?\n\n`
    + 'Non parte nessun invio: a verifica conclusa rivedi gli esiti, scegli riga per riga l\'indirizzo da usare e crei una bozza di campagna.';
  const handleStartResend = async () => {
    if (!selectedCampaignId) return;
    const total = recipientsPage?.total ?? 0;
    if (total === 0) return;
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
        throw new ActionError(Array.isArray(data.message) ? data.message.join(' ') : (data.message || 'Avvio della verifica non riuscito.'));
      }
      if (data.expectedTotal != null && data.total !== data.expectedTotal) {
        notify.info(`Nel frattempo i destinatari filtrati sono cambiati: la verifica riguarda ${data.total} destinatari invece di ${data.expectedTotal}.`);
      }
      navigate({ view: 'reinvio-esito', resendJobId: data.jobId }, { origin: 'auto' });
    } catch (err) {
      rethrowAction(err, 'Avvio della verifica non riuscito.');
    } finally {
      setResendStarting(false);
    }
  };

  // Avviso nel dettaglio campagna: segue l'avanzamento di una verifica in corso.
  useEffect(() => {
    if (!selectedCampaignId) return;
    if (resendLatestJob?.status !== 'processing' && resendLatestJob?.conversionStatus !== 'processing') return;
    const id = selectedCampaignId;
    const t = setInterval(() => { void fetchResendLatestJob(id); }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCampaignId, resendLatestJob?.status, resendLatestJob?.conversionStatus]);

  // Ogni cambio di route (navigate o Indietro/Avanti, anche verso un'altra
  // campagna) chiude il menu tag destinatari. Abbinamento OCR: App.
  const currentRouteKey = routeKey(route);
  useEffect(() => {
    setRecipientsTagsMenuOpen(false);
  }, [currentRouteKey]);

  // Auto-refresh campaign detail if running/queued. Aggiorna anche i pannelli
  // di breakdown/statistiche, non solo l'oggetto campaign principale — prima
  // solo lo stato/badge si aggiornava da solo, i grafici e i conteggi per
  // canale restavano fermi allo snapshot del primo caricamento.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (selectedCampaignId && campaign) {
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
  }, [selectedCampaignId, campaign]);

  // "Download per Canale": polling indipendente dallo status campagna, stesso
  // principio del pannello PEC difformi sotto — un cittadino può scaricare
  // l'allegato in qualunque momento durante la retention, su QUALUNQUE
  // canale (non solo SEND/POSTAL come il gate hasAsyncDeliveryTracking sopra,
  // pensato per lo stato di consegna, non per i download). Bug reale
  // segnalato dal vivo: pannello fermo allo snapshot iniziale su una
  // campagna EMAIL/PEC già completata, aggiornato solo uscendo e rientrando.
  useEffect(() => {
    if (!selectedCampaignId) return undefined;
    fetchDownloadCombinationStats(selectedCampaignId);
    const timer = setInterval(() => fetchDownloadCombinationStats(selectedCampaignId), 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [selectedCampaignId]);

  // Pannello PEC difformi: proprio polling indipendente dallo status
  // campagna (un PENDING_REVIEW può restare aperto anche a campagna
  // COMPLETED — non è la stessa condizione del poller sopra).
  useEffect(() => {
    if (!selectedCampaignId || campaign?.channelType !== 'PEC') {
      setPendingPecReview([]);
      return;
    }
    fetchPendingPecReview(selectedCampaignId);
    const timer = setInterval(() => fetchPendingPecReview(selectedCampaignId), 3000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch*/apiFetch non memoizzate: in deps rifarebbero la richiesta a ogni render; il trigger sono i valori elencati
  }, [selectedCampaignId, campaign?.channelType]);
  // Uscendo dal dettaglio l'elenco si svuota (prima: stesso effetto con la vista nelle dipendenze).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- setter stabile
  useEffect(() => () => setPendingPecReview([]), []);

  // Ricarica la pagina destinatari su cambio pagina/ricerca/filtri/ordinamento
  // (debounce 300ms solo sul testo di ricerca per non appesantire la digitazione,
  // istantaneo 0ms per ordinamento, filtri e paginazione)
  const prevSearchRef = useRef(recipientsSearch);
  useEffect(() => {
    if (!selectedCampaignId) return undefined;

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
  }, [selectedCampaignId, recipientsPageNum, recipientsSearch, recipientsStatusFilter, recipientsDeliveryStatusFilter, recipientsTagsFilter, recipientsDownloadFilter, recipientsDownloadChannelFilter, recipientsResentFilter, recipientsPostalDeliveryStatusFilter, recipientsSortBy, recipientsSortDir]);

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
        throw new ActionError(body?.message || 'Errore durante la risoluzione del conflitto PEC.');
      }
      setPendingPecReview((prev) => prev.filter((r) => r.recipientId !== recipientId));
      fetchCampaignDetail(campaignId);
    } catch (err) {
      rethrowAction(err, 'Errore di connessione durante la risoluzione del conflitto PEC.');
    } finally {
      setPecReviewResolving(null);
    }
  };
  // group null = tutti i destinatari falliti, qualunque sia il motivo.
  const retryGroupPrompt = (group: { errorMessage: string; count: number } | null) => {
    const totalFailed = failureGroups.reduce((sum, g) => sum + g.count, 0);
    return group
      ? `Rimettere in coda ${group.count} destinatari con errore "${group.errorMessage}"?`
      : `Rimettere in coda tutti i ${totalFailed} destinatari con invio fallito, qualunque sia il motivo?`;
  };
  const handleRetryGroup = async (group: { errorMessage: string; count: number; recipientIds: string[] } | null) => {
    if (!selectedCampaignId) return;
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
      setRetryingGroup(null);
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err));
    }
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
        notify.error('Errore durante il download del report');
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
      notify.error('Errore durante il download del report');
    }
  };

  const handleExportSendReport = async (variant: 'attuale' | 'storico') => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-send-report-${variant}.csv`);
      if (!res.ok) {
        notify.error('Errore durante il download del report');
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
      notify.error('Errore durante il download del report');
    }
  };

  const handleExportPostalReport = async (variant: 'attuale' | 'storico') => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-postal-report-${variant}.csv`);
      if (!res.ok) {
        notify.error('Errore durante il download del report');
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
      notify.error('Errore durante il download del report');
    }
  };


  const handleExportMaggioli = async (variant: 'notifiche' | 'mancate') => {
    if (!campaign) return;
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/export-maggioli-${variant}.txt`);
      if (!res.ok) {
        notify.error('Errore durante l\'esportazione per Maggioli');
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
      notify.error('Errore durante l\'esportazione per Maggioli');
    }
  };

  const handlePosteCheckCampaign = async () => {
    if (!campaign) return;
    const campaignId = campaign.id;
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/postal/poste-check`, { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        notify.error(body.message || "Errore durante l'avvio della verifica su Poste.");
        return;
      }
      const { total } = await res.json();
      if (total === 0) {
        notify.info('Nessuna notifica Non consegnata da verificare su Poste.');
        return;
      }
      // Il polling dell'avanzamento lo fa l'useEffect legato a selectedCampaignId.
      setPosteRun({ campaignId, running: true, total, done: 0, delivered: 0, returned: 0, errors: 0, remaining: total });
    } catch (err) {
      if (!(err instanceof ApiAuthError)) notify.error("Errore durante l'avvio della verifica su Poste.");
    }
  };

  const handleResetPostalErrorsForRecheck = async () => {
    if (!campaign) return;
    setPostalErrorsResetting(true);
    try {
      const res = await apiFetch(`/campaigns/${campaign.id}/postal/reset-errors-for-recheck`, { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        notify.error(body.message || 'Errore durante il reset dello stato GlobalCom.');
        return;
      }
      const data = await res.json();
      if (data.resetCount > 0) notify.success(`${data.resetCount} raccomandate resettate — il ricontrollo automatico le riprende entro un minuto.`);
      else notify.info('Nessuna raccomandata in Errore con IDPRO da ricontrollare.');
      fetchCampaignDetail(campaign.id);
      fetchRecipientsPage(campaign.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) notify.error('Errore durante il reset dello stato GlobalCom.');
    } finally {
      setPostalErrorsResetting(false);
    }
  };
  const handlePageChange = (newPage: number) => {
    rows.trigger(recipientsPageNum, newPage);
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


  const handleLaunchCampaign = async () => {
    if (!campaign) return;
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
      await fetchCampaignDetail(campaign.id);
      await fetchCampaigns();
    } finally {
      setLaunching(false);
    }
  };

  const handleRetryInadCheck = async (campaignId: string) => {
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
      notify.info(`Verifica riprovata. INAD (AgID) sta ancora elaborando la richiesta (${states}). La campagna procederà automaticamente non appena INAD renderà disponibili i dati.`);
    }
  };

  const handleSkipInadCheck = async (campaignId: string) => {
    const res = await apiFetch(`/campaigns/${campaignId}/inad-check/skip`, { method: 'POST' });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || 'Errore durante il salto della verifica INAD');
    }
    await fetchCampaignDetail(campaignId);
    await fetchCampaigns();
  };

  const cancelCampaignPrompt = () =>
    `Annullare la campagna "${campaign?.name}"? I messaggi già inviati NON verranno toccati, ma quelli ancora in coda saranno eliminati e non potranno più essere inviati. L'operazione è irreversibile.`;
  const handleCancelCampaign = async () => {
    if (!campaign) return;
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
      notify.success(`Campagna annullata. Destinatari rimossi dalla coda: ${data.cancelled}.`);
      await fetchCampaignDetail(campaign.id);
      await fetchCampaigns();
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

  // Elenco destinatari del rimando per categoria, calcolato all'armo del bottone
  // (resendOutcomeWarning) e riusato alla conferma: il numero nell'avviso è
  // sempre quello davvero agito.
  //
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
  const loadResendOutcomeIds = async (campaignId: string, outcome: 'both' | 'inadDiverted'): Promise<string[]> => {
    if (outcome === 'both') {
      const res = await apiFetch(`/campaigns/${campaignId}/recipients-by-channel-outcome?outcome=both`);
      const body = await res.json();
      return body.recipientIds || [];
    }
    return (recipientsPage?.items || [])
      .filter((r) => r.inadCheck?.diverted)
      .map((r) => r.id);
  };
  const resendOutcomeWarning = (campaignId: string, outcome: 'both' | 'inadDiverted') => {
    const ids = loadResendOutcomeIds(campaignId, outcome);
    ids.catch(() => undefined);
    resendOutcomePending.set(`${campaignId}:${outcome}`, ids);
    return <ResendOutcomeWarning ids={ids} />;
  };
  const handleResendByOutcome = async (campaignId: string, outcome: 'both' | 'inadDiverted', _count: number) => {
    setResendingOutcome(outcome);
    try {
      const key = `${campaignId}:${outcome}`;
      const pending = resendOutcomePending.get(key);
      resendOutcomePending.delete(key);
      const recipientIds = await (pending ?? loadResendOutcomeIds(campaignId, outcome));
      if (recipientIds.length === 0) {
        throw new ActionError('Nessun destinatario trovato per questa categoria.');
      }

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
      // Conteggi dell'esito: non stanno nella spunta del bottone
      const resendSummary = `Rimandati: ${resent}. Saltati: ${skipped}. Errori: ${errored}.`;
      if (errored > 0) notify.error(resendSummary);
      else notify.info(resendSummary);
    } catch (err) {
      rethrowAction(err, 'Errore durante il resend.');
    } finally {
      setResendingOutcome(null);
    }
  };

  const rows = useRowsAnimation(recipientsPage);
  const handoff = useSkeletonHandoff(loadingCampaignDetail && !campaign);
  const [recipientsScroller, setRecipientsScroller] = useState<HTMLDivElement | null>(null);
  useRubberBand(recipientsScroller);

  return (
    <>
      <div className={handoff.className} onAnimationEnd={handoff.onAnimationEnd}>
        {/* Il ritorno all'elenco è il link «Lista Campagne» del titolo in alto. */}

        {loadingCampaignDetail && !campaign ? (
          <div role="status" aria-label="Caricamento dati campagna">
            <div className="card shadow-sm mb-3">
              <div className="card-body">
                <span className="sk mb-3" style={{ width: '40%', height: 22 }} />
                <span className="sk mb-2" style={{ width: '70%', height: 14 }} />
                <span className="sk" style={{ width: '55%', height: 14 }} />
              </div>
            </div>
            <div className="card shadow-sm">
              <div className="card-body">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="d-flex align-items-center gap-3 py-2">
                    <span className="sk" style={{ width: '28%', height: 14 }} />
                    <span className="sk" style={{ width: '18%', height: 14 }} />
                    <span className="sk ms-auto" style={{ width: 80, height: 18, borderRadius: 9 }} />
                  </div>
                ))}
              </div>
            </div>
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
                  ? seg('pending', 'In attesa', b.count, 'muted', 'delivery', PENDING_DELIVERY_STATUS_SENTINEL, 'var(--bo-data-silver)')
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
                              <ActionButton
                                className="btn btn-sm btn-outline-secondary me-2"
                                disabled={pecReviewResolving === r.recipientId}
                                onAction={() => handleResolvePecReview(campaign.id, r.recipientId, false)}
                              >
                                Mantieni PEC su file
                              </ActionButton>
                              <ActionButton
                                className="btn btn-sm btn-outline-primary"
                                disabled={pecReviewResolving === r.recipientId}
                                onAction={() => handleResolvePecReview(campaign.id, r.recipientId, true)}
                              >
                                Usa PEC trovata
                              </ActionButton>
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
                          <ConfirmButton
                            className="btn btn-sm btn-outline-primary d-inline-flex align-items-center text-nowrap"
                            disabled={resendStarting}
                            title="Riverifica su ANPR e Registro Imprese i destinatari filtrati e prepara una nuova campagna con gli indirizzi aggiornati e gli stessi documenti"
                            confirmLabel="Confermi la riverifica?"
                            warning={startResendPrompt}
                            onConfirm={handleStartResend}
                          >
                            {resendStarting ? <Loader2 className="me-1 icon-spin" size={14} /> : <RotateCcw className="me-1" size={14} />}
                            Reinvia filtrati ({recipientsPage?.total ?? 0})
                          </ConfirmButton>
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
                                onClick={() => setOcrImportOpen(true)}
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
                          className="form-control form-control-sm list-search"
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
                      style={{ position: 'relative', background: 'var(--bo-tint-soft)', boxShadow: 'inset 4px 0 0 var(--bo-primary)' }}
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
                          background: 'var(--bo-tint-soft)',
                          borderTop: '1px solid var(--bo-border)',
                          borderLeft: '1px solid var(--bo-border)',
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
                      <div ref={setRecipientsScroller} className="table-responsive" style={{ maxHeight: 'max(420px, calc(100vh - 260px))', overflowY: 'auto' }}>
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
                          <tbody key={rows.key} className={rows.className}>
                            {recipientsPage.items.map((r, rowIdx) => {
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
                              <tr key={r.id} style={{ cursor: 'pointer', ...rowStagger(rowIdx) }} onClick={() => openNotificationDetail(r.id)}>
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
                          'Inviati con successo': 'var(--bo-data-green)',
                          'Falliti': 'var(--bo-data-red)',
                          'In coda': 'var(--bo-data-grey)',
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
                            color: item.status ? (POSTAL_DELIVERY_STATUS_PIE_COLORS[item.status] ?? stableColorForKey(item.status)) : 'var(--bo-data-silver)',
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

                        const colorFor = (c: { channels: string[] }) => (c.channels.length === 0 ? 'var(--bo-data-silver)' : stableColorForKey(c.channels.join('+')));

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
                              ? { background: 'linear-gradient(90deg, #e53935, #fb8c00, #fdd835, #43a047, #1e88e5, #8e24aa)', color: '#fff' } // theme-ok: arcobaleno della stampa a colori, testo bianco su pieno in entrambi i temi
                              : { background: '#6c757d', color: '#fff' } // theme-ok: grigio pieno della stampa b/n, testo bianco 4.7:1 in entrambi i temi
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
                        className="p-2 bg-white border rounded small bo-citizen-preview"
                        data-theme="light"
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
                                <ConfirmButton className="btn btn-sm btn-link p-0"
                                  disabled={resendingOutcome === 'both'}
                                  confirmLabel="Confermi il reinvio?"
                                  warning={() => resendOutcomeWarning(campaign.id, 'both')}
                                  onDisarm={() => resendOutcomePending.delete(`${campaign.id}:both`)}
                                  onConfirm={() => handleResendByOutcome(campaign.id, 'both', channelBreakdown.both)}>
                                  {resendingOutcome === 'both' ? 'Invio...' : `Rimanda a questi ${channelBreakdown.both}`}
                                </ConfirmButton>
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
                                <ConfirmButton className="btn btn-sm btn-link p-0"
                                  disabled={resendingOutcome === 'inadDiverted'}
                                  confirmLabel="Confermi il reinvio?"
                                  warning={() => resendOutcomeWarning(campaign.id, 'inadDiverted')}
                                  onDisarm={() => resendOutcomePending.delete(`${campaign.id}:inadDiverted`)}
                                  onConfirm={() => handleResendByOutcome(campaign.id, 'inadDiverted', channelBreakdown.inadDiverted)}>
                                  {resendingOutcome === 'inadDiverted' ? 'Invio...' : `Rimanda a questi ${channelBreakdown.inadDiverted}`}
                                </ConfirmButton>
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
                          <ConfirmButton
                            className="btn btn-sm btn-primary"
                            disabled={retryingGroup !== null}
                            confirmLabel="Confermi la rimessa in coda?"
                            warning={() => retryGroupPrompt(null)}
                            onConfirm={() => handleRetryGroup(null)}
                          >
                            <RotateCw className="me-1" />
                            {retryingGroup === RETRY_ALL_FAILED_KEY
                              ? 'Rimetto in coda...'
                              : `Rimetti in coda tutti i falliti (${failureGroups.reduce((sum, g) => sum + g.count, 0)})`}
                          </ConfirmButton>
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
                                  <ConfirmButton
                                    className="btn btn-sm btn-outline-primary"
                                    disabled={retryingGroup !== null}
                                    confirmLabel="Confermi la rimessa in coda?"
                                    warning={() => retryGroupPrompt(g)}
                                    onConfirm={() => handleRetryGroup(g)}
                                  >
                                    <RotateCw className="me-1" />
                                    {retryingGroup === g.errorMessage ? 'Rimetto in coda...' : 'Rimetti in coda tutti'}
                                  </ConfirmButton>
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
                      <ConfirmButton
                        className="btn btn-success w-100 py-2 fw-semibold act-launch"
                        disabled={campaign.totalRecipients === 0 || launching}
                        confirmLabel="Confermi il lancio?"
                        warning={() => `Sei sicuro di voler lanciare la campagna "${campaign.name}"? L'invio ai destinatari avverrà asincronamente.`}
                        onConfirm={handleLaunchCampaign}
                        successToast="Campagna lanciata con successo!"
                      >
                        {launching ? (
                          <><Loader2 className="icon-spin me-2" />Lancio in corso...</>
                        ) : (
                          <><Rocket className="me-2" />Lancia Campagna</>
                        )}
                      </ConfirmButton>
                    )}
                    {campaign.status === 'queued' && (role === 'admin' || campaign.createdBy === username) && (
                      <ConfirmButton
                        className="btn btn-outline-danger w-100 py-2 fw-semibold"
                        disabled={cancelling}
                        confirmLabel="Confermi l'annullo?"
                        warning={cancelCampaignPrompt}
                        onConfirm={handleCancelCampaign}
                      >
                        {cancelling ? (
                          <><Loader2 className="icon-spin me-2" />Annullamento in corso...</>
                        ) : (
                          <><Ban className="me-2" />Annulla Campagna</>
                        )}
                      </ConfirmButton>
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
                            <ActionButton className="btn btn-sm btn-outline-secondary" onAction={() => handleRetryInadCheck(campaign.id)}>
                              Riprova verifica
                            </ActionButton>
                            <ConfirmButton className="btn btn-sm btn-outline-warning"
                              confirmLabel="Confermi il salto della verifica?"
                              warning="Saltare la verifica INAD e procedere con i canali configurati?"
                              onConfirm={() => handleSkipInadCheck(campaign.id)}>
                              Salta verifica e procedi
                            </ConfirmButton>
                            {(role === 'admin' || campaign.createdBy === username) && (
                              <ConfirmButton className="btn btn-sm btn-outline-danger" disabled={cancelling}
                                confirmLabel="Confermi l'annullo?"
                                warning={cancelCampaignPrompt}
                                onConfirm={handleCancelCampaign}>
                                Annulla campagna
                              </ConfirmButton>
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
                                    style={{ borderColor: b.done || b.state === 'DISPONIBILE' ? 'var(--bo-data-green)' : b.error ? 'var(--bo-data-red)' : 'var(--bo-data-yellow)' }}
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
                      <ConfirmButton
                        className="btn btn-outline-danger w-100 py-2 fw-semibold mt-2"
                        disabled={campaignDeleteLocked(campaign)}
                        title={campaignDeleteLocked(campaign) ? 'Campagna a valore legale: non eliminabile dopo l\'avvio' : undefined}
                        confirmLabel="Confermi l'eliminazione?"
                        warning={() => deleteCampaignPrompt(campaign.name, campaign.status)}
                        onConfirm={() => handleDeleteCampaign({ apiFetch, fetchCampaigns, navigate, selectedCampaignId }, campaign.id)}
                      >
                        <Trash2 className="me-2" />Elimina Campagna
                      </ConfirmButton>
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
    </>
  );
}
