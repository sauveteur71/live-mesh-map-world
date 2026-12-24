'use strict';
// Ce qu'un visiteur sans compte a le droit de voir (nœuds Meshtastic).
//
// 1. Accord du propriétaire : le firmware (2.5 et plus) joint à chaque paquet le drapeau « OK to MQTT »
//    (bit 0 de Data.bitfield). S'il est à 0, le propriétaire refuse que ses paquets sortent du réseau radio : le nœud
//    reste visible des comptes de la carte, mais disparaît de tout ce qui est public (carte, API, exports, flux).
//    AFFICHAGE_PUBLIC_MQTT = refus-masques (défaut) | accord-seulement | tous
//      refus-masques    : masque les nœuds qui refusent ; un nœud ancien, qui n'envoie pas le drapeau, reste visible
//      accord-seulement : règle du firmware pour les brokers publics (drapeau absent = pas d'accord)
//      tous             : aucun filtre (réseau privé dont tous les propriétaires sont d'accord)
// 2. Position : exacte au public seulement pour les relais (ROUTER, ROUTER_LATE, REPEATER) ; une base de toit ou une
//    passerelle est souvent un domicile. POSITIONS_EXACTES_PUBLIQUES = relais (défaut) | infrastructure | aucune
//
// Le filtre s'applique à la sortie (réponses JSON et WebSocket), à un seul endroit : une nouvelle route publique est
// couverte sans y penser.

const ROLES_RELAIS = new Set(['ROUTER', 'ROUTER_LATE', 'REPEATER', 'ROUTER_CLIENT']);
const ROLES_INFRA = new Set([...ROLES_RELAIS, 'CLIENT_BASE']);
const INCONNU = 0xffffffff;
const DUREE_CACHE_MS = 5000;

// Champs qui désignent le nœud dont parle un objet : s'il est masqué, l'objet entier disparaît
const CHAMPS_IDENTITE = ['num', 'de', 'a', 'b', 'noeud', 'cible', 'origine', 'node', 'nodeId', 'id', 'station', 'partenaire', 'entend', 'entendu'];
// Champs secondaires (qui a reçu, relayé…) : la valeur seule est effacée, sauf si l'objet n'a pas d'autre identité
const CHAMPS_SECONDAIRES = ['passerelle', 'relais', 'relais_num', 'g', 'rel', 'vers', 'par', 'injecteur'];

const numDe = (v) => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^![0-9a-f]{8}$/i.test(v)) return parseInt(v.slice(1), 16);
  return null;
};
const arrondir = (v, dec) => (typeof v !== 'number' || dec < 0 ? v : Math.round(v * 10 ** dec) / 10 ** dec);

