// Filtri, pagina e risultati delle viste che sopravvivono a Indietro/Avanti
// (Lista Campagne, Registro Attività, Cerca Domicilio, Ricerca Notifiche) e
// modulo di modifica dei Template: creati una volta in App, restano anche
// quando la vista non è montata.
// reset() azzera solo ciò che oggi si azzera entrando nella vista da
// un'azione (navigate con resetViewState), mai con Indietro/Avanti.

import { useRef, useState } from 'react';
import type { SearchFacets } from '../notification-search-filters';
import type { TemplateItem } from './app-config';

/** Riga del Registro Attività (GET admin/audit-logs). */
export interface AuditLogRow {
  id: string;
  campaignId: string | null;
  campaignName: string | null;
  operator: string;
  action: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export function useAuditMemory() {
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);

  // Ingresso da un'azione (menu, link): si riparte dalla prima pagina.
  const reset = () => {
    setAuditPage(1);
  };

  return {
    auditLogs, setAuditLogs, auditTotal, setAuditTotal, auditPage, setAuditPage, auditSearch, setAuditSearch,
    auditLoading, setAuditLoading, reset,
  };
}

export function useNotificationSearchMemory() {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCampaignId, setSearchCampaignId] = useState('');
  const [searchChannel, setSearchChannel] = useState('');
  // Tassonomia e Stato SEND: solo con canale Tutti o SEND (vedi notification-search-filters.ts).
  const [searchTaxonomy, setSearchTaxonomy] = useState('');
  const [searchSendStatus, setSearchSendStatus] = useState('');
  const [searchStatus, setSearchStatus] = useState('');
  // Valori presenti e conteggi delle tendine, sugli altri filtri attivi.
  const [searchFacets, setSearchFacets] = useState<SearchFacets | null>(null);
  const [searchPosteVerification, setSearchPosteVerification] = useState('');
  const [searchDateFrom, setSearchDateFrom] = useState('');
  const [searchDateTo, setSearchDateTo] = useState('');
  const [searchPage, setSearchPage] = useState(1);

  const [searchAuthor, setSearchAuthor] = useState('');
  const [searchOperators, setSearchOperators] = useState<Array<{ username: string; displayName: string }>>([]);
  const [searchResults, setSearchResults] = useState<Array<{ recipientId: string; campaignId: string; campaignName: string; codiceFiscale: string; fullName: string | null; channelType: string; status: string; createdAt: string; posteVerificationStatus?: string | null; sendStatus?: string | null }>>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);

  return {
    searchQuery, setSearchQuery, searchCampaignId, setSearchCampaignId, searchChannel, setSearchChannel,
    searchTaxonomy, setSearchTaxonomy, searchSendStatus, setSearchSendStatus, searchStatus, setSearchStatus,
    searchFacets, setSearchFacets, searchPosteVerification, setSearchPosteVerification, searchDateFrom,
    setSearchDateFrom, searchDateTo, setSearchDateTo, searchPage, setSearchPage, searchAuthor,
    setSearchAuthor, searchOperators, setSearchOperators, searchResults, setSearchResults, searchTotal,
    setSearchTotal, searchLoading, setSearchLoading,
  };
}

