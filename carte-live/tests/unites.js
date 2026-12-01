// Tests du réglage d'unités métrique/impérial (public/unites.js) : node --test tests/unites.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../public/unites.js');

test('conversion km → mi : facteur exact 0,621371', () => {
  assert.equal(U.MI_PAR_KM, 0.621371);
  assert.equal(U.distanceValeur(10, 'imperial', 6), 6.21371);
  assert.equal(U.distanceValeur(10, 'metric', 6), 10);
});

test('conversion °C → °F : formule exacte F = C × 9/5 + 32', () => {
  assert.equal(U.formatTemperature(0, 'imperial'), '32°F');
  assert.equal(U.formatTemperature(100, 'imperial'), '212°F');
  assert.equal(U.formatTemperature(21, 'imperial'), `${Math.round(21 * 9 / 5 + 32)}°F`);
  assert.equal(U.formatTemperature(21, 'metric'), '21°C');
});

test('formatTemperature : valeur manquante ou invalide → tiret, jamais d’exception', () => {
  assert.equal(U.formatTemperature(null, 'metric'), '–');
  assert.equal(U.formatTemperature(undefined, 'imperial'), '–');
  assert.equal(U.formatTemperature(NaN, 'metric'), '–');
});

test('formatDistance : unité métrique (m sous le km, km au-dessus)', () => {
  assert.equal(U.formatDistance(850, 'metric'), '850 m');
  assert.equal(U.formatDistance(3200, 'metric'), '3.2 km');
  assert.equal(U.formatDistance(3200, 'metric', { decimalesKm: 2 }), '3.20 km');
});

test('formatDistance : unité impériale (ft sous le mile, mi au-dessus), même valeur brute en mètres', () => {
  // 1609.344 m = 1 mile tout rond
  const r = U.formatDistance(1609.344, 'imperial');
  assert.equal(r, '1.0 mi');
  assert.equal(U.formatDistance(100, 'imperial'), `${Math.round(100 * U.FT_PAR_M)} ft`);
});

test('formatAltitude : mètres en métrique, pieds (facteur 3,28084) en impérial', () => {
  assert.equal(U.formatAltitude(100, 'metric'), '100 m');
  assert.equal(U.formatAltitude(100, 'imperial'), `${Math.round(100 * U.FT_PAR_M)} ft`);
  assert.equal(U.FT_PAR_M, 3.28084);
});

test('unitesParDefaut : anglais des États-Unis (en-US) exactement → impérial', () => {
  assert.equal(U.unitesParDefaut('en-US'), 'imperial');
});

test('unitesParDefaut : tout le reste (y compris un anglais non-US) → métrique', () => {
  for (const langue of ['fr-FR', 'en-GB', 'en-CA', 'en-AU', 'de-DE', 'en', '']) {
    assert.equal(U.unitesParDefaut(langue), 'metric', `attendu métrique pour ${JSON.stringify(langue)}`);
  }
});

test('choixInitial : sans valeur mémorisée, suit la langue du navigateur (mock de navigator.language)', () => {
  assert.equal(U.choixInitial(null, 'en-US'), 'imperial');
  assert.equal(U.choixInitial(null, 'fr-FR'), 'metric');
});

test('choixInitial : persistance — une valeur déjà mémorisée l’emporte toujours sur la langue du navigateur', () => {
  // Modélise la lecture de localStorage (carte_live_unites) : le choix d'un visiteur précédent n'est jamais
  // écrasé par la détection automatique, même si la langue du navigateur suggérerait l'autre unité.
  assert.equal(U.choixInitial('imperial', 'fr-FR'), 'imperial');
  assert.equal(U.choixInitial('metric', 'en-US'), 'metric');
});

test('choixInitial : valeur mémorisée invalide ou absente → retombe sur la détection par langue', () => {
  assert.equal(U.choixInitial('autre-chose', 'en-US'), 'imperial');
  assert.equal(U.choixInitial(undefined, 'en-US'), 'imperial');
});
