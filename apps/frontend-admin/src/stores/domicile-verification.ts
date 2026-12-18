// Verifica Domicili Digitali: tracciato scelto, job aperto e storico vivono
// in App e sopravvivono all'uscita dalla vista, come prima dello split. Il
// polling del job aperto prosegue anche a vista smontata (al ritorno lo stato
// è già aggiornato) e il servizio IO di default segue la configurazione
// salvata, senza ripartire a ogni ingresso nella vista.

import { useEffect, useState } from 'react';
import type { ApiFetch } from '../api';
import type { IoService } from './app-config';

export interface DomicileVerificationStatus {
  status: 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
  totalRows: number;
  cfFisicoTotal: number;
  pivaTotal: number;
  inadBatchesTotal: number;
  inadBatchesDone: number;
  inadFoundCount: number;
  appIoDone: boolean;
  appIoProcessedRows: number;
  appIoPresentCount: number;
  registroImpreseTotal: number;
  registroImpreseDone: number;
  registroImpreseFoundCount: number;
  registroImpreseCeasedCount?: number;
  anprIdRequested?: boolean;
  anprVitaRequested?: boolean;
  anprRequestsTotal?: number;
  anprRequestsDone?: number;
  anprNotFoundCount?: number;
  anprDeceasedCount?: number;
  errorMessage: string | null;
}

export interface DomicileVerificationJobSummary {
  id: string;
  status: 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
  createdAt: string;
  totalRows: number;
  cfFisicoTotal: number;
  pivaTotal: number;
  createdBy: string | null;
}

export function useDomicileVerificationStore(apiFetch: ApiFetch, ioServices: IoService[], token: string | null) {
  const [domicileVerifFile, setDomicileVerifFile] = useState<File | null>(null);
  const [domicileVerifHasHeaders, setDomicileVerifHasHeaders] = useState(true);
  const [domicileVerifHeaders, setDomicileVerifHeaders] = useState<string[]>([]);
  const [domicileVerifCfColumn, setDomicileVerifCfColumn] = useState('');
  const [domicileVerifServiceId, setDomicileVerifServiceId] = useState('');
  const [domicileVerifJobId, setDomicileVerifJobId] = useState<string | null>(null);
  const [domicileVerifStatus, setDomicileVerifStatus] = useState<DomicileVerificationStatus | null>(null);
  const [domicileVerifSubmitting, setDomicileVerifSubmitting] = useState(false);
  const [domicileVerifSkipping, setDomicileVerifSkipping] = useState(false);
  const [domicileVerifOptions, setDomicileVerifOptions] = useState<{ anprIdAvailable: boolean; anprVitaAvailable: boolean }>({ anprIdAvailable: false, anprVitaAvailable: false });
  const [domicileVerifAnprId, setDomicileVerifAnprId] = useState(false);
  const [domicileVerifAnprVita, setDomicileVerifAnprVita] = useState(false);
  const [domicileVerifSubmitError, setDomicileVerifSubmitError] = useState<string | null>(null);
  const [domicileVerifJobs, setDomicileVerifJobs] = useState<DomicileVerificationJobSummary[]>([]);
  const [domicileVerifJobsLoading, setDomicileVerifJobsLoading] = useState(false);

  useEffect(() => {
    const def = ioServices.find(s => s.isDefault);
    if (def) setDomicileVerifServiceId(def.id);
    else if (ioServices.length > 0) setDomicileVerifServiceId(ioServices[0].id);
  }, [ioServices]);

  const fetchDomicileVerifOptions = async () => {
    try {
      const res = await apiFetch('/domicile-verification/options');
      if (res.ok) setDomicileVerifOptions(await res.json());
    } catch {
      // opzioni ANPR non critiche: senza risposta restano nascoste
    }
  };

  const fetchDomicileVerifJobs = async () => {
    setDomicileVerifJobsLoading(true);
    try {
      const res = await apiFetch('/domicile-verification/jobs');
      const data = await res.json();
      setDomicileVerifJobs(data.jobs || []);
    } catch {
      // storico non critico: silenzioso, l'operatore può comunque lanciare una nuova verifica
    } finally {
      setDomicileVerifJobsLoading(false);
    }
  };

  useEffect(() => {
    // Da sloggati niente polling: un 401 tardivo chiuderebbe la sessione aperta subito dopo.
    if (!token || !domicileVerifJobId) return;
    if (domicileVerifStatus?.status === 'done' || domicileVerifStatus?.status === 'failed' || domicileVerifStatus?.status === 'cancelled') return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/domicile-verification/jobs/${domicileVerifJobId}`);
        const data = await res.json();
        setDomicileVerifStatus(data);
        if (data.status === 'done' || data.status === 'failed' || data.status === 'cancelled') fetchDomicileVerifJobs();
      } catch {
        // errore transitorio di polling: riprova al giro successivo
      }
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch* non memoizzata: in deps rifarebbe il timer a ogni render; il trigger sono i valori elencati
  }, [token, domicileVerifJobId, domicileVerifStatus?.status]);

  return {
    domicileVerifFile, setDomicileVerifFile, domicileVerifHasHeaders, setDomicileVerifHasHeaders,
    domicileVerifHeaders, setDomicileVerifHeaders, domicileVerifCfColumn, setDomicileVerifCfColumn,
    domicileVerifServiceId, setDomicileVerifServiceId, domicileVerifJobId, setDomicileVerifJobId,
    domicileVerifStatus, setDomicileVerifStatus, domicileVerifSubmitting, setDomicileVerifSubmitting,
    domicileVerifSkipping, setDomicileVerifSkipping, domicileVerifOptions, domicileVerifAnprId,
    setDomicileVerifAnprId, domicileVerifAnprVita, setDomicileVerifAnprVita, domicileVerifSubmitError,
    setDomicileVerifSubmitError, domicileVerifJobs, domicileVerifJobsLoading,
    fetchDomicileVerifOptions, fetchDomicileVerifJobs,
  };
}

export type DomicileVerificationStore = ReturnType<typeof useDomicileVerificationStore>;
