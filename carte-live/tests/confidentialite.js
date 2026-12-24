// Vie privée (src/confidentialite.js) : ce qu'un visiteur sans compte peut voir. node --test tests/confidentialite.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { creerStockage } = require('../src/base');
const { creerReseau } = require('../src/reseau');
const { decoderMessage, preparerCanaux, types } = require('../src/decodeur');

const GW = 0x11111111, REFUS = 0x22222222, ACCORD = 0x33333333, ANCIEN = 0x44444444, RELAIS = 0x55555555, TOIT = 0x66666666;
const id = (n) => '!' + n.toString(16);
let idPaquet = 1000;

function preparer(conf = {}) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'confidentialite-'));
  const s = creerStockage(path.join(dossier, 't.db'));
  const config = {
    seuils: { actifMinutes: 60, inactifHeures: 6, muetMinutes: 240 }, noeudsSurveilles: [], canauxTexte: [], retentionJours: 7, lienDistanceMaxKm: 120, precisionPublique: 2,
    confidentialite: { affichageMqtt: 'refus-masques', positionsExactes: 'relais', ...conf },
  };
  const reseau = creerReseau(s, config);
  const canaux = preparerCanaux([{ nom: 'LongFast', cle: 'AQ==' }]);
  const recevoir = (de, portnum, payload, okMqtt) => {
    const decoded = { portnum, payload, ...(okMqtt === undefined ? {} : { bitfield: okMqtt ? 1 : 0 }) };
    const trame = types.ServiceEnvelope.encode({ packet: { from: de, to: 0xffffffff, id: ++idPaquet, decoded, hopStart: 3, hopLimit: 3 }, channelId: 'LongFast', gatewayId: id(GW) }).finish();
    const evt = decoderMessage(`msh/EU_868/2/e/LongFast/${id(GW)}`, Buffer.from(trame), canaux);
    return { evt, sortie: reseau.integrer(evt) };
  };
  const position = (de, okMqtt) => recevoir(de, 3, types.Position.encode({ latitudeI: 451234567, longitudeI: 39876543 }).finish(), okMqtt);
  const role = (num, r) => s.db.prepare('UPDATE noeuds SET role = ? WHERE num = ?').run(r, num);
  return { s, config, reseau, recevoir, position, role, c: reseau.confidentialite };
}

test('le drapeau « OK to MQTT » est lu : accord, refus, ou inconnu s’il n’est pas envoyé', () => {
  const { position } = preparer();
  assert.equal(position(ACCORD, true).evt.okMqtt, true);
  assert.equal(position(REFUS, false).evt.okMqtt, false);
  assert.equal(position(ANCIEN).evt.okMqtt, null);
});

test('par défaut : un nœud qui refuse disparaît du public ; accord et firmware ancien restent visibles', () => {
  const { position, reseau, c } = preparer();
  position(ACCORD, true); position(REFUS, false); position(ANCIEN);
  assert.equal(c.estMasque(REFUS), true);
  assert.equal(c.estMasque(id(REFUS)), true);
  assert.equal(c.estMasque(ACCORD), false);
  assert.equal(c.estMasque(ANCIEN), false);
  const pub = reseau.noeudsDepuis(0, false), membre = reseau.noeudsDepuis(0, true);
  assert.ok(!pub.noeuds.some((n) => n.num === REFUS));
  assert.ok(pub.supprimes.includes(REFUS), 'une carte publique déjà ouverte retire le nœud');
  assert.ok(membre.noeuds.some((n) => n.num === REFUS), 'les comptes voient tout le réseau');
});

test('accord-seulement suit la règle du firmware (drapeau absent = pas d’accord) ; tous n’en masque aucun', () => {
  const a = preparer({ affichageMqtt: 'accord-seulement' });
  a.position(ACCORD, true); a.position(ANCIEN);
  assert.equal(a.c.estMasque(ANCIEN), true);
  assert.equal(a.c.estMasque(ACCORD), false);
  const t = preparer({ affichageMqtt: 'tous' });
  t.position(REFUS, false);
  assert.equal(t.c.estMasque(REFUS), false);
});

test('changement d’avis du propriétaire : pris en compte au paquet suivant', () => {
  const { position, c } = preparer();
  position(REFUS, true); assert.equal(c.estMasque(REFUS), false);
  position(REFUS, false); assert.equal(c.estMasque(REFUS), true);
  position(REFUS, true); assert.equal(c.estMasque(REFUS), false);
});

