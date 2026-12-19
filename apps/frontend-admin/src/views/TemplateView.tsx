import { useRef } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { Copy, FileText, Keyboard, Link, Pencil, Plus, Reply, Smartphone, Trash2 } from 'lucide-react';
import { ApiAuthError } from '../api';
import { useApp } from '../app-context';
import { TemplateEditor } from '../components/TemplateEditor';
import { ActionButton } from '../components/ui/ActionButton';
import { ConfirmButton } from '../components/ui/ConfirmButton';
import { ActionError } from '../action-error';
import { notify } from '../notify';
import { errorMessage } from '../error-message';
import type { TemplateItem } from '../stores/app-config';
import { ChannelBadge } from '../ui/badges';
import { stripHtmlTags } from '../html-text';
import { useEffectiveTheme } from '../lib/theme';

/**
 * Template: elenco (da `config.templates`, ricaricato con
 * `config.reloadTemplates()` dopo salva/duplica/elimina) e modulo di modifica,
 * il cui stato vive in `memory.template`.
 */
// Metà anteprima dell'editor App IO = ciò che vede il cittadino: sempre chiara
// (l'editor segue il tema, vedi data-color-mode sul contenitore).
const CITIZEN_PREVIEW_OPTIONS = {
  className: 'bo-citizen-preview',
  wrapperElement: { 'data-color-mode': 'light', 'data-theme': 'light' },
} as const;

