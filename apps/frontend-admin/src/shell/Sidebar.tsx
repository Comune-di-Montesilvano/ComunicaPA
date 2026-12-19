// Barra laterale della shell: marchio dell'ente, menu delle viste, stato del
// backend e versione. Un clic nel menu chiude la sidebar mobile (onNavigate).
import React from 'react';
import {
  Mails, Send, HelpCircle, MapPin, Building2, LineChart as LineChartIcon, PieChart as PieChartIcon,
  FileText, History, List, Search, SlidersHorizontal, UserCheck, Sparkles, ExternalLink, FileSearch,
} from 'lucide-react';
import { useApp } from '../app-context';
import { isPlainClick, routeToPath, type SettingsTab } from '../routes';

export function Sidebar({ lastSettingsTab, onNavigate }: {
  /** Ultimo tab delle Impostazioni aperto: la voce di menu ci torna. */
  lastSettingsTab: SettingsTab;
  onNavigate: () => void;
}): React.JSX.Element {
  const { linkProps, navigate, view, role, brandLogoUrl, config, sendIunLookup, backendStatus, appVersion, wizard } = useApp();
  const { wizSingleMode } = wizard;
  // Pillola della voce attiva: una sola nel menu (view-transition-name unico), scivola sulla voce nuova.
  const pill = <span className="bo-nav-pill" aria-hidden="true" />;
  return (
    <aside className="bo-sidebar">
      <a className="bo-sidebar-brand" style={{ cursor: 'pointer', color: 'inherit', textDecoration: 'none' }} {...linkProps({ view: 'dashboard' })}>
        <span className="bo-sidebar-brand-mark">
          {brandLogoUrl ? (
            <img src={brandLogoUrl} alt={config.entityName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          ) : (
            <Building2 className="bo-brand-logo-fallback text-warning" />
          )}
        </span>
        <span className="bo-sidebar-brand-copy">
          <span className="bo-sidebar-brand-title">{config.entityName}</span>
          <span className="bo-sidebar-brand-subtitle">{config.subtitle}</span>
        </span>
      </a>

      <nav className="bo-nav" onClick={onNavigate}>
        <div className="bo-nav-section-title">Operativo</div>
        <a
          className={`bo-nav-item ${view === 'dashboard' ? 'is-active' : ''}`}
          {...linkProps({ view: 'dashboard' })}
        >
          <LineChartIcon />
          <span>Dashboard</span>
          {view === 'dashboard' && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'invio-massivo-wizard' && wizSingleMode ? 'is-active' : ''}`}
          {...linkProps({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' }, { intent: 'new-wizard' })}
        >
          <Send />
          <span>Invio Manuale</span>
          {view === 'invio-massivo-wizard' && wizSingleMode && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'invio-massivo-wizard' && !wizSingleMode ? 'is-active' : ''}`}
          {...linkProps({ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, { intent: 'new-wizard' })}
        >
          <Mails />
          <span>Invio Massivo</span>
          {view === 'invio-massivo-wizard' && !wizSingleMode && pill}
        </a>
        <a
          className={`bo-nav-item ${(view === 'invio-massivo' || view === 'campaign-detail') ? 'is-active' : ''}`}
          {...linkProps({ view: 'invio-massivo' })}
        >
          <List />
          <span>Lista Campagne</span>
          {(view === 'invio-massivo' || view === 'campaign-detail') && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'notifiche-ricerca' ? 'is-active' : ''}`}
          {...linkProps({ view: 'notifiche-ricerca' })}
        >
          <Search />
          <span>Ricerca Notifiche</span>
          {view === 'notifiche-ricerca' && pill}
        </a>
        {sendIunLookup === 'yes' && (
          <a
            className={`bo-nav-item ${view === 'ricerca-iun-send' ? 'is-active' : ''}`}
            {...linkProps({ view: 'ricerca-iun-send' })}
          >
            <FileSearch />
            <span>Ricerca IUN SEND</span>
            {view === 'ricerca-iun-send' && pill}
          </a>
        )}

        <div className="bo-nav-section-title">Utility</div>
        <a
          className={`bo-nav-item ${view === 'statistiche' ? 'is-active' : ''}`}
          {...linkProps({ view: 'statistiche' })}
        >
          <PieChartIcon />
          <span>Statistiche</span>
          {view === 'statistiche' && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'cerca-domicilio' ? 'is-active' : ''}`}
          {...linkProps({ view: 'cerca-domicilio' })}
        >
          <MapPin />
          <span>Verifica Anagrafica</span>
          {view === 'cerca-domicilio' && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'verifica-domicili' ? 'is-active' : ''}`}
          {...linkProps({ view: 'verifica-domicili' })}
        >
          <UserCheck />
          <span>Verifica Domicili Digitali</span>
          {view === 'verifica-domicili' && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'template-dashboard' ? 'is-active' : ''}`}
          {...linkProps({ view: 'template-dashboard' })}
        >
          <FileText />
          <span>Template</span>
          {view === 'template-dashboard' && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'arricchimento' ? 'is-active' : ''}`}
          {...linkProps({ view: 'arricchimento' })}
        >
          <Sparkles />
          <span>Arricchimento Tracciati</span>
          {view === 'arricchimento' && pill}
        </a>

        <div className="bo-nav-section-title">Sistema</div>
        {role === 'admin' && (
          <a
            className={`bo-nav-item ${view === 'impostazioni' ? 'is-active' : ''}`}
            href={routeToPath({ view: 'impostazioni', settingsTab: lastSettingsTab === 'personalizzazione' ? null : lastSettingsTab })}
            onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); navigate({ view: 'impostazioni', settingsTab: lastSettingsTab === 'personalizzazione' ? null : lastSettingsTab }); }}
          >
            <SlidersHorizontal />
            <span>Impostazioni</span>
            {view === 'impostazioni' && pill}
          </a>
        )}
        <a
          className={`bo-nav-item ${view === 'audit-logs' ? 'is-active' : ''}`}
          {...linkProps({ view: 'audit-logs' })}
        >
          <History />
          <span>Registro Attività</span>
          {view === 'audit-logs' && pill}
        </a>
        <a
          className={`bo-nav-item ${view === 'guida' ? 'is-active' : ''}`}
          {...linkProps({ view: 'guida', guidaAnchor: null })}
        >
          <HelpCircle />
          <span>Guida</span>
          {view === 'guida' && pill}
        </a>
      </nav>

      <div className="bo-sidebar-meta mt-auto">
        <span className={`bo-sidebar-status-dot ${backendStatus}`}></span>
        <span className={`bo-sidebar-meta-label ${backendStatus === 'offline' ? 'offline' : ''}`}>
          {backendStatus === 'online' ? 'Online' : backendStatus === 'offline' ? 'Offline' : 'Verifica...'}
          {import.meta.env.DEV ? ' (Dev Mode)' : ''}
        </span>
        {appVersion && (
          <a
            className="bo-sidebar-version"
            href="https://github.com/Comune-di-Montesilvano/ComunicaPA"
            target="_blank"
            rel="noopener noreferrer"
            title="Repository GitHub ComunicaPA"
          >
            <ExternalLink className="me-1" size={14} />{appVersion}
          </a>
        )}
      </div>
    </aside>
  );
}
