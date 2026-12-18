// Dettaglio campagna aperto (/campagne/:id): campagna, contatori, grafici,
// pagina e filtri dei destinatari. Creato una volta in App: tornando sulla
// stessa campagna (es. da /reinvio/:jobId o con Indietro) filtri e pagina
// restano; una campagna diversa li azzera (loadCampaignDetail).

import { useRef, useState } from 'react';
import type { ResendScanJobView } from '../resend-scan';
import type { Campaign } from './campaigns';

export interface CampaignDetailStoreDeps {
  /** Carica tutti i dati del dettaglio (fetch in App, dopo l'azzeramento). */
  fetchCampaignData(id: string, epoch: number): Promise<void>;
}

export function useCampaignDetailStore(deps: CampaignDetailStoreDeps) {
  const { fetchCampaignData } = deps;

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  // Campagna aperta, aggiornata in modo sincrono da loadCampaignDetail: i
  // fetch del dettaglio la confrontano prima di scrivere lo state. Bug reale:
  // passando da una campagna all'altra, una risposta in ritardo della
  // precedente sovrascriveva i contatori (es. Discrepanze GlobalCom/Poste e
  // Controllati su Poste a zero) finché non si usciva e rientrava.
  const selectedCampaignIdRef = useRef<string | null>(null);
  const isCurrentCampaign = (id: string) => selectedCampaignIdRef.current === id;
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loadingCampaignDetail, setLoadingCampaignDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [failureGroups, setFailureGroups] = useState<Array<{ errorMessage: string; count: number; recipientIds: string[] }>>([]);
  const [retryingGroup, setRetryingGroup] = useState<string | null>(null);
  // Job async (CampaignBulkRetryProcessor) — "Rimetti in coda tutti" non è più
  // una singola richiesta sincrona (limite 500 legato al rischio timeout
  // proxy/event-loop su migliaia di destinatari): il bottone crea un job e
  // questo stato traccia il polling fino a DONE/FAILED.
  const [retryBulkJobId, setRetryBulkJobId] = useState<string | null>(null);
  const [retryBulkStatus, setRetryBulkStatus] = useState<{
    status: 'queued' | 'processing' | 'done' | 'failed';
    totalCount: number;
    processedCount: number;
    requeuedCount: number;
    failed: Array<{ recipientId: string; reason: string }>;
    errorMessage: string | null;
  } | null>(null);
  // PEC difformi Registro Imprese (destinatari PENDING_REVIEW): pannello a
  // parte, mai legato allo status campagna (può esistere anche a campagna
  // già COMPLETED) — stesso principio "un pannello, un proprio polling" già
  // in uso per gli altri pannelli di dettaglio campagna.
  const [pendingPecReview, setPendingPecReview] = useState<Array<{ recipientId: string; fullName: string | null; codiceFiscale: string; pecOriginale: string | null; pecTrovata: string | null }>>([]);

  const [recipientsPage, setRecipientsPage] = useState<{ page: number; pageSize: number; total: number; items: Array<{ id: string; fullName: string | null; codiceFiscale: string; email: string | null; pec: string | null; status: string; downloadCount: number; costCents?: number | null; iun?: string | null; sendStatus?: string | null; sendStatusUpdatedAt?: string | null; sendStatusSince?: string | null; sendLastCheckedAt?: string | null; sendLegalAt?: string | null; sendEntityLegalAt?: string | null; postalStatus?: string | null; postalStatusUpdatedAt?: string | null; postalDeliveryStatus?: string | null; postalDeliveryCode?: number | null; postalDeliveryDate?: string | null; postalAcceptanceId?: string | null; posteVerificationStatus?: string | null; posteDeliveredAt?: string | null; legalOutcome?: string | null; legalOutcomeReason?: string | null; legalOutcomeAt?: string | null; sentAt?: string | null; firstReadAt?: string | null; attemptsCount?: number; lastError?: string | null; protocolNumber?: number | null; protocolYear?: number | null; resentCampaign?: { id: string; name: string } | null; inadCheck?: { found: boolean; diverted: boolean } | null; signatureCheck?: { valid: boolean; reason: string | null } | null }> } | null>(null);
  const [recipientsSearch, setRecipientsSearch] = useState('');
  const [recipientsPageNum, setRecipientsPageNum] = useState(1);
  const [recipientsStatusFilter, setRecipientsStatusFilter] = useState('');
  const [recipientsDeliveryStatusFilter, setRecipientsDeliveryStatusFilter] = useState('');
  const [recipientsPostalDeliveryStatusFilter, setRecipientsPostalDeliveryStatusFilter] = useState('');
  const [recipientsSortBy, setRecipientsSortBy] = useState<string>('alphabetical');
  const [recipientsSortDir, setRecipientsSortDir] = useState<'ASC' | 'DESC'>('ASC');
  // Tag combinabili in AND: "diverted" (dirottato INAD), "primary" (canale
  // primario, non dirottato), "appio" (co-consegna App IO tentata).
  const [recipientsTagsFilter, setRecipientsTagsFilter] = useState<string[]>([]);

  const [recipientsDownloadFilter, setRecipientsDownloadFilter] = useState('');
  const [recipientsDownloadChannelFilter, setRecipientsDownloadChannelFilter] = useState('');
  // '' | 'yes' (solo rimandati) | 'no' (esclusi i rimandati), vedi recipient-resent.util.ts
  const [recipientsResentFilter, setRecipientsResentFilter] = useState('');
  const [recipientsFiltersPanelOpen, setRecipientsFiltersPanelOpen] = useState(false);

  const [recipientsFilterOptions, setRecipientsFilterOptions] = useState<{ statuses: Array<string | { value: string; count: number }>; deliveryStatuses: Array<string | { value: string; count: number }>; postalDeliveryStatuses?: Array<string | { value: string; count: number }>; posteCheckedCount?: number; resentCount?: number; downloadChannelCombos?: Array<{ value: string; count: number }> } | null>(null);
  const [channelBreakdown, setChannelBreakdown] = useState<{ primaryOnly: number; both: number; appIoOnly: number; appIoDespitePrimaryFail: number; neither: number; inadDiverted: number; appIoMode: 'none' | 'parallel' | 'exclusive'; inadCheckRan: boolean } | null>(null);

  const [effectiveChannelBreakdown, setEffectiveChannelBreakdown] = useState<Record<string, number> | null>(null);
  const [campaignSendStageCounts, setCampaignSendStageCounts] = useState<{ queued: number; protocollato: number; inviato: number; fallito: number } | null>(null);
  const [sendStatusBreakdown, setSendStatusBreakdown] = useState<Array<{ status: string | null; count: number }> | null>(null);
  const [postalStatusBreakdown, setPostalStatusBreakdown] = useState<Array<{ status: string | null; count: number }> | null>(null);

  const [maggioliSummary, setMaggioliSummary] = useState<{ notifiche: number; mancate: number; senzaOcr: number; ocrMancanti: number; nonEsportabili: number } | null>(null);
  const [postalDeliveryStatusBreakdown, setPostalDeliveryStatusBreakdown] = useState<Array<{ status: string | null; count: number }> | null>(null);
  const [campaignCost, setCampaignCost] = useState<{ campaignId: string; totalCostCents: number; byChannel: Array<{ channel: string; totalCostCents: number; uncalculatedCount: number }> } | null>(null);
  const [campaignCostSavings, setCampaignCostSavings] = useState<{ campaignId: string; totalSavingCents: number; postalNotEstimableCount: number; sendEstimatedCount?: number } | null>(null);
  const [campaignPaymentTotal, setCampaignPaymentTotal] = useState<{ campaignId: string; enabled: boolean; totalAmountCents: number; recipientsWithPaymentCount: number } | null>(null);
  const [downloadCombinations, setDownloadCombinations] = useState<Array<{ channels: string[]; count: number; sentSuccessfully: boolean }> | null>(null);
  const [postalNoDigitalDownloaded, setPostalNoDigitalDownloaded] = useState(0);

  // Reinvio destinatari filtrati: verifica ANPR/Registro Imprese aperta nella
  // vista "reinvio-esito" e ultima verifica della campagna aperta (avviso nel dettaglio).
  const [resendLatestJob, setResendLatestJob] = useState<ResendScanJobView | null>(null);
  const [resendJobHistory, setResendJobHistory] = useState<ResendScanJobView[]>([]);

  // Caricatore del dettaglio campagna, chiamato dall'effetto della vista
  // (route + token), mai dai clic. Stessa campagna già in memoria (es. ritorno
  // da /reinvio/:jobId o Indietro): solo aggiornamento dati, filtri e pagina
  // destinatari intatti. Campagna diversa: dati e filtri azzerati, anche con
  // Indietro/Avanti (i filtri, es. "Tipo invio", sono specifici della campagna).
  const loadCampaignDetail = async (id: string, epoch: number): Promise<void> => {
    if (selectedCampaignIdRef.current !== id) {
      selectedCampaignIdRef.current = id;
      setSelectedCampaignId(id);
      setCampaign(null);
      setResendLatestJob(null);
      setResendJobHistory([]);
      setFailureGroups([]);
      setRetryBulkJobId(null);
      setRetryBulkStatus(null);
      setRetryingGroup(null);
      setChannelBreakdown(null);
      setEffectiveChannelBreakdown(null);
      setCampaignSendStageCounts(null);
      setSendStatusBreakdown(null);
      setPostalStatusBreakdown(null);
      setPostalDeliveryStatusBreakdown(null);
      setMaggioliSummary(null);
      setCampaignCost(null);
      setCampaignCostSavings(null);
      setCampaignPaymentTotal(null);
      setDownloadCombinations(null);
      setPostalNoDigitalDownloaded(0);
      setRecipientsPage(null);
      setRecipientsFilterOptions(null);
      setRecipientsSearch('');
      setRecipientsPageNum(1);
      setRecipientsStatusFilter('');
      setRecipientsDeliveryStatusFilter('');
      setRecipientsPostalDeliveryStatusFilter('');
      // Bug reale segnalato dal vivo: questi due restavano impostati passando
      // da una campagna all'altra (es. "Tipo invio" con un tag specifico
      // della campagna precedente) — la nuova campagna mostrava "Nessun
      // destinatario associato" perché il filtro non trovava mai match,
      // scambiato per una perdita di dati reale.
      setRecipientsTagsFilter([]);
      setRecipientsDownloadFilter('');
      setRecipientsDownloadChannelFilter('');
      setRecipientsResentFilter('');
      setRecipientsSortBy('alphabetical');
      setRecipientsSortDir('ASC');
    }
    await fetchCampaignData(id, epoch);
  };

  // Nome della campagna in memoria (breadcrumb e titolo della scheda).
  const campaignName = campaign ? campaign.name : null;

  return {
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
    campaignName,
  };
}

export type CampaignDetailStore = ReturnType<typeof useCampaignDetailStore>;
