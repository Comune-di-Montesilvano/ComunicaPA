// Configurazione SALVATA letta dalle viste fuori da Impostazioni (shell,
// dashboard, wizard, dettaglio, pannello notifica, Verifica Domicili).
// Impostazioni tiene i propri moduli: qui arriva solo ciò che il backend ha
// salvato, ricaricato dopo ogni salvataggio riuscito. Le liste (server mail,
// servizi App IO, fornitori postali, template) si modificano voce per voce con
// chiamate immediate: ogni chiamata è già un salvataggio, quindi sono solo qui.

import { useCallback, useMemo, useState } from 'react';
import { ApiAuthError, type ApiFetch } from '../api';

export interface TemplateItem {
  id: string;
  type: 'MAIL' | 'APP_IO';
  name: string;
  subject: string;
  bodyHtml: string;
  bodyMarkdown: string;
  pairedTemplateId: string | null;
}

export interface IoService {
  id: string;
  nome: string;
  idService: string;
  descrizione: string;
  apiKeyPrimaria: string; // valore mascherato (••••••••) quando impostato, mai in chiaro
  apiKeySecondaria: string;
  codiceCatalogo: string;
  isDefault: boolean;
  testedAt: string | null;
}

export type MailConfigItem = {
  id: string;
  type: 'EMAIL' | 'PEC';
  name: string;
  host: string;
  port: number;
  secure: boolean;
  authEnabled: boolean;
  username: string;
  password: string;
  fromAddress: string;
  batchSize: number;
  batchIntervalSeconds: number;
  testedAt: string | null;
  active: boolean;
  isDefault: boolean;
};

export type PostalProviderItem = {
  id: string;
  type: 'GLOBALCOM';
  name: string;
  baseUrl: string;
  username: string;
  password: string;
  group: string;
  centroDiCosto: string;
  mittenteDenominazione1: string;
  mittenteIndirizzo1: string;
  mittenteCap: string;
  mittenteCitta: string;
  mittenteProvincia: string;
  enabledServiceTypes: string[];
  contratti: Array<{ codiceContratto: string; descrizione: string; tipologia: string; estero: boolean }>;
  testedAt: string | null;
  active: boolean;
};

export type SendTaxonomy = { code: string; label: string; isDefault?: boolean };

/** Valori grezzi di GET /settings (chiave registry → valore). */
export type SettingsRecord = Record<string, string | number | boolean>;

export interface AppConfig {
  entityName: string;
  subtitle: string;
  inadCheckEnabled: boolean;
  sendTaxonomies: SendTaxonomy[];
  mailConfigs: MailConfigItem[];
  ioServices: IoService[];
  ioServicesLoaded: boolean;
  postalProviders: PostalProviderItem[];
  templates: TemplateItem[];
  /** Ricarica le impostazioni salvate; restituisce i valori grezzi (null se non disponibili). */
  reloadSettings(): Promise<SettingsRecord | null>;
  reloadMailConfigs(): Promise<void>;
  reloadIoServices(): Promise<void>;
  reloadPostalProviders(): Promise<void>;
  reloadTemplates(): Promise<void>;
}

export function parseSendTaxonomies(raw: unknown): SendTaxonomy[] {
  try {
    return JSON.parse(String(raw ?? '[]'));
  } catch {
    return [];
  }
}

export function useAppConfig(apiFetch: ApiFetch, token: string | null): AppConfig {
  const [entityName, setEntityName] = useState('Ente');
  const [subtitle, setSubtitle] = useState('ComunicaPA Hub');
  const [inadCheckEnabled, setInadCheckEnabled] = useState(false);
  const [sendTaxonomies, setSendTaxonomies] = useState<SendTaxonomy[]>([]);
  const [mailConfigs, setMailConfigs] = useState<MailConfigItem[]>([]);
  const [ioServices, setIoServices] = useState<IoService[]>([]);
  const [ioServicesLoaded, setIoServicesLoaded] = useState(false);
  const [postalProviders, setPostalProviders] = useState<PostalProviderItem[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);

  const reloadSettings = useCallback(async (): Promise<SettingsRecord | null> => {
    if (!token) return null;
    try {
      const r = await apiFetch(`/settings`);
      // 401: apiFetch torna al login invece di mostrare campi vuoti
      if (!r.ok) return null;
      const s = ((await r.json()) as { settings: SettingsRecord }).settings;
      setEntityName(String(s['brand.name'] ?? ''));
      setSubtitle(String(s['brand.subtitle'] ?? ''));
      setInadCheckEnabled(Boolean(s['inad.checkEnabled']));
      setSendTaxonomies(parseSendTaxonomies(s['send.enabledTaxonomyCodes']));
      return s;
    } catch {
      // backend non raggiungibile: restano gli ultimi valori salvati
      return null;
    }
  }, [apiFetch, token]);

  const reloadMailConfigs = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch(`/mail-configs`);
      if (res.ok) {
        const data = await res.json();
        setMailConfigs(data.configs || []);
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) console.error("Errore caricamento mail-configs:", err);
    }
  }, [apiFetch, token]);

  const reloadTemplates = useCallback(async () => {
    try {
      const res = await apiFetch(`/templates`);
      const data = await res.json();
      setTemplates(data.templates || []);
    } catch (err) {
      if (!(err instanceof ApiAuthError)) throw err;
    }
  }, [apiFetch]);

  const reloadIoServices = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch('/io-services');
      if (res.ok) {
        const data = await res.json();
        setIoServices(data.configs || []);
        setIoServicesLoaded(true);
      }
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      console.error("Errore caricamento io-services:", err);
    }
  }, [apiFetch, token]);

  const reloadPostalProviders = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch(`/postal-providers`);
      if (res.ok) {
        const data = await res.json();
        setPostalProviders(data.providers || []);
      }
    } catch (err) {
      if (!(err instanceof ApiAuthError)) console.error("Errore caricamento postal-providers:", err);
    }
  }, [apiFetch, token]);

  return useMemo(() => ({
    entityName, subtitle, inadCheckEnabled, sendTaxonomies,
    mailConfigs, ioServices, ioServicesLoaded, postalProviders, templates,
    reloadSettings, reloadMailConfigs, reloadIoServices, reloadPostalProviders, reloadTemplates,
  }), [
    entityName, subtitle, inadCheckEnabled, sendTaxonomies,
    mailConfigs, ioServices, ioServicesLoaded, postalProviders, templates,
    reloadSettings, reloadMailConfigs, reloadIoServices, reloadPostalProviders, reloadTemplates,
  ]);
}
