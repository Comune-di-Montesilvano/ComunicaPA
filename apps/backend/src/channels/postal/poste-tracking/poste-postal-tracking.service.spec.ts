import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConflictException, BadRequestException } from '@nestjs/common';
import { PostePostalTrackingService, POSTE_TRACKABLE_SERVICE_SQL, isPosteLetterCode, latestPosteLetterCode } from './poste-postal-tracking.service.js';
import { PosteTrackingError } from './poste-tracking-mapping.util.js';
import type { PostalPosteTracking } from '../../../entities/postal-poste-tracking.entity.js';

const DELIVERED = { esitoRicerca: '3', stato: '5', flagRitorno: false, tipoProdotto: 'RACC', movements: [{ at: '2026-09-04T08:06:00.000Z', luogo: 'SVIZZERA', statoLavorazione: 'con successo in data', box: '5', flagRitorno: false }], raw: {} };
const RETURNED = { esitoRicerca: '3', stato: '5', flagRitorno: true, tipoProdotto: 'MARKET', movements: [{ at: '2026-08-20T09:00:00.000Z', luogo: 'PESCARA', statoLavorazione: 'restituita', box: '5', flagRitorno: true }], raw: {} };
const NOT_FOUND = { esitoRicerca: '1', stato: '1', flagRitorno: false, tipoProdotto: null, movements: [], raw: {} };
const BLOCKED = () => new PosteTrackingError('HTTP 400 da Poste', 'blocked');

function row(partial: Partial<PostalPosteTracking> = {}): PostalPosteTracking {
  return { id: 't1', attemptId: 'a1', trackingCode: 'RN000000000IT', status: 'pending', checkCount: 0, nextCheckAt: new Date(Date.now() - 1000), lastCheckedAt: null, lastError: null, posteStato: null, posteEsitoRicerca: null, posteProduct: null, deliveredAt: null, outcomeAt: null, trackingUntil: new Date(Date.now() + 30 * 86_400_000), movements: null, lastResponse: null, createdAt: new Date(), updatedAt: new Date(), ...partial } as PostalPosteTracking;
}

