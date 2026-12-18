import { describe, it, expect } from 'vitest';
import { routeToPath, pathToRoute, isCanonicalPath, isPlainClick, documentTitle, settingsTabOf, VIEW_TITLES, ADMIN_ONLY_VIEWS, type Route } from '../src/routes';

const ID = '3f2b8c1e-5a6d-4e7f-9a0b-1c2d3e4f5a6b';

describe('routes', () => {
  it.each<[Route, string]>([
    [{ view: 'dashboard' }, '/'],
    [{ view: 'invio-massivo' }, '/campagne'],
    [{ view: 'campaign-detail', campaignId: ID }, `/campagne/${ID}`],
    [{ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' }, '/campagne/nuova'],
    [{ view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' }, '/campagne/nuova/singolo'],
    [{ view: 'invio-massivo-wizard', draftId: ID }, `/campagne/${ID}/bozza`],
    [{ view: 'statistiche' }, '/statistiche'], [{ view: 'notifiche-ricerca' }, '/notifiche'],
    [{ view: 'cerca-domicilio' }, '/domicili/cerca'], [{ view: 'verifica-domicili' }, '/domicili/verifica'],
    [{ view: 'template-dashboard' }, '/template'], [{ view: 'audit-logs' }, '/audit'],
    [{ view: 'arricchimento' }, '/arricchimento'], [{ view: 'ricerca-iun-send' }, '/send/iun'],
    [{ view: 'impostazioni', settingsTab: null }, '/impostazioni'],
    [{ view: 'impostazioni', settingsTab: 'smtp' }, '/impostazioni/smtp'],
    [{ view: 'guida', guidaAnchor: null }, '/aiuto'],
    [{ view: 'guida', guidaAnchor: 'gestire-i-template' }, '/aiuto#gestire-i-template'],
    [{ view: 'reinvio-esito', resendJobId: ID }, `/reinvio/${ID}`],
  ])('andata e ritorno %j <-> %s', (route, path) => {
    expect(routeToPath(route)).toBe(path);
    const [p, h] = path.split('#');
    expect(pathToRoute(p, h ? `#${h}` : '')).toEqual(route);
  });
  it('id codificati nel percorso', () => {
    expect(routeToPath({ view: 'campaign-detail', campaignId: 'a/b?c' })).toBe('/campagne/a%2Fb%3Fc');
    expect(routeToPath({ view: 'invio-massivo-wizard', draftId: 'a/b' })).toBe('/campagne/a%2Fb/bozza');
    expect(routeToPath({ view: 'reinvio-esito', resendJobId: 'x#y' })).toBe('/reinvio/x%23y');
  });
  it('isCanonicalPath', () => {
    expect(isCanonicalPath('/impostazioni/xyz', '')).toBe(false);
    expect(isCanonicalPath('/campagne/', '')).toBe(false);
    expect(isCanonicalPath('/foo', '')).toBe(false);
    expect(isCanonicalPath('/impostazioni/smtp', '')).toBe(true);
    expect(isCanonicalPath(`/campagne/${ID}`, '')).toBe(true);
    // la Guida tiene l'ancora com'è (link del Markdown): mai riscritta
    expect(isCanonicalPath('/aiuto', '#date%20e%20termini')).toBe(true);
  });
  it('slash finale ignorato', () => expect(pathToRoute('/campagne/')).toEqual({ view: 'invio-massivo' }));
  it('UUID non valido -> null', () => {
    expect(pathToRoute('/campagne/abc')).toBeNull();
    expect(pathToRoute('/campagne/abc/bozza')).toBeNull();
    expect(pathToRoute('/reinvio/123')).toBeNull();
  });
  it('nuova non e un id', () => expect(pathToRoute('/campagne/nuova')).toMatchObject({ draftId: null }));
  it('tab non valido o personalizzazione -> impostazioni canonico', () => {
    expect(pathToRoute('/impostazioni/xyz')).toEqual({ view: 'impostazioni', settingsTab: null });
    expect(pathToRoute('/impostazioni/personalizzazione')).toEqual({ view: 'impostazioni', settingsTab: null });
  });
  it('/guida non e la vista Guida', () => expect(pathToRoute('/guida')).toBeNull());
  it('sconosciuto -> null', () => expect(pathToRoute('/foo/bar')).toBeNull());
  it('ancora codificata', () => expect(pathToRoute('/aiuto', '#date%20e%20termini')).toEqual({ view: 'guida', guidaAnchor: 'date e termini' }));
  it('isPlainClick', () => {
    const base = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
    expect(isPlainClick(base)).toBe(true);
    for (const k of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey', 'defaultPrevented'] as const) expect(isPlainClick({ ...base, [k]: true })).toBe(false);
    expect(isPlainClick({ ...base, button: 1 })).toBe(false);
  });
  it('VIEW_TITLES copre ogni vista, ADMIN_ONLY solo impostazioni', () => {
    expect(Object.keys(VIEW_TITLES)).toHaveLength(15);
    expect([...ADMIN_ONLY_VIEWS]).toEqual(['impostazioni']);
  });
  it('documentTitle: vista, ente, prodotto', () => {
    expect(documentTitle('statistiche', { ente: 'Comune di Esempio' })).toBe('Statistiche — Comune di Esempio — ComunicaPA Admin');
    expect(documentTitle('dashboard', { ente: null })).toBe('Dashboard — ComunicaPA Admin');
    expect(documentTitle('dashboard', { ente: '  ' })).toBe('Dashboard — ComunicaPA Admin');
  });
  it('documentTitle: dettaglio con nome campagna, altrimenti titolo di vista', () => {
    expect(documentTitle('campaign-detail', { ente: 'Ente', campaignName: 'TARI 2026' })).toBe('TARI 2026 — Ente — ComunicaPA Admin');
    expect(documentTitle('campaign-detail', { ente: 'Ente', campaignName: null })).toBe('Dettaglio campagna — Ente — ComunicaPA Admin');
    expect(documentTitle('statistiche', { ente: 'Ente', campaignName: 'TARI 2026' })).toBe('Statistiche — Ente — ComunicaPA Admin');
  });
  it('settingsTabOf: tab della route Impostazioni, personalizzazione altrove o senza tab', () => {
    expect(settingsTabOf({ view: 'impostazioni', settingsTab: 'smtp' })).toBe('smtp');
    expect(settingsTabOf({ view: 'impostazioni', settingsTab: null })).toBe('personalizzazione');
    expect(settingsTabOf({ view: 'dashboard' })).toBe('personalizzazione');
    expect(settingsTabOf({ view: 'campaign-detail', campaignId: ID })).toBe('personalizzazione');
  });
});
