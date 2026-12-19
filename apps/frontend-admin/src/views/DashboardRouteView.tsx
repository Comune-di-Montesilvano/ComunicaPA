import { useEffect, useState } from 'react';
import { ApiAuthError } from '../api';
import { useApp, useNotificationDetail } from '../app-context';
import { DashboardView, type RecentCampaign } from '../components/DashboardView';
import { formatEuroCents } from '../format';
import { browserStorage, readRecent } from '../lib/local-memory';
import type { EngineStatus } from '../stores/settings';

/**
 * Dashboard: motori, utenti online e attività recenti si caricano
 * all'ingresso e ogni 5 s finché la vista resta aperta. I motori hanno un
 * caricamento proprio, separato da quello della tab Motori di Impostazioni.
 * Le campagne (alert e attività) arrivano da `campaignsStore`.
 */
export function DashboardRouteView() {
  const { token, role, username, displayName, apiFetch, navigate, config, campaignsStore, wizard } = useApp();
  const { openNotificationDetail } = useNotificationDetail();
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<{ username: string; displayName: string }[]>([]);
  const [recentActivityCampaigns, setRecentActivityCampaigns] = useState<RecentCampaign[]>([]);
  const [recentActivityLoading, setRecentActivityLoading] = useState(false);
  const [recentActivityError, setRecentActivityError] = useState<string | null>(null);
  const [engines, setEngines] = useState<EngineStatus[]>([]);
  const [sendStageCounts, setSendStageCounts] = useState<{ protocollato: number; inviato: number; fallito: number } | null>(null);

  const fetchEngines = async () => {
    if (!token) return;
    try {
      const res = await apiFetch(`/engines`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setEngines(data.engines || []);
      const stageRes = await apiFetch(`/engines/send/stage-counts`);
      if (stageRes.ok) setSendStageCounts(await stageRes.json());
    } catch {
      // errore non mostrato in dashboard (lo mostra la tab Motori): riprova al giro successivo
    }
  };

  const fetchOnlineCount = async () => {
    try {
      const res = await apiFetch('/presence/online');
      if (res.ok) {
        const data = await res.json();
        setOnlineCount(data.count);
      }
      if (role === 'admin') {
        const usersRes = await apiFetch('/presence/online-users');
        if (usersRes.ok) setOnlineUsers(await usersRes.json());
      }
    } catch {
      // silenzioso: badge informativo, mai stato di errore visibile
    }
  };

  const fetchRecentActivity = async () => {
    setRecentActivityLoading(true);
    setRecentActivityError(null);
    try {
      const res = await apiFetch('/campaigns/recent-activity');
      if (!res.ok) throw new Error('Impossibile caricare le campagne recenti.');
      setRecentActivityCampaigns(await res.json());
    } catch (err) {
      if (!(err instanceof ApiAuthError)) setRecentActivityError('Impossibile caricare le campagne recenti.');
    } finally {
      setRecentActivityLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchEngines();
    fetchOnlineCount();
    fetchRecentActivity();
    const timer = setInterval(() => {
      fetchEngines();
      fetchOnlineCount();
      fetchRecentActivity();
    }, 5000);
    return () => clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch* ricreate a ogni render: in deps rifarebbero la richiesta; il trigger è la sessione
  }, [token]);

  // Letta a ogni ingresso in dashboard: il dettaglio campagna la aggiorna.
  const [openedRecently] = useState(() => {
    const st = browserStorage();
    return st && username ? readRecent(st, username) : [];
  });

  const { wizCampaignId, wizSingleMode } = wizard;
  return (
    <DashboardView
      apiFetch={apiFetch}
      formatEuroCents={formatEuroCents}
      userName={displayName || username || ''}
      entityName={config.entityName}
      onlineCount={onlineCount}
      onlineUserNames={role === 'admin' ? onlineUsers.map((u) => u.displayName) : []}
      engines={engines}
      sendStageCounts={sendStageCounts}
      campaigns={campaignsStore.campaigns}
      recent={recentActivityCampaigns}
      recentLoading={recentActivityLoading}
      recentError={recentActivityError}
      openedRecently={openedRecently}
      onRefreshRecent={fetchRecentActivity}
      onNewCampaign={() => navigate(wizCampaignId ? { view: 'invio-massivo-wizard', draftId: wizCampaignId } : { view: 'invio-massivo-wizard', draftId: null, wizardMode: wizSingleMode ? 'singolo' : 'massivo' })}
      onSearch={() => navigate({ view: 'notifiche-ricerca' })}
      onOpenStatistics={() => navigate({ view: 'statistiche' })}
      onOpenCampaign={(id) => { navigate({ view: 'campaign-detail', campaignId: id }); }}
      onOpenEngines={() => navigate({ view: 'impostazioni', settingsTab: 'motori' })}
      onSeeAllCampaigns={() => navigate({ view: 'invio-massivo' })}
      isAdmin={role === 'admin'}
      onOpenNotification={openNotificationDetail}
    />
  );
}