describe('PostePostalTrackingService', () => {
  let service: PostePostalTrackingService;
  let store: Map<string, PostalPosteTracking>;
  let campaignRows: PostalPosteTracking[];
  let repo: any;
  let attemptRepo: any;
  let recipientRepo: any;
  let client: { track: ReturnType<typeof vi.fn> };
  let settingsValues: Record<string, unknown>;
  let sleep: ReturnType<typeof vi.fn>;
  let providers: any;

  function add(...rows: PostalPosteTracking[]) {
    for (const r of rows) store.set(r.id, r);
  }

  // Simula la query "prossimo dovuto" del DB: pending, next_check_at scaduto.
  function dueQb() {
    const qb: any = {};
    for (const m of ['innerJoin', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'take', 'limit']) qb[m] = vi.fn().mockReturnValue(qb);
    qb.getOne = vi.fn(async () => [...store.values()].find((r) => r.status === 'pending' && r.nextCheckAt && r.nextCheckAt.getTime() <= Date.now()) ?? null);
    qb.getMany = vi.fn(async () => campaignRows);
    return qb;
  }

  beforeEach(() => {
    store = new Map();
    campaignRows = [];
    repo = {
      query: vi.fn().mockResolvedValue([]),
      find: vi.fn().mockResolvedValue([]),
      save: vi.fn(async (r) => { store.set(r.id, r); return r; }),
      create: vi.fn((r) => ({ ...row({ id: 'new' }), ...r })),
      findOneBy: vi.fn(async (w: any) => (w.id ? store.get(w.id) : [...store.values()].find((r) => r.attemptId === w.attemptId && (w.trackingCode === undefined || r.trackingCode === w.trackingCode))) ?? null),
      createQueryBuilder: vi.fn(() => dueQb()),
    };
    attemptRepo = { findOne: vi.fn() };
    recipientRepo = { findOne: vi.fn() };
    client = { track: vi.fn() };
    settingsValues = { 'postalPosteTracking.enabled': true, 'postalPosteTracking.intervalSeconds': 15, 'postalPosteTracking.cooldownMinutes': 30, 'postalPosteTracking.staleDays': 30 };
    const settings = { get: vi.fn(async (k: string) => settingsValues[k]) };
    providers = { getActive: vi.fn().mockResolvedValue({ mittente: { citta: 'MONTESILVANO' } }) };
    service = new PostePostalTrackingService(repo, attemptRepo, recipientRepo, client as any, settings as any, providers as any);
    sleep = vi.fn().mockResolvedValue(undefined);
    (service as any).sleep = sleep;
  });

  describe('backfill', () => {
    it('INSERT idempotente solo su ultimo attempt NonConsegnato con codice', async () => {
      repo.query.mockResolvedValue([{ id: 'x' }, { id: 'y' }]);
      expect(await service.backfill()).toBe(2);
      const sql = repo.query.mock.calls[0][0] as string;
      expect(sql).toContain("COALESCE(na.sent_at, na.created_at) + interval '90 days'");
      expect(sql).toContain("COALESCE(na.sent_at, na.created_at) > now() - interval '90 days'");
      expect(sql).toContain('ON CONFLICT (attempt_id, tracking_code) DO NOTHING');
      expect(sql).toContain("na.postal_status = 'NonConsegnato'");
      // Anche invii fermi: GlobalCom non consegnato e senza aggiornamenti da 30 giorni (Impostazioni).
      expect(sql).toContain("COALESCE(na.postal_status, '') <> 'Consegnato'");
      expect(sql).toContain("< now() - interval '30 days'");
      expect(sql).toContain('newer.attempt_number > na.attempt_number');
      expect(repo.query.mock.calls[0][1]).toEqual([]);
    });

    it('solo servizi tracciabili su Poste: posta semplice esclusa, servizio assente ammesso', async () => {
      await service.backfill();
      const sql = repo.query.mock.calls[0][0] as string;
      expect(sql).toContain('JOIN campaigns c ON c.id = r.campaign_id');
      expect(sql).toContain(POSTE_TRACKABLE_SERVICE_SQL);
    });

    it('ristretto alla campagna quando passato', async () => {
      await service.backfill('c1');
      expect(repo.query.mock.calls[0][0]).toContain('r.campaign_id = $1');
      expect(repo.query.mock.calls[0][1]).toEqual(['c1']);
    });
  });

  describe('backfillSend (raccomandate SEND)', () => {
    it('solo SEND in consegna con codice raccomandata dalla timeline PN; codice nuovo (secondo tentativo) = riga nuova, la vecchia resta', async () => {
      repo.query.mockResolvedValueOnce([{ id: 'x' }]).mockResolvedValue([]);
      expect(await service.backfillSend()).toBe(1);
      const sql = repo.query.mock.calls[0][0] as string;
      expect(sql).toContain("na.channel_type = 'SEND'");
      expect(sql).toContain("na.send_status = 'DELIVERING'");
      expect(sql).toContain("e->>'registeredLetterCode'");
      expect(sql).toContain("ORDER BY e->>'at' DESC");
      expect(sql).toContain('ON CONFLICT (attempt_id, tracking_code) DO NOTHING');
      expect(sql).not.toContain('DO UPDATE');
    });

    it('raccomandata del tentativo precedente fuori dalla coda giornaliera, esito conservato', async () => {
      await service.backfillSend();
      const sql = repo.query.mock.calls[1][0] as string;
      expect(sql).toContain("CASE WHEN t.status = 'pending' THEN 'gave_up' ELSE t.status END, next_check_at = NULL");
      expect(sql).toContain('n.attempt_id = t.attempt_id AND n.created_at > t.created_at');
    });

    it('chiude le righe SEND quando PN non è più in consegna e Poste è già stato interrogato dopo il cambio stato', async () => {
      await service.backfillSend();
      const sql = repo.query.mock.calls[2][0] as string;
      expect(sql).toContain("SET status = 'gave_up', next_check_at = NULL");
      expect(sql).toContain("COALESCE(na.send_status, '') <> 'DELIVERING'");
      expect(sql).toContain('t.last_checked_at >= COALESCE(na.send_status_updated_at, na.created_at)');
    });

    it('soglia dalle Impostazioni, 15 giorni se assente o non valida', async () => {
      await service.backfillSend();
      expect(repo.query.mock.calls[0][0]).toContain("now() - interval '15 days'");
      settingsValues['postalPosteTracking.sendStaleDays'] = 20;
      repo.query.mockClear();
      await service.backfillSend();
      expect(repo.query.mock.calls[0][0]).toContain("now() - interval '20 days'");
      settingsValues['postalPosteTracking.sendStaleDays'] = "1 day'; --";
      repo.query.mockClear();
      await service.backfillSend();
      expect(repo.query.mock.calls[0][0]).toContain("now() - interval '15 days'");
    });

    it('tick: inserisce anche le SEND', async () => {
      await service.tick();
      expect(repo.query.mock.calls.some((c: any[]) => String(c[0]).includes("na.send_status = 'DELIVERING'"))).toBe(true);
    });

    it('SEND: ritorno mai dedotto dalla città del mittente GlobalCom (il plico torna a PN)', async () => {
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'SEND', recipient: { campaign: { channelConfig: {} } } });
      const ctx = await (service as any).deliveryContextFor(row());
      expect(ctx.senderCity).toBeNull();
      expect(providers.getActive).not.toHaveBeenCalled();
    });
  });

  describe('checkOne', () => {
    it('delivered: finale, data consegna e data esito, check_count++ (cron)', async () => {
      client.track.mockResolvedValue(DELIVERED);
      const r = row();
      expect(await service.checkOne(r, 'cron')).toBe('delivered');
      expect(r.checkCount).toBe(1);
      expect(r.nextCheckAt).toBeNull();
      expect(r.deliveredAt?.toISOString()).toBe('2026-09-04T08:06:00.000Z');
      expect(r.outcomeAt?.toISOString()).toBe('2026-09-04T08:06:00.000Z');
    });

    it('returned: data esito valorizzata, data consegna no', async () => {
      client.track.mockResolvedValue(RETURNED);
      const r = row();
      expect(await service.checkOne(r, 'cron')).toBe('returned');
      expect(r.outcomeAt?.toISOString()).toBe('2026-08-20T09:00:00.000Z');
      expect(r.deliveredAt).toBeNull();
    });

    it('pending (cron): prossimo controllo tra un giorno', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const r = row({ checkCount: 3 });
      const before = Date.now();
      expect(await service.checkOne(r, 'cron')).toBe('pending');
      expect(r.checkCount).toBe(4);
      expect(r.nextCheckAt!.getTime()).toBeGreaterThanOrEqual(before + 86_400_000 - 1000);
    });

    it('finestra di 90 giorni dalla notifica scaduta: gave_up senza chiamare Poste', async () => {
      const r = row({ checkCount: 3, trackingUntil: new Date(Date.now() - 1000) });
      expect(await service.checkOne(r, 'cron')).toBe('gave_up');
      expect(client.track).not.toHaveBeenCalled();
      expect(r.nextCheckAt).toBeNull();
    });

    it('molti controlli ma finestra ancora aperta: resta pending (non conta le risposte)', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const r = row({ checkCount: 200 });
      expect(await service.checkOne(r, 'cron')).toBe('pending');
    });

    it('ultimo controllo utile: se il prossimo cadrebbe oltre la finestra → gave_up', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const r = row({ trackingUntil: new Date(Date.now() + 3 * 3_600_000) });
      expect(await service.checkOne(r, 'cron')).toBe('gave_up');
      expect(client.track).toHaveBeenCalledTimes(1);
    });

    it('manuale oltre la finestra: chiama comunque Poste (tasto sempre disponibile)', async () => {
      client.track.mockResolvedValue(DELIVERED);
      const r = row({ status: 'gave_up', nextCheckAt: null, trackingUntil: new Date(Date.now() - 86_400_000) });
      expect(await service.checkOne(r, 'manual')).toBe('delivered');
    });

    it('errore di rete: non consuma controllo, rimanda di un giorno', async () => {
      client.track.mockRejectedValue(new PosteTrackingError('HTTP 503 da Poste', 'http'));
      const r = row({ checkCount: 5 });
      expect(await service.checkOne(r, 'cron')).toBe('error');
      expect(r.checkCount).toBe(5);
      expect(r.lastError).toBe('HTTP 503 da Poste');
      expect(r.nextCheckAt!.getTime()).toBeGreaterThan(Date.now());
    });

    it('bloccato (4xx) o pagina HTML: non consuma controllo e NON sposta il prossimo controllo', async () => {
      for (const [i, err] of [BLOCKED(), new PosteTrackingError('Risposta Poste non JSON', 'invalid_body')].entries()) {
        client.track.mockRejectedValueOnce(err);
        const next = new Date(Date.now() - 5000);
        const r = row({ id: `b${i}`, checkCount: 2, nextCheckAt: next });
        expect(await service.checkOne(r, 'cron')).toBe('blocked');
        expect(r.checkCount).toBe(2);
        expect(r.nextCheckAt!.getTime()).toBe(next.getTime());
        expect(r.status).toBe('pending');
      }
    });

    it('manuale: non incrementa check_count e non sposta next_check_at', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const next = new Date('2030-01-01T00:00:00Z');
      const r = row({ checkCount: 7, nextCheckAt: next });
      expect(await service.checkOne(r, 'manual')).toBe('pending');
      expect(r.checkCount).toBe(7);
      expect(r.nextCheckAt).toBe(next);
    });

    it('riga già delivered + risposta pending: conserva movimenti, risposta e date', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const movements = DELIVERED.movements;
      const lastResponse = { esitoRicerca: '3', stato: '5' };
      const r = row({ status: 'delivered', deliveredAt: new Date('2026-09-04T08:06:00Z'), outcomeAt: new Date('2026-09-04T08:06:00Z'), movements, lastResponse, posteStato: '5', nextCheckAt: null });
      expect(await service.checkOne(r, 'manual')).toBe('delivered');
      expect(r.movements).toBe(movements);
      expect(r.lastResponse).toBe(lastResponse);
      expect(r.outcomeAt?.toISOString()).toBe('2026-09-04T08:06:00.000Z');
    });

    it('ricarica la riga prima di applicare l\'esito: snapshot vecchio non riporta indietro un delivered', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      add(row({ id: 't9', status: 'delivered', checkCount: 4, nextCheckAt: null }));
      const stale = row({ id: 't9', status: 'pending', checkCount: 4 });
      expect(await service.checkOne(stale, 'cron')).toBe('delivered');
      expect(stale.checkCount).toBe(4);
    });
  });

  describe('ritorno al mittente senza flagRitorno', () => {
    const AT_SENDER = { esitoRicerca: '3', stato: '5', flagRitorno: false, tipoProdotto: 'Raccomandata internazionale', movements: [{ at: '2026-08-27T12:03:31.000Z', luogo: 'MONTESILVANO (PE)', statoLavorazione: 'con successo in data', box: '5', flagRitorno: false }], raw: {} };

    it('consegna nella città del mittente per destinatario estero → returned, niente data di consegna', async () => {
      (service as any).deliveryContextFor = vi.fn().mockResolvedValue({ recipientForeign: true, recipientCity: 'GRAZ', senderCity: 'MONTESILVANO' });
      client.track.mockResolvedValue(AT_SENDER);
      const r = row();
      expect(await service.checkOne(r, 'cron')).toBe('returned');
      expect(r.deliveredAt).toBeNull();
      expect(r.outcomeAt?.toISOString()).toBe('2026-08-27T12:03:31.000Z');
    });

    it('riesame righe già delivered dai movimenti salvati, senza chiamare Poste', async () => {
      const wrong = row({ id: 'w1', status: 'delivered', deliveredAt: new Date('2026-08-27T12:03:31Z'), outcomeAt: new Date('2026-08-27T12:03:31Z'), movements: AT_SENDER.movements, nextCheckAt: null });
      const right = row({ id: 'k1', status: 'delivered', movements: [{ at: '2026-09-04T08:06:00.000Z', luogo: 'SVIZZERA', statoLavorazione: 'con successo in data', box: '5', flagRitorno: false }], nextCheckAt: null });
      repo.find = vi.fn().mockResolvedValue([wrong, right]);
      (service as any).deliveryContextFor = vi.fn().mockResolvedValue({ recipientForeign: true, recipientCity: 'GRAZ', senderCity: 'MONTESILVANO' });
      expect(await service.reclassifyDeliveredToSender()).toBe(1);
      expect(wrong.status).toBe('returned');
      expect(wrong.deliveredAt).toBeNull();
      expect(right.status).toBe('delivered');
      expect(client.track).not.toHaveBeenCalled();
    });
  });

  describe('riverifica righe consegnate valutate su dati ridotti', () => {
    it('riverifica con esito restituita → returned', async () => {
      client.track.mockResolvedValue(RETURNED);
      const r = row({ status: 'delivered', deliveredAt: new Date('2026-08-03T09:12:00Z'), nextCheckAt: new Date(Date.now() - 1000) });
      expect(await service.checkOne(r, 'cron')).toBe('returned');
      expect(r.deliveredAt).toBeNull();
      expect(r.nextCheckAt).toBeNull();
    });

    it('riverifica senza esito nuovo: resta consegnata e non viene ripescata', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const movements = DELIVERED.movements;
      const r = row({ status: 'delivered', movements, nextCheckAt: new Date(Date.now() - 1000) });
      expect(await service.checkOne(r, 'cron')).toBe('delivered');
      expect(r.movements).toBe(movements);
      expect(r.nextCheckAt).toBeNull();
    });
  });

  describe('max una chiamata ogni 23 ore per notifica', () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

    it('manuale: controllata con successo 2 ore fa → skipped, nessuna chiamata, riga invariata', async () => {
      const r = row({ lastCheckedAt: hoursAgo(2), lastError: null, checkCount: 3 });
      expect(await service.checkOne(r, 'manual')).toBe('skipped');
      expect(client.track).not.toHaveBeenCalled();
      expect(r.checkCount).toBe(3);
    });

    it('ultimo tentativo fallito (blocco/rete) → si può riprovare subito', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const r = row({ lastCheckedAt: hoursAgo(1), lastError: 'HTTP 400 da Poste' });
      expect(await service.checkOne(r, 'manual')).toBe('pending');
      expect(client.track).toHaveBeenCalledTimes(1);
    });

    it('oltre 23 ore → chiama Poste', async () => {
      client.track.mockResolvedValue(NOT_FOUND);
      const r = row({ lastCheckedAt: hoursAgo(23.1), lastError: null });
      expect(await service.checkOne(r, 'cron')).toBe('pending');
      expect(client.track).toHaveBeenCalledTimes(1);
    });

    it('cron: giorno già controllato a mano → nessuna chiamata, giorno contato, prossimo controllo a 24 ore dall\'ultimo', async () => {
      const last = hoursAgo(3);
      const r = row({ lastCheckedAt: last, lastError: null, checkCount: 4 });
      expect(await service.checkOne(r, 'cron')).toBe('skipped');
      expect(client.track).not.toHaveBeenCalled();
      expect(r.checkCount).toBe(5);
      expect(r.nextCheckAt!.getTime()).toBe(last.getTime() + 86_400_000);
      expect(repo.save).toHaveBeenCalledWith(r);
    });

    it('cron: skip con finestra che si chiude prima del prossimo controllo → gave_up', async () => {
      const r = row({ lastCheckedAt: hoursAgo(3), lastError: null, trackingUntil: new Date(Date.now() + 3_600_000) });
      expect(await service.checkOne(r, 'cron')).toBe('skipped');
      expect(r.status).toBe('gave_up');
      expect(r.nextCheckAt).toBeNull();
    });

    it('tick: una riga saltata non viene ripescata all\'infinito e non consuma la pausa', async () => {
      add(row({ id: 't1', lastCheckedAt: hoursAgo(2), lastError: null }), row({ id: 't2' }));
      client.track.mockResolvedValue(NOT_FOUND);
      await service.tick();
      expect(client.track).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    it('run di campagna: le controllate nelle ultime 23 ore sono conteggiate come saltate', async () => {
      campaignRows = [row({ id: 'c-1', lastCheckedAt: hoursAgo(1), lastError: null }), row({ id: 'c-2' })];
      add(...campaignRows);
      client.track.mockResolvedValue(NOT_FOUND);
      await service.startCampaignRun('c1');
      await vi.waitFor(() => expect(service.getCampaignRun('c1').running).toBe(false));
      expect(client.track).toHaveBeenCalledTimes(1);
      expect(service.getCampaignRun('c1')).toMatchObject({ done: 2, skipped: 1 });
    });

    it('tasto notifica: restituisce l\'esito della verifica (skipped) senza chiamare Poste', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1' });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'POSTAL', postalStatus: 'NonConsegnato', postalAcceptanceId: 'RN000000000IT' });
      add(row({ id: 't1', attemptId: 'a1', lastCheckedAt: hoursAgo(2), lastError: null }));
      const { row: r, result } = await service.checkRecipientNow('c1', 'r1');
      expect(result).toBe('skipped');
      expect(r.id).toBe('t1');
      expect(client.track).not.toHaveBeenCalled();
    });
  });

  describe('priorità della coda', () => {
    function orderSql(qb: any): string {
      return [qb.orderBy, qb.addOrderBy].flatMap((f: any) => f.mock.calls.map((c: any[]) => c.join(' '))).join(' | ');
    }

    it('dovuti del giorno: prima i mai controllati su Poste, poi i controllati più vecchi; LIMIT semplice, mai take()', async () => {
      add(row({ id: 't1' }));
      client.track.mockResolvedValue(NOT_FOUND);
      await service.tick();
      const qb = repo.createQueryBuilder.mock.results[0].value;
      const order = orderSql(qb);
      expect(order.indexOf('poste_esito_ricerca IS NULL')).toBeGreaterThanOrEqual(0);
      expect(order.indexOf('poste_esito_ricerca IS NULL')).toBeLessThan(order.indexOf('t.last_checked_at'));
      expect(order).toContain('NULLS FIRST');
      expect(qb.limit).toHaveBeenCalledWith(1);
      expect(qb.take).not.toHaveBeenCalled();
    });

    it('cron: esclude le righe di posta semplice già in coda', async () => {
      add(row({ id: 't1' }));
      client.track.mockResolvedValue(NOT_FOUND);
      await service.tick();
      const qb = repo.createQueryBuilder.mock.results[0].value;
      expect(qb.where.mock.calls[0][0]).toContain(POSTE_TRACKABLE_SERVICE_SQL);
    });

    it('run di campagna: esclude le righe di posta semplice', async () => {
      campaignRows = [];
      await service.startCampaignRun('c1');
      const qb = repo.createQueryBuilder.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith(POSTE_TRACKABLE_SERVICE_SQL);
    });

    it('run di campagna: stesso ordinamento', async () => {
      campaignRows = [];
      await service.startCampaignRun('c1');
      const qb = repo.createQueryBuilder.mock.results[0].value;
      const order = orderSql(qb);
      expect(order.indexOf('poste_esito_ricerca IS NULL')).toBeGreaterThanOrEqual(0);
      expect(order.indexOf('poste_esito_ricerca IS NULL')).toBeLessThan(order.indexOf('t.last_checked_at'));
    });
  });

  describe('tick (coda a goccia)', () => {
    it('kill-switch: nessuna chiamata se disattivato', async () => {
      settingsValues['postalPosteTracking.enabled'] = false;
      add(row());
      await service.tick();
      expect(repo.query).not.toHaveBeenCalled();
      expect(client.track).not.toHaveBeenCalled();
    });

    it('smaltisce i dovuti uno alla volta con la pausa da Impostazioni (+ variazione)', async () => {
      add(row({ id: 't1' }), row({ id: 't2' }), row({ id: 't3' }));
      client.track.mockResolvedValue(NOT_FOUND);
      await service.tick();
      expect(client.track).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
      for (const [ms] of sleep.mock.calls) {
        expect(ms).toBeGreaterThanOrEqual(15_000);
        expect(ms).toBeLessThanOrEqual(15_000 * 1.3);
      }
      const qb = repo.createQueryBuilder.mock.results[0].value;
      const where = [qb.where, qb.andWhere].flatMap((f: any) => f.mock.calls.map((c: any[]) => c[0])).join(' ');
      expect(where).toContain("COALESCE(a.postal_status, '') <> 'Consegnato'");
      expect(where).toContain('t.next_check_at <= now()');
      // Anche le righe già consegnate rimesse in coda per la riverifica (dati completi).
      expect(where).toContain("t.status IN ('pending', 'delivered')");
    });

    it('due blocchi consecutivi: pausa di 30 minuti, nessun altro controllo fino alla ripresa', async () => {
      add(row({ id: 't1' }), row({ id: 't2' }));
      client.track.mockRejectedValue(BLOCKED());
      const before = Date.now();
      await service.tick();
      expect(client.track).toHaveBeenCalledTimes(2);
      const until = service.getBlockedUntil();
      expect(until!.getTime()).toBeGreaterThanOrEqual(before + 30 * 60_000 - 1000);
      expect([...store.values()].every((r) => r.status === 'pending' && r.checkCount === 0)).toBe(true);

      client.track.mockClear();
      await service.tick();
      expect(client.track).not.toHaveBeenCalled();
    });

    it('ricontrollo di una raccomandata senza esito ogni recheckDays giorni (default 1)', async () => {
      add(row({ id: 't1' }));
      client.track.mockResolvedValue(NOT_FOUND);
      const before = Date.now();
      await service.tick();
      expect(store.get('t1')!.nextCheckAt!.getTime() - before).toBeGreaterThanOrEqual(86_400_000 - 1000);
      expect(store.get('t1')!.nextCheckAt!.getTime() - before).toBeLessThan(86_400_000 + 60_000);

      settingsValues['postalPosteTracking.recheckDays'] = 3;
      add(row({ id: 't2' }));
      const t0 = Date.now();
      await service.tick();
      const next = store.get('t2')!.nextCheckAt!.getTime();
      expect(next).toBeGreaterThanOrEqual(t0 + 3 * 86_400_000 - 1000);
      expect(next).toBeLessThan(Date.now() + 3 * 86_400_000 + 1000);
    });

    it('a fine pausa il giro riparte subito, senza aspettare il cron dei 5 minuti', async () => {
      add(row({ id: 't1' }), row({ id: 't2' }));
      const timers: Array<{ fn: () => void; ms: number }> = [];
      (service as any).setResumeTimer = (fn: () => void, ms: number) => { timers.push({ fn, ms }); return 0; };
      client.track.mockRejectedValue(BLOCKED());
      await service.tick();
      expect(timers).toHaveLength(1);
      expect(timers[0]!.ms).toBe(30 * 60_000 + 1000);

      // Pausa scaduta: il timer lancia il giro, che riprende i controlli.
      (service as any).blockedUntil = new Date(Date.now() - 1);
      client.track.mockReset().mockResolvedValue(NOT_FOUND);
      timers[0]!.fn();
      await vi.waitFor(() => expect(client.track).toHaveBeenCalledTimes(2));
    });

    it('pausa raddoppia a ogni nuovo blocco fino a 4 ore, si azzera al primo successo', async () => {
      add(row({ id: 't1' }));
      client.track.mockRejectedValue(BLOCKED());
      const pauses: number[] = [];
      for (let i = 0; i < 5; i++) {
        (service as any).blockedUntil = null;
        const t0 = Date.now();
        await service.tick();
        pauses.push(Math.round((service.getBlockedUntil()!.getTime() - t0) / 60_000));
      }
      expect(pauses).toEqual([30, 60, 120, 240, 240]);

      (service as any).blockedUntil = null;
      client.track.mockResolvedValue(NOT_FOUND);
      await service.tick();
      store.get('t1')!.nextCheckAt = new Date(Date.now() - 1000);
      store.get('t1')!.lastCheckedAt = new Date(Date.now() - 24 * 3_600_000);
      (service as any).blockedUntil = null;
      client.track.mockRejectedValue(BLOCKED());
      const t0 = Date.now();
      await service.tick();
      expect(Math.round((service.getBlockedUntil()!.getTime() - t0) / 60_000)).toBe(30);
    });

    it('un blocco isolato seguito da successo non mette in pausa', async () => {
      add(row({ id: 't1' }), row({ id: 't2' }));
      client.track.mockRejectedValueOnce(BLOCKED()).mockResolvedValue(NOT_FOUND);
      await service.tick();
      expect(service.getBlockedUntil()).toBeNull();
      expect([...store.values()].every((r) => r.checkCount === 1)).toBe(true);
    });

    it('5 errori di rete consecutivi fermano il giro senza pausa', async () => {
      for (let i = 0; i < 8; i++) add(row({ id: `t${i}` }));
      client.track.mockRejectedValue(new PosteTrackingError('x', 'network'));
      await service.tick();
      expect(client.track).toHaveBeenCalledTimes(5);
      expect(service.getBlockedUntil()).toBeNull();
    });

    it('non rientrante: un tick durante un giro in corso non parte', async () => {
      add(row({ id: 't1' }));
      let release!: () => void;
      client.track.mockReturnValue(new Promise((res) => { release = () => res(NOT_FOUND); }));
      const first = service.tick();
      await vi.waitFor(() => expect(client.track).toHaveBeenCalledTimes(1));
      await service.tick();
      expect(client.track).toHaveBeenCalledTimes(1);
      release();
      await first;
    });
  });

  describe('salute della coda (tab Motori)', () => {
    it('conteggi per stato, dovuti adesso, pausa e ultimo giro', async () => {
      repo.query.mockResolvedValueOnce([
        { status: 'pending', n: 120 },
        { status: 'delivered', n: 7 },
        { status: 'returned', n: 3 },
        { status: 'gave_up', n: 2 },
      ]).mockResolvedValueOnce([{ due: 40 }]);
      (service as any).blockedUntil = new Date(Date.now() + 600_000);
      const h = await service.getQueueHealth();
      // «Da controllare adesso» con gli stessi filtri del giro, non tutte le pending scadute.
      const dueSql: string = repo.query.mock.calls[1][0];
      expect(dueSql).toContain("COALESCE(a.postal_status, '') <> 'Consegnato'");
      expect(dueSql).toContain(POSTE_TRACKABLE_SERVICE_SQL);
      expect(dueSql).toContain("a.send_status = 'DELIVERING'");
      expect(h).toMatchObject({ enabled: true, pending: 120, dueNow: 40, delivered: 7, returned: 3, gaveUp: 2, processing: false, intervalSeconds: 15, activeCampaignRuns: 0 });
      expect(h.blockedUntil).not.toBeNull();
      expect(h.lastTickAt).toBeNull();
    });

    it('ultimo giro registrato dopo un tick', async () => {
      add(row({ id: 't1' }));
      client.track.mockResolvedValue(NOT_FOUND);
      await service.tick();
      repo.query.mockResolvedValue([]);
      const h = await service.getQueueHealth();
      expect(h.lastTickAt).not.toBeNull();
      expect(h.lastTickChecks).toBe(1);
    });
  });

  describe('raccomandate SEND: solo codici in formato Poste', () => {
    it('12 cifre e S10 internazionale sì, altri vettori no', () => {
      expect(isPosteLetterCode('698140532848')).toBe(true);
      expect(isPosteLetterCode('RR123456789IT')).toBe(true);
      expect(isPosteLetterCode('PSTAQ777950RR1270658')).toBe(false);
      expect(isPosteLetterCode('1234567890')).toBe(false);
      expect(isPosteLetterCode(null)).toBe(false);
    });

    it('ultimo codice Poste della timeline, ignorando gli altri vettori', () => {
      expect(latestPosteLetterCode([
        { at: '2026-10-01T10:00:00Z', registeredLetterCode: '698139000001' },
        { at: '2026-10-20T10:00:00Z', registeredLetterCode: '698139000002' },
        { at: '2026-10-25T10:00:00Z', registeredLetterCode: 'PSTAQ777950RR1270658' },
      ])).toBe('698139000002');
      expect(latestPosteLetterCode(null)).toBeNull();
    });

    it('backfillSend filtra il formato in SQL e chiude le righe SEND già in coda con codice non Poste', async () => {
      await service.backfillSend();
      expect(repo.query.mock.calls[0][0]).toContain("~ '^[0-9]{12}$'");
      const sweep = repo.query.mock.calls[3][0] as string;
      expect(sweep).toContain("SET status = 'gave_up'");
      expect(sweep).toContain("AND NOT (t.tracking_code ~ '^[0-9]{12}$'");
    });

    it('tasto notifica SEND: crea la riga col codice Poste e chiama Poste', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelType: 'SEND', channelConfig: {} } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a9', channelType: 'SEND', sentAt: new Date(), createdAt: new Date(), sendTimeline: [{ category: 'SEND_ANALOG_PROGRESS', at: '2026-11-04T12:00:00Z', registeredLetterCode: '698140532848' }], recipient: { campaign: { channelConfig: {} } } });
      client.track.mockResolvedValue(NOT_FOUND);
      const { row: r } = await service.checkRecipientNow('c1', 'r1');
      expect(r.trackingCode).toBe('698140532848');
      expect(client.track).toHaveBeenCalledWith('698140532848');
    });

    it('tasto notifica SEND senza raccomandata Poste: errore chiaro, nessuna chiamata', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelType: 'SEND', channelConfig: {} } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a9', channelType: 'SEND', sendTimeline: [{ category: 'SEND_ANALOG_PROGRESS', at: '2026-11-04T12:00:00Z', registeredLetterCode: 'PSTAQ777950RR1270658' }] });
      await expect(service.checkRecipientNow('c1', 'r1')).rejects.toThrow(BadRequestException);
      expect(client.track).not.toHaveBeenCalled();
    });

    it('tasto notifica SEND, secondo tentativo: riga nuova per il codice nuovo, la vecchia resta intatta', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelType: 'SEND', channelConfig: {} } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'SEND', sendStatus: 'DELIVERING', sentAt: new Date(), createdAt: new Date(), sendTimeline: [
        { category: 'SEND_ANALOG_PROGRESS', at: '2026-10-01T12:00:00Z', registeredLetterCode: '698140000001' },
        { category: 'SEND_ANALOG_PROGRESS', at: '2026-11-04T12:00:00Z', registeredLetterCode: '698140000002' },
      ], recipient: { campaign: { channelConfig: {} } } });
      const old = row({ id: 't1', attemptId: 'a1', trackingCode: '698140000001', lastCheckedAt: new Date(Date.now() - 2 * 3_600_000), movements: [{ at: 'x', luogo: 'BOLOGNA', statoLavorazione: '', box: '2', flagRitorno: false }] });
      add(old);
      client.track.mockResolvedValue(NOT_FOUND);
      const { row: r } = await service.checkRecipientNow('c1', 'r1');
      expect(r.trackingCode).toBe('698140000002');
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ trackingCode: '698140000002', nextCheckAt: expect.any(Date) }));
      expect(client.track).toHaveBeenCalledWith('698140000002');
      expect(old.trackingCode).toBe('698140000001');
      expect(old.movements).toHaveLength(1);
    });

    it('tasto notifica SEND su una raccomandata precedente: controlla quella, fuori dalla coda giornaliera', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelType: 'SEND', channelConfig: {} } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'SEND', sendStatus: 'DELIVERING', sentAt: new Date(), createdAt: new Date(), sendTimeline: [
        { category: 'SEND_ANALOG_PROGRESS', at: '2026-10-01T12:00:00Z', registeredLetterCode: '698140000001' },
        { category: 'SEND_ANALOG_PROGRESS', at: '2026-11-04T12:00:00Z', registeredLetterCode: '698140000002' },
      ] });
      client.track.mockResolvedValue(NOT_FOUND);
      const { row: r } = await service.checkRecipientNow('c1', 'r1', '698140000001');
      expect(r.trackingCode).toBe('698140000001');
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ trackingCode: '698140000001', nextCheckAt: null }));
      expect(client.track).toHaveBeenCalledWith('698140000001');
    });

    it('tasto notifica SEND con codice estraneo alla notifica: 400, nessuna chiamata', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelType: 'SEND', channelConfig: {} } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'SEND', sendTimeline: [{ category: 'SEND_ANALOG_PROGRESS', at: '2026-11-04T12:00:00Z', registeredLetterCode: '698140000002' }] });
      await expect(service.checkRecipientNow('c1', 'r1', '698149999999')).rejects.toThrow(BadRequestException);
      expect(client.track).not.toHaveBeenCalled();
    });
  });

  describe('checkRecipientNow', () => {
    it('crea la riga al volo se manca e controlla subito', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1' });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'POSTAL', postalStatus: 'NonConsegnato', postalAcceptanceId: 'RN000000000IT', sentAt: new Date('2026-07-29T18:05:03Z'), createdAt: new Date('2026-07-29T18:00:00Z') });
      client.track.mockResolvedValue(DELIVERED);
      const { row: r, result } = await service.checkRecipientNow('c1', 'r1');
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 'a1', trackingCode: 'RN000000000IT', status: 'pending', trackingUntil: new Date('2026-10-27T18:05:03Z') }));
      expect(r.status).toBe('delivered');
      expect(result).toBe('delivered');
    });

    it('posta semplice: rifiuta senza creare righe né chiamare Poste', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelConfig: { postalServiceType: 'LetteraContest4' } } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'POSTAL', postalStatus: 'NonConsegnato', postalAcceptanceId: '1000000000', sentAt: new Date(), createdAt: new Date() });
      await expect(service.checkRecipientNow('c1', 'r1')).rejects.toThrow(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
      expect(client.track).not.toHaveBeenCalled();
    });

    it('invio fermo (GlobalCom Confermato) senza riga: la crea e controlla', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1' });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'POSTAL', postalStatus: 'Confermato', postalAcceptanceId: 'RN000000000IT', sentAt: new Date(), createdAt: new Date() });
      client.track.mockResolvedValue(DELIVERED);
      const { result } = await service.checkRecipientNow('c1', 'r1');
      expect(result).toBe('delivered');
    });

    it('soglia "fermo" da Impostazioni nel backfill', async () => {
      settingsValues['postalPosteTracking.staleDays'] = 45;
      await service.backfill();
      expect(repo.query.mock.calls[0][0]).toContain("< now() - interval '45 days'");
    });

    it('GlobalCom già consegnato: controlla lo stesso, riga fuori dalla coda giornaliera', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1' });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'POSTAL', postalStatus: 'Consegnato', postalAcceptanceId: 'RN000000000IT', sentAt: new Date(), createdAt: new Date() });
      client.track.mockResolvedValue(DELIVERED);
      const { result } = await service.checkRecipientNow('c1', 'r1');
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 'a1', nextCheckAt: null }));
      expect(result).toBe('delivered');
    });

    it('400 se manca il codice di accettazione Poste', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1' });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'POSTAL', postalStatus: 'Consegnato', postalAcceptanceId: null });
      await expect(service.checkRecipientNow('c1', 'r1')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('SEND già in esito finale: controlla lo stesso, riga fuori dalla coda giornaliera', async () => {
      recipientRepo.findOne.mockResolvedValue({ id: 'r1', campaignId: 'c1', campaign: { channelType: 'SEND', channelConfig: {} } });
      attemptRepo.findOne.mockResolvedValue({ id: 'a1', channelType: 'SEND', sendStatus: 'EFFECTIVE_DATE', sentAt: new Date(), createdAt: new Date(), sendTimeline: [{ category: 'SEND_ANALOG_PROGRESS', at: '2026-11-04T12:00:00Z', registeredLetterCode: '698140000002' }] });
      client.track.mockResolvedValue(DELIVERED);
      const { result } = await service.checkRecipientNow('c1', 'r1');
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 'a1', trackingCode: '698140000002', nextCheckAt: null }));
      expect(result).toBe('delivered');
    });

    it('409 se disattivato o se Poste sta limitando le richieste', async () => {
      settingsValues['postalPosteTracking.enabled'] = false;
      await expect(service.checkRecipientNow('c1', 'r1')).rejects.toBeInstanceOf(ConflictException);
      settingsValues['postalPosteTracking.enabled'] = true;
      (service as any).blockedUntil = new Date(Date.now() + 60_000);
      await expect(service.checkRecipientNow('c1', 'r1')).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('run di campagna (priorità nella stessa coda)', () => {
    it('le righe della campagna passano prima dei dovuti del giorno, anche gave_up e non ancora scadute', async () => {
      const future = new Date(Date.now() + 86_400_000);
      campaignRows = [row({ id: 'c-1', nextCheckAt: future }), row({ id: 'c-2', status: 'gave_up', checkCount: 90, nextCheckAt: null })];
      add(...campaignRows, row({ id: 'daily-1' }));
      client.track.mockResolvedValueOnce(DELIVERED).mockResolvedValue(NOT_FOUND);
      expect(await service.startCampaignRun('c1')).toEqual({ total: 2 });
      await vi.waitFor(() => expect(service.getCampaignRun('c1').running).toBe(false));
      const codes = client.track.mock.calls.map((c) => c[0]);
      expect(codes).toHaveLength(3);
      expect(store.get('c-1')!.status).toBe('delivered');
      expect(store.get('daily-1')!.checkCount).toBe(1);
      expect(store.get('c-2')!.checkCount).toBe(90);
      expect(service.getCampaignRun('c1')).toMatchObject({ total: 2, done: 2, delivered: 1, remaining: 0 });
      expect(repo.query.mock.calls.some((c: any[]) => JSON.stringify(c[1]) === '["c1"]')).toBe(true);
    });

    it('in pausa per blocco: run resta attivo con blockedUntil, riprende dopo', async () => {
      campaignRows = [row({ id: 'c-1' })];
      add(...campaignRows);
      client.track.mockRejectedValue(BLOCKED());
      await service.startCampaignRun('c1');
      await vi.waitFor(() => expect(service.getCampaignRun('c1').blockedUntil).not.toBeNull());
      expect(service.getCampaignRun('c1')).toMatchObject({ running: true, done: 0, remaining: 1 });

      (service as any).blockedUntil = null;
      client.track.mockResolvedValue(DELIVERED);
      await service.tick();
      expect(service.getCampaignRun('c1')).toMatchObject({ running: false, done: 1, delivered: 1 });
    });

    it('409 se già in corso sulla stessa campagna', async () => {
      campaignRows = [row({ id: 'c-1' })];
      add(...campaignRows);
      let release!: () => void;
      client.track.mockReturnValue(new Promise((res) => { release = () => res(NOT_FOUND); }));
      await service.startCampaignRun('c1');
      await expect(service.startCampaignRun('c1')).rejects.toBeInstanceOf(ConflictException);
      release();
      await vi.waitFor(() => expect(service.getCampaignRun('c1').running).toBe(false));
    });

    it('stima tempo residuo = rimanenti × intervallo', async () => {
      campaignRows = [row({ id: 'c-1' }), row({ id: 'c-2' }), row({ id: 'c-3' })];
      add(...campaignRows);
      let release!: () => void;
      client.track.mockReturnValue(new Promise((res) => { release = () => res(NOT_FOUND); }));
      await service.startCampaignRun('c1');
      expect(service.getCampaignRun('c1')).toMatchObject({ remaining: 3, etaSeconds: 45 });
      release();
      client.track.mockResolvedValue(NOT_FOUND);
      await vi.waitFor(() => expect(service.getCampaignRun('c1').running).toBe(false));
    });

    it('stato vuoto se mai lanciato', () => {
      expect(service.getCampaignRun('zzz')).toMatchObject({ running: false, total: 0, startedAt: null, blockedUntil: null });
    });
  });
});
