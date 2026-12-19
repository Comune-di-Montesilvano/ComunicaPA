import { useEffect } from 'react';
import { Loader2, CheckCircle2, AlertTriangle, Trash2, Plus, Check, Copy, Lock, RefreshCw } from 'lucide-react';
import { IconSwap } from '../../components/ui/IconSwap';
import { useCopied } from '../../components/ui/use-copied';
import { errorMessage } from '../../error-message';
import { failAction } from '../../action-error';
import { ApiAuthError } from '../../api';
import { useApp } from '../../app-context';
import { ConfirmButton } from '../../components/ui/ConfirmButton';

/** Scheda API Esterne: client per il caricamento puntuale (dentro il modulo di Impostazioni). */
export function ExternalClientsTab() {
  const copied = useCopied();
  const { token, apiFetch, settings } = useApp();
  const {
    externalClients, setExternalClients, externalClientsLoading, setExternalClientsLoading,
    externalClientBusyId, setExternalClientBusyId, externalClientMsg, setExternalClientMsg,
    newExternalClientName, setNewExternalClientName, revealedApiKey, setRevealedApiKey,
  } = settings;

  const fetchExternalClients = async () => {
    if (!token) return;
    setExternalClientsLoading(true);
    try {
      const res = await apiFetch(`/external-clients`);
      if (res.ok) {
        setExternalClients(await res.json());
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) console.error("Errore caricamento external-clients:", err);
    } finally {
      setExternalClientsLoading(false);
    }
  };

  // A ogni ingresso nella scheda (e a nuova sessione).
  useEffect(() => {
    if (token) {
      fetchExternalClients();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleCreateExternalClient = async () => {
    if (!token || !newExternalClientName.trim()) return;
    setExternalClientBusyId('new');
    setExternalClientMsg(null);
    try {
      const res = await apiFetch(`/external-clients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newExternalClientName.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore creazione (HTTP ${res.status})`);
      }
      const { client, apiKeyPlain } = await res.json();
      setRevealedApiKey({ clientId: client.id, key: apiKeyPlain });
      setNewExternalClientName('');
      setExternalClientMsg({ text: 'Client creato con successo.', error: false });
      fetchExternalClients();
    } catch (err) {
      setExternalClientMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setExternalClientBusyId(null);
    }
  };

  const handleRegenerateExternalClientKey = async (id: string) => {
    if (!token) return;
    setExternalClientBusyId(id);
    setExternalClientMsg(null);
    try {
      const res = await apiFetch(`/external-clients/${id}/regenerate-key`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore rigenerazione (HTTP ${res.status})`);
      }
      const { apiKeyPlain } = await res.json();
      setRevealedApiKey({ clientId: id, key: apiKeyPlain });
      fetchExternalClients();
    } catch (err) {
      setExternalClientMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setExternalClientBusyId(null);
    }
  };

  const handleRevokeExternalClient = async (id: string) => {
    if (!token) return;
    setExternalClientBusyId(id);
    setExternalClientMsg(null);
    try {
      const res = await apiFetch(`/external-clients/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore revoca (HTTP ${res.status})`);
      }
      if (revealedApiKey?.clientId === id) setRevealedApiKey(null);
      setExternalClientMsg({ text: 'Client revocato.', error: false });
      fetchExternalClients();
    } catch (err) {
      setExternalClientMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
      failAction(err, 'Errore di rete');
    } finally {
      setExternalClientBusyId(null);
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      {externalClientMsg && (
        <div className={`alert ${externalClientMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-0`}>
          {externalClientMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
          <div>{externalClientMsg.text}</div>
        </div>
      )}

      {revealedApiKey && (
        <div className="alert alert-warning mb-0">
          <div className="fw-bold mb-1 d-flex align-items-center gap-2"><AlertTriangle size={16} /> API key generata — copiala ora, non sarà più mostrata</div>
          <code className="d-block mt-2 p-2 bg-white border rounded" style={{ wordBreak: 'break-all' }}>{revealedApiKey.key}</code>
          <div className="d-flex gap-2 mt-2">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
              onClick={() => copied.copy(revealedApiKey.key)}
            >
              <IconSwap swapped={copied.isCopied()} from={<Copy size={14} />} to={<Check size={14} />} /> {copied.isCopied() ? 'Copiata' : 'Copia'}
            </button>
            <button type="button" className="btn btn-sm btn-link" onClick={() => setRevealedApiKey(null)}>
              Chiudi
            </button>
          </div>
        </div>
      )}

      <div>
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h5 className="mb-0 text-dark fw-bold small text-uppercase tracking-wider">
            Client API Esterni ({externalClients.length})
          </h5>
        </div>

        <div className="d-flex gap-2 mb-3">
          <input
            type="text"
            className="form-control"
            placeholder="Nome client (es. Sistema Tributi)"
            value={newExternalClientName}
            onChange={(e) => setNewExternalClientName(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-sm btn-outline-primary px-3 d-flex align-items-center gap-1 flex-shrink-0"
            onClick={() => handleCreateExternalClient()}
            disabled={!newExternalClientName.trim() || externalClientBusyId === 'new'}
          >
            <Plus /> {externalClientBusyId === 'new' ? 'Creazione…' : 'Nuovo client'}
          </button>
        </div>

        {externalClientsLoading ? (
          <div className="text-center py-4 text-muted">
            <Loader2 className="mb-2 animate-spin" size={24} />
            <p className="mb-0">Caricamento...</p>
          </div>
        ) : externalClients.length === 0 ? (
          <div className="text-center py-4 border rounded bg-white text-muted">
            <Lock size={24} className="mb-2 text-secondary" />
            <p className="mb-0">Nessun client API esterno configurato.</p>
          </div>
        ) : (
          <div className="d-flex flex-column gap-3">
            {externalClients.map((c) => (
              <div key={c.id} className={`card border shadow-sm ${c.active ? 'border-success' : 'border-light'}`}>
                <div className="card-body p-3">
                  <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
                    <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0 }}>
                      <div className={`rounded-circle d-flex align-items-center justify-content-center text-white flex-shrink-0 ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ width: 40, height: 40 }}>
                        <Lock />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="fw-bold text-dark d-flex align-items-center gap-2">
                          {c.name}
                          <span className={`badge ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ fontSize: '0.65rem' }}>
                            {c.active ? 'Attivo' : 'Revocato'}
                          </span>
                        </div>
                        <div className="text-muted small mt-1">
                          Creato il {new Date(c.createdAt).toLocaleString('it-IT')}
                        </div>
                        <div className="text-muted small mt-1">
                          Ultimo utilizzo: {c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleString('it-IT') : 'mai'}
                        </div>
                      </div>
                    </div>

                    <div className="d-flex flex-column gap-2 flex-shrink-0">
                      {c.active && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                          onClick={() => handleRegenerateExternalClientKey(c.id)}
                          disabled={externalClientBusyId === c.id}
                        >
                          <RefreshCw size={14} /> {externalClientBusyId === c.id ? 'Rigenerazione…' : 'Rigenera key'}
                        </button>
                      )}
                      {c.active && (
                        <ConfirmButton
                          className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                          confirmLabel="Confermi la revoca?"
                          warning={() => `Revocare l'accesso del client "${c.name}"? La chiave attuale smetterà di funzionare.`}
                          onConfirm={() => handleRevokeExternalClient(c.id)}
                          disabled={externalClientBusyId === c.id}
                        >
                          <Trash2 size={14} /> Revoca
                        </ConfirmButton>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
