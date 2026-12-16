import type { AnprInfoSoggettoEnte } from '../channels/anpr/anpr.types.js';
import { sameAddress, type ResendAddress } from './resend-address.util.js';

export type ResendOutcome = 'changed' | 'same' | 'not_found' | 'deceased' | 'ceased' | 'missing_document' | 'not_checked' | 'error';
export type ResendDecision = 'new' | 'old' | 'exclude';

export const RESEND_OUTCOMES: readonly ResendOutcome[] = ['changed', 'same', 'not_found', 'deceased', 'ceased', 'missing_document', 'not_checked', 'error'];
export const RESEND_DECISIONS: readonly ResendDecision[] = ['new', 'old', 'exclude'];

/**
 * C002 restituisce in infoSoggettoEnte `{chiave:"Verifica esistenza in vita", valore:"S"|"N"}`
 * (verificato dal vivo 2026-12-16): stessa lettura di DomicilioService.cercaDomicilio.
 */
export function isDeceasedFromInfo(info: AnprInfoSoggettoEnte[] | undefined): boolean {
  const vita = info?.find((i) => (i.chiave ?? '').toLowerCase().includes('vita'));
  return vita?.valore === 'N';
}

export function classifyOutcome(i: {
  found: boolean;
  deceased?: boolean;
  ceased?: boolean;
  oldAddress: ResendAddress | null;
  newAddress: ResendAddress | null;
}): ResendOutcome {
  if (!i.found) return 'not_found';
  if (i.deceased) return 'deceased';
  if (i.ceased) return 'ceased';
  if (!i.newAddress) return 'not_found';
  if (!i.oldAddress) return 'changed';
  return sameAddress(i.oldAddress, i.newAddress) ? 'same' : 'changed';
}

export function defaultDecision(o: ResendOutcome): ResendDecision {
  switch (o) {
    case 'changed':
      return 'new';
    case 'deceased':
    case 'ceased':
    case 'missing_document':
      return 'exclude';
    default:
      return 'old';
  }
}

/** Esiti senza un nuovo indirizzo utilizzabile: "usa nuovo" non ha senso. */
const NO_NEW_ADDRESS: readonly ResendOutcome[] = ['not_found', 'error', 'not_checked', 'missing_document'];

export function isDecisionAllowed(o: ResendOutcome, d: ResendDecision): boolean {
  if (o === 'missing_document') return d === 'exclude';
  if (d === 'new') return !NO_NEW_ADDRESS.includes(o);
  return true;
}
