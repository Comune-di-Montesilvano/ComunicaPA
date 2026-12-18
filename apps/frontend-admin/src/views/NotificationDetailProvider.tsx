// Pannello "Dettaglio Notifica": stato, azioni e finestra. Si apre da
// Dashboard, Ricerca Notifiche e dettaglio campagna con
// useNotificationDetail().openNotificationDetail(recipientId); si chiude con
// Esc, clic sullo sfondo e a ogni cambio di route (Indietro compreso).

import React, { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { COUNTRIES, matchCountry, isPosteTrackableService } from '@comunicapa/shared-types';
import {
  Ban, Check, Copy, Download, Euro, HelpCircle, Link, Loader2, MailOpen, MapPin, Pencil, RefreshCw,
  RotateCcw, RotateCw, Search, Smartphone,
} from 'lucide-react';
import { ApiAuthError } from '../api';
import { NotificationDetailContext, useApp, useLatestCallback, type NotificationDetailApi } from '../app-context';
import { useBackdropClose } from '../backdrop-close';
import { NotificationVerdict, NotificationTimeline } from '../components/notification-detail/NotificationJourney';
import { latestSendPosteLetter, posteVerificationsOf, sendAttemptName, sendPosteLetters, type JourneyLabels } from '../components/notification-detail/journey';
import { sendDocumentLabel, type SendDocumentItem } from '../components/notification-detail/send-documents';
import type { SendTimelineEvent } from '../components/notification-detail/send-timeline';
import { ATTACHMENT_RESTRICTED_MESSAGE } from '../components/signature/SignaturePanel';
import { getChannelMeta } from '../data/channels';
import {
  POSTAL_STATUS_META, SEND_STATUS_META, SEND_STATUS_SINCE_TITLE, formatEuroCents, formatExternalErrorMessage,
  postalBadgeExtra, sendLastCheckedLabel,
} from '../format';
import { isPlainClick, routeKey, routeToPath } from '../routes';
import { ChannelBadge, PostalDeliveryStatusBadge, SendStatusBadge, SendStatusSinceCell, StatusBadge } from '../ui/badges';

function PostalStatusBadge({ status }: { status: string | null | undefined }): React.JSX.Element {
  if (!status) return <span className="badge bg-light text-dark border">In corso</span>;
  const meta = POSTAL_STATUS_META[status] ?? { label: status, badge: 'bg-light text-dark border', icon: HelpCircle };
  const Icon = meta.icon;
  return <span className={`badge ${meta.badge}`}><Icon className="me-1" size={14} />{meta.label}</span>;
}

// Etichette per verdetto e percorso del dettaglio notifica (stessi registri
// usati altrove: nessuna label duplicata per canale/stato).
const NOTIF_JOURNEY_LABELS: JourneyLabels = {
  channel: (c) => getChannelMeta(c).label,
  postalStatus: (s) => POSTAL_STATUS_META[s]?.label ?? s,
  sendStatus: (s) => SEND_STATUS_META[s]?.label ?? s,
};

/** Risposta di GET admin/notifications-search/:recipientId. */
interface NotifDetail {
  recipient: { id: string; codiceFiscale: string; fullName: string | null; email: string | null; pec: string | null; status: string; physicalAddress: { address: string; municipality: string; zip?: string; province?: string; foreignState?: string | null } | null; externalId?: string | null };
  campaign: { id: string; name: string; channelType: string; postalServiceType?: string | null; postalReturnReceipt?: boolean };
  attempts: Array<{ attemptNumber: number; status: string; channelType: string; errorMessage: string | null; sentAt: string | null; createdAt: string; appIo: { attempted: false } | { attempted: true; success: boolean; error: string | null; messageId?: string | null }; appIoMessageId?: string | null; iun?: string | null; sendStatus?: string | null; sendStatusUpdatedAt?: string | null; sendStatusSince?: string | null; sendLastCheckedAt?: string | null; sendStatusHistory?: Array<{ status: string; activeFrom: string }> | null; sendTimeline?: SendTimelineEvent[] | null; postalTrackingId?: string | null; postalStatus?: string | null; postalStatusUpdatedAt?: string | null; postalDeliveryStatus?: string | null; postalDeliveryCode?: number | null; postalDeliveryDate?: string | null; postalAcceptanceId?: string | null; postalStatusHistory?: Array<{ stato: string; rilevatoIl: string; codiceErrore?: string; descrizione?: string; statoConsegna?: string; codiceConsegna?: number }> | null; posteVerification?: { status: 'pending' | 'delivered' | 'returned' | 'gave_up'; trackingCode: string; checkCount: number; trackingUntil?: string | null; summary?: string | null; nextCheckAt: string | null; lastCheckedAt: string | null; lastError: string | null; deliveredAt: string | null; outcomeAt?: string | null; movements: Array<{ at: string; luogo: string; statoLavorazione: string; box: string; flagRitorno: boolean }> } | null; posteVerifications?: Array<{ status: 'pending' | 'delivered' | 'returned' | 'gave_up'; trackingCode: string; checkCount: number; trackingUntil?: string | null; summary?: string | null; nextCheckAt: string | null; lastCheckedAt: string | null; lastError: string | null; deliveredAt: string | null; outcomeAt?: string | null; movements: Array<{ at: string; luogo: string; statoLavorazione: string; box: string; flagRitorno: boolean }> }>; protocolNumber?: number | null; protocolYear?: number | null; protocolledAt?: string | null; costCents?: number | null; costCalculatedAt?: string | null; costBreakdown?: Record<string, unknown> | null }>;
  preview: { subject: string; bodyHtml?: string; bodyMarkdown?: string };
  appIoPreview: { subject: string; bodyHtml?: string; bodyMarkdown?: string } | null;
  downloads: Array<{ channel: string; attachmentIndex: number; downloadedAt: string }>;
  totalCostCents?: number | null;
  attachments: Array<{ index: number; label: string }>;
  /** Calcolato dal backend: creatore, admin o firmatario indicato della campagna. */
  canReadAttachments?: boolean;
  payment: { noticeCode: string | null; amountCents: number | null; dueDateIso: string | null } | null;
  /** Solo SEND con IUN: admin o creatore possono annullare la notifica su PN. */
  sendCancel?: { allowed: boolean; requestedAt: string | null; blockedReason: string | null } | null;
}

/**
 * Possiede stato e finestra del Dettaglio Notifica; le viste lo aprono con
 * useNotificationDetail() (app-context.tsx). `apiRef` serve a chi
 * monta il provider e non può usare l'hook (App: Dashboard e dettaglio
 * campagna sono ancora nel suo JSX).
 */
export function NotificationDetailProvider({ children, apiRef }: { children: ReactNode; apiRef?: Ref<NotificationDetailApi> }) {
  const { token, apiFetch, route, navigate, captureEpoch, openGuida, config } = useApp();
  const { postalProviders } = config;
  const [notifDetail, setNotifDetail] = useState<NotifDetail | null>(null);
  const [notifDetailLoading, setNotifDetailLoading] = useState(false);
  const [sendCancelBusy, setSendCancelBusy] = useState(false);
  const [sendLegalFacts, setSendLegalFacts] = useState<SendDocumentItem[] | null>(null);
  const [sendLegalFactsLoading, setSendLegalFactsLoading] = useState(false);
  const [sendLegalFactRetry, setSendLegalFactRetry] = useState<Record<string, { retryAfterSeconds?: number; error?: string }>>({});
  const [addressEditOpen, setAddressEditOpen] = useState(false);
  const [addressEditForm, setAddressEditForm] = useState({ address: '', municipality: '', zip: '', province: '', country: 'Italia', fullName: '' });
  const [addressEditAnprLoading, setAddressEditAnprLoading] = useState(false);
  const [addressEditSaving, setAddressEditSaving] = useState(false);
  const [postalStatusRefreshing, setPostalStatusRefreshing] = useState(false);
  // Raccomandata in verifica dal tasto (codice; 'postal' = l'unica di un invio POSTAL), null = nessuna.
  const [posteChecking, setPosteChecking] = useState<string | null>(null);
  const [trackingIdEditOpenFor, setTrackingIdEditOpenFor] = useState<number | null>(null);
  const [trackingIdEditValue, setTrackingIdEditValue] = useState('');
  const [trackingIdEditSaving, setTrackingIdEditSaving] = useState(false);
  const [idproCopiedFor, setIdproCopiedFor] = useState<number | null>(null);
  // External ID impostabile dal dettaglio notifica quando manca.
  const [notifExternalIdDraft, setNotifExternalIdDraft] = useState('');
  const [notifExternalIdSaving, setNotifExternalIdSaving] = useState(false);
  // Campo External ID chiuso di default: serve solo per l'export Maggioli
  // (SEND/Posta) e quasi mai a mano; si apre col link "Aggiungi External ID".
  const [notifExternalIdOpen, setNotifExternalIdOpen] = useState(false);
  useEffect(() => { setNotifExternalIdDraft(''); setNotifExternalIdOpen(false); }, [notifDetail?.recipient.id]);
  const notifDetailBackdrop = useBackdropClose(() => setNotifDetail(null));

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (notifDetail || notifDetailLoading)) {
        setNotifDetail(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [notifDetail, notifDetailLoading]);

  // Ogni cambio di route (navigate o Indietro/Avanti) chiude la finestra e
  // ne interrompe il caricamento.
  const currentRouteKey = routeKey(route);
  useEffect(() => {
    setNotifDetail(null);
    setNotifDetailLoading(false);
  }, [currentRouteKey]);

  // Stesso problema del dettaglio campagna: il modale "Dettaglio Notifica"
  // (openNotificationDetail) fetchava una volta sola all'apertura — restava
  // fermo sullo stato del tentativo (es. "In corso") anche a consegna
  // avvenuta lato server, finché l'operatore non ricaricava tutto il sito.
  // Refresh silenzioso (niente reset a null/loading, per non far sfarfallare
  // il modale aperto).
  const notifDetailRecipientId = notifDetail?.recipient.id;
  useEffect(() => {
    if (!token || !notifDetailRecipientId) return;
    const recipientId = notifDetailRecipientId;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/notifications-search/${recipientId}`);
        if (res.ok) setNotifDetail(await res.json());
      } catch {
        // silenzioso: un errore di rete transitorio non deve chiudere il modale
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [token, notifDetailRecipientId, apiFetch]);

  // Richiesta di dettaglio più recente: solo lei spegne il caricamento, anche
  // se nel frattempo l'epoca è cambiata senza cambiare route (altrimenti la
  // finestra resterebbe in caricamento per sempre).
  const notifDetailReqRef = useRef(0);
  const openNotificationDetail = useLatestCallback(async (recipientId: string) => {
    const reqId = ++notifDetailReqRef.current;
    setNotifDetail(null);
    setSendLegalFacts(null);
    setSendLegalFactRetry({});
    setAddressEditOpen(false);
    setAddressEditForm({ address: '', municipality: '', zip: '', province: '', country: 'Italia', fullName: '' });
    setTrackingIdEditOpenFor(null);
    setTrackingIdEditValue('');
    setNotifDetailLoading(true);
    // Cambio di route durante il caricamento (es. Indietro): la finestra è
    // già stata chiusa, la risposta in ritardo non la riapre.
    const stale = captureEpoch();
    try {
      const res = await apiFetch(`/notifications-search/${recipientId}`);
      if (stale()) return;
      if (!res.ok) {
        alert('Impossibile caricare il dettaglio della notifica.');
        return;
      }
      const detail = await res.json();
      if (stale()) return;
      setNotifDetail(detail);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) throw err;
    } finally {
      if (reqId === notifDetailReqRef.current) setNotifDetailLoading(false);
    }
  });

  // Annullamento su SEND (PN notificationCancellation): asincrono, lo stato
  // "Annullata" arriva con la sincronizzazione successiva.
  const cancelSendNotification = async () => {
    if (!notifDetail) return;
    const who = notifDetail.recipient.fullName || notifDetail.recipient.codiceFiscale;
    if (!confirm(`Annullare su SEND la notifica a ${who}?\n\nSEND annulla l'invio e il destinatario non dovrà più tenerne conto. Si può fare solo finché la raccomandata non è partita, la PEC non è stata consegnata e il destinatario non ha aperto la notifica. L'operazione non si può revocare: per notificare di nuovo serve un nuovo invio.`)) return;
    setSendCancelBusy(true);
    try {
      const res = await apiFetch(`/notifications-search/${notifDetail.recipient.id}/send-cancel`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.message || 'Annullamento non riuscito.');
        return;
      }
      alert('Richiesta di annullamento presa in carico da SEND. Lo stato diventerà «Annullata» entro qualche minuto.');
      await openNotificationDetail(notifDetail.recipient.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Annullamento non riuscito.');
    } finally {
      setSendCancelBusy(false);
    }
  };

  const loadSendLegalFacts = async () => {
    if (!notifDetail) return;
    setSendLegalFactsLoading(true);
    try {
      const res = await apiFetch(`/notifications-search/${notifDetail.recipient.id}/send-legal-facts`);
      if (!res.ok) {
        alert('Impossibile caricare i documenti SEND.');
        return;
      }
      const data = await res.json();
      setSendLegalFacts(data.items || []);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Impossibile caricare i documenti SEND.');
    } finally {
      setSendLegalFactsLoading(false);
    }
  };

  const downloadSendLegalFact = async (legalFactId: string) => {
    if (!notifDetail) return;
    try {
      const res = await apiFetch(`/notifications-search/${notifDetail.recipient.id}/send-legal-facts/download?legalFactId=${encodeURIComponent(legalFactId)}`);
      if (!res.ok) {
        alert('Errore durante il download del documento.');
        return;
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        setSendLegalFactRetry((prev) => ({ ...prev, [legalFactId]: { retryAfterSeconds: data.retryAfterSeconds, error: data.error } }));
        return;
      }
      setSendLegalFactRetry((prev) => {
        const next = { ...prev };
        delete next[legalFactId];
        return next;
      });
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match ? match[1] : `documento-${legalFactId}`;
      const url = URL.createObjectURL(blob);
      const isPdf = /\.pdf$/i.test(filename);
      if (isPdf) {
        window.open(url, '_blank');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante il download del documento.');
    }
  };

  const downloadNotifAttachment = async (index: number) => {
    if (!notifDetail) return;
    try {
      const res = await apiFetch(`/notifications-search/${notifDetail.recipient.id}/attachment/${index}`);
      if (!res.ok) {
        if (res.status === 403) {
          const body = await res.json().catch(() => null);
          alert(body?.message || ATTACHMENT_RESTRICTED_MESSAGE);
          return;
        }
        alert('Errore durante il download dell\'allegato.');
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match ? match[1] : `allegato-${index + 1}.pdf`;
      const url = URL.createObjectURL(blob);
      if (/\.pdf$/i.test(filename)) {
        window.open(url, '_blank');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante il download dell\'allegato.');
    }
  };

  const runAddressEditAnprCheck = async () => {
    if (!notifDetail) return;
    const cf = (notifDetail.recipient.codiceFiscale || '').trim();
    setAddressEditAnprLoading(true);
    try {
      const res = await apiFetch('/domicilio/cerca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: cf }),
      });
      const data = await res.json();
      // Persona giuridica (PIVA/CF 11 cifre) — backend instrada su Registro
      // Imprese, mai su ANPR: leggere data.registroImprese, non data.anpr
      // (stesso pattern già corretto in runEnrichAddressAnprCheck).
      if (/^\d{11}$/.test(cf)) {
        const ri = data?.registroImprese;
        const ind = ri?.data?.sede?.indirizzo;
        if (ri?.success && ri?.found && ind) {
          const via = [ind.toponimo, ind.via].filter(Boolean).join(' ');
          setAddressEditForm(f => ({
            ...f,
            address: [via, ind.nCivico].filter(Boolean).join(', '),
            municipality: ind.comune || '',
            zip: ind.cap || '',
            province: ind.provincia || '',
            country: 'Italia',
          }));
        } else if (ri?.success && !ri?.found) {
          alert('Registro Imprese: nessuna impresa trovata per questo Codice Fiscale/Partita IVA.');
        } else {
          alert(formatExternalErrorMessage(ri?.message));
        }
        return;
      }
      const residenza = data?.anpr?.residenza?.[0];
      // generalita arriva sempre insieme a residenza/esistenza in vita
      // (stesso payload C002) — cognome+nome per prepopolare il nominativo,
      // fallback al valore già in form se ANPR non la restituisce.
      const generalita = data?.anpr?.generalita;
      const anprFullName = generalita ? [generalita.cognome, generalita.nome].filter(Boolean).join(' ') : '';
      if (data?.anpr?.success && data?.anpr?.found && residenza?.indirizzo) {
        const ind = residenza.indirizzo;
        const via = [ind.toponimo?.specie, ind.toponimo?.denominazioneToponimo].filter(Boolean).join(' ');
        const civico = [ind.numeroCivico?.numero, ind.numeroCivico?.lettera].filter(Boolean).join('');
        setAddressEditForm(f => ({
          address: [via, civico].filter(Boolean).join(', '),
          municipality: ind.comune?.nomeComune || '',
          zip: ind.cap || '',
          province: ind.comune?.siglaProvinciaIstat || '',
          country: 'Italia',
          fullName: anprFullName || f.fullName,
        }));
      } else if (data?.anpr?.success && data?.anpr?.found && residenza?.localitaEstera?.indirizzoEstero) {
        const ind = residenza.localitaEstera.indirizzoEstero;
        const via = [ind.toponimo?.denominazione, ind.toponimo?.numeroCivico].filter(Boolean).join(' ');
        const paeseRaw = ind.localita?.descrizioneStato || '';
        const matched = paeseRaw ? matchCountry(paeseRaw) : null;
        setAddressEditForm(f => ({
          address: via,
          municipality: ind.localita?.descrizioneLocalita || '',
          zip: ind.cap || '',
          province: '',
          country: matched || paeseRaw || 'Italia',
          fullName: anprFullName || f.fullName,
        }));
      } else {
        alert('ANPR: nessun indirizzo di residenza trovato per questo CF.');
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore di connessione durante la verifica ANPR.');
    } finally {
      setAddressEditAnprLoading(false);
    }
  };

  const handleSaveAddressAndRetry = async () => {
    if (!notifDetail) return;
    if (!addressEditForm.address.trim() || !addressEditForm.municipality.trim()) {
      alert('Via e Comune sono obbligatori.');
      return;
    }
    setAddressEditSaving(true);
    try {
      const res = await apiFetch(`/campaigns/${notifDetail.campaign.id}/recipients/${notifDetail.recipient.id}/address`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(addressEditForm),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || 'Errore durante il salvataggio dell\'indirizzo.');
        return;
      }
      setAddressEditOpen(false);
      await openNotificationDetail(notifDetail.recipient.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante il salvataggio dell\'indirizzo.');
    } finally {
      setAddressEditSaving(false);
    }
  };

  const handleAttachPostalTrackingId = async (attemptNumber: number) => {
    if (!notifDetail) return;
    if (!trackingIdEditValue.trim()) {
      alert('IDPRO obbligatorio.');
      return;
    }
    setTrackingIdEditSaving(true);
    try {
      const res = await apiFetch(`/campaigns/${notifDetail.campaign.id}/recipients/${notifDetail.recipient.id}/postal/attempts/${attemptNumber}/tracking-id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idPro: trackingIdEditValue.trim() }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || 'Errore durante l\'aggancio dell\'IDPRO — verifica che sia corretto e presente su GlobalCom.');
        return;
      }
      setTrackingIdEditOpenFor(null);
      setTrackingIdEditValue('');
      await openNotificationDetail(notifDetail.recipient.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante l\'aggancio dell\'IDPRO.');
    } finally {
      setTrackingIdEditSaving(false);
    }
  };

  // SEND: `code` = raccomandata da controllare (una per tentativo di recapito).
  const handlePosteCheckRecipient = async (code?: string) => {
    if (!notifDetail) return;
    setPosteChecking(code ?? 'postal');
    try {
      const res = await apiFetch(`/campaigns/${notifDetail.campaign.id}/recipients/${notifDetail.recipient.id}/postal/poste-check${code ? `?code=${encodeURIComponent(code)}` : ''}`, { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || 'Errore durante la verifica su Poste.');
        return;
      }
      const body = await res.json().catch(() => ({}));
      // Max una chiamata a Poste ogni 23 ore per notifica: il backend non
      // richiama e restituisce l'ultimo esito.
      if (body.skipped) {
        alert(`Notifica già verificata su Poste${body.lastCheckedAt ? ` alle ${new Date(body.lastCheckedAt).toLocaleString('it-IT')}` : ''}: si ricontrolla al massimo una volta ogni 23 ore. Mostro l'ultimo esito.`);
      }
      await openNotificationDetail(notifDetail.recipient.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante la verifica su Poste.');
    } finally {
      setPosteChecking(null);
    }
  };

  const handleRefreshPostalStatus = async () => {
    if (!notifDetail) return;
    setPostalStatusRefreshing(true);
    try {
      const res = await apiFetch(`/campaigns/${notifDetail.campaign.id}/recipients/${notifDetail.recipient.id}/postal/refresh-status`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || 'Errore durante il ricontrollo dello stato GlobalCom.');
        return;
      }
      await openNotificationDetail(notifDetail.recipient.id);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) alert('Errore durante il ricontrollo dello stato GlobalCom.');
    } finally {
      setPostalStatusRefreshing(false);
    }
  };

  const handleNotifExternalIdSave = async () => {
    if (!notifDetail || !notifExternalIdDraft.trim()) return;
    setNotifExternalIdSaving(true);
    try {
      const res = await apiFetch(`/campaigns/${notifDetail.campaign.id}/recipients/${notifDetail.recipient.id}/external-id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ externalId: notifExternalIdDraft.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        alert(data?.message || 'Errore durante il salvataggio dell\'External ID');
        return;
      }
      setNotifDetail({ ...notifDetail, recipient: { ...notifDetail.recipient, externalId: data.externalId } });
      setNotifExternalIdDraft('');
    } catch {
      alert('Errore durante il salvataggio dell\'External ID');
    } finally {
      setNotifExternalIdSaving(false);
    }
  };

  const api = useMemo<NotificationDetailApi>(() => ({ openNotificationDetail }), [openNotificationDetail]);
  useImperativeHandle(apiRef, () => api, [api]);

  return (
    <NotificationDetailContext value={api}>
      {children}
      {(notifDetailLoading || notifDetail) && (
        <div
          className="modal fade show d-block"
          style={{ background: 'rgba(0,0,0,0.5)' }}
          tabIndex={-1}
          {...notifDetailBackdrop}
        >
          <div className="modal-dialog modal-xl modal-dialog-scrollable">
            <div className="modal-content">
              <div className="modal-header align-items-center">
                {notifDetail ? (
                  <div className="nd-scope">
                    <h5 className="nd-who">{notifDetail.recipient.fullName || notifDetail.recipient.codiceFiscale}</h5>
                    <p className="nd-who-meta">
                      <span className="nd-cf">{notifDetail.recipient.codiceFiscale}</span>
                      <ChannelBadge channel={notifDetail.campaign.channelType} extra={notifDetail.campaign.channelType === 'POSTAL' ? postalBadgeExtra({ postalServiceType: notifDetail.campaign.postalServiceType ?? undefined, postalReturnReceipt: notifDetail.campaign.postalReturnReceipt }, postalProviders.find((p) => p.active)?.enabledServiceTypes) : undefined} />
                      <a
                        href={routeToPath({ view: 'campaign-detail', campaignId: notifDetail.campaign.id })}
                        className="text-decoration-none"
                        title="Apri la campagna"
                        onClick={(e) => {
                          if (!isPlainClick(e)) return;
                          e.preventDefault();
                          const campaignId = notifDetail.campaign.id;
                          setNotifDetail(null);
                          navigate({ view: 'campaign-detail', campaignId });
                        }}
                      >
                        {notifDetail.campaign.name}
                      </a>
                    </p>
                    {notifDetail.recipient.externalId ? (
                      <p className="nd-who-meta small mb-0">
                        <span className="text-muted me-1">External ID:</span><code>{notifDetail.recipient.externalId}</code>
                      </p>
                    ) : !['SEND', 'POSTAL', 'PEC'].includes(notifDetail.campaign.channelType) ? null : !notifExternalIdOpen ? (
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 small text-muted text-decoration-none"
                        onClick={() => setNotifExternalIdOpen(true)}
                      >
                        + Aggiungi External ID
                      </button>
                    ) : (
                      <form
                        className="d-flex align-items-center gap-1 mt-1"
                        onSubmit={(e) => { e.preventDefault(); handleNotifExternalIdSave(); }}
                      >
                        <label className="small text-muted text-nowrap mb-0" htmlFor="nd_external_id">External ID:</label>
                        <input
                          id="nd_external_id"
                          className="form-control form-control-sm"
                          style={{ maxWidth: '16rem' }}
                          placeholder="es. codice OCR Maggioli"
                          maxLength={64}
                          value={notifExternalIdDraft}
                          onChange={(e) => setNotifExternalIdDraft(e.target.value)}
                        />
                        <button type="submit" className="btn btn-sm btn-outline-primary" disabled={notifExternalIdSaving || !notifExternalIdDraft.trim()}>
                          {notifExternalIdSaving ? <Loader2 className="icon-spin" size={14} /> : 'Salva'}
                        </button>
                      </form>
                    )}
                  </div>
                ) : (
                  <h5 className="modal-title mb-0">Dettaglio Notifica</h5>
                )}
                {notifDetail && (
                  <div className="ms-auto me-3">
                    {notifDetail.totalCostCents !== undefined && notifDetail.totalCostCents !== null ? (
                      <span className="badge bg-success-subtle text-success border border-success-subtle px-3 py-2 fs-6 fw-semibold d-inline-flex align-items-center">
                        <Euro size={16} className="me-1" />
                        Costo: {formatEuroCents(notifDetail.totalCostCents)}
                      </span>
                    ) : (notifDetail.campaign.channelType === 'SEND' || notifDetail.campaign.channelType === 'POSTAL') ? (
                      <span className="badge bg-warning-subtle text-warning border border-warning-subtle px-3 py-2 fs-6 fw-semibold">
                        Costo: Non calcolato
                      </span>
                    ) : (
                      <span className="badge bg-light text-muted border px-3 py-2 fs-6 fw-semibold">
                        Costo: 0,00 €
                      </span>
                    )}
                  </div>
                )}
                <button type="button" className="btn-close" onClick={() => setNotifDetail(null)}></button>
              </div>
              <div className="modal-body">
                {notifDetailLoading ? (
                  <div className="text-center text-muted py-4"><Loader2 className="icon-spin me-1" size={16} />Caricamento...</div>
                ) : notifDetail && (
                  <>
                    <div className="nd-scope">
                      <NotificationVerdict detail={notifDetail} labels={NOTIF_JOURNEY_LABELS} onOpenGuida={(anchor) => { setNotifDetail(null); openGuida(anchor); }} />
                      <div className="nd-grid">
                        <section aria-label="Percorso della notifica">
                          <h3 className="nd-section-title">Percorso</h3>
                          <NotificationTimeline detail={notifDetail} labels={NOTIF_JOURNEY_LABELS} />
                        </section>
                        <aside className="nd-side" aria-label="Dati della notifica">
                          {notifDetail.campaign.channelType === 'SEND' && (() => {
                            const lastSend = [...notifDetail.attempts].filter((a) => a.channelType === 'SEND' && a.iun).sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
                            if (!lastSend) return null;
                            const since = lastSend.sendStatusSince ?? lastSend.sendStatusUpdatedAt;
                            return (
                              <div>
                                <h4>Stato su SEND</h4>
                                <p className="d-flex align-items-center gap-2 flex-wrap">
                                  <SendStatusBadge status={lastSend.sendStatus} />
                                  {since && <span className="nd-kv">dal {new Date(since).toLocaleString('it-IT')}</span>}
                                </p>
                                <p className="text-muted nd-kv">{sendLastCheckedLabel(lastSend.sendLastCheckedAt)}</p>
                              </div>
                            );
                          })()}
                          {(notifDetail.recipient.physicalAddress || notifDetail.recipient.email || notifDetail.recipient.pec) && (
                            <div>
                              <h4>Recapito</h4>
                              {notifDetail.recipient.physicalAddress && (
                                <>
                                  <p>{notifDetail.recipient.physicalAddress.address}</p>
                                  <p>
                                    {notifDetail.recipient.physicalAddress.zip ? `${notifDetail.recipient.physicalAddress.zip} ` : ''}
                                    {notifDetail.recipient.physicalAddress.municipality}
                                    {notifDetail.recipient.physicalAddress.province ? ` (${notifDetail.recipient.physicalAddress.province})` : ''}
                                  </p>
                                  <p className={notifDetail.recipient.physicalAddress.foreignState ? 'text-warning-emphasis fw-semibold' : 'text-muted'}>
                                    {notifDetail.recipient.physicalAddress.foreignState || 'Italia'}
                                  </p>
                                </>
                              )}
                              {notifDetail.recipient.email && <p>{notifDetail.recipient.email}</p>}
                              {notifDetail.recipient.pec && <p>PEC {notifDetail.recipient.pec}</p>}
                            </div>
                          )}
                          {notifDetail.payment && (notifDetail.payment.noticeCode || notifDetail.payment.amountCents !== null || notifDetail.payment.dueDateIso) && (
                            <div>
                              <h4>Pagamento pagoPA</h4>
                              {notifDetail.payment.amountCents !== null && <p className="nd-kv fw-semibold">{formatEuroCents(notifDetail.payment.amountCents)}</p>}
                              {notifDetail.payment.noticeCode && <p className="nd-kv">IUV {notifDetail.payment.noticeCode}</p>}
                              {notifDetail.payment.dueDateIso && <p className="nd-kv">Scadenza {new Date(notifDetail.payment.dueDateIso).toLocaleDateString('it-IT')}</p>}
                            </div>
                          )}
                          {/* Anche SEND: "Documenti SEND" elenca solo gli atti opponibili PN
                              (legal-facts), mai il documento notificato — la copia locale è lo
                              stesso file caricato su PN (sha256 salvato all'upload). */}
                          {notifDetail.attachments.length > 0 && (
                            <div>
                              <h4>Allegati</h4>
                              {notifDetail.attachments.map((att) => (
                                <div key={att.index} className="nd-attachment">
                                  <p>{att.label}</p>
                                  {/* Bottone disabilitato = niente eventi mouse: il title va sullo span. */}
                                  <span title={notifDetail.canReadAttachments === false ? ATTACHMENT_RESTRICTED_MESSAGE : undefined}>
                                    <button type="button" className="btn btn-sm btn-outline-secondary text-nowrap" disabled={notifDetail.canReadAttachments === false} onClick={() => downloadNotifAttachment(att.index)}>
                                      <Download className="me-1" size={14} />Scarica
                                    </button>
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          {(() => {
                            const isSend = notifDetail.campaign.channelType === 'SEND';
                            const lastPostal = [...notifDetail.attempts].filter(a => a.channelType === (isSend ? 'SEND' : 'POSTAL')).sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
                            const pv = lastPostal?.posteVerification;
                            if (isSend) {
                              // SEND: un blocco per raccomandata Poste (una per tentativo di recapito),
                              // ognuno col suo tasto, anche a esito finale. Altri recapitisti non sono su poste.it.
                              if (!lastPostal) return null;
                              const pvs = posteVerificationsOf(lastPostal);
                              const letters = sendPosteLetters(lastPostal.sendTimeline);
                              for (const v of pvs) if (!letters.some((l) => l.code === v.trackingCode)) letters.push({ code: v.trackingCode, attempt: null });
                              if (letters.length === 0) return null;
                              const latest = latestSendPosteLetter(lastPostal.sendTimeline);
                              return (
                                <div>
                                  <h4>Verifica su Poste</h4>
                                  {letters.map((l) => {
                                    const v = pvs.find((x) => x.trackingCode === l.code);
                                    return (
                                      <div key={l.code} className="nd-poste-letter">
                                        <p className="nd-kv">{l.attempt !== null ? `${sendAttemptName(l.attempt, letters.length)} · ` : ''}raccomandata n. {l.code}</p>
                                        {v ? (
                                          <>
                                            <p>
                                              {v.status === 'pending' && `In verifica${v.trackingUntil ? ` fino al ${new Date(v.trackingUntil).toLocaleDateString('it-IT')}` : ''}`}
                                              {v.status === 'gave_up' && (l.code !== latest ? 'Verifica conclusa: SEND è passata al tentativo successivo' : 'Verifica conclusa: SEND ha chiuso la consegna')}
                                              {v.status === 'delivered' && 'Consegnata secondo Poste'}
                                              {v.status === 'returned' && 'In restituzione al mittente secondo Poste'}
                                            </p>
                                            {v.summary && <p className="text-muted">{v.summary}</p>}
                                            {v.lastCheckedAt && <p className="text-muted nd-kv">Ultimo controllo {new Date(v.lastCheckedAt).toLocaleString('it-IT')}</p>}
                                            {v.lastError && <p className="text-danger">Ultimo tentativo non riuscito: {v.lastError}</p>}
                                          </>
                                        ) : (
                                          <p className="text-muted">Non ancora verificata</p>
                                        )}
                                        <button type="button" className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center" disabled={posteChecking !== null} onClick={() => handlePosteCheckRecipient(l.code)}>
                                          {posteChecking === l.code ? <Loader2 className="icon-spin me-1" size={14} /> : <RefreshCw className="me-1" size={14} />}
                                          Verifica ora su Poste
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            } else if (!lastPostal || !isPosteTrackableService(notifDetail.campaign.postalServiceType) || !(pv || lastPostal.postalAcceptanceId)) {
                              // Posta semplice: codice mai tracciabile su Poste, nessuna sezione.
                              return null;
                            }
                            return (
                              <div>
                                <h4>Verifica su Poste</h4>
                                {pv ? (
                                  <>
                                    <p className="nd-kv">Codice {pv.trackingCode}</p>
                                    <p>
                                      {pv.status === 'pending' && `In verifica${pv.trackingUntil ? ` fino al ${new Date(pv.trackingUntil).toLocaleDateString('it-IT')}` : ''}`}
                                      {pv.status === 'gave_up' && 'Verifica conclusa: 90 giorni dalla notifica'}
                                      {pv.status === 'delivered' && 'Consegnata secondo Poste'}
                                      {pv.status === 'returned' && 'Restituita al mittente secondo Poste'}
                                    </p>
                                    {pv.summary && <p className="text-muted">{pv.summary}</p>}
                                    {pv.lastCheckedAt && <p className="text-muted nd-kv">Ultimo controllo {new Date(pv.lastCheckedAt).toLocaleString('it-IT')}</p>}
                                    {pv.lastError && <p className="text-danger">Ultimo tentativo non riuscito: {pv.lastError}</p>}
                                  </>
                                ) : (
                                  <p className="text-muted">Non ancora verificata</p>
                                )}
                              </div>
                            );
                          })()}
                          <div className="nd-actions">
                      {notifDetail.campaign.channelType === 'POSTAL' && (() => {
                        const lastAttempt = notifDetail.attempts[notifDetail.attempts.length - 1];
                        // Nessun IDPRO reale (mai davvero trasmesso a GlobalCom, es. attempt
                        // creato prima del fix dedup in postal.strategy.ts) — non c'è nulla
                        // da "ricontrollare", il bottone lancerebbe solo un errore confuso.
                        // In questo caso l'unica azione utile è "Correggi indirizzo e rimetti
                        // in coda" (visibile sotto), che rifà davvero l'invio.
                        const hasTrackingId = !!lastAttempt?.postalTrackingId;
                        return (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            disabled={postalStatusRefreshing || !hasTrackingId}
                            onClick={handleRefreshPostalStatus}
                            title={
                              hasTrackingId
                                ? "Interroga di nuovo GlobalCom per lo stato dell'ultimo invio — utile se una raccomandata in Errore è stata corretta manualmente sul portale GlobalCom e non viene più ripollata in automatico"
                                : "Nessun IDPRO GlobalCom su questo tentativo — mai trasmesso realmente, niente da ricontrollare. Usa \"Correggi indirizzo e rimetti in coda\" per inviarlo davvero."
                            }
                          >
                            {postalStatusRefreshing ? <Loader2 className="icon-spin me-1" size={14} /> : <RefreshCw className="me-1" size={14} />}
                            Ricontrolla stato GlobalCom
                          </button>
                        );
                      })()}
                            {(() => {
                              // SEND: il tasto sta in ogni blocco raccomandata della sezione Verifica su Poste.
                              if (notifDetail.campaign.channelType !== 'POSTAL') return null;
                              const lastPostal = [...notifDetail.attempts].filter(a => a.channelType === 'POSTAL').sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
                              if (!lastPostal) return null;
                              // Sempre disponibile se c'è un codice tracciabile, anche a esito finale.
                              if (!(lastPostal.posteVerification || (isPosteTrackableService(notifDetail.campaign.postalServiceType) && lastPostal.postalAcceptanceId))) return null;
                              return (
                                <button type="button" className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center" disabled={posteChecking !== null} onClick={() => handlePosteCheckRecipient()}>
                                  {posteChecking ? <Loader2 className="icon-spin me-1" size={14} /> : <RefreshCw className="me-1" size={14} />}
                                  Verifica ora su Poste
                                </button>
                              );
                            })()}
                          </div>
                        </aside>
                      </div>
                    </div>

                    {(notifDetail.campaign.channelType === 'POSTAL' || notifDetail.campaign.channelType === 'SEND')
                      && notifDetail.attempts.length > 0
                      && (() => {
                        const last = notifDetail.attempts[notifDetail.attempts.length - 1];
                        // Un attempt "Riuscito" può nascondere un errore di consegna reale
                        // post-accettazione (es. GlobalCom "Impossibile validare l'indirizzo",
                        // CodiceErrore valorizzato ma status resta SUCCESS) — stesso criterio già
                        // usato per la colonna Errore: il valore di codiceErrore, non lo status.
                        const hasDeliveryError = (last.postalStatusHistory || []).some((h) => h.codiceErrore && h.codiceErrore !== '0');
                        // Un "Riuscito" POSTAL che non riceve MAI un postal_status (nemmeno
                        // "Rimandato"/transitorio) entro un tempo ragionevole è di fatto appeso —
                        // sync gira ogni minuto (postal-status-sync.service.ts), 30 minuti senza
                        // nessun aggiornamento è ben oltre qualunque latenza normale GlobalCom.
                        // Copre sia il caso dedup fittizio (bug corretto in postal.strategy.ts,
                        // isGoodExistingSubmission) sia un IDPRO mai davvero assegnato — senza
                        // questo controllo il bottone "Correggi indirizzo e rimetti in coda"
                        // spariva proprio sui casi che ne hanno più bisogno (l'ultimo attempt,
                        // quello davvero bloccato, non ha uno storico errore proprio).
                        const POSTAL_STUCK_TIMEOUT_MS = 30 * 60 * 1000;
                        const isStuckPending =
                          last.channelType === 'POSTAL' &&
                          last.status === 'success' &&
                          !last.postalStatus &&
                          // Valutato a ogni render come prima dell'estrazione (il polling ogni 3 s ridisegna).
                          // eslint-disable-next-line react-hooks/purity
                          Date.now() - new Date(last.createdAt).getTime() > POSTAL_STUCK_TIMEOUT_MS;
                        return last.status === 'failed' || hasDeliveryError || isStuckPending;
                      })() && (
                      <div className="card border-warning mb-4">
                        <div className="card-header bg-warning-subtle d-flex align-items-center justify-content-between">
                          <span className="fw-bold small"><MapPin className="me-1" size={16} />Correggi indirizzo e rimetti in coda</span>
                          {!addressEditOpen && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-dark"
                              onClick={() => {
                                // Prepopola con l'indirizzo/nominativo già presenti (mai vuoto se
                                // già risolvibile) — solo un vero indirizzo mai mappato resta vuoto.
                                const pa = notifDetail?.recipient.physicalAddress;
                                setAddressEditForm({
                                  address: pa?.address || '',
                                  municipality: pa?.municipality || '',
                                  zip: pa?.zip || '',
                                  province: pa?.province || '',
                                  country: pa?.foreignState || 'Italia',
                                  fullName: notifDetail?.recipient.fullName || '',
                                });
                                setAddressEditOpen(true);
                              }}
                            >
                              <Pencil className="me-1" size={16} />Modifica
                            </button>
                          )}
                        </div>
                        {addressEditOpen && (
                          <div className="card-body">
                            <div className="d-flex justify-content-end mb-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary"
                                onClick={runAddressEditAnprCheck}
                                disabled={addressEditAnprLoading}
                              >
                                {addressEditAnprLoading ? (
                                  <><Loader2 className="icon-spin me-1" size={16} />Verifica in corso...</>
                                ) : /^\d{11}$/.test((notifDetail?.recipient.codiceFiscale || '').trim()) ? (
                                  <><Search className="me-1" size={16} />Carica da Registro Imprese</>
                                ) : (
                                  <><Search className="me-1" size={16} />Verifica ANPR</>
                                )}
                              </button>
                            </div>
                            <div className="row g-2">
                              <div className="col-12">
                                <label className="form-label small mb-1">Nominativo</label>
                                <input type="text" className="form-control form-control-sm" value={addressEditForm.fullName} onChange={(e) => setAddressEditForm(f => ({ ...f, fullName: e.target.value }))} />
                              </div>
                              <div className="col-12">
                                <label className="form-label small mb-1">Via/Indirizzo *</label>
                                <input type="text" className="form-control form-control-sm" value={addressEditForm.address} onChange={(e) => setAddressEditForm(f => ({ ...f, address: e.target.value }))} />
                              </div>
                              <div className="col-md-6">
                                <label className="form-label small mb-1">Comune *</label>
                                <input type="text" className="form-control form-control-sm" value={addressEditForm.municipality} onChange={(e) => setAddressEditForm(f => ({ ...f, municipality: e.target.value }))} />
                              </div>
                              <div className="col-md-3">
                                <label className="form-label small mb-1">CAP</label>
                                <input type="text" className="form-control form-control-sm" value={addressEditForm.zip} onChange={(e) => setAddressEditForm(f => ({ ...f, zip: e.target.value }))} />
                              </div>
                              <div className="col-md-3">
                                <label className="form-label small mb-1">Provincia</label>
                                <input type="text" className="form-control form-control-sm" value={addressEditForm.province} onChange={(e) => setAddressEditForm(f => ({ ...f, province: e.target.value }))} disabled={addressEditForm.country !== 'Italia'} />
                              </div>
                              <div className="col-md-6">
                                <label className="form-label small mb-1">Paese</label>
                                <select className="form-select form-select-sm" value={addressEditForm.country} onChange={(e) => setAddressEditForm(f => ({ ...f, country: e.target.value }))}>
                                  {addressEditForm.country !== 'Italia' && !(COUNTRIES as readonly string[]).includes(addressEditForm.country) && (
                                    <option value={addressEditForm.country}>{addressEditForm.country} (verifica manuale)</option>
                                  )}
                                  {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                                </select>
                              </div>
                            </div>
                            <div className="d-flex justify-content-end gap-2 mt-3">
                              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setAddressEditOpen(false)}>Annulla</button>
                              <button type="button" className="btn btn-sm btn-warning" onClick={handleSaveAddressAndRetry} disabled={addressEditSaving}>
                                {addressEditSaving ? (
                                  <><Loader2 className="icon-spin me-1" size={16} />Salvataggio...</>
                                ) : (
                                  <><RotateCcw className="me-1" size={16} />Salva e rimetti in coda</>
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {notifDetail.campaign.channelType === 'SEND' && (
                    <details className="nd-more nd-scope" open>
                      <summary>Documenti SEND</summary>
                      <div className="nd-more-body">
                    {notifDetail.sendCancel && (
                      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
                        {notifDetail.sendCancel.requestedAt && notifDetail.sendCancel.allowed ? (
                          <span className="small text-muted">
                            Annullamento richiesto a SEND il {new Date(notifDetail.sendCancel.requestedAt).toLocaleString('it-IT')}: in attesa della conferma.
                          </span>
                        ) : notifDetail.sendCancel.allowed ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            onClick={cancelSendNotification}
                            disabled={sendCancelBusy}
                          >
                            {sendCancelBusy ? <Loader2 className="icon-spin me-1" size={16} /> : <Ban className="me-1" size={16} />}
                            Annulla notifica su SEND
                          </button>
                        ) : notifDetail.sendCancel.blockedReason && !notifDetail.sendCancel.requestedAt ? (
                          <span className="small text-muted">{notifDetail.sendCancel.blockedReason}</span>
                        ) : null}
                      </div>
                    )}
                    {notifDetail.campaign.channelType === 'SEND' && (
                      <>
                        <h6 className="fw-bold small d-flex align-items-center justify-content-between">
                          Documenti disponibili (SEND)
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onClick={loadSendLegalFacts}
                            disabled={sendLegalFactsLoading}
                          >
                            {sendLegalFactsLoading ? (
                              <><Loader2 className="icon-spin me-1" size={16} />Caricamento...</>
                            ) : (
                              <><RotateCw className="me-1" size={16} />Carica documenti</>
                            )}
                          </button>
                        </h6>
                        {sendLegalFacts !== null && (
                          sendLegalFacts.length === 0 ? (
                            <div className="text-muted small mb-4">Nessun documento disponibile al momento.</div>
                          ) : (
                            <div className="table-responsive">
                              <table className="table table-sm mb-4">
                                <thead><tr><th>Documento</th><th></th></tr></thead>
                                <tbody>
                                  {sendLegalFacts.map((item) => (
                                    <tr key={item.legalFactId}>
                                      <td className="small">{sendDocumentLabel(item)}</td>
                                      <td className="small text-end">
                                        {sendLegalFactRetry[item.legalFactId] ? (
                                          <span className="text-muted">
                                            {sendLegalFactRetry[item.legalFactId].error
                                              ? sendLegalFactRetry[item.legalFactId].error
                                              : `Non ancora disponibile, riprova tra ${sendLegalFactRetry[item.legalFactId].retryAfterSeconds ?? '?'}s`}
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-outline-secondary"
                                            onClick={() => downloadSendLegalFact(item.legalFactId)}
                                          >
                                            <Download className="me-1" size={16} />Scarica
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )
                        )}
                      </>
                    )}

                      </div>
                    </details>
                    )}
                    <details className="nd-more nd-scope">
                      <summary>Messaggio inviato</summary>
                      <div className="nd-more-body">
                    {(() => {
                      const isLetterlessChannel = notifDetail.campaign.channelType === 'SEND' || notifDetail.campaign.channelType === 'POSTAL';
                      return (
                        <>
                          <h6 className="fw-bold small">{isLetterlessChannel ? 'Oggetto Inviato' : 'Anteprima Messaggio Inviato'}</h6>
                          <div className="mb-2 small text-muted"><strong>Oggetto:</strong> {notifDetail.preview.subject}</div>
                          {!isLetterlessChannel && (
                            notifDetail.preview.bodyHtml ? (
                              <div className="bg-white border rounded overflow-hidden" style={{ padding: '4px' }} dangerouslySetInnerHTML={{ __html: notifDetail.preview.bodyHtml }} />
                            ) : notifDetail.preview.bodyMarkdown ? (
                              <div className="bg-white border rounded p-3" data-color-mode="light">
                                <MDEditor.Markdown source={notifDetail.preview.bodyMarkdown} />
                              </div>
                            ) : (
                              <div className="text-muted small">Nessuna anteprima disponibile.</div>
                            )
                          )}
                        </>
                      );
                    })()}
                    {notifDetail.appIoPreview && (
                      <>
                        <h6 className="fw-bold small mt-3"><Smartphone className="me-2 text-primary" size={16} />Messaggio App IO Inviato</h6>
                        <div className="mb-2 small text-muted"><strong>Oggetto:</strong> {notifDetail.appIoPreview.subject}</div>
                        <div className="bg-white border rounded p-3" data-color-mode="light">
                          <MDEditor.Markdown source={notifDetail.appIoPreview.bodyMarkdown ?? ''} />
                        </div>
                      </>
                    )}
                      </div>
                    </details>
                    <details className="nd-more nd-scope">
                      <summary>Dettagli tecnici dei tentativi</summary>
                      <div className="nd-more-body">
                    <div className="table-responsive">
                      <table className="table table-sm mb-4">
                        <thead>
                          <tr>
                            <th>#</th><th>Stato</th><th>Canale</th><th>Data</th>
                            {(notifDetail.attempts.some((a) => a.protocolNumber || a.appIoMessageId || (a.appIo?.attempted && a.appIo.messageId))) && <th>Protocollo</th>}
                            {notifDetail.campaign.channelType === 'SEND' && (
                              <><th>IUN</th><th>Stato SEND</th><th title={SEND_STATUS_SINCE_TITLE}>Stato SEND dal</th></>
                            )}
                            {notifDetail.campaign.channelType === 'POSTAL' && (
                              <><th>Stato Documento</th><th>Recapito Poste</th><th>Aggiornato il</th></>
                            )}
                            <th>Errore</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const anyProtocolloOrAppIo = notifDetail.attempts.some((a) => a.protocolNumber || a.appIoMessageId || (a.appIo?.attempted && a.appIo.messageId));
                            const fallbackProto = notifDetail.attempts.find((a) => a.protocolNumber);
                            return notifDetail.attempts.map((a) => {
                              const protoStr = a.protocolNumber
                                ? `${a.protocolNumber}/${a.protocolYear}`
                                : (fallbackProto ? `${fallbackProto.protocolNumber}/${fallbackProto.protocolYear}` : '—');
                              return (
                              <React.Fragment key={a.attemptNumber}>
                                <tr>
                                  <td>{a.attemptNumber}</td>
                                  <td><StatusBadge status={a.status} /></td>
                                  <td className="small"><ChannelBadge channel={a.channelType} /></td>
                                  <td className="small text-muted">{new Date(a.createdAt).toLocaleString('it-IT')}</td>
                                  {anyProtocolloOrAppIo && (
                                    <td className="small fw-mono">
                                      {(() => {
                                        if (a.protocolNumber) return protoStr;
                                        // Fallback all'ID App IO SOLO se questo attempt è App IO come
                                        // canale primario (nessuna riga sintetica separata in quel
                                        // caso, vedi sotto) — altrimenti la co-consegna ha già la sua
                                        // riga dedicata subito dopo: bug reale corretto, la riga PEC/
                                        // EMAIL/POSTAL/SEND mostrava lo stesso ID App IO spacciato per
                                        // "Protocollo" solo perché quella campagna non ne ha uno vero.
                                        const msgId = a.channelType === 'APP_IO'
                                          ? (a.appIoMessageId || (a.appIo?.attempted && a.appIo.messageId ? a.appIo.messageId : null))
                                          : null;
                                        if (!msgId) return protoStr;
                                        return (
                                          <span className="d-inline-flex align-items-center" title={`ID Messaggio App IO: ${msgId}`}>
                                            {msgId.slice(0, 5)}...
                                            <button
                                              type="button"
                                              className="btn btn-sm btn-link p-0 ms-1"
                                              title={`Copia ID Messaggio App IO (${msgId})`}
                                              onClick={() => {
                                                navigator.clipboard.writeText(msgId);
                                                setIdproCopiedFor(a.attemptNumber);
                                                setTimeout(() => setIdproCopiedFor((prev) => (prev === a.attemptNumber ? null : prev)), 1500);
                                              }}
                                            >
                                              {idproCopiedFor === a.attemptNumber ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                                            </button>
                                          </span>
                                        );
                                      })()}
                                    </td>
                                  )}
                                {notifDetail.campaign.channelType === 'SEND' && (
                                  <>
                                    <td className="small fw-mono">{a.iun || '—'}</td>
                                    <td className="small"><SendStatusBadge status={a.sendStatus} /></td>
                                    <SendStatusSinceCell since={a.sendStatusSince ?? a.sendStatusUpdatedAt} lastCheckedAt={a.sendLastCheckedAt} />
                                  </>
                                )}
                                {notifDetail.campaign.channelType === 'POSTAL' && (
                                  a.channelType === 'POSTAL' ? (
                                    <>
                                      <td className="small">
                                        <PostalStatusBadge status={a.postalStatus} />
                                        {a.postalTrackingId && (
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-link p-0 ms-1"
                                            title={`Copia IDPRO (${a.postalTrackingId})`}
                                            onClick={() => {
                                              navigator.clipboard.writeText(a.postalTrackingId!);
                                              setIdproCopiedFor(a.attemptNumber);
                                              setTimeout(() => setIdproCopiedFor((prev) => (prev === a.attemptNumber ? null : prev)), 1500);
                                            }}
                                          >
                                            {idproCopiedFor === a.attemptNumber ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                                          </button>
                                        )}
                                        {!a.postalTrackingId && (
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-link p-0 ms-1"
                                            title="Nessun IDPRO salvato — aggancia manualmente se l'invio è arrivato davvero a GlobalCom"
                                            onClick={() => { setTrackingIdEditValue(''); setTrackingIdEditOpenFor(trackingIdEditOpenFor === a.attemptNumber ? null : a.attemptNumber); }}
                                          >
                                            <Link size={14} />
                                          </button>
                                        )}
                                      </td>
                                      <td className="small">
                                        <PostalDeliveryStatusBadge status={a.postalDeliveryStatus} code={a.postalDeliveryCode} acceptanceId={a.postalAcceptanceId} />
                                        {a.postalDeliveryDate && (
                                          <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                                            Esito GlobalCom: {new Date(a.postalDeliveryDate).toLocaleString('it-IT')}
                                          </div>
                                        )}
                                        {(a.posteVerification?.status === 'delivered' || a.posteVerification?.status === 'returned') && (
                                          <div className={a.posteVerification.status === 'delivered' ? 'text-success' : 'text-muted'} style={{ fontSize: '0.75rem' }}>
                                            Esito Poste: {a.posteVerification.status === 'delivered' ? 'consegnata' : 'restituita al mittente'}
                                            {(a.posteVerification.outcomeAt ?? a.posteVerification.deliveredAt) && ` il ${new Date((a.posteVerification.outcomeAt ?? a.posteVerification.deliveredAt)!).toLocaleString('it-IT')}`}
                                          </div>
                                        )}
                                      </td>
                                      <td className="small text-muted">{a.postalStatusUpdatedAt ? new Date(a.postalStatusUpdatedAt).toLocaleString('it-IT') : '—'}</td>
                                    </>
                                  ) : (
                                    <>
                                      <td className="small">
                                        {a.channelType === 'PEC' ? (
                                          <span className="badge bg-info-subtle text-info-emphasis border"><MailOpen className="me-1" size={14} />Sostituito da PEC</span>
                                        ) : '—'}
                                      </td>
                                      <td className="small text-muted">—</td>
                                      <td className="small text-muted">—</td>
                                    </>
                                  )
                                )}
                                <td className="small text-danger text-break" style={{ maxWidth: '350px' }}>
                                  {a.errorMessage || (() => {
                                    const lastWithError = [...(a.postalStatusHistory || [])].reverse().find((h) => h.codiceErrore !== '0' && (h.codiceErrore || h.descrizione));
                                    return lastWithError
                                      ? `GlobalCom ${lastWithError.codiceErrore ? `(${lastWithError.codiceErrore})` : ''}: ${lastWithError.descrizione || ''}`
                                      : '—';
                                  })()}
                                </td>
                              </tr>
                              {trackingIdEditOpenFor === a.attemptNumber && (
                                <tr>
                                  <td
                                    colSpan={4 + (anyProtocolloOrAppIo ? 1 : 0) + (notifDetail.campaign.channelType === 'SEND' ? 3 : notifDetail.campaign.channelType === 'POSTAL' ? 3 : 0) + 1}
                                    className="bg-light"
                                  >
                                    <div className="d-flex align-items-center gap-2 py-1">
                                      <Link size={14} className="text-muted flex-shrink-0" />
                                      <span className="small text-muted flex-shrink-0">IDPRO tentativo #{a.attemptNumber}:</span>
                                      <input
                                        type="text"
                                        className="form-control form-control-sm"
                                        style={{ maxWidth: 260 }}
                                        placeholder="es. SOA_..."
                                        value={trackingIdEditValue}
                                        onChange={(e) => setTrackingIdEditValue(e.target.value)}
                                      />
                                      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setTrackingIdEditOpenFor(null)}>Annulla</button>
                                      <button type="button" className="btn btn-sm btn-info" onClick={() => handleAttachPostalTrackingId(a.attemptNumber)} disabled={trackingIdEditSaving}>
                                        {trackingIdEditSaving ? <Loader2 className="icon-spin" size={14} /> : 'Aggancia e verifica'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              )}
                              {/* Co-consegna App IO come tentativo a parte: non ha senso quando
                                  QUESTO attempt è già su App IO — ma con App IO canale primario
                                  + destinatario dirottato da INAD (attempt.channelType diventa
                                  PEC), la co-consegna App IO in parallelo È un tentativo separato
                                  reale e va mostrata (bug reale: gate sulla campagna nascondeva
                                  anche un fallimento App IO — es. pagoPA intestato ad altro ente —
                                  che restava invisibile, "muore silente"). */}
                              {a.channelType !== 'APP_IO' && a.appIo.attempted && (
                                <tr>
                                  <td>{a.attemptNumber}</td>
                                  <td><StatusBadge status={a.appIo.success ? 'success' : 'failed'} /></td>
                                  <td className="small"><ChannelBadge channel="APP_IO" /></td>
                                  <td className="small text-muted">{new Date(a.createdAt).toLocaleString('it-IT')}</td>
                                  {anyProtocolloOrAppIo && (
                                    <td className="small fw-mono">
                                      {(() => {
                                        const msgId = a.appIo.messageId;
                                        if (!msgId) return '—';
                                        return (
                                          <span className="d-inline-flex align-items-center" title={`ID Messaggio App IO: ${msgId}`}>
                                            {msgId.slice(0, 5)}...
                                            <button
                                              type="button"
                                              className="btn btn-sm btn-link p-0 ms-1"
                                              title={`Copia ID Messaggio App IO (${msgId})`}
                                              onClick={() => {
                                                navigator.clipboard.writeText(msgId);
                                                setIdproCopiedFor(a.attemptNumber + 9000);
                                                setTimeout(() => setIdproCopiedFor((prev) => (prev === a.attemptNumber + 9000 ? null : prev)), 1500);
                                              }}
                                            >
                                              {idproCopiedFor === a.attemptNumber + 9000 ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                                            </button>
                                          </span>
                                        );
                                      })()}
                                    </td>
                                  )}
                                  {notifDetail.campaign.channelType === 'SEND' && (
                                    <>
                                      <td>—</td>
                                      <td>—</td>
                                      <td>—</td>
                                    </>
                                  )}
                                  {notifDetail.campaign.channelType === 'POSTAL' && (
                                    <>
                                      <td>—</td>
                                      <td>—</td>
                                    </>
                                  )}
                                  <td className="small text-danger text-break" style={{ maxWidth: '350px' }}>{a.appIo.success ? '—' : (a.appIo.error || 'Non consegnato')}</td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        });
                          })()}
                        </tbody>
                      </table>
                    </div>

                    {notifDetail.downloads.length > 0 && (
                      <>
                        <h6 className="fw-bold small">Download</h6>
                        <div className="table-responsive">
                          <table className="table table-sm mb-4">
                            <thead><tr><th>Canale</th><th>Allegato</th><th>Data</th></tr></thead>
                            <tbody>
                              {notifDetail.downloads.map((d, idx) => (
                                <tr key={idx}>
                                  <td className="small"><ChannelBadge channel={d.channel} /></td>
                                  <td className="small">#{d.attachmentIndex + 1}</td>
                                  <td className="small text-muted">{new Date(d.downloadedAt).toLocaleString('it-IT')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                      </div>
                    </details>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </NotificationDetailContext>
  );
}