export function useCercaDomicilioMemory() {
  // ── Verifica Anagrafica (Cerca Domicilio) — indipendente dal pannello massivo sopra ──
  const [domicilioCf, setDomicilioCf] = useState('');
  const [domicilioValidationError, setDomicilioValidationError] = useState<string | null>(null);
  const [domicilioLoading, setDomicilioLoading] = useState(false);
  const [domicilioForzaImpresa, setDomicilioForzaImpresa] = useState(false);
  const [domicilioResult, setDomicilioResult] = useState<{
    codiceFiscale: string;
    registroImprese?: {
      success: boolean; found: boolean; pec?: string; denominazione?: string; message?: string;
      data?: {
        sede: {
          denominazione?: string; formaGiuridica?: string; cFiscale?: string; partitaIva?: string;
          cciaa?: string; nRea?: string; dtIscrizioneRi?: string; dtAttoCostituzione?: string; pec?: string;
          indirizzo?: { comune?: string; provincia?: string; toponimo?: string; via?: string; nCivico?: string; cap?: string; frazione?: string };
          statoImpresa?: string; dtCancellazione?: string; causaleCessazione?: string;
          fonte?: string; descrizioneTipoSoggetto?: string; descrizioneTipoImpresa?: string;
        };
        attivita: { esercitata?: string; secondaria?: string; prevalente?: string; ateco: Array<{ codice?: string; descrizione?: string; importanza?: string }>; dtInizioAttivitaImpresa?: string };
        persone: Array<{ nome?: string; cognome?: string; cFiscale?: string; dataNascita?: string; rappresentante: boolean; cariche: string[]; poteri: string[] }>;
        localizzazioni: Array<{
          tipo?: string; sottoTipi: string[]; dataApertura?: string;
          indirizzo?: { comune?: string; provincia?: string; toponimo?: string; via?: string; nCivico?: string; cap?: string; frazione?: string };
          attivitaEsercitata?: string; ateco: Array<{ codice?: string; descrizione?: string; importanza?: string }>;
        }>;
        soci: Array<{ denominazione?: string; cFiscale?: string; diritto?: string }>;
        statuto: {
          durataSocieta?: string; sistemaAmministrazione?: string; formeAmministrative: string[]; collegioSindacale?: { effettivi?: string; supplenti?: string };
          tipoProroga?: string; nAnniProrogaTacita?: string; dtPrimoEsercizio?: string; soggettoControlloContabile?: string;
        };
        patrimonio?: { valuta?: string; deliberato?: string; sottoscritto?: string; versato?: string };
        valoreNominaleConferimenti?: { valuta?: string; ammontare?: string };
      };
    };
    inad?: { success: boolean; found: boolean; digitalAddress?: Array<{ digitalAddress: string; practicedProfession?: string }>; message?: string };
    appIo?: { success: boolean; active: boolean; message: string };
    anpr?: {
      success: boolean;
      found: boolean;
      generalita?: {
        cognome?: string; nome?: string; sesso?: string; dataNascita?: string;
        codiceFiscale?: { codFiscale?: string; validitaCF?: string };
        luogoNascita?: { comune?: { nomeComune?: string; siglaProvinciaIstat?: string; siglaProvincia?: string; provincia?: string }; localita?: { descrizioneLocalita?: string; descrizioneStato?: string } };
        soggettoAIRE?: string;
      };
      idANPR?: string;
      residenza?: Array<{
        dataDecorrenzaResidenza?: string;
        indirizzo?: { cap?: string; comune?: { nomeComune?: string; siglaProvinciaIstat?: string; siglaProvincia?: string; provincia?: string }; toponimo?: { specie?: string; denominazioneToponimo?: string }; numeroCivico?: { numero?: string; lettera?: string } };
        localitaEstera?: {
          consolato?: { descrizioneConsolato?: string };
          indirizzoEstero?: { cap?: string; localita?: { descrizioneLocalita?: string; descrizioneStato?: string }; toponimo?: { denominazione?: string; numeroCivico?: string } };
        };
      }>;
      infoSoggettoEnte?: Array<{ chiave?: string; valore?: string; valoreTesto?: string; valoreData?: string; dettaglio?: string }>;
      message?: string;
    };
    anprEsistenzaInVita?: { success: boolean; dataDecesso?: string; message?: string };
  } | null>(null);

  // ── Helper "Non hai il codice fiscale?" — ricerca ANPR C002 per anagrafica ──
  const [domicilioAnagraficaOpen, setDomicilioAnagraficaOpen] = useState(false);
  const [domicilioAnagraficaForm, setDomicilioAnagraficaForm] = useState({
    cognome: '', nome: '', sesso: '', dataNascita: '', comuneNascita: '', provinciaNascita: '', motivoRichiesta: '',
  });
  const [domicilioAnagraficaLoading, setDomicilioAnagraficaLoading] = useState(false);
  const [domicilioAnagraficaError, setDomicilioAnagraficaError] = useState<string | null>(null);
  const [domicilioAnagraficaResult, setDomicilioAnagraficaResult] = useState<{
    success: boolean;
    found: boolean;
    idANPR?: string;
    generalita?: { cognome?: string; nome?: string; codiceFiscale?: { codFiscale?: string; validitaCF?: string } };
    message?: string;
  } | null>(null);
  const [domicilioRicercaTipo, setDomicilioRicercaTipo] = useState<'fisica' | 'impresa'>('fisica');
  const [domicilioImpresaForm, setDomicilioImpresaForm] = useState({ denominazione: '', siglaProvincia: '' });
  const [domicilioImpresaLoading, setDomicilioImpresaLoading] = useState(false);
  const [domicilioImpresaError, setDomicilioImpresaError] = useState<string | null>(null);
  const [domicilioImpresaResult, setDomicilioImpresaResult] = useState<{
    success: boolean;
    posizioni: Array<{
      denominazione?: string; formaGiuridica?: string; cFiscale?: string; pec?: string;
      cciaa?: string; nRea?: string; statoImpresa?: string;
      indirizzo?: { comune?: string; provincia?: string; via?: string; nCivico?: string; cap?: string };
    }>;
    message?: string;
  } | null>(null);

  // Ingresso da un'azione (menu, link): campo e risultato della ricerca per
  // codice fiscale azzerati; il resto (anagrafica, impresa) resta com'è.
  const reset = () => {
    setDomicilioCf('');
    setDomicilioResult(null);
    setDomicilioForzaImpresa(false);
  };

  return {
    domicilioCf, setDomicilioCf, domicilioValidationError, setDomicilioValidationError, domicilioLoading,
    setDomicilioLoading, domicilioForzaImpresa, setDomicilioForzaImpresa, domicilioResult,
    setDomicilioResult, domicilioAnagraficaOpen, setDomicilioAnagraficaOpen, domicilioAnagraficaForm,
    setDomicilioAnagraficaForm, domicilioAnagraficaLoading, setDomicilioAnagraficaLoading,
    domicilioAnagraficaError, setDomicilioAnagraficaError, domicilioAnagraficaResult,
    setDomicilioAnagraficaResult, domicilioRicercaTipo, setDomicilioRicercaTipo, domicilioImpresaForm,
    setDomicilioImpresaForm, domicilioImpresaLoading, setDomicilioImpresaLoading, domicilioImpresaError,
    setDomicilioImpresaError, domicilioImpresaResult, setDomicilioImpresaResult, reset,
  };
}

