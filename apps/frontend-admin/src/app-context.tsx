// Contesto condiviso tra la shell e le viste del backoffice: sessione,
// accesso alle API, navigazione, branding/stato backend e configurazione
// salvata. Creato una volta in App; le viste lo leggono con useApp().

import { createContext, useCallback, useContext, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import type { ApiFetch } from './api';
import type { NavIntent, NavOrigin, Tri } from './navigation';
import type { Route, View } from './routes';
import type { AppConfig } from './stores/app-config';
import type { CampaignDetailStore } from './stores/campaign-detail';
import type { CampaignsStore } from './stores/campaigns';
import type { DomicileVerificationStore } from './stores/domicile-verification';
import type { EnrichmentStore } from './stores/enrichment';
import type { SettingsStore } from './stores/settings';
import type { ViewMemory } from './stores/view-memory';
import type { WizardStore } from './stores/wizard';

/**
 * Epoca di navigazione: `captureEpoch()` ricorda il valore attuale e la
 * funzione restituita dice se nel frattempo è cambiato (l'utente è andato
 * altrove): `const stale = captureEpoch(); await …; if (stale()) return;`.
 */
export function makeEpoch(ref: { current: number }): { captureEpoch(): () => boolean } {
  return {
    captureEpoch() {
      const at = ref.current;
      return () => ref.current !== at;
    },
  };
}

/**
 * Callback con identità stabile che esegue sempre l'ultima versione di `fn`
 * (aggiornata in un layout effect, mai durante il render): i consumatori del
 * contesto non ripartono a ogni render di App. Chiamata durante il render o nei
 * layout effect dei figli (che girano prima di quelli di App) esegue la versione
 * del render precedente.
 */
export function useLatestCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}

export type NavigateOpts = { origin?: NavOrigin; intent?: NavIntent; keepEpoch?: boolean };
export type LinkPropsOpts = { origin?: NavOrigin; intent?: NavIntent; after?: () => void };

export interface AppContextValue {
  token: string | null;
  role: string | null;
  username: string | null;
  displayName: string | null;
  canUsePostal: boolean;
  canSelectPostal: boolean;
  handleLogout(reason: 'voluntary' | 'expired'): void;
  apiFetch: ApiFetch;
  route: Route;
  view: View;
  navigate(target: Route | null, opts?: NavigateOpts): void;
  linkProps(target: Route, opts?: LinkPropsOpts): { href: string; onClick: (e: MouseEvent) => void };
  /** Ultima route impostata (anche dopo un await, non quella della closure). */
  currentRoute(): Route;
  /**
   * Contatore dei clic su un link alla route già aperta (es. voce di menu
   * attiva): la route non cambia, chi vuole ricaricare lo osserva. Conta anche
   * i navigate da codice verso la route corrente con l'origine di default 'click'.
   */
  sameRouteClick: number;
  captureEpoch(): () => boolean;
  brandName: string;
  brandLogoUrl: string | null;
  brandSubtitle: string;
  backendStatus: 'checking' | 'online' | 'offline';
  appVersion: string;
  isLdapMock: boolean;
  sendIunLookup: Tri;
  openGuida(anchor?: string): void;
  guidaLink(anchor: string): ReactNode;
  /** Solo valori salvati: i moduli di Impostazioni non ci arrivano prima di "Salva". */
  config: AppConfig;
  /**
   * Store creati una volta in App, vivi anche a vista smontata. Oggetti nuovi
   * a ogni render di App (non memoizzati): il contesto cambia con loro.
   */
  wizard: WizardStore;
  detail: CampaignDetailStore;
  campaignsStore: CampaignsStore;
  memory: ViewMemory;
  domicileVerif: DomicileVerificationStore;
  enrichment: EnrichmentStore;
  settings: SettingsStore;
}

/** Dettaglio Notifica (pannello di NotificationDetailProvider). */
export interface NotificationDetailApi {
  /** Apre il pannello e carica il dettaglio del destinatario. Identità stabile. */
  openNotificationDetail(recipientId: string): void;
}

export const NotificationDetailContext = createContext<NotificationDetailApi | null>(null);

export function useNotificationDetail(): NotificationDetailApi {
  const ctx = useContext(NotificationDetailContext);
  if (!ctx) throw new Error('useNotificationDetail() fuori da <NotificationDetailProvider>');
  return ctx;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp() fuori da <AppContext>');
  return ctx;
}
