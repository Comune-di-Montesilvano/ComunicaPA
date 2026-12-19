// Regole ed eliminazione di una campagna, condivise da Lista Campagne e
// dettaglio campagna.

import type { ApiFetch } from './api';
import type { NavigateOpts } from './app-context';
import { isChannelAlwaysLegalValue } from './format';
import type { Route } from './routes';
import type { CampaignChannelConfig } from './stores/campaigns';

export const campaignIsLegalValue = (c: { channelType: string; channelConfig?: CampaignChannelConfig; isLegalValue?: boolean }): boolean => {
  if (c.isLegalValue) return true;
  return isChannelAlwaysLegalValue(c.channelType, c.channelConfig?.postalServiceType);
};

// Stessa regola del backend (CampaignsService.isNeverDelivered), dai
// contatori: avviata, chiusa, tutti i destinatari falliti e nessun invio
// riuscito → nulla notificato, eliminabile anche se a valore legale. Il
// backend ricontrolla sui tentativi (IUN, raccomandata) e decide.
export const campaignAllFailed = (c: { status: string; totalRecipients: number; sentCount: number; failedCount: number }): boolean =>
  ['completed', 'failed', 'cancelled'].includes(c.status) && c.totalRecipients > 0 && c.sentCount === 0 && c.failedCount >= c.totalRecipients;
// In coda/in corso senza invii riusciti: il backend la annulla e poi la
// elimina se nulla è arrivato a SEND o alla posta.
export const campaignInProgress = (c: { status: string }): boolean => ['queued', 'running', 'checking_inad'].includes(c.status);
export const campaignDeleteLocked = (c: Parameters<typeof campaignIsLegalValue>[0] & { status: string; totalRecipients: number; sentCount: number; failedCount: number }): boolean =>
  campaignIsLegalValue(c) && c.status !== 'draft' && !campaignAllFailed(c) && !(campaignInProgress(c) && c.sentCount === 0);

export interface DeleteCampaignDeps {
  apiFetch: ApiFetch;
  fetchCampaigns(): Promise<void>;
  navigate(target: Route | null, opts?: NavigateOpts): void;
  /** Campagna aperta nel dettaglio: eliminandola si torna alla lista. */
  selectedCampaignId: string | null;
}

/** Avviso mostrato dal bottone Elimina (ConfirmButton) prima di handleDeleteCampaign. */
export const deleteCampaignPrompt = (name: string, status?: string): string =>
  status && campaignInProgress({ status })
    ? `La campagna "${name}" è ancora in coda: verrà prima annullata (nessun altro invio partirà) e poi eliminata definitivamente con destinatari, tentativi di invio e allegati. Azione irreversibile. Continuare?`
    : `Eliminare definitivamente la campagna "${name}"? Verranno cancellati destinatari, tentativi di invio e allegati. Azione irreversibile.`;

/** Elimina la campagna: la conferma è già avvenuta sul bottone. */
export const handleDeleteCampaign = async (deps: DeleteCampaignDeps, id: string) => {
  const { apiFetch, fetchCampaigns, navigate, selectedCampaignId } = deps;
  const res = await apiFetch(`/campaigns/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    // Rifiuta: il bottone Elimina trema e mostra l'avviso
    throw new Error(errData.message || 'Impossibile eliminare la campagna.');
  }
  fetchCampaigns();
  if (selectedCampaignId === id) {
    navigate({ view: 'invio-massivo' }, { origin: 'auto', intent: 'redirect' });
  }
};
