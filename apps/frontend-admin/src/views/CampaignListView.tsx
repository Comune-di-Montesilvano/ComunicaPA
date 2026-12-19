// Lista Campagne: filtri, pagina ed evidenziazione al ritorno dal dettaglio
// vivono in `memory.list` (sopravvivono a Indietro e al rientro dal menu).
// L'elenco e il suo polling sono in App (`campaignsStore`, condiviso con la
// Dashboard).

import type React from 'react';
import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Copy, Link, List, Pencil, RefreshCw, Reply, Search, Trash2, Wand2, X } from 'lucide-react';
import { rethrowAction } from '../action-error';
import { useApp } from '../app-context';
import { campaignDeleteLocked, deleteCampaignPrompt, handleDeleteCampaign } from '../campaign-actions';
import { ActionButton } from '../components/ui/ActionButton';
import { ConfirmButton } from '../components/ui/ConfirmButton';
import { channelLabel, getChannelMeta } from '../data/channels';
import { STATUS_META, postalBadgeExtra } from '../format';
import { rowStagger, useRowsAnimation } from '../lib/use-rows-animation';
import { useSkeletonHandoff } from '../lib/use-skeleton-handoff';
import { foldText } from '../lib/text-fold';
import { sendTaxonomyLabel } from '../send-taxonomy';
import type { Campaign } from '../stores/campaigns';
import { ChannelBadge, StatusBadge } from '../ui/badges';

const CAMPAIGN_PAGE_SIZE = 20;

// Riga → campagna da eliminare, fissata quando il bottone Elimina si arma
// (mappa di modulo, non ref: l'avviso è una funzione passata in render).
const deleteTargetAtArm = new Map<string, string>();

// Chiave stabile "tipo campagna" per il filtro Lista Campagne — per POSTAL
// distingue Ordinaria/Raccomandata senza AR (nessun tracciamento Poste
// possibile, stesso bucket "NonTracciato" lato backend) da Raccomandata AR e
// Atto giudiziario (Agol, AR sempre forzata) — stessa condizione di
// ricevutaDiRitorno in postal.strategy.ts.
function campaignTypeKey(c: Pick<Campaign, 'channelType' | 'channelConfig'>): string {
  if (c.channelType !== 'POSTAL') return c.channelType;
  const servizio = (c.channelConfig?.['postalServiceType'] as string) || 'Raccomandata';
  if (servizio.startsWith('Agol')) return 'POSTAL_AGOL';
  if (servizio.startsWith('Raccomandata')) return c.channelConfig?.['postalReturnReceipt'] ? 'POSTAL_AR' : 'POSTAL_ORDINARIA';
  if (servizio.startsWith('Lettera')) return 'POSTAL_ORDINARIA';
  return 'POSTAL_ALTRO';
}

function campaignTypeLabel(key: string): string {
  switch (key) {
    case 'POSTAL_ORDINARIA': return 'Postalizzazione — Ordinaria';
    case 'POSTAL_AR': return 'Postalizzazione — Raccomandata AR';
    case 'POSTAL_AGOL': return 'Postalizzazione — Atto giudiziario';
    case 'POSTAL_ALTRO': return 'Postalizzazione — Altro';
    default: return channelLabel(key);
  }
}

// Stato mostrato in elenco: una bozza SEND diventa "In attesa di firma" /
// "Firmata, pronta" in base all'ultima verifica firme. Mai usato per la
// logica (Riprendi/Elimina/lancio guardano sempre `status`).
function campaignDisplayStatus(c: Pick<Campaign, 'status' | 'signatureState'>): string {
  if (c.status !== 'draft') return c.status;
  if (c.signatureState === 'awaiting') return 'awaiting_signature';
  if (c.signatureState === 'signed') return 'signed_ready';
  return c.status;
}

const CAMPAIGN_TAXONOMY_NONE = '__none__';

/** Chiave del filtro tassonomia in Lista Campagne (solo campagne SEND). */
function campaignTaxonomyKey(c: Pick<Campaign, 'channelConfig'>): string {
  return c.channelConfig?.taxonomyCode || CAMPAIGN_TAXONOMY_NONE;
}

