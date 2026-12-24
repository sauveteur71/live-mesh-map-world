'use strict';
// Limites imposées par le firmware Meshtastic (src/mesh/Default.h, NodeDB.cpp, AdminModule.cpp et
// NeighborInfoModule.cpp, version 2.8.4) : la carte ne propose ni n'envoie de valeur que le nœud relèverait en silence.
const JOUR = 86400;
const MIN_NODEINFO = 3600; // toujours appliqué, 0 compris
const MIN_VOISINAGE = 4 * 3600; // toujours appliqué
const MIN_REPONSE_POSITION_MIN = 3; // un nœud ne répond pas deux fois à une demande de position en moins de 3 min
const PRECISION_MAX_PUBLIQUE = 15; // bits, sur un canal dont la clé est publique (maille d'environ 700 m)

const ROUTEURS = new Set(['ROUTER', 'ROUTER_LATE']);
const estRouteur = (role) => ROUTEURS.has(role);
// Appliqués seulement si le nœud utilise un canal par défaut (nom du preset et clé AQ==)
const minTelemetrie = (role) => (estRouteur(role) ? JOUR / 2 : 1800);
const minPosition = (role) => (estRouteur(role) ? JOUR / 2 : 3600);

const NOMS_PRESETS = new Set(['LongFast', 'LongSlow', 'LongMod', 'LongTurbo', 'VLongSlow', 'MediumSlow', 'MediumFast', 'MediumTurbo', 'ShortSlow', 'ShortFast', 'ShortTurbo']);
const octets = (cle) => (cle == null ? Buffer.alloc(0) : Buffer.isBuffer(cle) || cle instanceof Uint8Array ? Buffer.from(cle) : Buffer.from(String(cle), 'base64'));
// Clé lisible par tous : absente, ou raccourci d'un octet (AQ== et ses variantes)
const clePublique = (cle) => octets(cle).length <= 1;
const canalParDefaut = (nom, cle) => { const o = octets(cle); return o.length === 1 && o[0] === 1 && (!String(nom || '').trim() || NOMS_PRESETS.has(String(nom).trim())); };

/**
 * Relève les valeurs que le firmware refuserait. contexte : { role, canalDefaut } ; canalDefaut vaut true, false, ou
 * null si les canaux du nœud ne sont pas connus (la valeur est alors gardée, avec un avertissement).
 * Retourne { reglages, avis } sans modifier l'objet reçu.
 */
function ajuster(p, { role = null, canalDefaut = null } = {}) {
  const r = { ...p }, avis = [];
  const relever = (section, champ, min, quoi) => {
    const v = r[section] && r[section][champ];
    if (v == null || v === 0 || v >= min) return;
    if (canalDefaut === false) return;
    if (canalDefaut === null) { avis.push(`${quoi} : sur le canal public par défaut, le firmware impose au moins ${min} s`); return; }
    r[section] = { ...r[section], [champ]: min };
    avis.push(`${quoi} : ${v} s relevé à ${min} s (minimum du firmware sur le canal public par défaut)`);
  };
  relever('position', 'positionBroadcastSecs', minPosition(role), 'position');
  relever('telemetrie', 'deviceUpdateInterval', minTelemetrie(role), 'télémétrie');
  if (canalDefaut === true && r.voisinage && r.voisinage.transmitOverLora) {
    r.voisinage = { ...r.voisinage, transmitOverLora: false };
    avis.push('voisinage : pas d’envoi sur LoRa, le firmware le bloque sur le canal public par défaut');
  }
  return { reglages: r, avis };
}

module.exports = { MIN_NODEINFO, MIN_VOISINAGE, MIN_REPONSE_POSITION_MIN, PRECISION_MAX_PUBLIQUE, minTelemetrie, minPosition, clePublique, canalParDefaut, ajuster };
