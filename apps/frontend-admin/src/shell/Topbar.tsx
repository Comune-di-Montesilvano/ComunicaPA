// Barra in alto della shell: hamburger della sidebar mobile, titolo della vista
// (dettaglio: Indietro alla lista e nome campagna), link alla Guida, selettore del tema, utente e Logout.
import React from 'react';
import { ArrowLeft, LogOut, Menu } from 'lucide-react';
import { useApp } from '../app-context';
import { GUIDA_PER_VISTA, GUIDA_WIZARD_MASSIVO, GUIDA_WIZARD_SINGOLO } from '../guida';
import { ThemeSwitch } from '../components/ui/ThemeSwitch';

export function Topbar({ sidebarOpen, onToggleSidebar }: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}): React.JSX.Element {
  const { view, navigate, guidaLink, displayName, username, role, handleLogout, detail, wizard } = useApp();
  const { wizSingleMode } = wizard;
  return (
    <header className="bo-topbar">
      <button
        type="button"
        className="bo-topbar-hamburger"
        aria-label={sidebarOpen ? 'Chiudi menu' : 'Apri menu'}
        aria-expanded={sidebarOpen}
        onClick={onToggleSidebar}
      >
        <Menu />
      </button>
      {/* Nome campagna libero fino a 255 caratteri: una riga sola, troncato con
          i puntini (testo intero nel tooltip), così Guida e azioni restano visibili. */}
      <h2
        className="bo-topbar-title h5 mb-0 text-dark fw-bold"
        title={view === 'campaign-detail' && detail.campaignName ? `Lista Campagne / ${detail.campaignName}` : undefined}
      >
        {view === 'dashboard' && 'Dashboard'}
        {view === 'invio-massivo' && 'Lista Campagne'}
        {view === 'invio-massivo-wizard' && (wizSingleMode ? 'Wizard Invio Singolo' : 'Wizard Nuova Campagna')}
        {view === 'statistiche' && 'Statistiche e Andamento'}
        {view === 'notifiche-ricerca' && 'Ricerca Notifiche'}
        {view === 'template-dashboard' && 'Template'}
        {view === 'arricchimento' && 'Arricchimento Tracciati'}
        {view === 'impostazioni' && 'Impostazioni di Sistema'}
        {view === 'audit-logs' && 'Registro Attività'}
        {view === 'guida' && 'Guida'}
        {view === 'reinvio-esito' && 'Reinvio con indirizzi aggiornati'}
        {view === 'campaign-detail' && (
          <>
            <button type="button" className="btn btn-sm btn-outline-secondary bo-topbar-back" onClick={() => navigate({ view: 'invio-massivo' })} title="Torna a Lista Campagne">
              <ArrowLeft size={14} aria-hidden="true" />Lista Campagne
            </button>
            {detail.campaignName || '...'}
          </>
        )}
      </h2>
      {view !== 'guida' && guidaLink(
        view === 'invio-massivo-wizard'
          ? (wizSingleMode ? GUIDA_WIZARD_SINGOLO : GUIDA_WIZARD_MASSIVO)
          : (GUIDA_PER_VISTA[view] ?? ''),
      )}

      <div className="bo-topbar-actions ms-auto d-flex align-items-center gap-3">
        <span className="bo-topbar-product">
          <img src="/favicon.svg" alt="" width={22} height={22} />
          ComunicaPA
        </span>
        <ThemeSwitch />
        <div className="d-flex align-items-center gap-2">
          <span className="user-initials-avatar" style={{ width: '28px', height: '28px', fontSize: '10px' }}>
            {(displayName || username)?.slice(0, 2).toUpperCase()}
          </span>
          <div className="d-none d-md-block" style={{ lineHeight: 1.1 }}>
            <div className="small fw-bold text-dark">{displayName || username}</div>
            <div className="small text-muted text-uppercase" style={{ fontSize: '9px' }}>{role}</div>
          </div>
        </div>
        <button
          onClick={() => handleLogout('voluntary')}
          className="btn btn-outline-danger btn-sm border-0 px-2"
          aria-label="Logout"
          title="Logout"
        >
          <LogOut aria-hidden="true" /> <span className="bo-topbar-logout-label">Logout</span>
        </button>
      </div>
    </header>
  );
}