// Un lancio multicanale (stesso group_id) conta come UNA campagna in
// lista — conteggi sommati, stato peggiore vince, canale = elenco dei
// canali coinvolti. Opera sull'elenco COMPLETO prima di filtro/ricerca/
// paginazione, così il raggruppamento è corretto indipendentemente da
// quale pagina/filtro l'operatore sta guardando (findAll() backend non
// pagina comunque, nessun cambio lato server oltre group_id).
const CAMPAIGN_STATUS_SEVERITY: Record<Campaign['status'], number> = {
  failed: 6, running: 5, checking_inad: 4, queued: 3, draft: 2, completed: 1, cancelled: 0,
};

const aggregateCampaignGroups = (source: Campaign[]): Campaign[] => {
  const byGroup = new Map<string, Campaign[]>();
  const ungrouped: Campaign[] = [];
  for (const c of source) {
    if (!c.groupId) { ungrouped.push(c); continue; }
    const list = byGroup.get(c.groupId) || [];
    list.push(c);
    byGroup.set(c.groupId, list);
  }

  const aggregates: Campaign[] = [];
  for (const members of byGroup.values()) {
    if (members.length === 1) { ungrouped.push(members[0]); continue; }
    const sorted = [...members].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const primary = sorted[0];
    const worstStatus = sorted.reduce((worst, m) =>
      CAMPAIGN_STATUS_SEVERITY[m.status] > CAMPAIGN_STATUS_SEVERITY[worst] ? m.status : worst, sorted[0].status);
    aggregates.push({
      ...primary,
      status: worstStatus,
      totalRecipients: sorted.reduce((sum, m) => sum + m.totalRecipients, 0),
      sentCount: sorted.reduce((sum, m) => sum + m.sentCount, 0),
      failedCount: sorted.reduce((sum, m) => sum + m.failedCount, 0),
      isGroupAggregate: true,
      groupMemberIds: sorted.map(m => m.id),
      groupChannels: Array.from(new Set(sorted.map(m => m.channelType))),
      groupActionMember: sorted.find(m => m.status === worstStatus),
      // Bozza multicanale: lo stato firma è quello del membro SEND.
      signatureState: sorted.find(m => m.channelType === 'SEND' && m.status === 'draft')?.signatureState ?? null,
    });
  }

  return [...ungrouped, ...aggregates].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
};

// Riga di una coppia (campagna e sua prova): fondo tinto; il testo tenue passa a
// ink-3-tint, che regge 4.5:1 anche sulla tinta (ink-3 era 4.2:1).
const PAIR_ROW_STYLE = { backgroundColor: 'var(--bo-tint-soft)', '--text-muted': 'var(--bo-ink-3-tint)' } as React.CSSProperties;