export function useTemplateMemory() {
  // Template in modifica (null = elenco): un modulo non salvato resta aperto
  // all'uscita e al rientro nella vista, anche dal menu.
  const [editingTemplate, setEditingTemplate] = useState<Partial<TemplateItem> & { type: 'MAIL' | 'APP_IO' } | null>(null);
  const [tmplLastFocusedField, setTmplLastFocusedField] = useState<'subject' | 'body' | 'appio-subject' | 'appio-body'>('body');
  const [tmplCreateAppIoPair, setTmplCreateAppIoPair] = useState<boolean>(true);
  const [tmplDifferentiateAppIo, setTmplDifferentiateAppIo] = useState<boolean>(false);
  const [tmplAppIoSubject, setTmplAppIoSubject] = useState<string>('');
  const [tmplAppIoBody, setTmplAppIoBody] = useState<string>('');

  return {
    editingTemplate, setEditingTemplate, tmplLastFocusedField, setTmplLastFocusedField, tmplCreateAppIoPair,
    setTmplCreateAppIoPair, tmplDifferentiateAppIo, setTmplDifferentiateAppIo, tmplAppIoSubject,
    setTmplAppIoSubject, tmplAppIoBody, setTmplAppIoBody,
  };
}

export function useListMemory() {
  // Campaign list filter and pagination state
  const [campaignSearch, setCampaignSearch] = useState('');
  const [campaignTypeFilter, setCampaignTypeFilter] = useState('');
  // Codice tassonomia delle campagne SEND; CAMPAIGN_TAXONOMY_NONE = SEND senza tassonomia.
  const [campaignTaxonomyFilter, setCampaignTaxonomyFilter] = useState('');
  const [campaignStatusFilter, setCampaignStatusFilter] = useState('');
  const [campaignAuthorFilter, setCampaignAuthorFilter] = useState('');
  const [campaignStartDate, setCampaignStartDate] = useState('');
  const [campaignEndDate, setCampaignEndDate] = useState('');
  const [campaignPage, setCampaignPage] = useState(1);

  // Al ritorno dal dettaglio campagna alla lista, la riga della campagna appena
  // vista viene portata in vista ed evidenziata per qualche secondo.
  const [highlightCampaignId, setHighlightCampaignId] = useState<string | null>(null);
  // La riga evidenziata è già stata portata in vista: la lista non scorre di
  // nuovo a ogni aggiornamento (si riarma al prossimo ritorno dal dettaglio).
  const highlightScrolledRef = useRef(false);

  return {
    campaignSearch, setCampaignSearch, campaignTypeFilter, setCampaignTypeFilter, campaignTaxonomyFilter,
    setCampaignTaxonomyFilter, campaignStatusFilter, setCampaignStatusFilter, campaignAuthorFilter,
    setCampaignAuthorFilter, campaignStartDate, setCampaignStartDate, campaignEndDate, setCampaignEndDate,
    campaignPage, setCampaignPage, highlightCampaignId, setHighlightCampaignId, highlightScrolledRef,
  };
}

export type ListMemory = ReturnType<typeof useListMemory>;
export type AuditMemory = ReturnType<typeof useAuditMemory>;
export type CercaDomicilioMemory = ReturnType<typeof useCercaDomicilioMemory>;
export type NotificationSearchMemory = ReturnType<typeof useNotificationSearchMemory>;
export type TemplateMemory = ReturnType<typeof useTemplateMemory>;

export interface ViewMemory {
  list: ListMemory;
  audit: AuditMemory;
  cercaDomicilio: CercaDomicilioMemory;
  notificationSearch: NotificationSearchMemory;
  template: TemplateMemory;
}

export function useViewMemory(): ViewMemory {
  const list = useListMemory();
  const audit = useAuditMemory();
  const cercaDomicilio = useCercaDomicilioMemory();
  const notificationSearch = useNotificationSearchMemory();
  const template = useTemplateMemory();
  return { list, audit, cercaDomicilio, notificationSearch, template };
}
