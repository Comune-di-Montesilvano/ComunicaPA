// Wizard massivo, passo 1: campi obbligatori ancora vuoti. Unica fonte sia per
// spegnere "Avanti" sia per i messaggi sotto il campo e la riga "Manca: …".
// Le regole sono quelle di sempre: qui cambia solo come vengono mostrate.

import type { AppIoCoDeliveryMode, Campaign } from '../../stores/campaigns';

export type SetupField = 'name' | 'mailConfig' | 'ioService' | 'postalServiceType' | 'taxonomy';

export interface MissingField { field: SetupField; label: string }

/** I soli valori del passo 1 che decidono se si può proseguire. */
export interface SetupState {
  name: string;
  channel: Campaign['channelType'];
  mailConfigId: string;
  appIoMode: AppIoCoDeliveryMode;
  appIoServiceId: string;
  postalServiceType: string;
  taxonomyCode: string;
}

const LABEL: Record<SetupField, string> = {
  name: 'nome campagna',
  mailConfig: 'server di invio',
  ioService: 'servizio App IO',
  postalServiceType: 'tipo di spedizione',
  taxonomy: 'tassonomia',
};

/** Messaggio sotto il campo (la co-consegna App IO ha il suo, vedi StepSetup). */
export const SETUP_FIELD_MESSAGE: Record<SetupField, string> = {
  name: 'Inserisci il nome della campagna.',
  mailConfig: 'Scegli il server di invio.',
  ioService: 'Scegli il servizio App IO.',
  postalServiceType: 'Scegli il tipo di spedizione.',
  taxonomy: 'Scegli la tassonomia SEND.',
};

/** Campi mancanti nell'ordine in cui compaiono nella pagina. */
export function missingSetupFields(s: SetupState): MissingField[] {
  const isMail = s.channel === 'EMAIL' || s.channel === 'PEC';
  const coDelivery = isMail || s.channel === 'POSTAL';
  const missing: SetupField[] = [];
  if (!s.name) missing.push('name');
  if (s.channel === 'SEND' && !s.taxonomyCode) missing.push('taxonomy');
  if (s.channel === 'POSTAL' && !s.postalServiceType) missing.push('postalServiceType');
  if (isMail && !s.mailConfigId) missing.push('mailConfig');
  if (!s.appIoServiceId && ((coDelivery && s.appIoMode !== 'none') || s.channel === 'APP_IO')) missing.push('ioService');
  return missing.map(field => ({ field, label: LABEL[field] }));
}
