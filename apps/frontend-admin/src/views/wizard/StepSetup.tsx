// Wizard massivo, passo 1: dettagli della campagna e canale principale.

import { AlertCircle, ArrowRight, BookOpen, Info, MailCheck, Palette, Smartphone } from 'lucide-react';
import React from 'react';
import { SearchableSelect } from '../../components/SearchableSelect';
import { channelLabel, getChannelMeta } from '../../data/channels';
import { POSTAL_SERVICE_TYPE_META, isChannelAlwaysLegalValue, postalServiceTypeLabel, resolvePostalContract } from '../../format';
import type { AppIoCoDeliveryMode, Campaign } from '../../stores/campaigns';
import { useApp } from '../../app-context';
import { FieldFeedback } from '../../components/ui/FieldFeedback';
import { fieldA11y, useFieldErrors } from '../../components/ui/use-field-errors';
import { useTimedHint } from '../../components/ui/use-timed-hint';
import { WizardNavBar } from './WizardNavBar';
import { DRAFT_NAME_REQUIRED, SETUP_FIELD_MESSAGE, missingSetupFields, type SetupField } from './setup-validation';
import { notify } from '../../notify';

const IO_CODELIVERY_MESSAGE = 'Seleziona il servizio App IO oppure imposta la co-consegna su Disabilitata per proseguire.';

