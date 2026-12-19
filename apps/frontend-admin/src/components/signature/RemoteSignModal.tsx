import { useEffect, useRef, useState } from 'react';
import { Loader2, PenLine } from 'lucide-react';
import { ARUBA_USER_STORAGE_KEY } from './types';
import type { ApiFetch } from './types';
import { errorMessage } from '../../error-message';
import { ModalShell } from '../ui/ModalShell';

type Mode = { kind: 'campaign'; campaignId: string } | { kind: 'test' };

interface Props {
  open: boolean;
  apiFetch: ApiFetch;
  mode: Mode;
  onClose: () => void;
  /** Solo mode campaign: firma accettata e avviata sul server, la finestra si chiude. */
  onStarted?: () => void;
}

function readSavedUser(): string {
  try { return localStorage.getItem(ARUBA_USER_STORAGE_KEY) ?? ''; } catch { return ''; }
}
function saveUser(user: string): void {
  try { localStorage.setItem(ARUBA_USER_STORAGE_KEY, user); } catch { /* storage non disponibile */ }
}
/**
 * Credenziali firma remota Aruba: utente ricordato nel browser, password e
 * OTP MAI salvati (svuotati alla chiusura). In mode campaign avvia il job e
 * si chiude: l'avanzamento lo mostra RemoteSignProgress nella campagna, per
 * chiunque la stia guardando. In mode test esegue la Prova firma.
 * Renderizzata in un portal su document.body (ModalShell): sicura anche dentro una <form>.
 * Bloccata durante la POST che apre la sessione OTP: Esc, sfondo e × non chiudono.
 */
export function RemoteSignModal({ open, ...props }: Props) {
  const [busy, setBusy] = useState(false);
  return (
    <ModalShell open={open} onClose={props.onClose} locked={busy} size="md" labelledBy="remote-sign-title">
      <RemoteSignBody {...props} busy={busy} setBusy={setBusy} />
    </ModalShell>
  );
}

// Corpo montato solo mentre la finestra è presente: a ogni apertura stato nuovo
// (password e OTP mai conservati).
function RemoteSignBody({ apiFetch, mode, onClose, onStarted, busy, setBusy }: Omit<Props, 'open'> & {
  busy: boolean;
  setBusy(busy: boolean): void;
}) {
  const [user, setUser] = useState(readSavedUser);
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [otpDomain, setOtpDomain] = useState('firma');
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  // apiFetch del chiamante non e' memoizzato: via ref per non resettare il polling a ogni render.
  const apiFetchRef = useRef(apiFetch);
  useEffect(() => { apiFetchRef.current = apiFetch; }, [apiFetch]);

  useEffect(() => {
    let cancelled = false;
    apiFetchRef.current('/remote-sign/config')
      .then((res) => res.ok ? res.json() : null)
      .then((config) => { if (!cancelled && config?.otpDomain) setOtpDomain(config.otpDomain); })
      .catch(() => { /* usa il dominio predefinito */ });
    return () => { cancelled = true; };
  }, []);

  const close = () => {
    setPassword('');
    setOtp('');
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Gli eventi React risalgono anche attraverso i portal: senza questo il
    // submit raggiunge la form Impostazioni che contiene il bottone "Prova firma".
    e.stopPropagation();
    setBusy(true);
    setError(null);
    setTestResult(null);
    saveUser(user.trim());
    try {
      const path = mode.kind === 'campaign' ? `/campaigns/${mode.campaignId}/remote-sign` : '/settings/remote-sign/test';
      const res = await apiFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: user.trim(), password, otp: otp.trim(), otpDomain: otpDomain.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
        setError(msg || `Errore (HTTP ${res.status})`);
        return;
      }
      if (mode.kind === 'test') {
        if (body?.ok) setTestResult(`Firma valida. Firmatario: ${body.signerCn ?? 'non letto'}`);
        else setError(body?.error ?? 'Prova firma fallita');
        setOtp('');
        return;
      }
      if (body?.error) {
        setError(body.error);
        setOtp('');
        return;
      }
      setPassword('');
      setOtp('');
      onStarted?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Errore di rete'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="modal-header">
        <h5 id="remote-sign-title" className="modal-title d-flex align-items-center gap-2"><PenLine size={18} /> {mode.kind === 'test' ? 'Prova firma remota Aruba' : 'Firma con Aruba'}</h5>
        <button type="button" className="btn-close" aria-label="Chiudi" onClick={close} disabled={busy} />
      </div>
      <div className="modal-body">
        {error && <div className="alert alert-danger">{error}</div>}
        {testResult && <div className="alert alert-success">{testResult}</div>}
        <form id="remote-sign-form" onSubmit={submit} autoComplete="off">
          <div className="mb-2">
            <label className="form-label small fw-bold" htmlFor="rs_user">Utente firma remota</label>
            <input id="rs_user" className="form-control form-control-sm" value={user} onChange={(e) => setUser(e.target.value)} required autoComplete="off" />
          </div>
          <div className="mb-2">
            <label className="form-label small fw-bold" htmlFor="rs_password">Password</label>
            <input id="rs_password" type="password" className="form-control form-control-sm" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
          </div>
          <div className="mb-2">
            <label className="form-label small fw-bold" htmlFor="rs_otp_domain">Dominio OTP</label>
            <input id="rs_otp_domain" className="form-control form-control-sm" value={otpDomain} onChange={(e) => setOtpDomain(e.target.value)} required maxLength={64} autoComplete="off" />
            <div className="form-text small">Puoi modificarlo per questa firma; il valore preconfigurato resta invariato.</div>
          </div>
          <div className="mb-2">
            <label className="form-label small fw-bold" htmlFor="rs_otp">OTP</label>
            <input id="rs_otp" className="form-control form-control-sm" inputMode="numeric" pattern="\d{6,8}" value={otp} onChange={(e) => setOtp(e.target.value)} required autoComplete="one-time-code" />
            <div className="form-text small">Genera l'OTP per ultimo: dura pochi secondi. Un solo OTP firma tutto il lotto.{mode.kind === 'campaign' ? ' Avviata la firma, la finestra si chiude e l\'avanzamento compare nella campagna.' : ''}</div>
          </div>
        </form>
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-outline-secondary" onClick={close} disabled={busy}>Chiudi</button>
        <button type="submit" form="remote-sign-form" className="btn btn-primary" disabled={busy}>
          {busy ? <Loader2 className="icon-spin" size={16} /> : null} {mode.kind === 'test' ? 'Prova firma' : 'Firma'}
        </button>
      </div>
    </>
  );
}
