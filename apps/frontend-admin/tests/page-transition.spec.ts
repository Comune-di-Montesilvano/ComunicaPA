import { describe, expect, it } from 'vitest';
import { shouldAnimateRoute, wizStepDirection } from '../src/lib/page-transition';
import type { Route } from '../src/routes';

const dash: Route = { view: 'dashboard' };
const list: Route = { view: 'invio-massivo' };

describe('shouldAnimateRoute', () => {
  it('cambio di vista dal menu o con Indietro/Avanti: anima', () => {
    expect(shouldAnimateRoute(dash, list, 'click')).toBe(true);
    expect(shouldAnimateRoute(list, dash, 'pop')).toBe(true);
    expect(shouldAnimateRoute(list, dash, 'auto')).toBe(true);
  });

  it('avvio, login o correzione dell\'indirizzo: mai', () => {
    expect(shouldAnimateRoute(dash, list, 'boot')).toBe(false);
  });

  it('stessa route (clic sulla voce già attiva): no', () => {
    expect(shouldAnimateRoute(list, { view: 'invio-massivo' }, 'click')).toBe(false);
  });

  it('tab delle Impostazioni e ancore della Guida: stessa pagina, no', () => {
    expect(shouldAnimateRoute(
      { view: 'impostazioni', settingsTab: null },
      { view: 'impostazioni', settingsTab: 'smtp' },
      'click',
    )).toBe(false);
    expect(shouldAnimateRoute(
      { view: 'guida', guidaAnchor: null },
      { view: 'guida', guidaAnchor: 'accesso' },
      'pop',
    )).toBe(false);
  });

  it('campagna diversa, bozza diversa o altra modalità del wizard: pagina nuova, anima', () => {
    expect(shouldAnimateRoute(
      { view: 'campaign-detail', campaignId: 'a' },
      { view: 'campaign-detail', campaignId: 'b' },
      'click',
    )).toBe(true);
    expect(shouldAnimateRoute(
      { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' },
      { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' },
      'click',
    )).toBe(true);
  });

  it('primo salvataggio della bozza (nuovo -> /bozza, stesso wizard): niente transizione di pagina', () => {
    expect(shouldAnimateRoute(
      { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'massivo' },
      { view: 'invio-massivo-wizard', draftId: 'd1' },
      'auto',
    )).toBe(false);
    // Invio manuale salvato come bozza: indirizzo riscritto con keepEpoch, stessa schermata.
    expect(shouldAnimateRoute(
      { view: 'invio-massivo-wizard', draftId: null, wizardMode: 'singolo' },
      { view: 'invio-massivo-wizard', draftId: 'd1' },
      'auto',
      { keepEpoch: true },
    )).toBe(false);
  });

  it('keepEpoch: riscrittura dell\'indirizzo sulla stessa schermata, mai', () => {
    expect(shouldAnimateRoute(dash, list, 'auto', { keepEpoch: true })).toBe(false);
  });
});

describe('wizStepDirection', () => {
  it('avanti, indietro, stesso passo', () => {
    expect(wizStepDirection(1, 2)).toBe('forward');
    expect(wizStepDirection(6, 7)).toBe('forward');
    expect(wizStepDirection(4, 1)).toBe('back');
    expect(wizStepDirection(3, 3)).toBeNull();
  });
});
