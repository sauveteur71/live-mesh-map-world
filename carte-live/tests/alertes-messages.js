// Essais de la détection des messages « alerte » : node --test tests/alertes-messages.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { creerAlertesMessages, estAlerteMessage, premierMot, MARQUEUR } = require('../src/alertes-messages');

test('marqueur explicite 🆘 en tête : toujours une alerte', () => {
  const r = estAlerteMessage({ texte: '🆘 Evacuation needed' }, {});
  assert.equal(r.alerte, true);
  assert.equal(r.motif, 'marquage');
});

test('marqueur ailleurs qu’en tête : ne compte pas (évite un faux positif sur un message qui cite le symbole)', () => {
  const r = estAlerteMessage({ texte: 'saw this 🆘 on a sign' }, {});
  assert.equal(r.alerte, false);
});

test('canal dédié : tout message de ce canal est une alerte, même sans mot-clé', () => {
  const r = estAlerteMessage({ texte: 'hello everyone', canal: 'Alert' }, { canauxDedies: ['Alert'] });
  assert.equal(r.alerte, true);
  assert.equal(r.motif, 'canal');
});

test('canal dédié : comparaison insensible à la casse', () => {
  const r = estAlerteMessage({ texte: 'test', canal: 'ALERT' }, { canauxDedies: ['Alert'] });
  assert.equal(r.alerte, true);
});

test('mot-clé en premier mot, sans accent ni majuscule', () => {
  assert.equal(estAlerteMessage({ texte: 'EMERGENCY on the main road' }, { motsCles: ['emergency'] }).alerte, true);
  assert.equal(estAlerteMessage({ texte: 'Évacuation ongoing in the north sector' }, { motsCles: ['evacuation'] }).alerte, true);
});

test('mot-clé au milieu de la phrase : ne déclenche pas (évite de noyer les messages ordinaires)', () => {
  const r = estAlerteMessage({ texte: 'no emergency here, all is fine' }, { motsCles: ['emergency'] });
  assert.equal(r.alerte, false);
});

test('message vide ou sans texte : jamais une alerte', () => {
  assert.equal(estAlerteMessage({ texte: '' }, {}).alerte, false);
  assert.equal(estAlerteMessage({}, {}).alerte, false);
});

test('premierMot ignore le marqueur explicite', () => {
  assert.equal(premierMot(MARQUEUR + ' Help needed'), 'help');
});

test('réglages persistés : lus, modifiés, repris après redémarrage', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'alertes-messages-essai-'));
  const config = { fichierBase: path.join(dossier, 'carte-live.db') };
  const a1 = creerAlertesMessages({ config });
  assert.deepEqual(a1.lire().motsCles, ['sos', 'emergency', 'help', 'danger', 'evacuate', 'mayday']);
  a1.enregistrer({ motsCles: ['sos', 'mayday'], canauxDedies: ['Alert', 'Urgent'] });
  assert.equal(a1.estAlerte({ texte: 'mayday here' }).alerte, true);

  // Nouvelle instance (redémarrage) : les réglages enregistrés sont repris
  const a2 = creerAlertesMessages({ config });
  assert.deepEqual(a2.lire().motsCles, ['sos', 'mayday']);
  assert.deepEqual(a2.lire().canauxDedies, ['Alert', 'Urgent']);
});

test('réglages invalides refusés proprement', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'alertes-messages-essai2-'));
  const a = creerAlertesMessages({ config: { fichierBase: path.join(dossier, 'carte-live.db') } });
  assert.throws(() => a.enregistrer({ motsCles: 'sos' }), /liste attendue/);
  assert.throws(() => a.enregistrer({ canauxDedies: 'Alert' }), /liste attendue/);
});
