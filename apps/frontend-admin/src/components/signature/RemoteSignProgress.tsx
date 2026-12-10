import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ApiFetch, RemoteSignStatus } from './types';
import { isRemoteSignActive, remoteSignDoneText, remoteSignPercent, remoteSignProgressText } from './remoteSignStatus';

const ACTIVE_POLL_MS = 3000;
// A riposo si controlla lo stesso, più di rado: la firma può partire da un
// altro operatore (es. il firmatario) mentre questa pagina è aperta.
const IDLE_POLL_MS = 15000;

/** Nessun job avviato = 200 con body vuoto (null). */
async function readStatus(res: Response): Promise<RemoteSignStatus | null> {
  const text = await res.text();
  return text ? (JSON.parse(text) as RemoteSignStatus | null) : null;
}

interface Props {
  apiFetch: ApiFetch;
  campaignId: string;
  /** Cambia quando questa pagina ha appena avviato una firma: rilegge subito lo stato. */
  startedAt?: number;
  /** Stato attivo/non attivo, per nascondere le azioni di firma mentre il lavoro gira. */
  onActiveChange?: (active: boolean) => void;
  /** Lavoro concluso (done o failed) mentre la pagina lo seguiva. */
  onFinished?: (status: RemoteSignStatus) => void;
}

/**
 * Avanzamento della firma con Aruba di una campagna. Il lavoro gira sul
 * server: la barra lo segue per chiunque abbia la campagna aperta, anche se
 * la firma è stata avviata da un altro operatore o da un'altra pagina.
 */
export function RemoteSignProgress({ apiFetch, campaignId, startedAt, onActiveChange, onFinished }: Props) {
  const [status, setStatus] = useState<RemoteSignStatus | null>(null);
  // Mostra l'esito solo se questa pagina ha visto il lavoro in corso:
  // l'esito di una firma di giorni fa non va riproposto a ogni apertura.
  const [sawActive, setSawActive] = useState(false);
  const apiFetchRef = useRef(apiFetch);
  useEffect(() => { apiFetchRef.current = apiFetch; }, [apiFetch]);
  const onActiveChangeRef = useRef(onActiveChange);
  useEffect(() => { onActiveChangeRef.current = onActiveChange; }, [onActiveChange]);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => { onFinishedRef.current = onFinished; }, [onFinished]);
  const sawActiveRef = useRef(false);

  const active = isRemoteSignActive(status);

  useEffect(() => { onActiveChangeRef.current?.(active); }, [active]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      let next: RemoteSignStatus | null = null;
      try {
        const res = await apiFetchRef.current(`/campaigns/${campaignId}/remote-sign`);
        if (res.ok) next = await readStatus(res);
      } catch {
        // silenzioso: stesso principio degli altri polling di stato
      }
      if (cancelled) return;
      if (next) {
        const nowActive = isRemoteSignActive(next);
        if (nowActive && !sawActiveRef.current) {
          sawActiveRef.current = true;
          setSawActive(true);
        } else if (!nowActive && sawActiveRef.current && (next.status === 'done' || next.status === 'failed')) {
          sawActiveRef.current = false;
          onFinishedRef.current?.(next);
        }
        setStatus(next);
      }
      timer = setTimeout(tick, next && isRemoteSignActive(next) ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    };
    void tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [campaignId, startedAt]);

  if (!status || (!active && !sawActive)) return null;

  if (active) {
    const percent = remoteSignPercent(status);
    return (
      <div className="mt-2" role="status" aria-live="polite">
        <div className="small fw-semibold d-flex align-items-center gap-2 mb-1">
          <Loader2 className="icon-spin" size={14} /> {remoteSignProgressText(status)}
        </div>
        <div className="progress" style={{ height: 8 }}>
          <div
            className="progress-bar progress-bar-striped progress-bar-animated"
            style={{ width: `${Math.max(percent, 3)}%` }}
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          />
        </div>
        <div className="form-text small">La firma prosegue sul server: puoi continuare a lavorare o chiudere la pagina.</div>
      </div>
    );
  }

  if (status.status === 'done') {
    return <div className="alert alert-success mt-2 mb-0 small">{remoteSignDoneText(status)}</div>;
  }
  return <div className="alert alert-danger mt-2 mb-0 small">Firma con Aruba interrotta: {status.errorMessage ?? 'errore sconosciuto'}</div>;
}