function creerConfidentialite({ db, config }) {
  const qNoeuds = db.prepare('SELECT num, role, est_passerelle, ok_mqtt, nom_long FROM noeuds');
  let cache = null, heureCache = 0;

  function masquable(n) {
    const mode = (config.confidentialite || {}).affichageMqtt || 'refus-masques';
    if (mode === 'tous') return false;
    if (mode === 'accord-seulement') return n.ok_mqtt !== 1;
    return n.ok_mqtt === 0;
  }
  function positionExacte(n) {
    const mode = (config.confidentialite || {}).positionsExactes || 'relais';
    if (!n || mode === 'aucune') return false;
    if (mode === 'infrastructure') return ROLES_INFRA.has(n.role) || !!n.est_passerelle;
    return ROLES_RELAIS.has(n.role);
  }
  function etat() {
    if (cache && Date.now() - heureCache < DUREE_CACHE_MS) return cache;
    const masques = new Set(), exactes = new Set(), connus = new Set(), noms = new Set();
    for (const n of qNoeuds.iterate()) {
      const num = n.num >>> 0;
      connus.add(num);
      if (masquable(n)) { masques.add(num); if (n.nom_long && n.nom_long.length >= 5) noms.add(n.nom_long); }
      if (positionExacte(n)) exactes.add(num);
    }
    // Noms des nœuds masqués cités dans une phrase (« entendu par … ») : cherchés d'un seul passage
    const motifNoms = noms.size ? new RegExp([...noms].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')) : null;
    cache = { masques, exactes, connus, motifNoms };
    heureCache = Date.now();
    return cache;
  }
  const estMasque = (v) => { const n = numDe(v); return n != null && etat().masques.has(n >>> 0); };

  // Texte ou JSON sérialisé qui cite un nœud masqué (contenu d'un paquet Voisinage, d'un traceroute…)
  function citeMasque(t, masques) {
    for (const m of t.matchAll(/![0-9a-f]{8}\b|\b\d{6,10}\b/gi)) {
      const n = m[0][0] === '!' ? parseInt(m[0].slice(1), 16) : Number(m[0]);
      if (masques.has(n)) return true;
    }
    return false;
  }

  /** Copie de v sans les nœuds masqués et avec les positions arrondies ; undefined si v lui-même est à retirer. */
  function pourPublic(v) {
    const { masques, exactes, connus, motifNoms } = etat();
    const cite = (t) => t.length >= 5 && motifNoms !== null && motifNoms.test(t);
    const dec = config.precisionPublique;
    // floue : vrai si l'objet parent parle d'un nœud dont la position n'est pas publique au mètre près
    const passer = (x, prof, floue = false) => {
      if (x == null || prof > 14) return x;
      if (Array.isArray(x)) {
        const r = [];
        for (const e of x) {
          if (typeof e === 'number') { r.push(masques.has(e) ? INCONNU : e); continue; } // chemin : la place est gardée
          if (typeof e === 'string' && cite(e)) continue;
          const y = passer(e, prof + 1, floue);
          if (y !== undefined) r.push(y);
        }
        return r;
      }
      if (typeof x !== 'object' || Buffer.isBuffer(x)) return x;
      if (typeof x.toJSON === 'function') return x;
      let propre = null, flou = false;
      for (const k of CHAMPS_IDENTITE) {
        const n = numDe(x[k]);
        if (n == null) continue;
        if (masques.has(n)) return undefined;
        if (connus.has(n) && !exactes.has(n)) flou = true;
        if (propre == null && (k === 'num' || k === 'id') && connus.has(n)) propre = n;
        else if (propre == null) propre = -1;
      }
      const o = {};
      for (const [k, y] of Object.entries(x)) {
        if ((/^\d{6,10}$/.test(k) && masques.has(Number(k))) || cite(k)) continue;
        if (CHAMPS_SECONDAIRES.includes(k)) {
          const n = numDe(y);
          if (n != null && masques.has(n)) { if (propre == null) return undefined; o[k] = null; continue; }
        }
        if (typeof y === 'string') { o[k] = (k === 'contenu' || k === 'resume') && masques.size && citeMasque(y, masques) || cite(y) ? null : y; continue; }
        const z = passer(y, prof + 1, propre == null ? floue : flou);
        if (z !== undefined) o[k] = z;
      }
      if (dec >= 0 && (propre == null ? floue : propre > 0 ? !exactes.has(propre) : flou)) for (const k of ['lat', 'lon']) if (typeof o[k] === 'number') o[k] = arrondir(o[k], dec);
      return o;
    };
    return passer(v, 0);
  }

  /** Une demande publique qui vise un nœud masqué (adresse ou paramètre) : comme s'il n'existait pas. */
  function viseMasque(req) {
    if (!etat().masques.size) return false;
    const valeurs = [...req.path.split('/'), ...Object.values(req.query || {}).flat().flatMap((x) => String(x).split(','))];
    return valeurs.some((x) => estMasque(/^\d{6,10}$/.test(x) ? Number(x) : x));
  }

  return { estMasque, positionExacte, pourPublic, viseMasque, oublierCache: () => { cache = null; } };
}

module.exports = { creerConfidentialite, ROLES_RELAIS };
