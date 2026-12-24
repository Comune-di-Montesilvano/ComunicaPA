// apps/frontend-admin/src/components/legal-attention/LegalAttentionCard.tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Download, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { getChannelMeta } from '../../data/channels';
import { plural } from '../stats-utils';
import { LegalAttentionPanel } from './LegalAttentionPanel';
import type { ApiFetch, LegalAttentionSummaryItem } from './types';

const REMINDER_DAYS = [15, 30, 45];

interface Props {
  apiFetch: ApiFetch;
  isAdmin: boolean;
  onOpenNotification: (recipientId: string) => void;
  onOpenCampaign: (id: string) => void;
}

// Notifiche SEND / Posta con AR senza esito legale (bloccanti o ferme da 45
// giorni). Caricato all'apertura e da "Aggiorna", mai nel polling della
// dashboard: la query lavora su tutti i destinatari delle campagne legali.
// apiFetch arriva ricreata a ogni render di App (polling 5s): tenuta in ref,
// altrimenti useEffect ricaricherebbe a ogni giro.
export function LegalAttentionCard({ apiFetch, isAdmin, onOpenNotification, onOpenCampaign }: Props) {
  const apiFetchRef = useRef(apiFetch);
  useEffect(() => { apiFetchRef.current = apiFetch; }, [apiFetch]);
  const [items, setItems] = useState<LegalAttentionSummaryItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openCampaign, setOpenCampaign] = useState<LegalAttentionSummaryItem | null>(null);

  const [reminderDays, setReminderDays] = useState(REMINDER_DAYS[0]);
  /** Solleciti SEND con la soglia più bassa: decide se mostrare la riga. */
  const [reminderTotal, setReminderTotal] = useState(0);
  const [reminderCount, setReminderCount] = useState(0);
  const [downloading, setDownloading] = useState(false);

  const loadReminders = useCallback(async (days: number) => {
    const res = await apiFetchRef.current(`/legal-attention/send-reminders?days=${days}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const count = Number((await res.json()).count ?? 0);
    setReminderCount(count);
    if (days === REMINDER_DAYS[0]) setReminderTotal(count);
  }, []);

  const changeReminderDays = async (days: number) => {
    setReminderDays(days);
    setError(null);
    try {
      await loadReminders(days);
    } catch {
      setError('Impossibile contare le notifiche SEND da sollecitare.');
    }
  };

  const downloadReminders = async () => {
    setDownloading(true);
    setError(null);
    try {
      const res = await apiFetchRef.current(`/legal-attention/send-reminders.csv?days=${reminderDays}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'solleciti_send.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Impossibile scaricare l\'elenco dei solleciti SEND.');
    } finally {
      setDownloading(false);
    }
  };

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetchRef.current(refresh ? '/legal-attention?refresh=1' : '/legal-attention');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setItems(data.items ?? []);
      setReminderDays(REMINDER_DAYS[0]);
      await loadReminders(REMINDER_DAYS[0]);
    } catch {
      setError('Impossibile caricare le notifiche senza esito legale.');
    } finally {
      setLoading(false);
    }
  }, [loadReminders]);

  useEffect(() => { void load(); }, [load]);

  if (!error && (!items || items.length === 0) && reminderTotal === 0) return null;

  return (
    <div className="stx-card stx-alerts">
      <div className="stx-card-head">
        <h3 className="stx-card-title"><ShieldAlert size={16} style={{ color: 'var(--bo-ko-text)' }} />Notifiche senza esito legale</h3>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => void load(true)} disabled={loading}>
          {loading ? <Loader2 className="icon-spin me-1" size={14} /> : <RefreshCw className="me-1" size={14} />}Aggiorna
        </button>
      </div>
      {error && <div className="text-danger small px-3 pb-2">{error}</div>}
      {reminderTotal > 0 && (
        <div className="d-flex flex-wrap align-items-center gap-2 px-3 pb-2 small">
          <span>
            <strong>Solleciti SEND</strong>: {plural(reminderCount, 'notifica con esito noto ma non confermato', 'notifiche con esito noto ma non confermato')} da almeno
          </span>
          <select className="form-select form-select-sm" style={{ width: 'auto' }} aria-label="Giorni dall'esito" value={reminderDays} onChange={(e) => void changeReminderDays(Number(e.target.value))}>
            {REMINDER_DAYS.map((d) => <option key={d} value={d}>{d} giorni</option>)}
          </select>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => void downloadReminders()} disabled={downloading || reminderCount === 0}>
            {downloading ? <Loader2 className="icon-spin me-1" size={14} /> : <Download className="me-1" size={14} />}Scarica CSV
          </button>
        </div>
      )}
      {/* Molte campagne (es. invii singoli): lista a scorrimento, la dashboard resta leggibile. */}
      <div style={{ maxHeight: 360, overflowY: 'auto' }}>
      {(items ?? []).map((c) => {
        const meta = getChannelMeta(c.channelType);
        return (
          <div key={c.campaignId} className="stx-alert-row" onClick={() => setOpenCampaign(c)} role="button">
            <span className="stx-alert-main">
              <span className="stx-alert-kind">{meta.label}</span>
              <strong>{c.name}</strong>
              {isAdmin && <span className="text-muted small">di {c.createdByDisplayName}</span>}
              {c.blockingCount > 0 && <span className="stx-status is-bad">{plural(c.blockingCount, 'esito bloccante', 'esiti bloccanti')}</span>}
              {c.staleCount > 0 && <span className="stx-status is-warn">{plural(c.staleCount, 'ferma da almeno 45 giorni', 'ferme da almeno 45 giorni')}</span>}
            </span>
            <span className="stx-alert-cta">Gestisci<ChevronRight size={14} /></span>
          </div>
        );
      })}
      </div>
      <LegalAttentionPanel
        apiFetch={apiFetch}
        campaign={openCampaign}
        onClose={() => { setOpenCampaign(null); void load(true); }}
        onOpenNotification={onOpenNotification}
        onOpenCampaign={(id) => { setOpenCampaign(null); onOpenCampaign(id); }}
      />
    </div>
  );
}
