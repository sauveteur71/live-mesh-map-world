// Minimums du firmware Meshtastic (src/limites-firmware.js) : node --test tests/limites-firmware.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const L = require('../src/limites-firmware');
const { creerModeles } = require('../src/modeles');
const { construireParams } = require('../src/provisionnement');
const { racine } = require('../src/decodeur');

const ROLES = Object.keys(racine.lookupEnum('meshtastic.Config.DeviceConfig.Role').values);
const REDIFFUSIONS = Object.keys(racine.lookupEnum('meshtastic.Config.DeviceConfig.RebroadcastMode').values);
const modeles = () => creerModeles(fs.mkdtempSync(path.join(os.tmpdir(), 'limites-')), { ROLES, REDIFFUSIONS });

test('modèles intégrés : aucun intervalle sous le minimum du firmware, aucun ne choisit « OK to MQTT »', () => {
  for (const m of modeles().liste()) {
    const role = m.device.role;
    assert.ok(m.device.nodeInfoBroadcastSecs >= L.MIN_NODEINFO, m.id);
    assert.ok(m.position.positionBroadcastSecs >= L.minPosition(role), `${m.id} position`);
    assert.ok(m.telemetrie.deviceUpdateInterval >= L.minTelemetrie(role), `${m.id} télémétrie`);
    if (m.voisinage.enabled) assert.ok(m.voisinage.updateInterval >= L.MIN_VOISINAGE, `${m.id} voisinage`);
    assert.ok(!('configOkToMqtt' in m.lora), `${m.id} : accord du propriétaire`);
  }
});

test('canal par défaut : nom de preset ou vide avec la clé AQ==', () => {
  assert.equal(L.canalParDefaut('LongFast', 'AQ=='), true);
  assert.equal(L.canalParDefaut('', 'AQ=='), true);
  assert.equal(L.canalParDefaut('Fr_Balise', 'AQ=='), false);
  assert.equal(L.canalParDefaut('LongFast', '1PG7OiApB1nwvP+rz05pAQ=='), false);
  assert.equal(L.clePublique('AQ=='), true);
  assert.equal(L.clePublique('1PG7OiApB1nwvP+rz05pAQ=='), false);
});

test('ajuster : relève sur le canal public, laisse un canal privé, avertit si inconnu', () => {
  const p = { position: { positionBroadcastSecs: 900 }, telemetrie: { deviceUpdateInterval: 3600 }, voisinage: { enabled: true, transmitOverLora: true } };
  const pub = L.ajuster(p, { role: 'ROUTER', canalDefaut: true });
  assert.equal(pub.reglages.position.positionBroadcastSecs, 43200);
  assert.equal(pub.reglages.telemetrie.deviceUpdateInterval, 43200);
  assert.equal(pub.reglages.voisinage.transmitOverLora, false);
  assert.equal(pub.avis.length, 3);
  assert.equal(L.ajuster(p, { role: 'CLIENT', canalDefaut: true }).reglages.position.positionBroadcastSecs, 3600);
  assert.deepEqual(L.ajuster(p, { role: 'CLIENT', canalDefaut: false }), { reglages: p, avis: [] });
  const inconnu = L.ajuster(p, { role: 'CLIENT', canalDefaut: null });
  assert.equal(inconnu.reglages.position.positionBroadcastSecs, 900);
  assert.equal(inconnu.avis.length, 1);
  assert.equal(p.position.positionBroadcastSecs, 900, 'l’objet reçu n’est pas modifié');
  assert.equal(L.ajuster({ position: { positionBroadcastSecs: 0 } }, { canalDefaut: true }).avis.length, 0, '0 = valeur par défaut du firmware');
});

test('provisionnement : voisinage sans LoRa sur LongFast public, avec LoRa sur un canal privé', () => {
  const base = { region: 'EU_868', preset: 'LONG_FAST' };
  assert.equal(construireParams(modeles(), 'point-haut', { ...base, canal: { nom: 'LongFast', cle: 'AQ==' } }).voisinage.transmitOverLora, false);
  assert.equal(construireParams(modeles(), 'point-haut', { ...base, canal: { nom: 'Prive', cle: '1PG7OiApB1nwvP+rz05pAQ==' } }).voisinage.transmitOverLora, true);
});

test('modèle personnel : valeurs trop courtes refusées ou relevées', () => {
  const m = modeles();
  assert.throws(() => m.enregistrer({ nom: 'x', device: { nodeInfoBroadcastSecs: 600 } }, 'essai'), /hors limites/);
  assert.equal(m.enregistrer({ nom: 'x', telemetrie: { deviceUpdateInterval: 900 } }, 'essai').telemetrie.deviceUpdateInterval, 1800);
  assert.equal(m.enregistrer({ nom: 'x', device: { role: 'ROUTER' }, telemetrie: { deviceUpdateInterval: 3600 } }, 'essai').telemetrie.deviceUpdateInterval, 43200);
});
