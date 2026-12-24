import { Truck, CheckCircle2, AlertTriangle, Trash2, Plus, Server, User, TestTube, ToggleRight, ToggleLeft, Pencil, Users } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { errorMessage } from '../../error-message';
import { failAction } from '../../action-error';
import { FieldFeedback } from '../../components/ui/FieldFeedback';
import { fieldA11y, useFieldErrors } from '../../components/ui/use-field-errors';
import { missingPostalProviderFields, problemOf, type PostalProviderField } from './settings-validation';
import { type PostalProviderItem } from '../../stores/app-config';
import { useApp } from '../../app-context';
import { ConfirmButton } from '../../components/ui/ConfirmButton';

const EMPTY_POSTAL_PROVIDER: Omit<PostalProviderItem, 'id' | 'testedAt' | 'active' | 'enabledServiceTypes' | 'contratti'> = {
  type: 'GLOBALCOM', name: '', baseUrl: '', username: '', password: '', group: '',
  centroDiCosto: '', mittenteDenominazione1: '', mittenteIndirizzo1: '', mittenteCap: '',
  mittenteCitta: '', mittenteProvincia: '',
};

/** Scheda Postalizzazione: fornitori GlobalCom, utenti abilitati e tracciamento Poste (dentro il modulo di Impostazioni). */
export function PostalProvidersTab() {
  const { token, apiFetch, config, settings } = useApp();
  const { postalProviders } = config;
  const fetchPostalProviders = config.reloadPostalProviders;
  const {
    editingPostalProvider, setEditingPostalProvider, postalProviderBusyId, setPostalProviderBusyId,
    postalProviderMsg, setPostalProviderMsg, postalAuthorizedUsers, postalAuthorizedUserMsg,
    setPostalAuthorizedUserMsg, postalAuthorizedUserBusy, setPostalAuthorizedUserBusy,
    newPostalAuthorizedUsername, setNewPostalAuthorizedUsername, settPostalPosteTrackingEnabled,
    setSettPostalPosteTrackingEnabled, settPostalPosteIntervalSeconds, setSettPostalPosteIntervalSeconds,
    settPostalPosteCooldownMinutes, setSettPostalPosteCooldownMinutes, settPostalPosteStaleDays,
    setSettPostalPosteStaleDays, settPostalPosteSendStaleDays, setSettPostalPosteSendStaleDays, settPostalPosteRecheckDays, setSettPostalPosteRecheckDays,
    fetchPostalAuthorizedUsers,
  } = settings;

  const handleAddPostalAuthorizedUser = async () => {
    if (!token || !newPostalAuthorizedUsername.trim()) return;
    setPostalAuthorizedUserBusy(true);
    setPostalAuthorizedUserMsg(null);
    try {
      const res = await apiFetch(`/postal-authorized-users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: newPostalAuthorizedUsername.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `Errore aggiunta (HTTP ${res.status})`);
      }
      setPostalAuthorizedUserMsg({ text: 'Utente abilitato.', error: false });
      setNewPostalAuthorizedUsername('');
      fetchPostalAuthorizedUsers();
    } catch (err) {
      setPostalAuthorizedUserMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalAuthorizedUserBusy(false);
    }
  };

  const handleRemovePostalAuthorizedUser = async (id: string) => {
    if (!token) return;
    setPostalAuthorizedUserBusy(true);
    setPostalAuthorizedUserMsg(null);
    try {
      const res = await apiFetch(`/postal-authorized-users/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore rimozione (HTTP ${res.status})`);
      }
      setPostalAuthorizedUserMsg({ text: 'Utente rimosso.', error: false });
      fetchPostalAuthorizedUsers();
    } catch (err) {
      setPostalAuthorizedUserMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
      failAction(err, 'Errore di rete');
    } finally {
      setPostalAuthorizedUserBusy(false);
    }
  };

  // Campi obbligatori: messaggio sotto il campo (dopo il blur o il primo salvataggio)
  const fieldErrors = useFieldErrors<PostalProviderField>();
  const problems = editingPostalProvider ? missingPostalProviderFields(editingPostalProvider) : [];
  const fieldError = (f: PostalProviderField): string | undefined => (fieldErrors.shown(f) ? problemOf(problems, f) : undefined);
  const openEditor = (p: typeof editingPostalProvider): void => { setEditingPostalProvider(p); fieldErrors.reset(); };
  // Niente "required" nativo sui campi: il pannello sta dentro la <form> di Impostazioni,
  // Invio in un campo del fornitore salva il fornitore invece di inviare quella esterna.
  const saveOnEnter = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (postalProviderBusyId !== (editingPostalProvider?.id || 'new')) void handleSavePostalProvider();
  };

  const handleSavePostalProvider = async () => {
    if (!editingPostalProvider || !token) return;
    if (problems.length > 0) {
      fieldErrors.attempt();
      return;
    }
    setPostalProviderBusyId(editingPostalProvider.id || 'new');
    setPostalProviderMsg(null);

    const isEdit = !!editingPostalProvider.id;
    const body: Record<string, unknown> = {
      // UpdatePostalProviderDto (backend) vieta esplicitamente la proprietà "type"
      ...(isEdit ? {} : { type: editingPostalProvider.type }),
      name: editingPostalProvider.name,
      baseUrl: editingPostalProvider.baseUrl,
      username: editingPostalProvider.username,
      password: editingPostalProvider.password,
      group: editingPostalProvider.group,
      centroDiCosto: editingPostalProvider.centroDiCosto,
      mittenteDenominazione1: editingPostalProvider.mittenteDenominazione1,
      mittenteIndirizzo1: editingPostalProvider.mittenteIndirizzo1,
      mittenteCap: editingPostalProvider.mittenteCap,
      mittenteCitta: editingPostalProvider.mittenteCitta,
      mittenteProvincia: editingPostalProvider.mittenteProvincia,
    };

    try {
      const url = isEdit ? `/postal-providers/${editingPostalProvider.id}` : `/postal-providers`;
      const res = await apiFetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore salvataggio (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: 'Provider salvato con successo!', error: false });
      setEditingPostalProvider(null);
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const handleDeletePostalProvider = async (id: string) => {
    if (!token) return;
    setPostalProviderBusyId(id);
    setPostalProviderMsg(null);
    try {
      const res = await apiFetch(`/postal-providers/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore eliminazione (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: 'Provider eliminato.', error: false });
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
      failAction(err, 'Errore di rete');
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const handleTogglePostalProviderActive = async (id: string, currentActive: boolean) => {
    if (!token) return;
    setPostalProviderBusyId(id);
    setPostalProviderMsg(null);
    try {
      const res = await apiFetch(`/postal-providers/${id}/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !currentActive }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Errore (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: !currentActive ? 'Provider attivato.' : 'Provider disattivato.', error: false });
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const handleTestPostalProvider = async (id: string) => {
    if (!token) return;
    setPostalProviderBusyId(id);
    setPostalProviderMsg(null);
    try {
      const res = await apiFetch(`/postal-providers/${id}/test`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.message || `Errore test (HTTP ${res.status})`);
      }
      setPostalProviderMsg({ text: data.message || 'Test riuscito.', error: false });
      fetchPostalProviders();
    } catch (err) {
      setPostalProviderMsg({ text: errorMessage(err, 'Errore di rete'), error: true });
    } finally {
      setPostalProviderBusyId(null);
    }
  };

  const editing = editingPostalProvider;

  return (
    <div className="d-flex flex-column gap-4">
      <div className="form-check form-switch mb-0">
        <input className="form-check-input" type="checkbox" role="switch" id="postal_poste_tracking_enabled"
          checked={settPostalPosteTrackingEnabled} onChange={(e) => setSettPostalPosteTrackingEnabled(e.target.checked)} />
        <label className="form-check-label small fw-semibold" htmlFor="postal_poste_tracking_enabled">
          Verifica consegna su tracking Poste Italiane per le raccomandate che GlobalCom dà come Non consegnate (controllo periodico, max 90 giorni) — salva con "Salva Impostazioni" in fondo alla pagina
        </label>
      </div>
      {settPostalPosteTrackingEnabled && (
        <div className="d-flex flex-wrap gap-3">
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="form-label small fw-semibold" htmlFor="postal_poste_interval">Pausa tra due chiamate a Poste (secondi)</label>
            <input id="postal_poste_interval" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteIntervalSeconds} onChange={(e) => setSettPostalPosteIntervalSeconds(e.target.value)} />
            <div className="form-text small">Poste blocca dopo circa 20 controlli per circa mezz'ora, anche con chiamate distanziate: allungare la pausa non aumenta i controlli al giorno.</div>
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="form-label small fw-semibold" htmlFor="postal_poste_cooldown">Pausa quando Poste blocca (minuti)</label>
            <input id="postal_poste_cooldown" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteCooldownMinutes} onChange={(e) => setSettPostalPosteCooldownMinutes(e.target.value)} />
            <div className="form-text small">Raddoppia a ogni nuovo blocco, fino a 4 ore; poi la verifica riprende da sola.</div>
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="form-label small fw-semibold" htmlFor="postal_poste_stale">Verifica anche gli invii fermi da (giorni)</label>
            <input id="postal_poste_stale" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteStaleDays} onChange={(e) => setSettPostalPosteStaleDays(e.target.value)} />
            <div className="form-text small">Oltre ai Non consegnati: invii che GlobalCom non dà consegnati e non aggiorna da questi giorni.</div>
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="form-label small fw-semibold" htmlFor="postal_poste_send_stale">Verifica le SEND in consegna da (giorni)</label>
            <input id="postal_poste_send_stale" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteSendStaleDays} onChange={(e) => setSettPostalPosteSendStaleDays(e.target.value)} />
            <div className="form-text small">Prima di questi giorni l'esito arriva di norma da SEND; nel dettaglio resta «Verifica ora su Poste».</div>
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="form-label small fw-semibold" htmlFor="postal_poste_recheck">Ricontrolla ogni (giorni)</label>
            <input id="postal_poste_recheck" type="number" min={1} className="form-control form-control-sm" value={settPostalPosteRecheckDays} onChange={(e) => setSettPostalPosteRecheckDays(e.target.value)} />
            <div className="form-text small">Raccomandate ancora senza esito. Poste regge circa 950 controlli al giorno: se le raccomandate in verifica sono di più, aumenta i giorni.</div>
          </div>
        </div>
      )}
      {postalProviderMsg && (
        <div className={`alert ${postalProviderMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-0`}>
          {postalProviderMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
          <div>{postalProviderMsg.text}</div>
        </div>
      )}

      {!editing && (
        <div>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="mb-0 text-dark fw-bold small text-uppercase tracking-wider">
              Provider Postalizzazione ({postalProviders.length})
            </h5>
            <button
              type="button"
              className="btn btn-sm btn-outline-primary px-3 d-flex align-items-center gap-1"
              onClick={() => openEditor({ ...EMPTY_POSTAL_PROVIDER })}
            >
              <Plus /> Nuovo Provider
            </button>
          </div>

          {postalProviders.length === 0 ? (
            <div className="text-center py-4 border rounded bg-white text-muted">
              <Truck size={24} className="mb-2 text-secondary" />
              <p className="mb-0">Nessun provider di postalizzazione configurato.</p>
            </div>
          ) : (
            <div className="d-flex flex-column gap-3">
              {postalProviders.map((p) => (
                <div key={p.id} className={`card border shadow-sm ${p.active ? 'border-success' : 'border-light'}`}>
                  <div className="card-body p-3">
                    <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
                      <div className="d-flex align-items-start gap-3 flex-grow-1" style={{ minWidth: 0 }}>
                        <div className={`rounded-circle d-flex align-items-center justify-content-center text-white flex-shrink-0 ${p.active ? 'bg-success' : 'bg-secondary'}`} style={{ width: 40, height: 40 }}>
                          <Truck />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="fw-bold text-dark d-flex align-items-center gap-2">
                            {p.name}
                            <span className="badge bg-info" style={{ fontSize: '0.65rem' }}>GlobalCom</span>
                            <span className={`badge ${p.active ? 'bg-success' : 'bg-secondary'}`} style={{ fontSize: '0.65rem' }}>
                              {p.active ? 'Attivo' : 'Inattivo'}
                            </span>
                          </div>
                          <div className="text-muted small mt-1">
                            <Server className="me-1" size={14} />
                            <code>{p.baseUrl}</code>
                          </div>
                          <div className="text-muted small mt-1">
                            <User className="me-1" size={14} />
                            {p.username} / {p.group || '(nessun gruppo)'}
                            {p.testedAt && (
                              <span className="ms-3 text-success">
                                <CheckCircle2 className="me-1" size={14} />
                                Testato il {new Date(p.testedAt).toLocaleDateString('it-IT')}
                              </span>
                            )}
                          </div>
                          {p.testedAt && (
                            <div className="mt-2">
                              <div className="small text-muted fw-semibold mb-1">Tipologie abilitate ({p.enabledServiceTypes.length}):</div>
                              <div className="d-flex flex-wrap gap-1">
                                {p.enabledServiceTypes.length === 0 && <span className="text-muted small fst-italic">nessuna</span>}
                                {p.enabledServiceTypes.map((st) => (
                                  <span key={st} className="badge bg-light text-dark border" style={{ fontSize: '0.65rem' }}>{st}</span>
                                ))}
                              </div>
                              {p.contratti.length > 0 && (
                                <div className="mt-2">
                                  <div className="small text-muted fw-semibold mb-1">Contratti disponibili ({p.contratti.length}):</div>
                                  <ul className="small mb-0 ps-3">
                                    {p.contratti.map((c) => (
                                      <li key={c.codiceContratto}>
                                        <code>{c.codiceContratto}</code> — {c.descrizione} <span className="text-muted">({c.tipologia})</span>
                                        {c.estero
                                          ? <span className="badge bg-success-subtle text-success-emphasis border border-success-subtle ms-1">Estero abilitato</span>
                                          : <span className="badge bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle ms-1">Solo Italia</span>}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="d-flex flex-column gap-2 flex-shrink-0">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                          onClick={() => handleTestPostalProvider(p.id)}
                          disabled={postalProviderBusyId === p.id}
                        >
                          <TestTube /> {postalProviderBusyId === p.id ? 'Test in corso…' : 'Test'}
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${p.active ? 'btn-outline-success' : 'btn-outline-secondary'} d-flex align-items-center gap-1`}
                          onClick={() => handleTogglePostalProviderActive(p.id, p.active)}
                          disabled={postalProviderBusyId === p.id || (!p.active && !p.testedAt)}
                          title={!p.active && !p.testedAt ? 'Esegui prima il Test' : undefined}
                        >
                          {p.active ? <ToggleRight /> : <ToggleLeft />}
                          {p.active ? 'Disattiva' : 'Attiva'}
                        </button>
                        <div className="d-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary px-2"
                            onClick={() => openEditor(p)}
                            title="Modifica"
                          >
                            <Pencil className="me-1" size={14} />Modifica
                          </button>
                          <ConfirmButton
                            className="btn btn-sm btn-outline-danger px-2"
                            confirmLabel="Confermi l'eliminazione?"
                            warning={() => `Eliminare il provider "${p.name}"?`}
                            onConfirm={() => handleDeletePostalProvider(p.id)}
                            disabled={postalProviderBusyId === p.id}
                            title="Elimina"
                            aria-label="Elimina"
                          >
                            <Trash2 />
                          </ConfirmButton>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="card border shadow-sm">
        <div className="card-body p-3">
          {postalAuthorizedUserMsg && (
            <div className={`alert ${postalAuthorizedUserMsg.error ? 'alert-danger' : 'alert-success'} d-flex align-items-center gap-2 mb-3`}>
              {postalAuthorizedUserMsg.error ? <AlertTriangle /> : <CheckCircle2 />}
              <div>{postalAuthorizedUserMsg.text}</div>
            </div>
          )}
          <h5 className="h6 fw-bold text-secondary text-uppercase tracking-wider mb-3 d-flex align-items-center gap-2">
            <Users size={18} /> Utenti abilitati all'invio Postalizzazione ({postalAuthorizedUsers.length})
          </h5>
          <p className="text-muted small mb-3">
            Gli amministratori possono sempre avviare campagne POSTAL. Aggiungi qui gli operatori
            'user' a cui vuoi consentire l'avvio di invii Postalizzazione.
          </p>
          <div className="d-flex gap-2 mb-3">
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="Username operatore (es. mario.rossi)"
              value={newPostalAuthorizedUsername}
              onChange={(e) => setNewPostalAuthorizedUsername(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1 text-nowrap"
              disabled={postalAuthorizedUserBusy || !newPostalAuthorizedUsername.trim()}
              onClick={() => handleAddPostalAuthorizedUser()}
            >
              <Plus size={16} /> Aggiungi
            </button>
          </div>
          {postalAuthorizedUsers.length === 0 ? (
            <div className="text-center py-3 border rounded bg-white text-muted small">
              Nessun utente abilitato oltre agli amministratori.
            </div>
          ) : (
            <table className="table table-sm mb-0">
              <thead>
                <tr>
                  <th>Utente</th>
                  <th>Aggiunto da</th>
                  <th>Data</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {postalAuthorizedUsers.map((u) => (
                  <tr key={u.id}>
                    <td>{u.username}</td>
                    <td>{u.addedByDisplayName || u.addedBy}</td>
                    <td>{new Date(u.createdAt).toLocaleDateString('it-IT')}</td>
                    <td className="text-end">
                      <ConfirmButton
                        className="btn btn-sm btn-outline-danger"
                        disabled={postalAuthorizedUserBusy}
                        confirmLabel="Confermi la rimozione?"
                        warning={() => `Rimuovere "${u.username}" dagli utenti abilitati?`}
                        onConfirm={() => handleRemovePostalAuthorizedUser(u.id)}
                        title="Rimuovi"
                        aria-label="Rimuovi"
                      >
                        <Trash2 size={14} />
                      </ConfirmButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {editing && (
        // <div>, non <form>: questo pannello vive dentro la <form> generale
        // di Impostazioni (handleSaveSettings) — una <form> annidata è HTML
        // non valido e il browser instrada il submit su quella esterna
        // (bug reale: "Salva" riportava alla home invece di salvare il
        // provider). Submit gestito esplicitamente sul click del bottone.
        <div className="border rounded bg-white p-4 shadow-sm">
          <h5 className="text-dark fw-bold mb-4">
            {editing.id ? 'Modifica Provider' : 'Nuovo Provider'}
          </h5>

          <div className="row g-3">
            <div className="col-md-6">
              <label className="form-label small fw-bold">Tipo Provider</label>
              <select className="form-select form-select-sm" value={editing.type} disabled>
                <option value="GLOBALCOM">GlobalCom</option>
              </select>
            </div>
            <div className="col-md-6">
              <label className="form-label small fw-bold">Nome Configurazione</label>
              <input
                type="text"
                {...fieldA11y('form-control form-control-sm', 'postalprov-name-err', fieldError('name'))}
                placeholder="Es. GlobalCom Ente"
                value={editing.name || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, name: e.target.value })}
                onBlur={() => fieldErrors.touch('name')}
                onKeyDown={saveOnEnter}
              />
              <FieldFeedback id="postalprov-name-err" text={fieldError('name')} />
            </div>

            <div className="col-md-8">
              <label className="form-label small fw-bold">URL Web Service (WSDL)</label>
              <input
                type="text"
                {...fieldA11y('form-control form-control-sm', 'postalprov-baseUrl-err', fieldError('baseUrl'))}
                placeholder="https://<comune>.corrispondenzadigitale.it/gbcweb/GBCWebservice.asmx"
                value={editing.baseUrl || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, baseUrl: e.target.value })}
                onBlur={() => fieldErrors.touch('baseUrl')}
                onKeyDown={saveOnEnter}
              />
              <FieldFeedback id="postalprov-baseUrl-err" text={fieldError('baseUrl')} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold">Centro di Costo</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={editing.centroDiCosto || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, centroDiCosto: e.target.value })}
              />
            </div>

            <div className="col-md-4">
              <label className="form-label small fw-bold">Utente</label>
              <input
                type="text"
                {...fieldA11y('form-control form-control-sm', 'postalprov-username-err', fieldError('username'))}
                value={editing.username || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, username: e.target.value })}
                onBlur={() => fieldErrors.touch('username')}
                onKeyDown={saveOnEnter}
              />
              <FieldFeedback id="postalprov-username-err" text={fieldError('username')} />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold">Password</label>
              <input
                type="password"
                className="form-control form-control-sm"
                placeholder={editing.id ? '••••••••' : ''}
                value={editing.password || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, password: e.target.value })}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-bold">Gruppo</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="<DEFAULT> se utenza spare"
                value={editing.group || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, group: e.target.value })}
              />
            </div>

            <div className="col-12"><hr /><span className="small text-muted fw-bold">Mittente (opzionale — vuoto = mittente predefinito utenza GlobalCom)</span></div>
            <div className="col-md-6">
              <label className="form-label small text-dark">Denominazione</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={editing.mittenteDenominazione1 || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, mittenteDenominazione1: e.target.value })}
              />
            </div>
            <div className="col-md-6">
              <label className="form-label small text-dark">Indirizzo</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={editing.mittenteIndirizzo1 || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, mittenteIndirizzo1: e.target.value })}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small text-dark">CAP</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={editing.mittenteCap || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, mittenteCap: e.target.value })}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small text-dark">Città</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={editing.mittenteCitta || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, mittenteCitta: e.target.value })}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small text-dark">Provincia</label>
              <input
                type="text"
                className="form-control form-control-sm"
                maxLength={2}
                value={editing.mittenteProvincia || ''}
                onChange={(e) => setEditingPostalProvider({ ...editing, mittenteProvincia: e.target.value.toUpperCase() })}
              />
            </div>

            <div className="col-12 form-text small text-muted">
              Dopo il salvataggio, esegui il <strong>Test</strong> dalla lista: verifica le credenziali e scopre automaticamente le tipologie di invio e i codici contratto abilitati per questa utenza (nessuna spedizione reale).
            </div>
          </div>

          <div className="d-flex gap-2 mt-4 pt-3 border-top">
            <button
              type="button"
              className="btn btn-primary"
              disabled={postalProviderBusyId === (editing.id || 'new')}
              onClick={() => handleSavePostalProvider()}
            >
              {postalProviderBusyId === (editing.id || 'new') ? 'Salvataggio…' : 'Salva'}
            </button>
            <button type="button" className="btn btn-outline-secondary" onClick={() => openEditor(null)}>
              Annulla
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
