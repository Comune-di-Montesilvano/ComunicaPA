import { describe, it, expect, vi } from 'vitest';
import { resolveNavigation, browserHistory, shouldResetWizardOnEntry, newWizardEntry, type NavContext } from '../src/navigation';

const ID = '3f2b8c1e-5a6d-4e7f-9a0b-1c2d3e4f5a6b';
const wizNew = { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' } as const;
const bozza = { view: 'invio-massivo-wizard', draftId: ID } as const;

function ctx(over: Partial<NavContext> = {}): NavContext {
  return { origin: 'click', current: { view: 'dashboard' }, role: 'admin', sendIunLookup: 'yes', wizardInMemory: null, ...over };
}

describe('resolveNavigation', () => {
  it('target null -> dashboard replace', () => expect(resolveNavigation(null, ctx())).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' }));
  it('click verso altra vista -> push, scrollTop, resetViewState', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx())).toMatchObject({ history: 'push', scrollTop: true, resetViewState: true, resetWizard: false }));
  it('pop -> none, niente reset, niente scroll', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx({ origin: 'pop' }))).toMatchObject({ history: 'none', scrollTop: false, resetViewState: false }));
  it('boot -> replace (normalizza indirizzo)', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx({ origin: 'boot', current: null })).history).toBe('replace'));
  it('stessa chiave su click -> none, niente reset', () => expect(resolveNavigation({ view: 'audit-logs' }, ctx({ current: { view: 'audit-logs' } }))).toMatchObject({ history: 'none', resetViewState: false }));
  it('operatore su impostazioni -> dashboard replace', () => expect(resolveNavigation({ view: 'impostazioni', settingsTab: null }, ctx({ role: 'user', current: { view: 'audit-logs' } }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' }));
  it('ruolo non ancora noto su impostazioni -> dashboard replace', () => expect(resolveNavigation({ view: 'impostazioni', settingsTab: null }, ctx({ role: null, current: { view: 'audit-logs' } }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' }));
  it('admin su impostazioni -> consentito', () => expect(resolveNavigation({ view: 'impostazioni', settingsTab: null }, ctx()).route.view).toBe('impostazioni'));
  it('IUN unknown resta, no -> dashboard replace', () => {
    expect(resolveNavigation({ view: 'ricerca-iun-send' }, ctx({ sendIunLookup: 'unknown' })).route.view).toBe('ricerca-iun-send');
    expect(resolveNavigation({ view: 'ricerca-iun-send' }, ctx({ sendIunLookup: 'no', current: { view: 'audit-logs' } }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' });
  });
  it('dentro il wizard verso bozza -> replace (primo salvataggio, gruppo)', () => expect(resolveNavigation(bozza, ctx({ origin: 'auto', current: wizNew })).history).toBe('replace'));
  it('da lista verso bozza (Riprendi) -> push', () => expect(resolveNavigation(bozza, ctx({ current: { view: 'invio-massivo' } })).history).toBe('push'));
  it('leave-wizard (lancio riuscito, annulla) -> replace', () => expect(resolveNavigation({ view: 'dashboard' }, ctx({ origin: 'auto', intent: 'leave-wizard', current: bozza })).history).toBe('replace'));
  it('redirect -> replace senza reset né scroll', () => expect(resolveNavigation({ view: 'invio-massivo' }, ctx({ origin: 'auto', intent: 'redirect', current: { view: 'campaign-detail', campaignId: ID } }))).toMatchObject({ history: 'replace', resetViewState: false, scrollTop: false }));
  it('new-wizard da menu -> resetWizard', () => expect(resolveNavigation(wizNew, ctx({ intent: 'new-wizard' })).resetWizard).toBe(true));
  it('new-wizard con stessa chiave -> history none ma resetWizard', () => expect(resolveNavigation(wizNew, ctx({ intent: 'new-wizard', current: wizNew }))).toMatchObject({ history: 'none', resetWizard: true }));
  it('click new-wizard da bozza verso nuova -> replace, scroll e reset', () => expect(resolveNavigation(wizNew, ctx({ intent: 'new-wizard', current: bozza }))).toMatchObject({ history: 'replace', scrollTop: true, resetViewState: true, resetWizard: true }));
  it('wizard -> wizard auto -> replace passivo, nessun reset né scroll', () => expect(resolveNavigation(bozza, ctx({ origin: 'auto', current: wizNew }))).toMatchObject({ history: 'replace', resetWizard: false, scrollTop: false, resetViewState: false }));
  it('duplicate -> nuova senza reset', () => expect(resolveNavigation(wizNew, ctx({ intent: 'duplicate' })).resetWizard).toBe(false));
  it('pop su nuova con wizard non salvato stessa modalità -> nessun reset', () => expect(resolveNavigation(wizNew, ctx({ origin: 'pop', wizardInMemory: { mode: 'massivo', campaignId: null } })).resetWizard).toBe(false));
  it('leave-wizard -> nessun reset del wizard, scroll e reset di vista', () => expect(resolveNavigation({ view: 'invio-massivo' }, ctx({ origin: 'auto', intent: 'leave-wizard', current: bozza }))).toMatchObject({ history: 'replace', resetWizard: false, scrollTop: true, resetViewState: true }));
  it('pop su nuova con bozza già salvata in memoria -> reset', () => expect(resolveNavigation(wizNew, ctx({ origin: 'pop', current: { view: 'invio-massivo' }, wizardInMemory: { mode: 'massivo', campaignId: ID } }))).toMatchObject({ history: 'none', resetWizard: true }));
  it('guardie anche su boot e pop -> dashboard replace', () => {
    expect(resolveNavigation({ view: 'impostazioni', settingsTab: null }, ctx({ origin: 'boot', role: 'user', current: { view: 'impostazioni', settingsTab: null } }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' });
    expect(resolveNavigation({ view: 'ricerca-iun-send' }, ctx({ origin: 'pop', sendIunLookup: 'no', current: { view: 'audit-logs' } }))).toMatchObject({ route: { view: 'dashboard' }, history: 'replace' });
  });
  it('guardia già sulla dashboard -> nessun replace inutile', () => expect(resolveNavigation({ view: 'impostazioni', settingsTab: null }, ctx({ role: 'user' }))).toMatchObject({ route: { view: 'dashboard' }, history: 'none' }));
  it('auto fuori dal wizard -> push', () => expect(resolveNavigation({ view: 'campaign-detail', campaignId: ID }, ctx({ origin: 'auto', current: { view: 'invio-massivo' } })).history).toBe('push'));
  it('redirect verso la voce appena lasciata con push -> back (niente voce doppia)', () => {
    const detail = { view: 'campaign-detail', campaignId: ID } as const;
    expect(resolveNavigation({ view: 'invio-massivo' }, ctx({ origin: 'auto', intent: 'redirect', current: detail, lastPush: { from: '/campagne', to: `/campagne/${ID}` } }))).toMatchObject({ route: { view: 'invio-massivo' }, history: 'back', scrollTop: false, resetViewState: false });
  });
  it('redirect altrove o senza push pendente -> replace', () => {
    const detail = { view: 'campaign-detail', campaignId: ID } as const;
    expect(resolveNavigation({ view: 'invio-massivo' }, ctx({ origin: 'auto', intent: 'redirect', current: detail, lastPush: null })).history).toBe('replace');
    expect(resolveNavigation({ view: 'invio-massivo' }, ctx({ origin: 'auto', intent: 'redirect', current: detail, lastPush: { from: '/', to: `/campagne/${ID}` } })).history).toBe('replace');
    expect(resolveNavigation(detail, ctx({ origin: 'auto', intent: 'redirect', current: bozza, lastPush: { from: `/campagne/${ID}`, to: '/campagne' } })).history).toBe('replace');
  });
  it('guardia dopo un push dalla dashboard -> back', () => expect(resolveNavigation({ view: 'ricerca-iun-send' }, ctx({ origin: 'auto', intent: 'redirect', sendIunLookup: 'no', current: { view: 'ricerca-iun-send' }, lastPush: { from: '/', to: '/send/iun' } }))).toMatchObject({ route: { view: 'dashboard' }, history: 'back' }));
  it('pop su nuova senza wizard in memoria o altra modalità -> reset', () => {
    expect(resolveNavigation(wizNew, ctx({ origin: 'pop' })).resetWizard).toBe(true);
    expect(resolveNavigation(wizNew, ctx({ origin: 'pop', wizardInMemory: { mode: 'singolo', campaignId: null } })).resetWizard).toBe(true);
  });
});

describe('browserHistory', () => {
  it('con finto window: push/replace/current/onPop', () => {
    const listeners = new Map<string, () => void>();
    const win = {
      history: { pushState: vi.fn(), replaceState: vi.fn(), back: vi.fn() },
      location: { pathname: '/aiuto', hash: '#ancora' },
      addEventListener: vi.fn((t: string, cb: () => void) => { listeners.set(t, cb); }),
      removeEventListener: vi.fn((t: string, cb: () => void) => { if (listeners.get(t) === cb) listeners.delete(t); }),
    };
    const port = browserHistory(win as unknown as Window);
    port.push('/campagne');
    expect(win.history.pushState).toHaveBeenCalledWith(null, '', '/campagne');
    port.replace('/statistiche');
    expect(win.history.replaceState).toHaveBeenCalledWith(null, '', '/statistiche');
    expect(port.current()).toEqual({ pathname: '/aiuto', hash: '#ancora' });
    port.back();
    expect(win.history.back).toHaveBeenCalledTimes(1);

    const cb = vi.fn();
    const off = port.onPop(cb);
    expect(win.addEventListener).toHaveBeenCalledWith('popstate', expect.any(Function));
    listeners.get('popstate')!();
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    const registered = win.addEventListener.mock.calls[0][1];
    expect(win.removeEventListener).toHaveBeenCalledWith('popstate', registered);
    expect(listeners.has('popstate')).toBe(false);
  });
});

describe('shouldResetWizardOnEntry', () => {
  it('nessun wizard in memoria -> reset', () => expect(shouldResetWizardOnEntry('massivo', null)).toBe(true));
  it('wizard mai salvato della stessa modalità -> resta', () => expect(shouldResetWizardOnEntry('massivo', { mode: 'massivo', campaignId: null })).toBe(false));
  it('wizard mai salvato di altra modalità -> reset', () => expect(shouldResetWizardOnEntry('singolo', { mode: 'massivo', campaignId: null })).toBe(true));
  it('bozza salvata in memoria -> reset', () => expect(shouldResetWizardOnEntry('massivo', { mode: 'massivo', campaignId: ID })).toBe(true));
  it('stessa regola di resolveNavigation su pop verso nuova', () => {
    const mem = { mode: 'massivo' as const, campaignId: null };
    expect(resolveNavigation(wizNew, ctx({ origin: 'pop', wizardInMemory: mem })).resetWizard).toBe(shouldResetWizardOnEntry('massivo', mem));
    const saved = { mode: 'massivo' as const, campaignId: ID };
    expect(resolveNavigation(wizNew, ctx({ origin: 'pop', wizardInMemory: saved })).resetWizard).toBe(shouldResetWizardOnEntry('massivo', saved));
  });
});

describe('newWizardEntry', () => {
  it('wizard mai salvato della stessa modalità -> keep', () => expect(newWizardEntry('massivo', { mode: 'massivo', campaignId: null }, null)).toBe('keep'));
  it('nessun wizard o altra modalità -> reset', () => {
    expect(newWizardEntry('massivo', null, null)).toBe('reset');
    expect(newWizardEntry('singolo', { mode: 'massivo', campaignId: null }, null)).toBe('reset');
  });
  it('bozza salvata dopo che l\'operatore ha lasciato /campagne/nuova -> resume', () => expect(newWizardEntry('massivo', { mode: 'massivo', campaignId: ID }, ID)).toBe('resume'));
  it('bozza salvata qualunque (Riprendi) -> reset', () => expect(newWizardEntry('massivo', { mode: 'massivo', campaignId: ID }, null)).toBe('reset'));
  it('altra modalità anche se salvata uscendo -> reset', () => expect(newWizardEntry('singolo', { mode: 'massivo', campaignId: ID }, ID)).toBe('reset'));
});