export function StepSetup(): React.JSX.Element {
  const { canSelectPostal, config, wizard } = useApp();
  const { ioServices, ioServicesLoaded, mailConfigs, postalProviders } = config;
  const {
    setWizAppIoMode, setWizAppIoServiceId, setWizChannel, setWizDesc, setWizIsLegalValue,
    setWizMailConfigId, setWizName, setWizPaymentEnabled, setWizPecReserveMailConfigId,
    setWizPhysicalCommunicationType, setWizPostalAgolNomeNotificante,
    setWizPostalAgolNumeroCronologico, setWizPostalAgolSecondoTentativo,
    setWizPostalAgolTipoNotificante, setWizPostalCodiceContratto, setWizPostalColorPrint,
    setWizPostalDuplex, setWizPostalIdCoverPage, setWizPostalReturnReceipt,
    setWizPostalServiceType, setWizProtocolla, setWizStep, setWizTaxonomyCode, wizAppIoMode,
    wizAppIoServiceId, wizChannel, wizDesc, wizIsLegalValue, wizMailConfigId, wizName,
    wizPaymentEnabled, wizPecReserveMailConfigId, wizPhysicalCommunicationType,
    wizPostalAgolNomeNotificante, wizPostalAgolNumeroCronologico, wizPostalAgolSecondoTentativo,
    wizPostalAgolTipoNotificante, wizPostalCodiceContratto, wizPostalColorPrint, wizPostalDuplex,
    wizPostalIdCoverPage, wizPostalReturnReceipt, wizPostalServiceType, wizProtocolla,
    wizTaxonomyCode,
  } = wizard;
  // Campi obbligatori ancora vuoti: spengono "Avanti" e danno i messaggi (una sola fonte)
  const missing = missingSetupFields({
    name: wizName, channel: wizChannel, mailConfigId: wizMailConfigId, appIoMode: wizAppIoMode,
    appIoServiceId: wizAppIoServiceId, postalServiceType: wizPostalServiceType, taxonomyCode: wizTaxonomyCode,
  });
  const fieldErrors = useFieldErrors<SetupField>();
  const isInvalid = (f: SetupField): boolean => fieldErrors.shown(f) && missing.some(m => m.field === f);
  /** Messaggio da mostrare sotto il campo, se è mancante e va segnalato. */
  const errorOf = (f: SetupField, text: string = SETUP_FIELD_MESSAGE[f]): string | undefined => (isInvalid(f) ? text : undefined);
  // Campo mancante: sempre in risalto (bordo rosso), il messaggio sotto arriva dopo blur o tentativo.
  const missingText = missing.length > 0 ? `Manca: ${missing.map(m => m.label).join(', ')}` : '';
  const missingHint = useTimedHint(missingText);
  // Nome scritto: l'avviso "Salva bozza senza nome" non ha più motivo di restare
  const hasName = !missing.some(m => m.field === 'name');
  React.useEffect(() => { if (hasName) notify.dismissMessage(DRAFT_NAME_REQUIRED); }, [hasName]);
  const fieldClass = (f: SetupField, base: string): string => (missing.some(m => m.field === f) ? `${base} is-invalid` : base);
  /** Classe (bordo rosso se manca) + ARIA: aria-describedby verso il messaggio solo quando è mostrato. */
  const fieldProps = (f: SetupField, base: string, text?: string) => ({
    ...fieldA11y(base, `wiz-${f}-err`, errorOf(f, text)),
    className: fieldClass(f, base),
    'aria-invalid': missing.some(m => m.field === f) || undefined,
  });
  return (
    <>
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <h4 className="h6 fw-bold text-dark mb-3">Passo 1: Dettagli della Campagna & Canale Principale</h4>

      <div className="mb-3">
        <label className="form-label small fw-bold">Nome della Campagna *</label>
        <input
          type="text"
          {...fieldProps('name', 'form-control form-control-sm')}
          placeholder="Es: Avviso TARI 2026"
          value={wizName}
          onChange={e => setWizName(e.target.value)}
          onBlur={() => fieldErrors.touch('name')}
          required
        />
        <FieldFeedback id="wiz-name-err" text={errorOf('name')} />
      </div>
      <div className="mb-3">
        <label className="form-label small fw-semibold text-muted">Descrizione / Note Interne</label>
        <textarea
          className="form-control form-control-sm"
          rows={3}
          placeholder="Es: Invio massivo TARI acconto per i cittadini residenti..."
          value={wizDesc}
          onChange={e => setWizDesc(e.target.value)}
        ></textarea>
      </div>
      <div className="mb-3">
        <label className="form-label small fw-bold">Canale di Invio Principale *</label>
        <select
          className="form-select form-select-sm"
          value={wizChannel}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
            const newChan = e.target.value as Campaign['channelType'];
            setWizChannel(newChan);
            setWizMailConfigId(prev => {
              if (prev) return prev;
              const defaultCfg = mailConfigs.find(c => c.type === newChan && c.active && c.isDefault)
                ?? mailConfigs.find(c => c.type === newChan && c.active);
              return defaultCfg?.id || '';
            });
            if (newChan === 'SEND') setWizProtocolla(true);
          }}
        >
          {(['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const)
            .filter(key => key !== 'POSTAL' || canSelectPostal)
            .map(key => (
              <option key={key} value={key}>{getChannelMeta(key).label}</option>
            ))}
        </select>
      </div>

      <div className="form-check mb-3">
        <input
          type="checkbox"
          className="form-check-input"
          id="wiz_protocolla"
          checked={wizProtocolla}
          disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
          onChange={(e) => setWizProtocolla(e.target.checked)}
        />
        <label className="form-check-label small" htmlFor="wiz_protocolla">
          Protocolla questo invio
          {wizChannel === 'SEND' && (
            <span className="text-muted"> (obbligatorio per SEND: ogni invio viene registrato sul Protocollo Informatico prima della trasmissione)</span>
          )}
          {wizChannel === 'POSTAL' && wizPostalServiceType.startsWith('Agol') && (
            <span className="text-muted"> (obbligatorio per Atto Giudiziario: ogni invio viene registrato sul Protocollo Informatico prima della trasmissione)</span>
          )}
        </label>
      </div>

      <div className="form-check mb-3">
        <input
          type="checkbox"
          className="form-check-input"
          id="wiz-legal-value"
          checked={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) || wizIsLegalValue}
          disabled={isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType)}
          onChange={(e) => setWizIsLegalValue(e.target.checked)}
        />
        <label className="form-check-label small fw-bold" htmlFor="wiz-legal-value">
          Campagna a valore legale
          {isChannelAlwaysLegalValue(wizChannel, wizPostalServiceType) && (
            <span className="text-muted"> (sempre attivo per {wizChannel === 'SEND' ? 'SEND' : 'Atto Giudiziario'}: non può essere eliminata)</span>
          )}
        </label>
        <div className="form-text small text-muted">Se attiva, la campagna non potrà mai essere eliminata (anche a invio completato).</div>
      </div>

      <div className="form-check mb-3">
        <input
          type="checkbox"
          className="form-check-input"
          id="wiz-payment-enabled"
          checked={wizPaymentEnabled}
          onChange={e => {
            setWizPaymentEnabled(e.target.checked);
            // La lista tassonomie si rifiltra su P/N in base a questo toggle:
            // una tassonomia già selezionata per lo stato precedente può non
            // essere più valida, va fatta riselezionare.
            setWizTaxonomyCode('');
          }}
        />
        <label className="form-check-label small fw-bold" htmlFor="wiz-payment-enabled" style={{ cursor: 'pointer' }}>
          Integrazione pagamenti pagoPA
        </label>
        <div className="form-text small text-muted">Il mapping delle colonne CSV per importo/avviso/CF ente si configura allo step 3.</div>
      </div>

      {wizChannel === 'SEND' && (
        <>
          <div className="mb-3" onBlur={() => fieldErrors.touch('taxonomy')}>
            <label className="form-label small fw-bold">Tassonomia SEND *</label>
            <SearchableSelect
              {...fieldProps('taxonomy', 'form-select form-select-sm')}
              value={wizTaxonomyCode}
              onChange={setWizTaxonomyCode}
              placeholder="-- Seleziona tassonomia --"
              options={config.sendTaxonomies
                .filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N'))
                .map(t => ({ value: t.code, label: `${t.label} - ${t.code}`, isDefault: t.isDefault }))}
            />
            <FieldFeedback id="wiz-taxonomy-err" text={errorOf('taxonomy')} />
            {config.sendTaxonomies.filter(t => t.code.endsWith(wizPaymentEnabled ? 'P' : 'N')).length === 0 && (
              <div className="form-text text-danger small">
                Nessuna tassonomia {wizPaymentEnabled ? 'con pagamento (P)' : 'senza pagamento (N)'} abilitata. Configurale in Impostazioni → SEND.
              </div>
            )}
          </div>

          <div className="mb-3">
            <label className="form-label small fw-bold">Tipo comunicazione fisica (fallback se la consegna digitale fallisce)</label>
            <select
              className="form-select form-select-sm"
              value={wizPhysicalCommunicationType}
              onChange={e => setWizPhysicalCommunicationType(e.target.value as 'AR_REGISTERED_LETTER' | 'REGISTERED_LETTER_890')}
            >
              <option value="AR_REGISTERED_LETTER">Raccomandata A/R</option>
              <option value="REGISTERED_LETTER_890">Notifica ex L.890/1982</option>
            </select>
            <div className="alert alert-info small mt-2 mb-0">
              Il costo del cartaceo si applica solo se la consegna digitale fallisce del tutto, e varia per regione/zona di recapito.
              In generale la <strong>raccomandata A/R</strong> è più economica della <strong>890</strong> a parità di peso.
              Consulta il <a href="https://notifichedigitali.pagopa.it/static/documents/Prezzi%20Ente%202024.pdf" target="_blank" rel="noreferrer">listino ufficiale aggiornato</a> per le tariffe esatte del tuo lotto/regione.
            </div>
          </div>
        </>
      )}

      {wizChannel === 'POSTAL' && (() => {
        const activeProvider = postalProviders.find((p) => p.active);
        const enabledTypes = activeProvider?.enabledServiceTypes ?? [];
        const contrattiPerTipo = activeProvider?.contratti.filter((c) => wizPostalServiceType.startsWith(c.tipologia)) ?? [];
        const resolvedContract = wizPostalServiceType ? resolvePostalContract(contrattiPerTipo, wizPostalCodiceContratto) : 'none';
        return (
        <div className="row g-3 mb-3">
          {!activeProvider && (
            <div className="col-12">
              <div className="alert alert-warning small mb-0">
                Nessun provider di postalizzazione attivo — configuralo e testalo in Impostazioni → Postalizzazione prima di lanciare questa campagna.
              </div>
            </div>
          )}
          <div className="col-md-6">
            <label className="form-label small fw-bold">Tipo di invio *</label>
            <select {...fieldProps('postalServiceType', 'form-select')} value={wizPostalServiceType} required disabled={enabledTypes.length === 0}
              onBlur={() => fieldErrors.touch('postalServiceType')}
              aria-invalid={missing.some(m => m.field === 'postalServiceType') || undefined}
              onChange={(e) => {
                const st = e.target.value;
                setWizPostalServiceType(st);
                setWizPostalCodiceContratto('');
                if (st.startsWith('Agol')) setWizProtocolla(true);
              }}>
              <option value="">Seleziona…</option>
              {enabledTypes.map((st) => <option key={st} value={st}>{postalServiceTypeLabel(st)}</option>)}
            </select>
            <FieldFeedback id="wiz-postalServiceType-err" text={errorOf('postalServiceType')} />
            {activeProvider && enabledTypes.length === 0 && (
              <div className="form-text small text-warning">Nessuna tipologia abilitata — esegui il Test del provider in Impostazioni.</div>
            )}
            {wizPostalServiceType && POSTAL_SERVICE_TYPE_META[wizPostalServiceType] && (
              <div className="form-text small text-muted">{POSTAL_SERVICE_TYPE_META[wizPostalServiceType].description}</div>
            )}
          </div>
          {contrattiPerTipo.length > 0 && (
            <div className="col-md-6">
              <label className="form-label small fw-bold">Contratto {contrattiPerTipo.length > 1 ? '*' : ''}</label>
              <select className="form-select" value={wizPostalCodiceContratto} required={contrattiPerTipo.length > 1}
                onChange={(e) => setWizPostalCodiceContratto(e.target.value)}>
                {contrattiPerTipo.length > 1 && <option value="">Seleziona…</option>}
                {contrattiPerTipo.map((c) => (
                  <option key={c.codiceContratto} value={c.codiceContratto}>{c.descrizione} ({c.codiceContratto})</option>
                ))}
              </select>
            </div>
          )}
          {/* Opzioni di stampa affiancate, ognuna con un'icona che dice cosa fa */}
          <div className="col-12">
            <div className="wiz-postal-opts">
              {wizPostalServiceType.startsWith('Raccomandata') && (
                <label className="wiz-postal-opt" htmlFor="wizPostalAR" title="Il destinatario firma una cartolina che torna al Comune come prova della consegna">
                  <input className="form-check-input" type="checkbox" id="wizPostalAR"
                    checked={wizPostalReturnReceipt} onChange={(e) => setWizPostalReturnReceipt(e.target.checked)} />
                  <MailCheck size={18} aria-hidden="true" />
                  <span>Ricevuta di ritorno (AR)<small>prova di consegna firmata</small></span>
                </label>
              )}
              {wizPostalServiceType.startsWith('Agol') && (
                <div className="wiz-postal-opt is-static">
                  <MailCheck size={18} aria-hidden="true" />
                  <span>Ricevuta di ritorno sempre inclusa<small>obbligatoria per l'Atto Giudiziario</small></span>
                </div>
              )}
              <label className="wiz-postal-opt" htmlFor="wizPostalColor" title="Stampa a colori invece che in bianco e nero">
                <input className="form-check-input" type="checkbox" id="wizPostalColor"
                  checked={wizPostalColorPrint} onChange={(e) => setWizPostalColorPrint(e.target.checked)} />
                <Palette size={18} aria-hidden="true" />
                <span>Stampa a colori<small>invece del bianco e nero</small></span>
              </label>
              <label className="wiz-postal-opt" htmlFor="wizPostalDuplex" title="Stampa su entrambi i lati del foglio: meno pagine">
                <input className="form-check-input" type="checkbox" id="wizPostalDuplex"
                  checked={wizPostalDuplex} onChange={(e) => setWizPostalDuplex(e.target.checked)} />
                <BookOpen size={18} aria-hidden="true" />
                <span>Fronte-retro<small>sui due lati, meno fogli</small></span>
              </label>
            </div>
          </div>
          {wizPostalServiceType && resolvedContract === 'none' && (
            <div className="col-12">
              <div className="alert alert-warning py-2 small mt-2 mb-0">
                <AlertCircle className="me-1" size={16} />
                Nessun contratto configurato per questo Servizio: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
              </div>
            </div>
          )}
          {resolvedContract !== 'none' && !resolvedContract.estero && (
            <div className="col-12">
              <div className="alert alert-warning py-2 small mt-2 mb-0">
                <AlertCircle className="me-1" size={16} />
                Il contratto configurato per questo Servizio non supporta l'estero: i destinatari con indirizzo estero verranno esclusi dall'invio (vedi mapping colonna Paese al Passo 3).
              </div>
            </div>
          )}
          {wizPostalServiceType.startsWith('Agol') && (
            <div className="col-12 border-top pt-3 mt-1">
              <label className="form-label small fw-bold text-secondary text-uppercase mb-2 d-block" style={{ fontSize: '0.7rem', letterSpacing: '0.5px' }}>Opzioni Atto Giudiziario</label>
              <div className="row g-2">
                <div className="col-md-6">
                  <label className="form-label small fw-bold">Tipologia secondo tentativo di recapito</label>
                  <select className="form-select" value={wizPostalAgolSecondoTentativo} onChange={(e) => setWizPostalAgolSecondoTentativo(e.target.value as typeof wizPostalAgolSecondoTentativo)}>
                    <option value="NonRichiedere">Non utilizzato</option>
                    <option value="Concordato">Concordato</option>
                    <option value="Automatico">Automatico</option>
                  </select>
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-bold">Tipologia notificante</label>
                  <select className="form-select" value={wizPostalAgolTipoNotificante} onChange={(e) => setWizPostalAgolTipoNotificante(e.target.value as typeof wizPostalAgolTipoNotificante)}>
                    <option value="NonUtilizzato">Non utilizzato</option>
                    <option value="UfficialeGiudiziario">Ufficiale giudiziario</option>
                    <option value="Procuratore">Procuratore</option>
                    <option value="ParteIstante">Parte istante</option>
                  </select>
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-bold">Nome notificante</label>
                  <input type="text" className="form-control" value={wizPostalAgolNomeNotificante} onChange={(e) => setWizPostalAgolNomeNotificante(e.target.value)} placeholder="Inserisci qui il nome del notificante" />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-bold">Numero cronologico atto</label>
                  <input type="text" className="form-control" value={wizPostalAgolNumeroCronologico} onChange={(e) => setWizPostalAgolNumeroCronologico(e.target.value)} placeholder="Inserisci qui il numero cronologico registrato per questo atto" />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-bold">ID Cover Page</label>
                  <input type="text" className="form-control" value={wizPostalIdCoverPage} onChange={(e) => setWizPostalIdCoverPage(e.target.value)} placeholder="ID cover page da portale GlobalCom (opzionale)" />
                </div>
              </div>
            </div>
          )}
          <div className="col-12">
            <div className="form-text small text-muted mb-0">
              <Info className="me-1" />
              Il mapping delle colonne CSV per indirizzo destinatario (e il riferimento facoltativo per il gestionale tributi) si configura al Passo 3, dopo il caricamento del file.
            </div>
          </div>
        </div>
        );
      })()}

      {(wizChannel === 'EMAIL' || wizChannel === 'PEC') && (
        <div className="mb-3" onBlur={() => fieldErrors.touch('mailConfig')}>
          <label className="form-label small fw-bold">Server di Invio / Mittente *</label>
          <SearchableSelect
            {...fieldProps('mailConfig', 'form-select form-select-sm')}
            value={wizMailConfigId}
            onChange={setWizMailConfigId}
            placeholder="-- Seleziona Configurazione Mittente --"
            options={mailConfigs
              .filter(c => c.type === wizChannel && c.active)
              .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
          />
          <FieldFeedback id="wiz-mailConfig-err" text={errorOf('mailConfig')} />
          {mailConfigs.filter(c => c.type === wizChannel && c.active).length === 0 && (
            <div className="form-text text-danger small">
              Attenzione: non ci sono configurazioni attive per il canale {wizChannel}. Creane una nelle impostazioni.
            </div>
          )}
        </div>
      )}

      {(wizChannel === 'EMAIL' || wizChannel === 'POSTAL' || wizChannel === 'APP_IO') && (
        <div className="mb-3">
          <label className="form-label small fw-bold">Mittente PEC di riserva (verifica domicilio digitale)</label>
          <SearchableSelect
            className="form-select form-select-sm"
            value={wizPecReserveMailConfigId}
            onChange={setWizPecReserveMailConfigId}
            placeholder="-- Nessuno --"
            options={mailConfigs
              .filter(c => c.type === 'PEC' && c.active)
              .map(c => ({ value: c.id, label: `${c.name} (${c.fromAddress})`, isDefault: c.isDefault }))}
          />
          <div className="form-text small text-muted">
            Usato solo se un destinatario risulta avere un domicilio digitale attivo — verificato su INAD per i codici fiscali persona fisica, su Registro Imprese per le Partite IVA: l'invio a quel destinatario passa automaticamente su PEC.
          </div>
        </div>
      )}

      {(wizChannel === 'EMAIL' || wizChannel === 'PEC' || wizChannel === 'POSTAL') && (
        <div className="card mb-3 border-light shadow-sm" style={{ background: 'var(--bo-surface-soft)' }}>
          <div className="card-body p-3">
            <h6 className="small fw-bold text-dark mb-3"><Smartphone className="me-2 text-primary" />Co-consegna su App IO</h6>
            <div className="mb-3">
              <label className="form-label small">Modalità Co-consegna</label>
              <select
                className="form-select form-select-sm"
                value={wizAppIoMode}
                onChange={e => setWizAppIoMode(e.target.value as AppIoCoDeliveryMode)}
              >
                <option value="none">Disabilitata (Invia solo via {channelLabel(wizChannel)})</option>
                <option value="parallel" disabled={ioServicesLoaded && ioServices.length === 0}>Parallela (Invia sia via {channelLabel(wizChannel)} che via App IO)</option>
                <option value="exclusive" disabled={ioServicesLoaded && ioServices.length === 0}>Esclusiva (Invia su App IO se il cittadino è registrato, altrimenti ripiega su {channelLabel(wizChannel)})</option>
              </select>
              {ioServicesLoaded && ioServices.length === 0 && (
                <div className="form-text small text-muted">Nessun servizio App IO configurato: co-consegna non disponibile (Impostazioni → App IO).</div>
              )}
            </div>
            {wizAppIoMode !== 'none' && (
              <div className="mb-0" onBlur={() => fieldErrors.touch('ioService')}>
                <label className="form-label small fw-bold">Servizio App IO *</label>
                <SearchableSelect
                  {...fieldProps('ioService', 'form-select form-select-sm', IO_CODELIVERY_MESSAGE)}
                  value={wizAppIoServiceId}
                  onChange={setWizAppIoServiceId}
                  placeholder="-- Seleziona Servizio App IO --"
                  options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
                />
                <FieldFeedback id="wiz-ioService-err" text={errorOf('ioService', IO_CODELIVERY_MESSAGE)} />
              </div>
            )}
          </div>
        </div>
      )}

      {wizChannel === 'APP_IO' && (
        <div className="mb-4" onBlur={() => fieldErrors.touch('ioService')}>
          <label className="form-label small fw-bold text-dark">Servizio App IO Associato *</label>
          <SearchableSelect
            {...fieldProps('ioService', 'form-select form-select-sm')}
            value={wizAppIoServiceId}
            onChange={setWizAppIoServiceId}
            placeholder="-- Seleziona Servizio App IO --"
            options={ioServices.map(s => ({ value: s.id, label: s.nome, isDefault: s.isDefault }))}
          />
          <FieldFeedback id="wiz-ioService-err" text={errorOf('ioService')} />
        </div>
      )}
    </div>
    <WizardNavBar>
      {/* Con campi mancanti "Avanti" è spento solo in apparenza (aria-disabled, niente `disabled`):
          resta raggiungibile con Tab. Il clic del mouse (pointer-events: none) e Invio/Spazio
          arrivano al contenitore, che mostra gli errori sotto i campi e il fumetto */}
      <span className="wiz-next-wrap" onClick={() => { if (missing.length > 0) { fieldErrors.attempt(); missingHint.show(); } }}>
        {/* Il motivo per cui "Avanti" è spento: fumetto sopra il bottone, sparisce dopo 10 s
            o appena non manca più niente; torna se cambia cosa manca o con un clic su Avanti */}
        <span className="wiz-missing" role="status">
          {missingHint.visible ? missingText : ''}
        </span>
        <button
          type="button"
          className={missing.length > 0 ? 'btn btn-primary disabled' : 'btn btn-primary'}
          onClick={() => { if (missing.length === 0) setWizStep(2); }}
          aria-disabled={missing.length > 0 || undefined}
        >
          Avanti <ArrowRight className="ms-1" />
        </button>
      </span>
    </WizardNavBar>
    </>
  );
}
