import React from 'react';
import { Send, Trash2, Plus, Pencil, List, Minus, Star } from 'lucide-react';
import { errorMessage } from '../../error-message';
import { ApiAuthError } from '../../api';
import { useApp } from '../../app-context';
import { ActionButton } from '../../components/ui/ActionButton';
import { ConfirmButton } from '../../components/ui/ConfirmButton';
import { ActionCancelled, ActionError } from '../../action-error';
import { notify } from '../../notify';
import { fieldA11y, useFieldErrors } from '../../components/ui/use-field-errors';
import { FieldFeedback } from '../../components/ui/FieldFeedback';
import { missingIoServiceFields, problemOf, type IoServiceField } from './settings-validation';

/** Scheda App IO: servizi configurati, creazione/modifica e messaggio di prova. */
export function AppIoTab() {
  const { apiFetch, config, settings } = useApp();
  const { ioServices } = config;
  const fetchIoServices = config.reloadIoServices;
  const {
    newSvcNome, setNewSvcNome, newSvcIdService, setNewSvcIdService, newSvcDesc, setNewSvcDesc,
    newSvcApiKeyPrimaria, setNewSvcApiKeyPrimaria, newSvcApiKeySecondaria, setNewSvcApiKeySecondaria,
    newSvcCodiceCatalogo, setNewSvcCodiceCatalogo, newSvcIsDefault, setNewSvcIsDefault, showNewSvcForm,
    setShowNewSvcForm, ioTestCf, setIoTestCf, ioTestBusyId, setIoTestBusyId, ioTestMsg, setIoTestMsg,
    editingIoService, setEditingIoService,
  } = settings;

  // Campi obbligatori: messaggio sotto il campo (dopo il blur o il primo salvataggio)
  const newErrors = useFieldErrors<IoServiceField>();
  const editErrors = useFieldErrors<IoServiceField>();
  const newProblems = missingIoServiceFields({ nome: newSvcNome, idService: newSvcIdService, apiKeyPrimaria: newSvcApiKeyPrimaria });
  const editProblems = editingIoService ? missingIoServiceFields(editingIoService) : [];
  const fieldError = (problems: typeof newProblems, errs: typeof newErrors, f: IoServiceField): string | undefined =>
    errs.shown(f) ? problemOf(problems, f) : undefined;

  // App IO Service Management handlers — persistiti lato server (IoServiceConfig)
  // Bottone "Crea Servizio": validazione ed errori fanno tremare il bottone, il
  // successo chiude il riquadro (il bottone sparisce → avviso "creato con successo").
  const handleAddIoService = async () => {
    if (newProblems.length > 0) {
      // Messaggi già sotto i campi: il bottone torna fermo, senza avviso
      newErrors.attempt();
      throw new ActionCancelled();
    }
    try {
      const res = await apiFetch('/io-services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: newSvcNome,
          idService: newSvcIdService.toUpperCase().trim(),
          descrizione: newSvcDesc,
          apiKeyPrimaria: newSvcApiKeyPrimaria,
          apiKeySecondaria: newSvcApiKeySecondaria,
          codiceCatalogo: newSvcCodiceCatalogo,
          isDefault: newSvcIsDefault || ioServices.length === 0,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Errore durante la creazione del servizio App IO.');
      }
      await fetchIoServices();

      // Reset Form
      setNewSvcNome('');
      setNewSvcIdService('');
      setNewSvcDesc('');
      setNewSvcApiKeyPrimaria('');
      setNewSvcApiKeySecondaria('');
      setNewSvcCodiceCatalogo('');
      setNewSvcIsDefault(false);
      setShowNewSvcForm(false);
      newErrors.reset();
    } catch (err) {
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err, 'Errore durante la creazione del servizio App IO.'));
    }
  };

  const handleUpdateIoService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIoService) return;
    if (editProblems.length > 0) {
      editErrors.attempt();
      return;
    }
    try {
      const res = await apiFetch(`/io-services/${editingIoService.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: editingIoService.nome,
          idService: editingIoService.idService.toUpperCase().trim(),
          descrizione: editingIoService.descrizione,
          apiKeyPrimaria: editingIoService.apiKeyPrimaria,
          apiKeySecondaria: editingIoService.apiKeySecondaria,
          codiceCatalogo: editingIoService.codiceCatalogo,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Errore durante la modifica del servizio App IO.');
      }
      await fetchIoServices();
      setEditingIoService(null);
      editErrors.reset();
      // Form con invio nativo: esiti negli avvisi (il riquadro di modifica si chiude)
      notify.success('Servizio modificato con successo!');
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      notify.error(errorMessage(err, 'Errore durante la modifica del servizio App IO.'));
    }
  };

  const handleSetDefaultIoService = async (id: string) => {
    await apiFetch(`/io-services/${id}/default`, {
      method: 'PATCH',
    });
    await fetchIoServices();
  };

  const handleDeleteIoService = async (id: string) => {
    const svcToDelete = ioServices.find(s => s.id === id);
    if (!svcToDelete) return;
    const res = await apiFetch(`/io-services/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 204) {
      const body = await res.json().catch(() => null);
      throw new ActionError(body?.message || 'Impossibile eliminare il servizio.');
    }
    await fetchIoServices();
  };

  const handleTestIoService = async (id: string) => {
    if (!ioTestCf) {
      notify.error('Inserisci un codice fiscale di test.');
      return;
    }
    setIoTestBusyId(id);
    setIoTestMsg(null);
    try {
      const res = await apiFetch(`/io-services/${id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codiceFiscale: ioTestCf.toUpperCase().trim() }),
      });
      let errMsg = 'Test fallito';
      let successMsg = 'Messaggio di test inviato con successo.';
      let isError = false;
      try {
        const data = await res.json();
        if (data.success === false) {
          errMsg = data.message || errMsg;
          isError = true;
        } else {
          successMsg = data.message || successMsg;
        }
      } catch {
        errMsg = `Errore di rete/server (HTTP ${res.status})`;
        isError = true;
      }
      if (!res.ok || isError) throw new Error(isError ? errMsg : errMsg);
      setIoTestMsg({ id, text: successMsg, error: false });
    } catch (err) {
      setIoTestMsg({ id, text: errorMessage(err), error: true });
    } finally {
      setIoTestBusyId(null);
    }
  };

  return (
    <div>
      <div className="border rounded bg-light p-3 mb-4">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h4 className="h6 mb-0 fw-bold text-dark"><List className="me-1 text-primary" />Servizi App IO Configurati</h4>
          <button
            type="button"
            className={`btn btn-sm ${showNewSvcForm || editingIoService ? 'btn-outline-primary' : 'btn-primary'}`}
            onClick={() => { setShowNewSvcForm(!showNewSvcForm); newErrors.reset(); }}
          >
            {showNewSvcForm ? <Minus className="me-1" /> : <Plus className="me-1" />} Nuovo Servizio
          </button>
        </div>

        {showNewSvcForm && (
          <div className="card card-body border-0 shadow-sm p-3 mb-4 bg-white">
            <h5 className="small fw-bold text-dark border-bottom pb-2 mb-3">Crea Nuovo Servizio App IO</h5>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label small fw-bold text-dark">Nome Servizio *</label>
                <input
                  type="text"
                  {...fieldA11y('form-control form-control-sm', 'appio-new-nome-err', fieldError(newProblems, newErrors, 'nome'))}
                  placeholder="Es. Servizio TARI"
                  value={newSvcNome}
                  onChange={(e) => setNewSvcNome(e.target.value)}
                  onBlur={() => newErrors.touch('nome')}
                  required
                />
                <FieldFeedback id="appio-new-nome-err" text={fieldError(newProblems, newErrors, 'nome')} />
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-bold text-dark">ID Servizio App IO (IO) *</label>
                <input
                  type="text"
                  {...fieldA11y('form-control form-control-sm', 'appio-new-idService-err', fieldError(newProblems, newErrors, 'idService'))}
                  placeholder="Es. 01ARZ3NDEKTSN4FFFSUQFW0C5"
                  value={newSvcIdService}
                  onChange={(e) => setNewSvcIdService(e.target.value)}
                  onBlur={() => newErrors.touch('idService')}
                  required
                />
                <FieldFeedback id="appio-new-idService-err" text={fieldError(newProblems, newErrors, 'idService')} />
              </div>
              <div className="col-12">
                <label className="form-label small text-muted">Descrizione Servizio</label>
                <textarea
                  className="form-control form-control-sm"
                  rows={2}
                  placeholder="Descrizione del servizio visualizzata nell'App IO..."
                  value={newSvcDesc}
                  onChange={(e) => setNewSvcDesc(e.target.value)}
                ></textarea>
              </div>
              <div className="col-md-6">
                <label className="form-label small fw-bold text-dark">API Key Primaria *</label>
                <input
                  type="password"
                  {...fieldA11y('form-control form-control-sm', 'appio-new-apiKeyPrimaria-err', fieldError(newProblems, newErrors, 'apiKeyPrimaria'))}
                  placeholder="API Key principale"
                  value={newSvcApiKeyPrimaria}
                  onChange={(e) => setNewSvcApiKeyPrimaria(e.target.value)}
                  onBlur={() => newErrors.touch('apiKeyPrimaria')}
                  required
                />
                <FieldFeedback id="appio-new-apiKeyPrimaria-err" text={fieldError(newProblems, newErrors, 'apiKeyPrimaria')} />
              </div>
              <div className="col-md-6">
                <label className="form-label small text-muted">API Key Secondaria</label>
                <input
                  type="password"
                  className="form-control form-control-sm"
                  placeholder="API Key backup"
                  value={newSvcApiKeySecondaria}
                  onChange={(e) => setNewSvcApiKeySecondaria(e.target.value)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label small text-muted">Codice Catalogo</label>
                <input
                  type="text"
                  className="form-control form-control-sm"
                  placeholder="Es. 000000000000000"
                  value={newSvcCodiceCatalogo}
                  onChange={(e) => setNewSvcCodiceCatalogo(e.target.value)}
                />
              </div>
              <div className="col-md-6 d-flex align-items-center">
                <div className="form-check mt-3">
                  <input
                    type="checkbox"
                    id="svc_default"
                    className="form-check-input"
                    checked={newSvcIsDefault}
                    onChange={(e) => setNewSvcIsDefault(e.target.checked)}
                  />
                  <label htmlFor="svc_default" className="form-check-label small" style={{ cursor: 'pointer' }}>Imposta come servizio predefinito</label>
                </div>
              </div>
              <div className="col-12 text-end border-top pt-2">
                <ActionButton className="btn btn-sm btn-success px-3" onAction={handleAddIoService} successToast="Servizio creato con successo!">Crea Servizio</ActionButton>
              </div>
            </div>
          </div>
        )}

        {editingIoService && (
          <div className="card card-body border-0 shadow-sm p-3 mb-4 bg-white">
            <h5 className="small fw-bold text-dark border-bottom pb-2 mb-3">Modifica Servizio App IO: {editingIoService.nome}</h5>
            <form onSubmit={handleUpdateIoService} noValidate>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label small fw-bold text-dark">Nome Servizio *</label>
                  <input
                    type="text"
                    {...fieldA11y('form-control form-control-sm', 'appio-edit-nome-err', fieldError(editProblems, editErrors, 'nome'))}
                    placeholder="Es. Servizio TARI"
                    value={editingIoService.nome}
                    onChange={(e) => setEditingIoService({ ...editingIoService, nome: e.target.value })}
                    onBlur={() => editErrors.touch('nome')}
                    required
                  />
                  <FieldFeedback id="appio-edit-nome-err" text={fieldError(editProblems, editErrors, 'nome')} />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-bold text-dark">ID Servizio App IO (IO) *</label>
                  <input
                    type="text"
                    {...fieldA11y('form-control form-control-sm', 'appio-edit-idService-err', fieldError(editProblems, editErrors, 'idService'))}
                    placeholder="Es. 01ARZ3NDEKTSN4FFFSUQFW0C5"
                    value={editingIoService.idService}
                    onChange={(e) => setEditingIoService({ ...editingIoService, idService: e.target.value })}
                    onBlur={() => editErrors.touch('idService')}
                    required
                  />
                  <FieldFeedback id="appio-edit-idService-err" text={fieldError(editProblems, editErrors, 'idService')} />
                </div>
                <div className="col-12">
                  <label className="form-label small text-muted">Descrizione Servizio</label>
                  <textarea
                    className="form-control form-control-sm"
                    rows={2}
                    placeholder="Descrizione del servizio visualizzata nell'App IO..."
                    value={editingIoService.descrizione || ''}
                    onChange={(e) => setEditingIoService({ ...editingIoService, descrizione: e.target.value })}
                  ></textarea>
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-bold text-dark">API Key Primaria *</label>
                  <input
                    type="password"
                    {...fieldA11y('form-control form-control-sm', 'appio-edit-apiKeyPrimaria-err', fieldError(editProblems, editErrors, 'apiKeyPrimaria'))}
                    placeholder="API Key principale (lascia mascherata per non modificarla)"
                    value={editingIoService.apiKeyPrimaria}
                    onChange={(e) => setEditingIoService({ ...editingIoService, apiKeyPrimaria: e.target.value })}
                    onBlur={() => editErrors.touch('apiKeyPrimaria')}
                    required
                  />
                  <FieldFeedback id="appio-edit-apiKeyPrimaria-err" text={fieldError(editProblems, editErrors, 'apiKeyPrimaria')} />
                </div>
                <div className="col-md-6">
                  <label className="form-label small text-muted">API Key Secondaria</label>
                  <input
                    type="password"
                    className="form-control form-control-sm"
                    placeholder="API Key backup"
                    value={editingIoService.apiKeySecondaria || ''}
                    onChange={(e) => setEditingIoService({ ...editingIoService, apiKeySecondaria: e.target.value })}
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label small text-muted">Codice Catalogo</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="Es. 000000000000000"
                    value={editingIoService.codiceCatalogo || ''}
                    onChange={(e) => setEditingIoService({ ...editingIoService, codiceCatalogo: e.target.value })}
                  />
                </div>
                <div className="col-12 text-end border-top pt-2 d-flex justify-content-end gap-2">
                  <button type="button" className="btn btn-sm btn-outline-secondary px-3" onClick={() => { setEditingIoService(null); editErrors.reset(); }}>Annulla</button>
                  <button type="submit" className="btn btn-sm btn-success px-3">Salva Modifiche</button>
                </div>
              </div>
            </form>
          </div>
        )}

        {ioServices.length === 0 ? (
          <div className="text-center py-4 text-muted bg-white border rounded">Nessun servizio App IO configurato.</div>
        ) : (
          <div className="table-responsive bg-white border rounded">
            <table className="table table-striped table-sm align-middle mb-0" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>ID Servizio (IO)</th>
                  <th>Catalogo</th>
                  <th className="text-end">Azioni</th>
                </tr>
              </thead>
              <tbody>
                {ioServices.map(s => (
                  <React.Fragment key={s.id}>
                    <tr>
                      <td>
                        <strong>{s.nome}</strong>
                        {s.isDefault && <span className="badge bg-success ms-2">Predefinito</span>}
                      </td>
                      <td className="font-monospace small">{s.idService}</td>
                      <td>{s.codiceCatalogo || <span className="text-muted">—</span>}</td>
                      <td className="text-end">
                        <div className="btn-group">
                          {!s.isDefault && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-info border-0"
                              onClick={() => handleSetDefaultIoService(s.id)}
                              title="Imposta come predefinito"
                            >
                              <Star />
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary border-0"
                            onClick={() => { setEditingIoService(s); setShowNewSvcForm(false); editErrors.reset(); }}
                            title="Modifica"
                          >
                            <Pencil />
                          </button>
                          <ConfirmButton
                            className="btn btn-sm btn-outline-danger border-0"
                            confirmLabel="Confermi l'eliminazione?"
                            warning={() => `Sei sicuro di voler eliminare il servizio "${s.nome}"?`}
                            onConfirm={() => handleDeleteIoService(s.id)}
                            title="Elimina"
                            aria-label="Elimina"
                          >
                            <Trash2 />
                          </ConfirmButton>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={4} className="pt-0">
                        <form onSubmit={(e) => { e.preventDefault(); handleTestIoService(s.id); }} className="d-flex align-items-center gap-2 pb-2">
                          <span className="text-muted small fw-semibold">Test invio:</span>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="RSSMRA80A01H501X"
                            required
                            value={ioTestCf}
                            onChange={(e) => setIoTestCf(e.target.value)}
                            style={{ maxWidth: 200 }}
                          />
                          <button type="submit" className="btn btn-sm btn-outline-secondary act-launch" disabled={ioTestBusyId === s.id}>
                            <Send /> Invia Test
                          </button>
                          {ioTestMsg?.id === s.id && (
                            <span className={`small ${ioTestMsg.error ? 'text-danger' : 'text-success'}`}>{ioTestMsg.text}</span>
                          )}
                        </form>
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