test('sorties publiques : paquets, liens, chemins, contenus et réceptions ne citent plus le nœud masqué', () => {
  const { position, c } = preparer();
  position(ACCORD, true); position(REFUS, false);
  const r = c.pourPublic({
    paquets: [{ de: REFUS, port: 'texte' }, { de: ACCORD, vers: REFUS, passerelle: REFUS, contenu: JSON.stringify({ neighbors: [{ nodeId: REFUS }] }) }],
    liens: [{ a: ACCORD, b: REFUS }, { a: ACCORD, b: GW }],
    receptions: [{ passerelle: REFUS, snr: 3 }, { passerelle: GW, snr: 4 }],
    aller: [ACCORD, REFUS, GW], parNum: { [REFUS]: 1, [ACCORD]: 2 },
  });
  assert.deepEqual(r.paquets, [{ de: ACCORD, vers: null, passerelle: null, contenu: null }]);
  assert.deepEqual(r.liens, [{ a: ACCORD, b: GW }]);
  assert.deepEqual(r.receptions, [{ passerelle: GW, snr: 4 }]);
  assert.deepEqual(r.aller, [ACCORD, 0xffffffff, GW], 'la place dans le chemin est gardée');
  assert.deepEqual(r.parNum, { [ACCORD]: 2 });
  assert.equal(c.pourPublic({ de: REFUS }), undefined);
  assert.ok(!JSON.stringify(r).includes(String(REFUS)));
});

test('une adresse publique qui vise un nœud masqué est refusée', () => {
  const { position, c } = preparer();
  position(REFUS, false); position(ACCORD, true);
  assert.equal(c.viseMasque({ path: `/api/noeuds/${REFUS}`, query: {} }), true);
  assert.equal(c.viseMasque({ path: '/api/signal', query: { de: String(REFUS) } }), true);
  assert.equal(c.viseMasque({ path: `/api/noeuds/${ACCORD}`, query: {} }), false);
});

test('position exacte au public : relais seulement ; base de toit et passerelle arrondies', () => {
  const { position, role, reseau, s, c } = preparer();
  position(RELAIS, true); position(TOIT, true); position(GW, true);
  role(RELAIS, 'ROUTER'); role(TOIT, 'CLIENT_BASE'); role(GW, 'CLIENT'); c.oublierCache();
  const vue = (n, membre) => reseau.vueNoeud(s.q.noeud.get(n), membre);
  assert.equal(vue(RELAIS, false).lat, 45.1234567);
  assert.equal(vue(TOIT, false).lat, 45.12);
  assert.equal(vue(TOIT, false).positionExacte, false);
  assert.equal(vue(GW, false).lat, 45.12);
  assert.equal(vue(TOIT, true).lat, 45.1234567, 'exacte pour un compte');
  assert.equal(c.pourPublic({ num: TOIT, lat: 45.1234567, lon: 3.9876543 }).lat, 45.12, 'arrondie aussi dans les autres réponses');
  assert.equal(c.pourPublic({ num: RELAIS, lat: 45.1234567 }).lat, 45.1234567);
});

test('POSITIONS_EXACTES_PUBLIQUES : infrastructure ou aucune', () => {
  const i = preparer({ positionsExactes: 'infrastructure' });
  i.position(TOIT, true); i.role(TOIT, 'CLIENT_BASE');
  assert.equal(i.reseau.vueNoeud(i.s.q.noeud.get(TOIT), false).lat, 45.1234567);
  const a = preparer({ positionsExactes: 'aucune' });
  a.position(RELAIS, true); a.role(RELAIS, 'ROUTER');
  assert.equal(a.reseau.vueNoeud(a.s.q.noeud.get(RELAIS), false).lat, 45.12);
});

test('phrases, noms seuls et positions imbriquées : rien ne trahit un nœud masqué ni la position d’une base de toit', () => {
  const { position, role, s, c } = preparer();
  position(REFUS, false); position(TOIT, true); role(TOIT, 'CLIENT_BASE');
  s.db.prepare("UPDATE noeuds SET nom_long = 'Maison Dupont (nord)' WHERE num = ?").run(REFUS); c.oublierCache();
  const r = c.pourPublic({ num: TOIT, pos: { lat: 45.1234567, lon: 3.9876543 }, texte: 'entendu par Maison Dupont (nord) hier', noms: ['Maison Dupont (nord)', 'Autre'], relais: { 'Maison Dupont (nord)': { tension: 4 } } });
  assert.deepEqual(r.pos, { lat: 45.12, lon: 3.99 });
  assert.equal(r.texte, null);
  assert.deepEqual(r.noms, ['Autre']);
  assert.deepEqual(r.relais, {});
  assert.deepEqual(c.pourPublic({ entend: TOIT, a: { lat: 45.1234567, lon: 3.9876543 } }).a, { lat: 45.12, lon: 3.99 });
  assert.deepEqual(c.pourPublic({ centre: { lat: 45.1234567, lon: 3.9876543 } }).centre, { lat: 45.1234567, lon: 3.9876543 }, 'un lieu qui n’est pas un nœud reste exact');
});
