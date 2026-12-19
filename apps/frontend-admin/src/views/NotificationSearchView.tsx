import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Search, X } from 'lucide-react';
import { ApiAuthError } from '../api';
import { useApp, useNotificationDetail } from '../app-context';
import { getChannelMeta } from '../data/channels';
import { SEND_STATUS_META, STATUS_META } from '../format';
import { channelAllowsPoste, channelAllowsSend, facetLabel, facetOptions, scopedFiltersForChannel } from '../notification-search-filters';
import { isPlainClick, routeToPath } from '../routes';
import { SEND_RECIPIENT_STATUS_META } from '../send-recipient-status';
import { rowStagger, useRowsAnimation } from '../lib/use-rows-animation';
import { useSkeletonHandoff } from '../lib/use-skeleton-handoff';
import { sendTaxonomyLabel } from '../send-taxonomy';
import { ChannelBadge, SendStatusBadge, StatusBadge } from '../ui/badges';

/** Risultati per pagina della Ricerca Notifiche. */
const SEARCH_PAGE_SIZE = 20;

/** Ricerca Notifiche: filtri, pagina e risultati vivono in `memory.notificationSearch` (sopravvivono a Indietro). */
export function NotificationSearchView() {
  const { token, apiFetch, navigate, memory } = useApp();
  const { openNotificationDetail } = useNotificationDetail();
  const {
    searchQuery, setSearchQuery, searchCampaignId, setSearchCampaignId, searchChannel, setSearchChannel,
    searchTaxonomy, setSearchTaxonomy, searchSendStatus, setSearchSendStatus, searchStatus, setSearchStatus,
    searchFacets, setSearchFacets, searchPosteVerification, setSearchPosteVerification, searchDateFrom,
    setSearchDateFrom, searchDateTo, setSearchDateTo, searchPage, setSearchPage, searchAuthor,
    setSearchAuthor, searchOperators, setSearchOperators, searchResults, setSearchResults, searchTotal,
    setSearchTotal, searchLoading, setSearchLoading,
  } = memory.notificationSearch;
  const rows = useRowsAnimation(searchResults);
  // Dallo scheletro ai risultati: dissolvenza (solo se lo scheletro si è visto)
  const handoff = useSkeletonHandoff(searchLoading && searchResults.length === 0);

  // Filtri della ricerca come query string: stessi per risultati e conteggi delle tendine.
  const notificationSearchParams = (): URLSearchParams => {
    const params = new URLSearchParams();
    if (searchQuery) params.set('query', searchQuery);
    if (searchCampaignId) params.set('campaignId', searchCampaignId);
    if (searchAuthor) params.set('createdBy', searchAuthor);
    if (searchChannel) params.set('channelType', searchChannel);
    if (searchTaxonomy && channelAllowsSend(searchChannel)) params.set('taxonomyCode', searchTaxonomy);
    if (searchSendStatus && channelAllowsSend(searchChannel)) params.set('sendStatus', searchSendStatus);
    if (searchStatus) params.set('status', searchStatus);
    if (searchPosteVerification && channelAllowsPoste(searchChannel)) params.set('posteVerification', searchPosteVerification);
    if (searchDateFrom) params.set('dateFrom', searchDateFrom);
    if (searchDateTo) params.set('dateTo', searchDateTo);
    return params;
  };

  const changeSearchChannel = (channel: string) => {
    setSearchChannel(channel);
    const scoped = scopedFiltersForChannel(channel, { taxonomyCode: searchTaxonomy, sendStatus: searchSendStatus, posteVerification: searchPosteVerification });
    setSearchTaxonomy(scoped.taxonomyCode);
    setSearchSendStatus(scoped.sendStatus);
    setSearchPosteVerification(scoped.posteVerification);
  };

  const runNotificationSearch = async (page = searchPage) => {
    setSearchLoading(true);
    try {
      const params = notificationSearchParams();
      params.set('page', String(page));
      params.set('pageSize', String(SEARCH_PAGE_SIZE));
      const res = await apiFetch(`/notifications-search?${params.toString()}`);
      const data = await res.json();
      setSearchResults(data.rows || []);
      setSearchTotal(data.total || 0);
      setSearchPage(page);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) throw err;
    } finally {
      setSearchLoading(false);
    }
  };

  // Ricerca a ogni ingresso nella vista (filtri e risultati restano in memoria).
  useEffect(() => {
    if (token) runNotificationSearch(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- funzione non memoizzata: il trigger è token
  }, [token]);

  // Elenco autori per il filtro "Autore": caricato una volta all'apertura della vista.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    apiFetch(`/operators`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => { if (!cancelled) setSearchOperators(Array.isArray(list) ? list : []); })
      .catch(() => { if (!cancelled) setSearchOperators([]); });
    return () => { cancelled = true; };
  }, [token, apiFetch, setSearchOperators]);

  // Conteggi delle tendine ricalcolati a ogni cambio di filtro (attesa breve
  // mentre si scrive nella casella di ricerca).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch(`/notifications-search/filter-options?${notificationSearchParams().toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { if (!cancelled) setSearchFacets(data); })
        .catch(() => { if (!cancelled) setSearchFacets(null); });
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, searchQuery, searchCampaignId, searchAuthor, searchChannel, searchTaxonomy, searchSendStatus, searchStatus, searchPosteVerification, searchDateFrom, searchDateTo]);

  return (
    <div>
      <h3 className="h5 fw-bold text-dark mb-3"><Search className="me-2" size={16} />Ricerca Notifiche</h3>
      <form
        className="card shadow-sm p-3 mb-3"
        onSubmit={(e) => { e.preventDefault(); runNotificationSearch(1); }}
      >
        <div className="d-flex align-items-end flex-wrap gap-2">
          <div style={{ flex: '2 1 260px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-query">Ricerca</label>
            <input id="ns-query" className="form-control form-control-sm" placeholder="CF, nome, email, PEC, IUN, protocollo, OCR, raccomandata..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <div style={{ flex: '1 1 150px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-campaign">Campagna</label>
            <input id="ns-campaign" className="form-control form-control-sm" placeholder="ID o nome campagna" value={searchCampaignId} onChange={e => setSearchCampaignId(e.target.value)} />
          </div>
          <div style={{ flex: '1 1 150px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-author">Autore</label>
            <select id="ns-author" className="form-select form-select-sm" value={searchAuthor} onChange={e => setSearchAuthor(e.target.value)}>
              <option value="">Tutti</option>
              {searchOperators.map(o => (
                <option key={o.username} value={o.username}>{o.displayName || o.username}</option>
              ))}
            </select>
          </div>
          <div style={{ flex: '1 1 150px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-channel">Canale</label>
            <select id="ns-channel" className="form-select form-select-sm" value={searchChannel} onChange={e => changeSearchChannel(e.target.value)}>
              <option value="">Tutti</option>
              {searchFacets
                ? facetOptions(searchFacets.channels, searchChannel).map(o => <option key={o.value} value={o.value}>{facetLabel(getChannelMeta(o.value).label, o.count)}</option>)
                : (['EMAIL', 'PEC', 'APP_IO', 'SEND', 'POSTAL'] as const).map(k => <option key={k} value={k}>{getChannelMeta(k).label}</option>)}
            </select>
          </div>
          {channelAllowsSend(searchChannel) && facetOptions(searchFacets?.taxonomies, searchTaxonomy).length > 0 && (
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <label className="form-label small text-muted mb-1" htmlFor="ns-taxonomy">Tassonomia SEND</label>
              <select id="ns-taxonomy" className="form-select form-select-sm" value={searchTaxonomy} onChange={e => setSearchTaxonomy(e.target.value)}>
                <option value="">Tutte</option>
                {facetOptions(searchFacets?.taxonomies, searchTaxonomy).map(o => <option key={o.value} value={o.value}>{facetLabel(sendTaxonomyLabel(o.value), o.count)}</option>)}
              </select>
            </div>
          )}
          <div style={{ flex: '1 1 130px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-status">Stato</label>
            <select id="ns-status" className="form-select form-select-sm" value={searchStatus} onChange={e => setSearchStatus(e.target.value)}>
              <option value="">Tutti</option>
              {facetOptions(searchFacets?.statuses, searchStatus).map(o => (
                <option key={o.value} value={o.value}>{facetLabel(SEND_RECIPIENT_STATUS_META[o.value]?.label ?? STATUS_META[o.value]?.label ?? o.value, o.count)}</option>
              ))}
            </select>
          </div>
          {channelAllowsSend(searchChannel) && facetOptions(searchFacets?.sendStatuses, searchSendStatus).length > 0 && (
            <div style={{ flex: '1 1 170px', minWidth: 0 }}>
              <label className="form-label small text-muted mb-1" htmlFor="ns-send-status">Stato SEND</label>
              <select id="ns-send-status" className="form-select form-select-sm" value={searchSendStatus} onChange={e => setSearchSendStatus(e.target.value)}>
                <option value="">Tutti</option>
                {facetOptions(searchFacets?.sendStatuses, searchSendStatus).map(o => (
                  <option key={o.value} value={o.value}>{facetLabel(SEND_STATUS_META[o.value]?.label ?? o.value, o.count)}</option>
                ))}
              </select>
            </div>
          )}
          {channelAllowsPoste(searchChannel) && (searchChannel === 'POSTAL' || !searchFacets || searchFacets.channels.some((c) => c.value === 'POSTAL')) && (
          <div style={{ flex: '1 1 170px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-poste">Verifica Poste</label>
            <select id="ns-poste" className="form-select form-select-sm" value={searchPosteVerification} onChange={e => setSearchPosteVerification(e.target.value)}>
              <option value="">Tutte</option>
              <option value="delivered">Consegnate secondo Poste (discrepanza GlobalCom)</option>
              <option value="returned">Restituite al mittente</option>
              <option value="pending">In verifica</option>
              <option value="gave_up">Verifica esaurita</option>
              <option value="any">Con qualunque verifica Poste</option>
            </select>
          </div>
          )}
          <div style={{ flex: '1 1 140px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-date-from">Dal</label>
            <input id="ns-date-from" type="date" className="form-control form-control-sm" value={searchDateFrom} onChange={e => setSearchDateFrom(e.target.value)} />
          </div>
          <div style={{ flex: '1 1 140px', minWidth: 0 }}>
            <label className="form-label small text-muted mb-1" htmlFor="ns-date-to">Al</label>
            <input id="ns-date-to" type="date" className="form-control form-control-sm" value={searchDateTo} min={searchDateFrom || undefined} onChange={e => setSearchDateTo(e.target.value)} />
          </div>
          <div className="d-flex gap-2 flex-shrink-0">
            <button type="submit" className="btn btn-primary btn-sm d-inline-flex align-items-center text-nowrap px-3" disabled={searchLoading}>
              {searchLoading ? <Loader2 className="icon-spin me-1" size={14} /> : <Search className="me-1" size={14} />}Cerca
            </button>
            {(searchQuery || searchCampaignId || searchAuthor || searchChannel || searchTaxonomy || searchSendStatus || searchStatus || searchPosteVerification || searchDateFrom || searchDateTo) && (
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center text-nowrap"
                onClick={() => {
                  setSearchQuery(''); setSearchCampaignId(''); setSearchAuthor(''); setSearchChannel(''); setSearchTaxonomy('');
                  setSearchSendStatus(''); setSearchStatus(''); setSearchPosteVerification(''); setSearchDateFrom(''); setSearchDateTo('');
                }}
              >
                <X className="me-1" size={14} />Azzera
              </button>
            )}
          </div>
        </div>
      </form>
      <div className="card shadow-sm">
        <div className="table-responsive">
          <table className="table table-sm mb-0">
            <thead><tr><th>CF</th><th>Nome</th><th>Campagna</th><th>Canale</th><th>Stato</th><th>Data</th></tr></thead>
            <tbody key={rows.key} className={[rows.className, handoff.className].filter(Boolean).join(' ') || undefined} onAnimationEnd={handoff.onAnimationEnd}>
              {searchResults.map((r, rowIdx) => (
                <tr key={r.recipientId} style={{ cursor: 'pointer', ...rowStagger(rowIdx) }} onClick={() => openNotificationDetail(r.recipientId)}>
                  <td className="font-monospace small">{r.codiceFiscale}</td>
                  <td className="small">{r.fullName || '—'}</td>
                  <td className="small">
                    <a
                      href={routeToPath({ view: 'campaign-detail', campaignId: r.campaignId })}
                      className="text-decoration-none"
                      title="Apri la campagna"
                      onClick={(e) => {
                        // La riga apre il dettaglio notifica: il link non deve attivarlo.
                        e.stopPropagation();
                        if (!isPlainClick(e)) return;
                        e.preventDefault();
                        navigate({ view: 'campaign-detail', campaignId: r.campaignId });
                      }}
                    >
                      {r.campaignName}
                    </a>
                  </td>
                  <td><ChannelBadge channel={r.channelType} /></td>
                  <td>
                    <StatusBadge status={r.status} />
                    {r.sendStatus && <span className="ms-1"><SendStatusBadge status={r.sendStatus} /></span>}
                    {r.posteVerificationStatus === 'delivered' && <span className="badge bg-success-subtle text-success-emphasis border border-success ms-1" title="GlobalCom: Non consegnato — Poste: consegnato">Consegnato (verifica Poste)</span>}
                    {r.posteVerificationStatus === 'returned' && <span className="badge bg-secondary-subtle text-secondary-emphasis border ms-1">Poste: restituita</span>}
                    {(r.posteVerificationStatus === 'pending' || r.posteVerificationStatus === 'gave_up') && <span className="badge bg-light text-dark border ms-1">{r.posteVerificationStatus === 'pending' ? 'Poste: in verifica' : 'Poste: verifica esaurita'}</span>}
                  </td>
                  <td className="small text-muted">{new Date(r.createdAt).toLocaleString('it-IT')}</td>
                </tr>
              ))}
              {searchResults.length === 0 && searchLoading && [0, 1, 2, 3].map((i) => (
                <tr key={`sk-${i}`} aria-hidden="true">
                  <td><span className="sk" style={{ width: 110, height: 14 }} /></td>
                  <td><span className="sk" style={{ width: '70%', height: 14 }} /></td>
                  <td><span className="sk" style={{ width: '80%', height: 14 }} /></td>
                  <td><span className="sk" style={{ width: 60, height: 18, borderRadius: 9 }} /></td>
                  <td><span className="sk" style={{ width: 80, height: 18, borderRadius: 9 }} /></td>
                  <td><span className="sk" style={{ width: 100, height: 14 }} /></td>
                </tr>
              ))}
              {searchResults.length === 0 && !searchLoading && <tr><td colSpan={6} className="text-center text-muted py-3">Nessun risultato</td></tr>}
            </tbody>
          </table>
        </div>
        {searchTotal > 0 && (
          <div className="d-flex justify-content-between align-items-center p-2 border-top small text-muted">
            <span>
              {(searchPage - 1) * SEARCH_PAGE_SIZE + 1}–{Math.min(searchPage * SEARCH_PAGE_SIZE, searchTotal)} di {searchTotal}
            </span>
            <div className="btn-group">
              <button className="btn btn-outline-secondary btn-sm" onClick={() => { rows.trigger(searchPage, searchPage - 1); runNotificationSearch(searchPage - 1); }} disabled={searchLoading || searchPage <= 1}>
                <ChevronLeft size={16} /> Precedente
              </button>
              <button className="btn btn-outline-secondary btn-sm" onClick={() => { rows.trigger(searchPage, searchPage + 1); runNotificationSearch(searchPage + 1); }} disabled={searchLoading || searchPage * SEARCH_PAGE_SIZE >= searchTotal}>
                Successiva <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
