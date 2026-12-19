import React from 'react';
import { Mail, MailOpen, Send, Loader2, CheckCircle2, AlertTriangle, Trash2, Plus, Server, ToggleRight, ToggleLeft, Pencil, AtSign, Gauge, Star } from 'lucide-react';
import { channelLabel } from '../../data/channels';
import { errorMessage } from '../../error-message';
import { failAction } from '../../action-error';
import { type MailConfigItem } from '../../stores/app-config';
import { useApp } from '../../app-context';
import { ConfirmButton } from '../../components/ui/ConfirmButton';
import { FieldFeedback } from '../../components/ui/FieldFeedback';
import { fieldA11y, useFieldErrors } from '../../components/ui/use-field-errors';
import { missingMailConfigFields, problemOf, type MailConfigField } from './settings-validation';

const EMPTY_MAIL_CONFIG: Omit<MailConfigItem, 'id' | 'testedAt' | 'active'> = {
  type: 'EMAIL', name: '', host: '', port: 587, secure: false,
  authEnabled: true, username: '', password: '', fromAddress: '',
  batchSize: 100, batchIntervalSeconds: 60, isDefault: false,
};

/** Scheda Email/PEC di Impostazioni: elenco server, modulo di modifica e invio di prova. */
export function MailConfigTab({ type }: { type: 'EMAIL' | 'PEC' }) {
  const { token, apiFetch, config, settings } = useApp();
  const { mailConfigs } = config;
  const fetchMailConfigs = config.reloadMailConfigs;
  const {
    editingMailConfig, setEditingMailConfig, mailConfigTestTo, setMailConfigTestTo, mailConfigBusyId,
    setMailConfigBusyId, mailConfigMsg, setMailConfigMsg,
  } = settings;

  // Campi obbligatori: messaggio sotto il campo (dopo il blur o il primo salvataggio)
  const fieldErrors = useFieldErrors<MailConfigField>();
  const problems = editingMailConfig ? missingMailConfigFields(editingMailConfig) : [];
  const fieldError = (f: MailConfigField): string | undefined => (fieldErrors.shown(f) ? problemOf(problems, f) : undefined);
  const openEditor = (c: typeof editingMailConfig): void => { setEditingMailConfig(c); fieldErrors.reset(); };

  const handleSaveMailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMailConfig || !token) return;
    if (problems.length > 0) {
      fieldErrors.attempt();
      return;
    }
    setMailConfigBusyId(editingMailConfig.id || 'new');
    setMailConfigMsg(null);

    const isEdit = !!editingMailConfig.id;

    // UpdateMailConfigDto (backend) vieta esplicitamente la proprietà "type"
    // (non modificabile dopo la creazione) e il ValidationPipe globale ha
    // forbidNonWhitelisted:true: includerla in una PUT causa 400 Bad Request
    // "property type should not exist". Va inviata solo in creazione (POST).
    const payload = {
      ...(isEdit ? {} : { type: editingMailConfig.type }),
      name: editingMailConfig.name,
      host: editingMailConfig.host,
      port: Number(editingMailConfig.port),
      secure: editingMailConfig.secure,
      authEnabled: editingMailConfig.authEnabled,
      username: editingMailConfig.username,
      password: editingMailConfig.password,
      fromAddress: editingMailConfig.fromAddress,
      batchSize: Number(editingMailConfig.batchSize),
      batchIntervalSeconds: Number(editingMailConfig.batchIntervalSeconds),
      isDefault: editingMailConfig.isDefault ?? false,
    };

    try {
      const url = isEdit ? `/mail-configs/${editingMailConfig.id}` : `/mail-configs`;
      const method = isEdit ? 'PUT' : 'POST';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Errore durante il salvataggio');
      }

      setMailConfigMsg({ text: 'Configurazione salvata con successo!', error: false });
      setEditingMailConfig(null);
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleDeleteMailConfig = async (id: string) => {
    if (!token) return;

    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Errore durante l\'eliminazione');
      }

      setMailConfigMsg({ text: 'Configurazione eliminata.', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
      failAction(err, 'Errore di rete');
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleToggleMailConfigActive = async (id: string, currentActive: boolean) => {
    if (!token) return;
    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !currentActive }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Errore attivazione');
      }

      setMailConfigMsg({ text: !currentActive ? 'Configurazione attivata.' : 'Configurazione disattivata.', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleSetDefaultMailConfig = async (id: string) => {
    if (!token) return;
    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}/default`, {
        method: 'PATCH',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Errore impostazione predefinito');
      }
      setMailConfigMsg({ text: 'Configurazione impostata come predefinita.', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const handleTestMailConfig = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!token || !mailConfigTestTo) return;
    setMailConfigBusyId(id);
    setMailConfigMsg(null);
    try {
      const res = await apiFetch(`/mail-configs/${id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: mailConfigTestTo }),
      });

      let errMsg = 'Errore invio email test';
      let isError = false;
      try {
        const data = await res.json();
        if (data.success === false) {
          errMsg = data.message || errMsg;
          isError = true;
        }
      } catch {
        errMsg = `Errore di rete/server (HTTP ${res.status})`;
        isError = true;
      }

      if (!res.ok || isError) {
        throw new Error(errMsg);
      }

      setMailConfigMsg({ text: 'Messaggio di test inviato con successo!', error: false });
      fetchMailConfigs();
    } catch (err) {
      setMailConfigMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setMailConfigBusyId(null);
    }
  };

  const list = mailConfigs.filter((c) => c.type === type);
  const label = channelLabel(type);
  const editing = editingMailConfig && editingMailConfig.type === type ? editingMailConfig : null;

  return (
    <div className="d-flex flex-column gap-4">
      {mailConfigMsg && (
        <div className={`alert ${mailConfigMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-0`}>
          {mailConfigMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
          <div>{mailConfigMsg.text}</div>
        </div>
      )}

      {!editing && (
        <div>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="mb-0 text-dark fw-bold small text-uppercase tracking-wider">
              Server {label} Configurati ({list.length})
            </h5>
            <button
              type="button"
              className="btn btn-sm btn-primary px-3 d-flex align-items-center gap-1"
              onClick={() => openEditor({ ...EMPTY_MAIL_CONFIG, type })}
            >
              <Plus /> Nuovo Server {label}
            </button>
          </div>

          {list.length === 0 ? (
            <div className="text-center py-4 border rounded bg-white text-muted">
              <Server size={24} className="mb-2 text-secondary" />
              <p className="mb-0">Nessun server {label} configurato.</p>
            </div>
          ) : (
            <div className="d-flex flex-column gap-3">
              {list.map((c) => (
                <div key={c.id} className={`card border shadow-sm ${c.active ? 'border-success' : 'border-light'}`}>
                  <div className="card-body p-3">
                    <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
                      {/* Left: Info */}
                      <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0 }}>
                        <div className={`rounded-circle d-flex align-items-center justify-content-center text-white flex-shrink-0 ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ width: 40, height: 40 }}>
                          {type === 'EMAIL' ? <Mail /> : <MailOpen />}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="fw-bold text-dark d-flex align-items-center gap-2">
                            {c.name}
                            {c.secure && <span className="badge bg-info" style={{ fontSize: '0.65rem' }}>SSL/TLS</span>}
                            <span className={`badge ${c.active ? 'bg-success' : 'bg-secondary'}`} style={{ fontSize: '0.65rem' }}>
                              {c.active ? 'Attivo' : 'Inattivo'}
                            </span>
                            {c.isDefault && <span className="badge bg-primary" style={{ fontSize: '0.65rem' }}>Predefinito</span>}
                          </div>
                          <div className="text-muted small mt-1">
                            <Server className="me-1" size={14} />
                            <code>{c.host}:{c.port}</code>
                            <span className="mx-2">&middot;</span>
                            <AtSign className="me-1" size={14} />
                            {c.fromAddress}
                          </div>
                          <div className="text-muted small mt-1">
                            <Gauge className="me-1" size={14} />
                            {c.batchSize} invii / {c.batchIntervalSeconds}s
                            {c.testedAt && (
                              <span className="ms-3 text-success">
                                <CheckCircle2 className="me-1" size={14} />
                                Testato il {new Date(c.testedAt).toLocaleDateString('it-IT')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Actions */}
                      <div className="d-flex flex-column gap-2 flex-shrink-0">
                        {!c.isDefault && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1"
                            onClick={() => handleSetDefaultMailConfig(c.id)}
                            disabled={mailConfigBusyId === c.id}
                            title="Imposta come predefinito"
                          >
                            <Star size={14} /> Predefinito
                          </button>
                        )}
                        <button
                          type="button"
                          className={`btn btn-sm ${c.active ? 'btn-outline-success' : 'btn-outline-secondary'} d-flex align-items-center gap-1`}
                          onClick={() => handleToggleMailConfigActive(c.id, c.active)}
                          disabled={mailConfigBusyId === c.id}
                        >
                          {c.active ? <ToggleRight /> : <ToggleLeft />}
                          {c.active ? 'Disattiva' : 'Attiva'}
                        </button>
                        <div className="d-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary px-2"
                            onClick={() => openEditor(c)}
                            title="Modifica"
                          >
                            <Pencil className="me-1" size={14} />Modifica
                          </button>
                          <ConfirmButton
                            className="btn btn-sm btn-outline-danger px-2"
                            confirmLabel="Confermi l'eliminazione?"
                            warning={() => `Sei sicuro di voler eliminare la configurazione "${c.name}"?`}
                            onConfirm={() => handleDeleteMailConfig(c.id)}
                            disabled={mailConfigBusyId === c.id}
                            title="Elimina"
                            aria-label="Elimina"
                          >
                            <Trash2 />
                          </ConfirmButton>
                        </div>
                      </div>
                    </div>

                    {/* Test row */}
                    <div className="mt-3 pt-2 border-top">
                      <form onSubmit={(e) => handleTestMailConfig(e, c.id)} className="d-flex align-items-center gap-2">
                        <span className="text-muted small fw-semibold">Test invio:</span>
                        <input
                          type="email"
                          className="form-control form-control-sm"
                          placeholder="destinatario@test.it"
                          required
                          value={mailConfigTestTo}
                          onChange={(e) => setMailConfigTestTo(e.target.value)}
                          style={{ maxWidth: 220 }}
                        />
                        <button
                          type="submit"
                          className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 act-launch"
                          disabled={mailConfigBusyId === c.id || !mailConfigTestTo}
                        >
                          <Send /> Invia Test
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}



      {editing && (
        <form onSubmit={handleSaveMailConfig} noValidate className="border rounded bg-white p-4 shadow-sm">
          <h5 className="text-dark fw-bold mb-4">
            {editing.id ? `Modifica Server ${label}` : `Nuovo Server ${label}`}
          </h5>

          <div className="row g-3">
            <div className="col-md-6">
              <label className="form-label small fw-bold">Nome Configurazione</label>
              <input
                type="text"
                {...fieldA11y('form-control form-control-sm', 'mailcfg-name-err', fieldError('name'))}
                required
                placeholder="Es. SMTP Istituzionale"
                value={editing.name || ''}
                onChange={(e) => setEditingMailConfig({ ...editing, name: e.target.value })}
                onBlur={() => fieldErrors.touch('name')}
              />
              <FieldFeedback id="mailcfg-name-err" text={fieldError('name')} />
            </div>

            <div className="col-md-6">
              <label className="form-label small fw-bold">Mittente (From Address)</label>
              <input
                type="email"
                {...fieldA11y('form-control form-control-sm', 'mailcfg-fromAddress-err', fieldError('fromAddress'))}
                required
                placeholder="noreply@ente.it"
                value={editing.fromAddress || ''}
                onChange={(e) => setEditingMailConfig({ ...editing, fromAddress: e.target.value })}
                onBlur={() => fieldErrors.touch('fromAddress')}
              />
              <FieldFeedback id="mailcfg-fromAddress-err" text={fieldError('fromAddress')} />
            </div>

            <div className="col-md-8">
              <label className="form-label small fw-bold">Host Server</label>
              <input
                type="text"
                {...fieldA11y('form-control form-control-sm', 'mailcfg-host-err', fieldError('host'))}
                required
                placeholder="smtp.ente.it"
                value={editing.host || ''}
                onChange={(e) => setEditingMailConfig({ ...editing, host: e.target.value })}
                onBlur={() => fieldErrors.touch('host')}
              />
              <FieldFeedback id="mailcfg-host-err" text={fieldError('host')} />
            </div>

            <div className="col-md-4">
              <label className="form-label small fw-bold">Porta</label>
              <input
                type="number"
                {...fieldA11y('form-control form-control-sm', 'mailcfg-port-err', fieldError('port'))}
                required
                min={1}
                max={65535}
                value={editing.port || ''}
                onChange={(e) => setEditingMailConfig({ ...editing, port: Number(e.target.value) })}
                onBlur={() => fieldErrors.touch('port')}
              />
              <FieldFeedback id="mailcfg-port-err" text={fieldError('port')} />
            </div>

            <div className="col-md-6">
              <label className="form-label small fw-semibold text-muted">Username Autenticazione</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Username (se richiesto)"
                value={editing.username || ''}
                onChange={(e) => setEditingMailConfig({ ...editing, username: e.target.value })}
              />
            </div>

            <div className="col-md-6">
              <label className="form-label small fw-semibold text-muted">Password Autenticazione</label>
              <input
                type="password"
                className="form-control form-control-sm"
                placeholder={editing.id ? '••••••••' : 'Password (se richiesta)'}
                value={editing.password || ''}
                onChange={(e) => setEditingMailConfig({ ...editing, password: e.target.value })}
              />
            </div>

            <div className="col-md-6">
              <div className="form-check mt-2">
                <input
                  type="checkbox"
                  className="form-check-input"
                  id="chkSecure"
                  checked={editing.secure || false}
                  onChange={(e) => setEditingMailConfig({ ...editing, secure: e.target.checked })}
                />
                <label className="form-check-label small" htmlFor="chkSecure">
                  Connessione sicura (SSL/TLS implicito)
                </label>
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-check mt-2">
                <input
                  type="checkbox"
                  className="form-check-input"
                  id="chkAuth"
                  checked={editing.authEnabled ?? true}
                  onChange={(e) => setEditingMailConfig({ ...editing, authEnabled: e.target.checked })}
                />
                <label className="form-check-label small" htmlFor="chkAuth">
                  Abilita Autenticazione
                </label>
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-check mt-2">
                <input
                  type="checkbox"
                  className="form-check-input"
                  id="chkMailDefault"
                  checked={editing.isDefault ?? false}
                  onChange={(e) => setEditingMailConfig({ ...editing, isDefault: e.target.checked })}
                />
                <label className="form-check-label small" htmlFor="chkMailDefault">
                  Imposta come predefinito per {label}
                </label>
              </div>
            </div>

            <div className="col-12 border-top pt-3 mt-4">
              <h6 className="text-secondary fw-semibold small text-uppercase mb-3">Limiti di Invio (Throttling)</h6>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label small">Dimensione Batch (Max Messaggi)</label>
                  <input
                    type="number"
                    {...fieldA11y('form-control form-control-sm', 'mailcfg-batchSize-err', fieldError('batchSize'))}
                    required
                    min={1}
                    value={editing.batchSize || ''}
                    onChange={(e) => setEditingMailConfig({ ...editing, batchSize: Number(e.target.value) })}
                    onBlur={() => fieldErrors.touch('batchSize')}
                  />
                  <FieldFeedback id="mailcfg-batchSize-err" text={fieldError('batchSize')} />
                </div>
                <div className="col-md-6">
                  <label className="form-label small">Finestra Temporale (Secondi)</label>
                  <input
                    type="number"
                    {...fieldA11y('form-control form-control-sm', 'mailcfg-batchIntervalSeconds-err', fieldError('batchIntervalSeconds'))}
                    required
                    min={1}
                    value={editing.batchIntervalSeconds || ''}
                    onChange={(e) => setEditingMailConfig({ ...editing, batchIntervalSeconds: Number(e.target.value) })}
                    onBlur={() => fieldErrors.touch('batchIntervalSeconds')}
                  />
                  <FieldFeedback id="mailcfg-batchIntervalSeconds-err" text={fieldError('batchIntervalSeconds')} />
                </div>
              </div>
            </div>

            <div className="col-12 d-flex justify-content-end gap-2 mt-4">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary px-3"
                onClick={() => openEditor(null)}
                disabled={mailConfigBusyId !== null}
              >
                Annulla
              </button>
              <button
                type="submit"
                className="btn btn-sm btn-primary px-4"
                disabled={mailConfigBusyId !== null}
              >
                {mailConfigBusyId !== null ? (
                  <><Loader2 className="icon-spin me-1" size={16} />Salvataggio...</>
                ) : (
                  'Salva'
                )}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
