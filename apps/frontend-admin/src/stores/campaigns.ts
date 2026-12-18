// Elenco campagne condiviso da Dashboard, Lista Campagne, dettaglio e wizard
// (dopo lancio/salvataggio/eliminazione si ricarica; il dettaglio aggiorna la
// riga della campagna aperta). Creato una volta in App. Qui anche i tipi della
// campagna e del suo channelConfig, usati da wizard e dettaglio.

import { useState } from 'react';
import { ApiAuthError, type ApiFetch } from '../api';
import { errorMessage } from '../error-message';

// Colonne CSV mappate su channelConfig.physicalAddressConfig (POSTAL/SEND).
export type PhysicalAddressConfigColumns = {
  addressColumn?: string;
  municipalityColumn?: string;
  zipColumn?: string;
  provinceColumn?: string;
  countryColumn?: string;
};

/** Mappatura colonne CSV → campi del destinatario (passo 3 del wizard). */
export type WizMapping = {
  codice_fiscale: string;
  full_name: string;
  full_name_2: string;
  email: string;
  pec: string;
  subject: string;
  externalId: string;
};

export type AppIoCoDeliveryMode = 'none' | 'parallel' | 'exclusive';

/**
 * `channelConfig` della campagna come lo legge il frontend: i campi noti sono tipizzati,
 * gli altri (scritti dal backend o da versioni precedenti) restano `unknown`.
 */
export interface CampaignChannelConfig {
  [key: string]: unknown;
  wizSingleMode?: boolean;
  wizStep?: number;
  wizCsvFilename?: string;
  wizCsvHasHeaders?: boolean;
  subject?: string;
  body?: string;
  postalServiceType?: string;
  protocolla?: boolean;
  taxonomyCode?: string;
  physicalCommunicationType?: 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890';
  postalReturnReceipt?: boolean;
  postalColorPrint?: boolean;
  postalDuplex?: boolean;
  postalAgolTipoNotificante?: 'NonUtilizzato' | 'UfficialeGiudiziario' | 'Procuratore' | 'ParteIstante';
  postalAgolSecondoTentativo?: 'NonRichiedere' | 'Concordato' | 'Automatico';
  postalAgolNomeNotificante?: string;
  postalAgolNumeroCronologico?: string;
  postalIdCoverPage?: string;
  postalCodiceContratto?: string;
  userDataColumn?: string;
  mailConfigId?: string;
  pecReserveMailConfigId?: string;
  physicalAddressConfig?: PhysicalAddressConfigColumns & { enabled?: boolean };
  paymentConfig?: {
    enabled?: boolean;
    amountColumn?: string;
    amountType?: 'cents' | 'euro';
    noticeNumberColumn?: string;
    dueDateColumn?: string;
    payeeFiscalCodeType?: 'static' | 'column';
    payeeFiscalCodeStatic?: string;
    payeeFiscalCodeColumn?: string;
  };
  secondaryChannels?: Array<{
    channel?: string;
    ioServiceId?: string;
    mode?: AppIoCoDeliveryMode;
    subjectOverride?: string;
    bodyOverride?: string;
  }>;
  appIo?: { ioServiceId?: string; mode?: AppIoCoDeliveryMode };
  serviceId?: string;
  ioServiceId?: string;
  csvMapping?: WizMapping;
  attachments?: Array<{ key: string; label: string; labelColumn?: string }>;
  contentHistory?: Array<{ changedAt: string; changedBy: string; subject?: string | null; body?: string | null }>;
}

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  status: 'draft' | 'queued' | 'checking_inad' | 'running' | 'completed' | 'failed' | 'cancelled';
  channelType: 'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL';
  channelConfig: CampaignChannelConfig;
  createdBy: string;
  createdByDisplayName?: string;
  // Calcolati dal backend (dettaglio campagna): chi può aprire gli allegati
  // e il firmatario indicato per le bozze SEND.
  canReadAttachments?: boolean;
  signerUsername?: string | null;
  signerDisplayName?: string | null;
  // Solo elenco (findAll), bozze SEND: esito dell'ultima verifica firme.
  signatureState?: 'awaiting' | 'signed' | null;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
  updatedAt: string;
  isTest: boolean;
  isLegalValue?: boolean;
  parentCampaignId: string | null;
  groupId?: string | null;
  recipients?: Recipient[];
  attachmentExpiresAt?: string | null;
  // Presenti SOLO sulla riga sintetica generata da aggregateCampaignGroups()
  // per un gruppo multicanale — mai su una Campaign reale dal backend.
  isGroupAggregate?: boolean;
  groupMemberIds?: string[];
  groupChannels?: Array<'PEC' | 'EMAIL' | 'APP_IO' | 'SEND' | 'POSTAL'>;
  // Membro reale che determina lo stato mostrato (worstStatus): target di
  // Riprendi/Elimina sulla riga aggregata. Mai l'id della riga (= primo
  // membro creato), che con stato "draft" aggregato puntava a una campagna
  // già completata.
  groupActionMember?: Campaign;
}

export interface Recipient {
  id: string;
  codiceFiscale: string;
  fullName: string | null;
  email: string | null;
  pec: string | null;
  status: 'pending' | 'queued' | 'sent' | 'failed' | 'skipped';
  createdAt: string;
  extraData?: Record<string, unknown>;
  attempts?: Array<{
    id: string;
    channelType: string;
    status: string;
    responsePayload?: Record<string, unknown> | null;
    errorMessage?: string | null;
    attemptNumber: number;
    iun?: string | null;
    sendStatus?: string | null;
    sendStatusUpdatedAt?: string | null;
    postalStatus?: string | null;
    postalStatusUpdatedAt?: string | null;
    postalDeliveryStatus?: string | null;
    postalDeliveryCode?: number | null;
    postalDeliveryDate?: string | null;
    postalAcceptanceId?: string | null;
    protocolNumber?: number | null;
    protocolYear?: number | null;
    protocolledAt?: string | null;
  }>;
}

export const CAMPAIGN_NOT_ACCESSIBLE_MESSAGE = 'Campagna non trovata o non accessibile';

export interface CampaignsStoreDeps {
  apiFetch: ApiFetch;
}

export function useCampaignsStore(deps: CampaignsStoreDeps) {
  const { apiFetch } = deps;
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const fetchCampaigns = async () => {
    setLoadingCampaigns(true);
    setDashboardError(null);
    try {
      // 401: apiFetch torna al login (ApiAuthError, nessun errore a video)
      const res = await apiFetch(`/campaigns`);
      if (!res.ok) throw new Error('Impossibile caricare le campagne.');
      const data = await res.json();
      setCampaigns(data);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) setDashboardError(errorMessage(err));
    } finally {
      setLoadingCampaigns(false);
    }
  };

  // Aggiorna nella lista la riga di una campagna appena riletta (dettaglio).
  const patchCampaign = (c: Partial<Campaign> & { id: string }) => {
    setCampaigns((prev) => prev.map((x) => (x.id === c.id ? { ...x, ...c } : x)));
  };

  return { campaigns, loadingCampaigns, dashboardError, fetchCampaigns, patchCampaign };
}

export type CampaignsStore = ReturnType<typeof useCampaignsStore>;