export function CampaignListView() {
  const { role, username, apiFetch, navigate, captureEpoch, wizard, detail, campaignsStore, memory } = useApp();
  const { campaigns, loadingCampaigns, dashboardError, fetchCampaigns } = campaignsStore;
  const handoff = useSkeletonHandoff(loadingCampaigns && campaigns.length === 0);
  const { prefillWizardFrom } = wizard;
  const { selectedCampaignId } = detail;
  const {
    campaignSearch, setCampaignSearch, campaignTypeFilter, setCampaignTypeFilter, campaignTaxonomyFilter,
    setCampaignTaxonomyFilter, campaignStatusFilter, setCampaignStatusFilter, campaignAuthorFilter,
    setCampaignAuthorFilter, campaignStartDate, setCampaignStartDate, campaignEndDate, setCampaignEndDate,
    campaignPage, setCampaignPage, highlightCampaignId, highlightScrolledRef,
  } = memory.list;

  // Al ritorno dal dettaglio la riga della campagna appena vista viene portata
  // in vista (l'evidenziazione la imposta App, che vede il cambio di vista).
  useEffect(() => {
    if (!highlightCampaignId || highlightScrolledRef.current) return;
    // La lista può arrivare dopo il cambio vista: si riprova a ogni aggiornamento.
    const row = document.querySelector(`tr[data-campaign-id="${CSS.escape(highlightCampaignId)}"]`);
    if (!row) return;
    highlightScrolledRef.current = true;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [highlightCampaignId, campaigns, highlightScrolledRef]);

  const getFilteredCampaigns = (): Campaign[] => {
    let result = aggregateCampaignGroups(campaigns);

    if (campaignSearch.trim()) {
      // Accenti e maiuscole non contano ("citta" trova "Città").
      const q = foldText(campaignSearch.trim());
      result = result.filter(c =>
        foldText(c.name).includes(q) ||
        foldText(c.description || '').includes(q) ||
        foldText(c.id).includes(q)
      );
    }

    if (campaignStatusFilter) {
      result = result.filter(c => campaignDisplayStatus(c) === campaignStatusFilter);
    }

    if (campaignAuthorFilter) {
      result = result.filter(c => c.createdBy === campaignAuthorFilter);
    }

    if (campaignStartDate) {
      const startMs = new Date(`${campaignStartDate}T00:00:00`).getTime();
      result = result.filter(c => new Date(c.createdAt).getTime() >= startMs);
    }

    if (campaignEndDate) {
      const endMs = new Date(`${campaignEndDate}T23:59:59.999`).getTime();
      result = result.filter(c => new Date(c.createdAt).getTime() <= endMs);
    }

    if (campaignTaxonomyFilter) {
      result = result.filter(c => {
        // Aggregato multicanale: la tassonomia è quella del membro SEND.
        const send = c.isGroupAggregate
          ? campaigns.find(m => c.groupMemberIds?.includes(m.id) && m.channelType === 'SEND')
          : c.channelType === 'SEND' ? c : undefined;
        return send !== undefined && campaignTaxonomyKey(send) === campaignTaxonomyFilter;
      });
    }

    if (campaignTypeFilter) {
      result = result.filter(c => {
        // Aggregato multicanale (stesso group_id): channelConfig del solo
        // membro "primary" non basta a classificare il sottotipo postale di
        // OGNI membro — match più permissivo sul solo canale, ignorando la
        // distinzione Ordinaria/AR per questo caso raro.
        if (c.isGroupAggregate && c.groupChannels) {
          return campaignTypeFilter.startsWith('POSTAL')
            ? c.groupChannels.includes('POSTAL')
            : (c.groupChannels as string[]).includes(campaignTypeFilter);
        }
        return campaignTypeKey(c) === campaignTypeFilter;
      });
    }

    return result;
  };

  // Affianca ogni campagna di prova (isTest) alla propria bozza madre nell'elenco,
  // stesso pattern di raggruppamento adiacente usato per i template gemelli
  // (getGroupedTemplates) — senza questo, una campagna di prova appare come riga
  // scollegata e indistinguibile altrove nell'elenco, con solo un link testuale
  // a collegarla alla madre.
  const getGroupedCampaigns = (sourceList: Campaign[] = campaigns): Campaign[] => {
    const list: Campaign[] = [];
    const visited = new Set<string>();
    for (const c of sourceList) {
      if (visited.has(c.id)) continue;
      if (c.isTest && c.parentCampaignId) {
        const parent = sourceList.find(x => x.id === c.parentCampaignId && !visited.has(x.id));
        if (parent) {
          visited.add(parent.id);
          visited.add(c.id);
          list.push(parent, c);
          continue;
        }
      } else {
        const child = sourceList.find(x => x.isTest && x.parentCampaignId === c.id && !visited.has(x.id));
        if (child) {
          visited.add(c.id);
          visited.add(child.id);
          list.push(c, child);
          continue;
        }
      }
      visited.add(c.id);
      list.push(c);
    }
    return list;
  };

  const handleDuplicateCampaign = async (campaignId: string) => {
    const stale = captureEpoch();
    let source;
    try {
      const res = await apiFetch(`/campaigns/${campaignId}/duplicate-source`);
      if (stale()) return;
      if (!res.ok) throw new Error();
      source = await res.json();
    } catch (err) {
      // Rifiuta: il bottone Duplica trema e mostra l'avviso (sessione scaduta o
      // operatore già altrove: niente avviso)
      if (!stale()) rethrowAction(err, 'Impossibile leggere i dati della campagna da duplicare.');
      return;
    }
    if (stale()) return;
    // Stesso tick: l'effetto d'ingresso su /campagne/nuova vede già il
    // wizard precompilato (non salvato, massivo) e non lo azzera.
    navigate({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'duplicate' });
    prefillWizardFrom(source, { isDuplicate: true });
  };

  const filtered = getFilteredCampaigns();
  const grouped = getGroupedCampaigns(filtered);
  const totalItems = grouped.length;
  const totalPages = Math.ceil(totalItems / CAMPAIGN_PAGE_SIZE) || 1;
  const currentPage = Math.min(campaignPage, totalPages);
  const paginated = grouped.slice((currentPage - 1) * CAMPAIGN_PAGE_SIZE, currentPage * CAMPAIGN_PAGE_SIZE);
  const rows = useRowsAnimation(currentPage);

  return (
    <div className="row g-4">
      <div className="col-12">
        <div className="card shadow-sm h-100">
          <div className="card-header bg-white py-3 border-bottom d-flex justify-content-between align-items-center">
            <h3 className="h6 mb-0 fw-bold text-dark"><List className="me-2 text-primary" />Lista Campagne</h3>
            <div className="d-flex align-items-center gap-2">
              <button className="btn btn-sm btn-primary" onClick={() => navigate({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'new-wizard' })}>
                <Wand2 className="me-1" /> Crea Nuova Campagna (Wizard)
              </button>
              <button className="btn btn-outline-secondary btn-sm border-0" onClick={fetchCampaigns} title="Aggiorna" aria-label="Aggiorna l'elenco"><RefreshCw /></button>
            </div>
          </div>

          {/* Filter Bar: Search, Stato, Autore, Tipo campagna, Date Range */}
          <div className="p-3 border-bottom bg-light-subtle">
            <div className="row g-2 align-items-center">
              <div className="col-md-3">
                <div className="input-group input-group-sm list-search">
                  <span className="input-group-text bg-white border-end-0">
                    <Search size={14} className="text-muted" />
                  </span>
                  <input
                    type="text"
                    className="form-control border-start-0 ps-0"
                    placeholder="Cerca per nome o ID…"
                    value={campaignSearch}
                    onChange={(e) => {
                      setCampaignSearch(e.target.value);
                      setCampaignPage(1);
                    }}
                  />
                  {campaignSearch && (
                    <button
                      className="btn btn-outline-secondary border-start-0"
                      type="button"
                      title="Cancella ricerca"
                      aria-label="Cancella ricerca"
                      onClick={() => {
                        setCampaignSearch('');
                        setCampaignPage(1);
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
              <div className="col-md-3 col-6">
                <select
                  className="form-select form-select-sm"
                  value={campaignStatusFilter}
                  onChange={(e) => {
                    setCampaignStatusFilter(e.target.value);
                    setCampaignPage(1);
                  }}
                >
                  <option value="">Stato: tutti</option>
                  {Array.from(new Set(campaigns.map(campaignDisplayStatus)))
                    .sort((a, b) => (STATUS_META[a]?.label ?? a).localeCompare(STATUS_META[b]?.label ?? b))
                    .map((st) => (
                      <option key={st} value={st}>{STATUS_META[st]?.label ?? st}</option>
                    ))}
                </select>
              </div>
              <div className="col-md-3 col-6">
                <select
                  className="form-select form-select-sm"
                  value={campaignAuthorFilter}
                  onChange={(e) => {
                    setCampaignAuthorFilter(e.target.value);
                    setCampaignPage(1);
                  }}
                >
                  <option value="">Autore: tutti</option>
                  {Array.from(
                    new Map(campaigns.map((c) => [c.createdBy, c.createdByDisplayName || c.createdBy] as const)),
                  )
                    .sort((a, b) => a[1].localeCompare(b[1]))
                    .map(([user, label]) => (
                      <option key={user} value={user}>{label}</option>
                    ))}
                </select>
              </div>
              <div className="col-md-3 col-6">
                <select
                  className="form-select form-select-sm"
                  value={campaignTypeFilter}
                  onChange={(e) => {
                    setCampaignTypeFilter(e.target.value);
                    // La tassonomia vale solo per SEND: un altro tipo la azzera.
                    if (e.target.value && e.target.value !== 'SEND') setCampaignTaxonomyFilter('');
                    setCampaignPage(1);
                  }}
                >
                  <option value="">Tipo campagna: tutti</option>
                  {Array.from(new Set(campaigns.map((c) => campaignTypeKey(c))))
                    .sort((a, b) => campaignTypeLabel(a).localeCompare(campaignTypeLabel(b)))
                    .map((key) => (
                      <option key={key} value={key}>{campaignTypeLabel(key)}</option>
                    ))}
                </select>
              </div>
              {(() => {
                // Solo tassonomie presenti in elenco (più "non indicata" se c'è una SEND senza).
                const keys = Array.from(new Set(campaigns.filter((c) => c.channelType === 'SEND').map(campaignTaxonomyKey)));
                if (keys.length === 0 || (campaignTypeFilter && campaignTypeFilter !== 'SEND')) return null;
                return (
                  <div className="col-md-3 col-6">
                    <select
                      className="form-select form-select-sm"
                      aria-label="Tassonomia SEND"
                      value={campaignTaxonomyFilter}
                      onChange={(e) => {
                        setCampaignTaxonomyFilter(e.target.value);
                        setCampaignPage(1);
                      }}
                    >
                      <option value="">Tassonomia SEND: tutte</option>
                      {keys
                        .sort((a, b) => (a === CAMPAIGN_TAXONOMY_NONE ? 1 : b === CAMPAIGN_TAXONOMY_NONE ? -1 : a.localeCompare(b)))
                        .map((k) => (
                          <option key={k} value={k}>{sendTaxonomyLabel(k === CAMPAIGN_TAXONOMY_NONE ? null : k)}</option>
                        ))}
                    </select>
                  </div>
                );
              })()}
              <div className="col-md-3 col-6">
                <div className="input-group input-group-sm">
                  <span className="input-group-text bg-white small text-muted">Da:</span>
                  <input
                    type="date"
                    className="form-control"
                    value={campaignStartDate}
                    onChange={(e) => {
                      setCampaignStartDate(e.target.value);
                      setCampaignPage(1);
                    }}
                  />
                </div>
              </div>
              <div className="col-md-3 col-6">
                <div className="input-group input-group-sm">
                  <span className="input-group-text bg-white small text-muted">A:</span>
                  <input
                    type="date"
                    className="form-control"
                    value={campaignEndDate}
                    onChange={(e) => {
                      setCampaignEndDate(e.target.value);
                      setCampaignPage(1);
                    }}
                  />
                </div>
              </div>
              {(campaignSearch || campaignTypeFilter || campaignTaxonomyFilter || campaignStatusFilter || campaignAuthorFilter || campaignStartDate || campaignEndDate) && (
                <div className="col-md-3 text-end">
                  <button
                    className="btn btn-sm btn-link text-decoration-none text-muted p-0 small"
                    onClick={() => {
                      setCampaignSearch('');
                      setCampaignTypeFilter('');
                      setCampaignTaxonomyFilter('');
                      setCampaignStatusFilter('');
                      setCampaignAuthorFilter('');
                      setCampaignStartDate('');
                      setCampaignEndDate('');
                      setCampaignPage(1);
                    }}
                    title="Resetta tutti i filtri"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="card-body p-0">
            {dashboardError && (
              <div className="alert alert-danger m-3">{dashboardError}</div>
            )}
            {loadingCampaigns && campaigns.length === 0 ? (
              <div className="p-3" role="status" aria-label="Caricamento campagne">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="d-flex align-items-center gap-3 py-3 border-bottom">
                    <span className="sk" style={{ width: '32%', height: 16 }} />
                    <span className="sk" style={{ width: 70, height: 16 }} />
                    <span className="sk ms-auto" style={{ width: 60, height: 16 }} />
                    <span className="sk" style={{ width: 80, height: 20, borderRadius: 10 }} />
                    <span className="sk" style={{ width: 90, height: 16 }} />
                  </div>
                ))}
              </div>
            ) : totalItems === 0 ? (
              <div className={`text-center py-5 text-muted ${handoff.className ?? ''}`} onAnimationEnd={handoff.onAnimationEnd}>
                {campaigns.length === 0 ? 'Nessuna campagna presente.' : 'Nessuna campagna corrisponde ai filtri impostati.'}
              </div>
            ) : (
              <div className={`table-responsive ${handoff.className ?? ''}`} onAnimationEnd={handoff.onAnimationEnd}>
                <table className="table table-hover align-middle mb-0" style={{ fontSize: '0.84rem' }}>
                  <thead className="table-light">
                    <tr>
                      <th>Nome</th>
                      <th>Canale</th>
                      <th className="text-center">Destinatari</th>
                      <th className="text-center">Stato</th>
                      <th>Creata il</th>
                      <th className="text-end">Azioni</th>
                    </tr>
                  </thead>
                  <tbody key={rows.key} className={rows.className}>
                    {paginated.map((c, rowIdx) => {
                      const isParentOfPair = !c.isTest && grouped.some(x => x.isTest && x.parentCampaignId === c.id);
                      const isChildOfPair = c.isTest && !!c.parentCampaignId && grouped.some(x => x.id === c.parentCampaignId);
                      const pairStyle: React.CSSProperties = (isParentOfPair || isChildOfPair) ? PAIR_ROW_STYLE : {};
                      const pairBorderLeft = (isParentOfPair || isChildOfPair) ? '3px solid var(--bo-primary)' : undefined;
                      const cellStyle: React.CSSProperties = {
                        borderBottom: isParentOfPair ? 'none' : undefined,
                        borderTop: isChildOfPair ? 'none' : undefined,
                      };

                      if (isChildOfPair) {
                        return (
                          <tr key={c.id} data-campaign-id={c.id} className={highlightCampaignId === c.id ? 'highlight-row' : undefined} style={{ cursor: 'pointer', ...pairStyle, ...rowStagger(rowIdx) }} onClick={() => { navigate({ view: 'campaign-detail', campaignId: c.id }); }}>
                            <td
                              colSpan={6}
                              className="text-primary"
                              style={{ ...cellStyle, borderLeft: pairBorderLeft, paddingLeft: '1.5rem', paddingTop: '0.4rem', paddingBottom: '0.5rem' }}
                            >
                              <span title="Campagna di prova"><Reply className="text-muted me-2" style={{ transform: 'scaleX(-1)', opacity: 0.6 }} /></span>
                              <span className="fw-bold">{c.name}</span>
                              <span className="badge bg-warning text-dark ms-2">TEST</span>
                              <span className="text-muted small ms-2">— vedi dettaglio test</span>
                            </td>
                          </tr>
                        );
                      }

                      return (
                        <tr key={c.id} data-campaign-id={c.id} className={highlightCampaignId === c.id ? 'highlight-row' : undefined} style={{ cursor: 'pointer', ...pairStyle, ...rowStagger(rowIdx) }} onClick={() => { navigate({ view: 'campaign-detail', campaignId: c.id }); }}>
                          <td className="fw-bold text-primary" style={{ ...cellStyle, borderLeft: pairBorderLeft }}>
                            {isParentOfPair && <span title="Collegata a una campagna di prova"><Link className="text-primary me-2" /></span>}
                            {c.name}
                            {c.isTest && (
                              <span className="badge bg-warning text-dark ms-2" title="Campagna di prova, collegata a una bozza">
                                TEST
                              </span>
                            )}
                            <div>
                              <span className="badge bg-light text-muted border fw-normal mt-1" title="Creata da">
                                {c.createdByDisplayName || c.createdBy}
                              </span>
                            </div>
                          </td>
                          <td style={cellStyle}>
                            {c.isGroupAggregate && c.groupChannels ? (
                              <div className="d-flex gap-1 flex-wrap">
                                {c.groupChannels.map(ch => <ChannelBadge key={ch} channel={ch} />)}
                              </div>
                            ) : (
                              <ChannelBadge
                                channel={c.channelType}
                                extra={c.channelType === 'POSTAL' ? postalBadgeExtra(c.channelConfig) : (c.channelConfig?.['serviceName'] as string | undefined)}
                              />
                            )}
                          </td>
                          <td className="text-center fw-bold" style={cellStyle}>{c.totalRecipients}</td>
                          <td className="text-center" style={cellStyle}>
                            <StatusBadge status={campaignDisplayStatus(c)} />
                            {(c.status === 'running' || c.status === 'queued') && (
                              <div className="small text-muted mt-1">{c.sentCount} / {c.totalRecipients}</div>
                            )}
                          </td>
                          <td className="text-muted" style={cellStyle}>{new Date(c.createdAt).toLocaleDateString('it-IT')}</td>
                          <td className="text-end" style={cellStyle} onClick={(e) => e.stopPropagation()}>
                          <div className="d-flex justify-content-end align-items-center gap-1 flex-nowrap">
                            {c.status === 'draft' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary d-flex align-items-center gap-1"
                                title="Riprendi wizard campagna"
                                onClick={() => { navigate({ view: 'invio-massivo-wizard', draftId: (c.groupActionMember ?? c).id }); }}
                              >
                                <Pencil /> Riprendi
                              </button>
                            )}
                            <ActionButton
                              className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1"
                              title="Duplica campagna in un nuovo wizard"
                              onAction={() => handleDuplicateCampaign(c.id)}
                            >
                              <Copy /> Duplica
                            </ActionButton>
                            {(role === 'admin' || c.createdBy === username) && (
                              <ConfirmButton
                                className="btn btn-sm btn-outline-danger d-flex align-items-center gap-1"
                                disabled={campaignDeleteLocked(c.groupActionMember ?? c)}
                                title={campaignDeleteLocked(c.groupActionMember ?? c) ? 'Campagna a valore legale: non eliminabile dopo l\'avvio' : 'Elimina campagna definitivamente'}
                                confirmLabel="Confermi l'eliminazione?"
                                warning={() => {
                                  // Campagna fissata all'armo: il polling può cambiare groupActionMember nei 5 s
                                  const target = c.groupActionMember ?? c;
                                  deleteTargetAtArm.set(c.id, target.id);
                                  return deleteCampaignPrompt(
                                    c.groupActionMember ? `${target.name} (solo canale ${getChannelMeta(target.channelType).label})` : target.name,
                                    target.status,
                                  );
                                }}
                                onConfirm={() => {
                                  const targetId = deleteTargetAtArm.get(c.id) ?? (c.groupActionMember ?? c).id;
                                  deleteTargetAtArm.delete(c.id);
                                  return handleDeleteCampaign({ apiFetch, fetchCampaigns, navigate, selectedCampaignId }, targetId);
                                }}
                                onDisarm={() => deleteTargetAtArm.delete(c.id)}
                              >
                                <Trash2 /> Elimina
                              </ConfirmButton>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pagination Footer */}
          {totalItems > CAMPAIGN_PAGE_SIZE && (
            <div className="card-footer bg-white border-top d-flex flex-column flex-md-row justify-content-between align-items-center gap-3 py-3 px-4">
              <span className="small text-muted">
                Mostrati <strong>{((currentPage - 1) * CAMPAIGN_PAGE_SIZE) + 1}</strong> - <strong>{Math.min(currentPage * CAMPAIGN_PAGE_SIZE, totalItems)}</strong> di <strong>{totalItems}</strong> campagne
              </span>
              <nav aria-label="Navigazione pagine campagne">
                <ul className="pagination pagination-sm mb-0">
                  <li className={`page-item ${currentPage === 1 ? 'disabled' : ''}`}>
                    <button
                      className="page-link border-0 rounded-circle me-1"
                      onClick={() => { rows.trigger(currentPage, Math.max(currentPage - 1, 1)); setCampaignPage(p => Math.max(p - 1, 1)); }}
                      disabled={currentPage === 1}
                      aria-label="Pagina precedente"
                      title="Pagina precedente"
                    >
                      <ChevronLeft size={16} />
                    </button>
                  </li>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => {
                    const isNear = Math.abs(p - currentPage) <= 2;
                    const isEdge = p === 1 || p === totalPages;
                    if (!isNear && !isEdge) return null;
                    return (
                      <li key={p} className={`page-item ${currentPage === p ? 'active' : ''}`}>
                        <button
                          className={`page-link border-0 rounded-circle mx-1 ${
                            currentPage === p ? 'bg-primary text-white' : 'text-dark bg-transparent'
                          }`}
                          onClick={() => { rows.trigger(currentPage, p); setCampaignPage(p); }}
                        >
                          {p}
                        </button>
                      </li>
                    );
                  })}
                  <li className={`page-item ${currentPage >= totalPages ? 'disabled' : ''}`}>
                    <button
                      className="page-link border-0 rounded-circle ms-1"
                      onClick={() => { rows.trigger(currentPage, Math.min(currentPage + 1, totalPages)); setCampaignPage(p => Math.min(p + 1, totalPages)); }}
                      disabled={currentPage >= totalPages}
                      aria-label="Pagina successiva"
                      title="Pagina successiva"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </li>
                </ul>
              </nav>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