export function TemplateView() {
  const { apiFetch, config, memory } = useApp();
  const theme = useEffectiveTheme();
  const { templates } = config;
  const fetchTemplates = config.reloadTemplates;
  const {
    editingTemplate, setEditingTemplate, tmplLastFocusedField, setTmplLastFocusedField, tmplCreateAppIoPair,
    setTmplCreateAppIoPair, tmplDifferentiateAppIo, setTmplDifferentiateAppIo, tmplAppIoSubject,
    setTmplAppIoSubject, tmplAppIoBody, setTmplAppIoBody,
  } = memory.template;
  const tmplSubjectInputRef = useRef<HTMLInputElement>(null);

  const convertHtmlToMarkdown = (html: string): string => {
    if (!html) return '';
    let md = html;
    // Sostituisce <br> e <br />
    md = md.replace(/<br\s*\/?>/gi, '\n');
    // Sostituisce i paragrafi
    md = md.replace(/<\/p>/gi, '\n\n');
    md = md.replace(/<p[^>]*>/gi, '');
    // Sostituisce strong/bold
    md = md.replace(/<(strong|b)[^>]*>(.*?)<\/\1>/gi, '**$2**');
    // Sostituisce em/italic
    md = md.replace(/<(em|i)[^>]*>(.*?)<\/\1>/gi, '*$2*');
    // Sostituisce i link: <a href="url">label</a> in [label](url)
    md = md.replace(/<a\s+(?:[^>]*?\s+)?href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)');
    // Sostituisce i list items
    md = md.replace(/<li>(.*?)<\/li>/gi, '- $1\n');
    md = md.replace(/<\/?[ou]l[^>]*>/gi, '\n');
    // Rimuove qualsiasi tag HTML residuo
    md = stripHtmlTags(md);
    // Pulisce ritorni a capo consecutivi
    md = md.replace(/\n{3,}/g, '\n\n');
    return md.trim();
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTemplate) return;

    try {
      const isNewMailTemplate = !editingTemplate.id && editingTemplate.type === 'MAIL';

      if (isNewMailTemplate && tmplCreateAppIoPair) {
        // Step 1: Crea prima il template gemello App IO (senza accoppiamento)
        const appIoSubject = tmplDifferentiateAppIo ? tmplAppIoSubject : (editingTemplate.subject || '');
        const appIoBody = tmplDifferentiateAppIo ? tmplAppIoBody : convertHtmlToMarkdown(editingTemplate.bodyHtml || '');

        const appIoRes = await apiFetch(`/templates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'APP_IO',
            name: `${editingTemplate.name || ''} (App IO)`,
            subject: appIoSubject,
            bodyHtml: '',
            bodyMarkdown: appIoBody,
            pairedTemplateId: null,
          }),
        });
        if (!appIoRes.ok) {
          throw new Error('Errore durante la creazione automatica del template gemello App IO');
        }
        const appIoCopy = await appIoRes.json();

        // Step 2: Crea il template Mail principale accoppiato al gemello
        const mailRes = await apiFetch(`/templates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...editingTemplate,
            pairedTemplateId: appIoCopy.id,
          }),
        });
        if (!mailRes.ok) {
          throw new Error('Errore durante la creazione del template Mail/PEC');
        }
        const mailCopy = await mailRes.json();

        // Step 3: Collega il gemello App IO alla Mail per stabilire la relazione mutua
        const linkRes = await apiFetch(`/templates/${appIoCopy.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairedTemplateId: mailCopy.id,
          }),
        });
        if (!linkRes.ok) {
          throw new Error('Errore durante il collegamento dei template Mail/PEC e App IO');
        }
      } else {
        // Salvataggio standard (singolo o modifica)
        const method = editingTemplate.id ? 'PUT' : 'POST';
        const url = editingTemplate.id ? `/templates/${editingTemplate.id}` : `/templates`;
        const res = await apiFetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(editingTemplate),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.message || 'Errore durante il salvataggio del template');
        }
      }

      setEditingTemplate(null);
      fetchTemplates();
    } catch (err) {
      // Form con invio nativo (anche con Invio): l'errore va nell'avviso
      if (!(err instanceof ApiAuthError)) notify.error(errorMessage(err, 'Errore durante il salvataggio'));
    }
  };

  const insertTokenIntoTmplSubject = (token: string) => {
    const input = tmplSubjectInputRef.current;
    if (!input || !editingTemplate) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const value = input.value;
    const newValue = value.substring(0, start) + ` ${token} ` + value.substring(end);
    setEditingTemplate({
      ...editingTemplate,
      subject: newValue
    });
    setTimeout(() => {
      input.focus();
      const newCursorPos = start + token.length + 2; // +2 per gli spazi circostanti
      input.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const getGroupedTemplates = () => {
    const list: TemplateItem[] = [];
    const visited = new Set<string>();
    for (const t of templates) {
      if (visited.has(t.id)) continue;
      const pairedId = t.pairedTemplateId;
      const paired = pairedId ? templates.find(x => x.id === pairedId) : null;
      if (paired && !visited.has(paired.id)) {
        const mailTmpl = t.type === 'MAIL' ? t : paired;
        const ioTmpl = t.type === 'APP_IO' ? t : paired;
        visited.add(mailTmpl.id);
        visited.add(ioTmpl.id);
        list.push(mailTmpl, ioTmpl);
      } else {
        visited.add(t.id);
        list.push(t);
      }
    }
    return list;
  };

  const handleDuplicateTemplate = async (id: string) => {
    const t = templates.find(x => x.id === id);
    if (!t) return;

    try {
      const pairedId = t.pairedTemplateId;
      const paired = pairedId ? templates.find(x => x.id === pairedId) : null;

      if (paired) {
        // Step 1: Duplica prima il template gemello (senza collegarlo ancora)
        const pairedRes = await apiFetch(`/templates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: paired.type,
            name: `${paired.name} (Copia)`,
            subject: paired.subject,
            bodyHtml: paired.bodyHtml,
            bodyMarkdown: paired.bodyMarkdown,
            pairedTemplateId: null,
          }),
        });
        if (!pairedRes.ok) {
          throw new Error('Errore durante la duplicazione del template gemello');
        }
        const pairedCopy = await pairedRes.json();

        // Step 2: Duplica il template principale e collegalo alla copia appena creata
        const targetRes = await apiFetch(`/templates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: t.type,
            name: `${t.name} (Copia)`,
            subject: t.subject,
            bodyHtml: t.bodyHtml,
            bodyMarkdown: t.bodyMarkdown,
            pairedTemplateId: pairedCopy.id,
          }),
        });
        if (!targetRes.ok) {
          throw new Error('Errore durante la duplicazione del template principale');
        }
        const targetCopy = await targetRes.json();

        // Step 3: Collega la copia gemella alla copia del principale per stabilire il link bidirezionale/mutuo
        const linkRes = await apiFetch(`/templates/${pairedCopy.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairedTemplateId: targetCopy.id,
          }),
        });
        if (!linkRes.ok) {
          throw new Error('Errore durante il collegamento reciproco dei template copiati');
        }
      } else {
        // Duplicazione singola (senza template gemello accoppiato)
        const res = await apiFetch(`/templates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: t.type,
            name: `${t.name} (Copia)`,
            subject: t.subject,
            bodyHtml: t.bodyHtml,
            bodyMarkdown: t.bodyMarkdown,
            pairedTemplateId: null,
          }),
        });
        if (!res.ok) {
          throw new Error('Errore durante la duplicazione del template');
        }
      }

      fetchTemplates();
    } catch (err) {
      if (err instanceof ApiAuthError) throw err;
      throw new ActionError(errorMessage(err, 'Errore durante la duplicazione del template'));
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    const res = await apiFetch(`/templates/${id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) {
      const data = await res.json().catch(() => null);
      throw new ActionError(typeof data?.message === 'string' && data.message ? data.message : 'Errore durante l\'eliminazione del template');
    }
    fetchTemplates();
  };

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <h3 className="h5 fw-bold text-dark"><FileText className="me-2" size={16} />Template</h3>
        {!editingTemplate && (
          <div className="btn-group">
            <button className="btn btn-sm btn-primary" onClick={() => {
              setEditingTemplate({ type: 'MAIL', name: '', subject: '', bodyHtml: '', bodyMarkdown: '', pairedTemplateId: null });
              setTmplLastFocusedField('body');
              setTmplCreateAppIoPair(true);
              setTmplDifferentiateAppIo(false);
              setTmplAppIoSubject('');
              setTmplAppIoBody('');
            }}>
              <Plus className="me-1" size={16} />Nuovo Template Mail/PEC
            </button>
            <button className="btn btn-sm btn-outline-primary" onClick={() => {
              setEditingTemplate({ type: 'APP_IO', name: '', subject: '', bodyHtml: '', bodyMarkdown: '', pairedTemplateId: null });
              setTmplLastFocusedField('body');
            }}>
              <Plus className="me-1" size={16} />Nuovo Template App IO
            </button>
          </div>
        )}
      </div>

      {!editingTemplate ? (
        <div className="card shadow-sm">
          <table className="table table-sm mb-0">
            <thead><tr><th>Nome</th><th>Tipo</th><th>Oggetto</th><th className="text-end">Azioni</th></tr></thead>
            <tbody>
              {getGroupedTemplates().map(t => {
                const pairedId = t.pairedTemplateId;
                const paired = pairedId ? templates.find(x => x.id === pairedId) : null;
                const isPaired = !!paired;
                const isFirstOfPair = isPaired && t.type === 'MAIL';
                const isSecondOfPair = isPaired && t.type === 'APP_IO';


                const borderLeftStyle = isPaired ? '3px solid var(--bo-primary)' : undefined;

                return (
                  <tr key={t.id} className={isPaired ? 'bo-pair-row' : undefined}>
                    <td style={{
                      borderLeft: borderLeftStyle,
                      borderBottom: isFirstOfPair ? 'none' : undefined,
                      borderTop: isSecondOfPair ? 'none' : undefined,
                      paddingLeft: isSecondOfPair ? '1.5rem' : undefined,
                    }}>
                      {isFirstOfPair && <span title="Coppia di template collegati"><Link className="text-primary me-2" size={16} /></span>}
                      {isSecondOfPair && <span title="Gemello App IO"><Reply className="text-muted me-2" size={16} style={{ transform: 'scaleX(-1)', opacity: 0.6 }} /></span>}
                      {t.name}
                    </td>
                    <td style={{
                      borderBottom: isFirstOfPair ? 'none' : undefined,
                      borderTop: isSecondOfPair ? 'none' : undefined,
                    }}>
                      <ChannelBadge channel={t.type} />
                    </td>
                    <td className="small text-muted" style={{
                      borderBottom: isFirstOfPair ? 'none' : undefined,
                      borderTop: isSecondOfPair ? 'none' : undefined,
                    }}>{t.subject}</td>
                    <td className="text-end" style={{
                      borderBottom: isFirstOfPair ? 'none' : undefined,
                      borderTop: isSecondOfPair ? 'none' : undefined,
                    }}>
                      <button className="btn btn-sm btn-outline-primary me-1" title="Modifica" onClick={() => { setEditingTemplate(t); setTmplLastFocusedField('body'); }}><Pencil size={16} /></button>
                      <ActionButton className="btn btn-sm btn-outline-secondary me-1" title="Duplica" onAction={() => handleDuplicateTemplate(t.id)}><Copy size={16} /></ActionButton>
                      <ConfirmButton className="btn btn-sm btn-outline-danger" title="Elimina" aria-label="Elimina" confirmLabel="Confermi l'eliminazione?" warning="Eliminare questo template?" onConfirm={() => handleDeleteTemplate(t.id)}><Trash2 size={16} /></ConfirmButton>
                    </td>
                  </tr>
                );
              })}
              {templates.length === 0 && <tr><td colSpan={4} className="text-center text-muted py-3">Nessun template creato</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <form onSubmit={handleSaveTemplate} className="card shadow-sm p-4">
          <h5 className="fw-bold mb-3">{editingTemplate.id ? 'Modifica' : 'Nuovo'} Template ({editingTemplate.type === 'MAIL' ? 'Mail/PEC' : 'App IO'})</h5>
          <div className="mb-3">
            <label className="form-label small fw-bold">Nome</label>
            <input className="form-control form-control-sm" required value={editingTemplate.name || ''} onChange={e => setEditingTemplate({ ...editingTemplate, name: e.target.value })} />
          </div>
          <div className="mb-3">
            <label className="form-label small fw-bold">Oggetto</label>
            <input
              ref={tmplSubjectInputRef}
              className="form-control form-control-sm"
              required
              value={editingTemplate.subject || ''}
              onChange={e => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
              onFocus={() => setTmplLastFocusedField('subject')}
            />
          </div>
          {editingTemplate.type === 'MAIL' ? (
            <>
              <div className="mb-3">
                <label className="form-label small fw-bold">Corpo (HTML)</label>
                <TemplateEditor
                  value={editingTemplate.bodyHtml || ''}
                  onChange={(v) => setEditingTemplate({ ...editingTemplate, bodyHtml: v })}
                  systemPlaceholders={[
                    { label: 'Nominativo', token: '%%nominativo%%' },
                    { label: 'Codice Fiscale', token: '%%codice_fiscale%%' },
                    { label: 'Numero di Protocollo', token: '%%numero_protocollo%%' },
                    { label: 'Email', token: '%%email%%' },
                    { label: 'PEC', token: '%%pec%%' },
                    { label: 'Elenco Allegati', token: '%%elenco_allegati%%' },
                  ]}
                  csvPlaceholders={[]}
                  wizLastFocusedField={tmplLastFocusedField === 'subject' ? 'subject' : 'body'}
                  onInsertSubjectToken={insertTokenIntoTmplSubject}
                  onFocusEditor={() => setTmplLastFocusedField('body')}
                />
              </div>

              {!editingTemplate.id && (
                <>
                  <div className="form-check mb-2">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id="tmpl_create_appio_pair"
                      checked={tmplCreateAppIoPair}
                      onChange={e => setTmplCreateAppIoPair(e.target.checked)}
                    />
                    <label className="form-check-label small fw-bold text-dark" htmlFor="tmpl_create_appio_pair">
                      Crea automaticamente il template gemello per App IO
                    </label>
                  </div>

                  {tmplCreateAppIoPair && (
                    <>
                      <div className="form-check mb-3 ms-4">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          id="tmpl_differentiate_appio"
                          checked={tmplDifferentiateAppIo}
                          onChange={e => {
                            const checked = e.target.checked;
                            setTmplDifferentiateAppIo(checked);
                            if (checked) {
                              setTmplAppIoSubject(editingTemplate.subject || '');
                              setTmplAppIoBody(convertHtmlToMarkdown(editingTemplate.bodyHtml || ''));
                            }
                          }}
                        />
                        <label className="form-check-label small text-muted" htmlFor="tmpl_differentiate_appio">
                          Differenzia oggetto e corpo per App IO (altrimenti usa lo stesso di Mail/PEC)
                        </label>
                      </div>

                      {tmplDifferentiateAppIo && (
                        <div className="card mb-3 ms-4 border-light shadow-sm" style={{ background: 'var(--bo-surface-soft)' }}>
                          <div className="card-body p-3">
                            <h6 className="small fw-bold text-dark mb-3">
                              <Smartphone className="me-2 text-primary" size={16} />Configurazione App IO Gemello
                            </h6>
                            <div className="mb-3">
                              <label className="form-label small fw-bold">Oggetto App IO *</label>
                              <input
                                type="text"
                                id="tmpl_appio_subject"
                                className="form-control form-control-sm"
                                value={tmplAppIoSubject}
                                onChange={e => setTmplAppIoSubject(e.target.value)}
                                placeholder="Es: Avviso TARI - %%nominativo%%"
                                required={tmplCreateAppIoPair && tmplDifferentiateAppIo}
                                onFocus={() => setTmplLastFocusedField('appio-subject')}
                              />
                            </div>
                            <div className="mb-0">
                              <label className="form-label small fw-bold">Corpo App IO * (Markdown)</label>
                              <div className="p-3 border rounded bg-white mb-2">
                                <strong className="small text-dark d-block mb-3">
                                  <Keyboard className="me-1 text-primary" size={16} />Clicca per aggiungere il parametro di sistema al testo ({tmplLastFocusedField === 'appio-subject' ? 'Oggetto' : 'Corpo'}):
                                </strong>
                                <div className="d-flex flex-wrap gap-1">
                                  {[
                                    { label: 'Nominativo', token: '%%nominativo%%' },
                                    { label: 'Codice Fiscale', token: '%%codice_fiscale%%' },
                                    { label: 'Numero di Protocollo', token: '%%numero_protocollo%%' },
                                    { label: 'Email', token: '%%email%%' },
                                    { label: 'PEC', token: '%%pec%%' },
                                    { label: 'Elenco Allegati', token: '%%elenco_allegati%%' },
                                  ].map(p => (
                                    <button
                                      key={p.token}
                                      type="button"
                                      className="btn btn-xs btn-outline-primary fw-semibold"
                                      style={{ fontSize: '0.72rem', padding: '3px 8px' }}
                                      onClick={() => {
                                        if (tmplLastFocusedField === 'appio-subject') {
                                          const input = document.getElementById('tmpl_appio_subject') as HTMLInputElement;
                                          if (input) {
                                            const start = input.selectionStart ?? input.value.length;
                                            const end = input.selectionEnd ?? input.value.length;
                                            const val = input.value;
                                            const newVal = val.substring(0, start) + ` ${p.token} ` + val.substring(end);
                                            setTmplAppIoSubject(newVal);
                                            setTimeout(() => {
                                              input.focus();
                                              const newPos = start + p.token.length + 2;
                                              input.setSelectionRange(newPos, newPos);
                                            }, 0);
                                          }
                                        } else {
                                          const input = document.getElementById('tmpl_appio_body') as HTMLTextAreaElement;
                                          if (input) {
                                            const start = input.selectionStart ?? input.value.length;
                                            const end = input.selectionEnd ?? input.value.length;
                                            const val = input.value;
                                            const newVal = val.substring(0, start) + ` ${p.token} ` + val.substring(end);
                                            setTmplAppIoBody(newVal);
                                            setTimeout(() => {
                                              input.focus();
                                              const newPos = start + p.token.length + 2;
                                              input.setSelectionRange(newPos, newPos);
                                            }, 0);
                                          } else {
                                            setTmplAppIoBody(prev => prev + (prev ? ' ' : '') + p.token);
                                          }
                                        }
                                      }}
                                    >
                                      {p.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <textarea
                                id="tmpl_appio_body"
                                className="form-control form-control-sm"
                                rows={4}
                                value={tmplAppIoBody}
                                onChange={e => setTmplAppIoBody(e.target.value)}
                                placeholder="Testo in formato markdown per App IO..."
                                required={tmplCreateAppIoPair && tmplDifferentiateAppIo}
                                onFocus={() => setTmplLastFocusedField('appio-body')}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="mb-3" data-color-mode={theme}>
              <label className="form-label small fw-bold">Corpo (Markdown App IO)</label>
              <div className="p-3 border rounded bg-light mb-3" style={{ borderLeft: '4px solid var(--bo-accent)' }}>
                <strong className="small text-dark d-block mb-3">
                  <Keyboard className="me-1 text-primary" size={16} />Clicca per aggiungere il parametro di sistema al testo ({tmplLastFocusedField === 'subject' ? 'Oggetto' : 'Corpo'}):
                </strong>
                <div className="d-flex flex-wrap gap-1">
                  {[
                    { label: 'Nominativo', token: '%%nominativo%%' },
                    { label: 'Codice Fiscale', token: '%%codice_fiscale%%' },
                    { label: 'Numero di Protocollo', token: '%%numero_protocollo%%' },
                    { label: 'Email', token: '%%email%%' },
                    { label: 'PEC', token: '%%pec%%' },
                    { label: 'Elenco Allegati', token: '%%elenco_allegati%%' },
                  ].map(p => (
                    <button
                      key={p.token}
                      type="button"
                      className="btn btn-xs btn-outline-primary fw-semibold"
                      style={{ fontSize: '0.72rem', padding: '3px 8px' }}
                      onClick={() => {
                        if (tmplLastFocusedField === 'subject') {
                          insertTokenIntoTmplSubject(p.token);
                        } else {
                          const currentBody = editingTemplate.bodyMarkdown || '';
                          setEditingTemplate({
                            ...editingTemplate,
                            bodyMarkdown: currentBody + (currentBody ? ' ' : '') + p.token
                          });
                        }
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <MDEditor
                value={editingTemplate.bodyMarkdown || ''}
                onChange={(v) => setEditingTemplate({ ...editingTemplate, bodyMarkdown: v || '' })}
                height={300}
                previewOptions={CITIZEN_PREVIEW_OPTIONS}
              />
              <div className="form-text small text-muted">
                Sintassi supportata: grassetto, corsivo, elenchi, link. Vedi la guida ufficiale App IO al markdown.
              </div>
            </div>
          )}
          {(editingTemplate.type !== 'MAIL' || !!editingTemplate.id || !tmplCreateAppIoPair) && (
            <div className="mb-3">
              <label className="form-label small fw-bold">Template gemello (invio combinato)</label>
              <select className="form-select form-select-sm" value={editingTemplate.pairedTemplateId || ''} onChange={e => setEditingTemplate({ ...editingTemplate, pairedTemplateId: e.target.value || null })}>
                <option value="">Nessuno</option>
                {templates.filter(t => t.type !== editingTemplate.type).map(t => (
                  <option key={t.id} value={t.id}>{t.name} ({t.type})</option>
                ))}
              </select>
            </div>
          )}
          <div className="d-flex justify-content-end gap-2">
            <button type="button" className="btn btn-outline-secondary" onClick={() => setEditingTemplate(null)}>Annulla</button>
            <button type="submit" className="btn btn-primary">Salva Template</button>
          </div>
        </form>
      )}
    </div>
  );
}
