'use strict';
// Vigilance météo internationale (édition Monde) : alertes officielles au format CAP (Common Alerting Protocol,
// norme OASIS reprise par l'OMM — Organisation Météorologique Mondiale — dans son initiative « Early Warnings
// For All »). La source est choisie automatiquement : l'OMM tient un registre public des flux CAP nationaux
// (https://severeweather.wmo.int/json/sources.json), on y prend l'autorité météo dont le point de référence est
// le plus proche du centre de la carte (ou celle forcée dans les réglages, par code pays à deux lettres).
// Couverture inégale selon les pays (flux absent, à l'arrêt, ou mis à jour à un rythme non garanti) : contrairement
// à la vigilance Météo-France (alertes-officielles.js, propre à la carte France, non dupliquée ici), il n'y a pas
// de SLA commun. La sévérité CAP (Minor/Moderate/Severe/Extreme) est l'échelle normalisée ; chaque pays choisit
// par ailleurs ses propres couleurs ou libellés, non repris ici pour rester générique.
const { ecrireSur, lireJson } = require('./fichiers');
const path = require('path');
const { estCodeMonde } = require('./monde');
const { estCodeRegion, paysDuCode } = require('./regionsPays');

const URL_REGISTRE = process.env.VIGILANCE_REGISTRE_URL || 'https://severeweather.wmo.int/json/sources.json';
const DUREE_SOURCE_MS = 24 * 3600000; // la source choisie n'est revérifiée qu'une fois par jour (registre stable)
const PERIODE_MS = 15 * 60000; // lecture du flux CAP toutes les 15 min (flux nationaux, pas la peine d'aller plus vite)

// Sévérité CAP (norme) → niveau interne à 4 crans ; pas d'équivalence officielle universelle, choix pragmatique
const RANG = { mineure: 1, moderee: 2, severe: 3, extreme: 4 };
const ICONE = { mineure: '🟡', moderee: '🟠', severe: '🔴', extreme: '🟣' };
const SEVERITE = { Minor: 'mineure', Moderate: 'moderee', Severe: 'severe', Extreme: 'extreme' };

const balise = (bloc, nom) => { const m = new RegExp(`<${nom}[^>]*>([\\s\\S]*?)</${nom}>`).exec(bloc); return m ? m[1].trim() : ''; };
const decoderEntites = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();

function distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function creerVigilanceInternationale({ config, journal, envoyer, envoyerMc = null, diffuser = () => {} }) {
  const fichier = path.join(path.dirname(config.fichierBase), 'vigilance-internationale.json');
  let d = {};
  try { d = lireJson(fichier); } catch { /* premier démarrage */ }
  const etat = {
    // pays : code à 2 lettres pour forcer une autorité (vide = automatique, la plus proche du centre de la carte)
    reglages: { diffuser: false, canaux: ['Alerte'], canalMc: '', niveauMin: 'severe', pays: '', ...(d.reglages || {}) },
    source: d.source || null, // { sourceId, countryName, authorityCountry, capAlertFeed, distanceKm, choisiLe }
    alertes: [], // en cours, dédoublonnées
    suivi: d.suivi || {}, // clé → { evenement, zone, severite, fin } : détecte nouveauté / changement / retour à la normale
    envoyes: d.envoyes || {}, // clé d'envoi → { t, par, canaux, fois }
    maj: null, erreur: null,
  };
  const sauver = () => { try { ecrireSur(fichier, JSON.stringify({ reglages: etat.reglages, source: etat.source, suivi: etat.suivi, envoyes: etat.envoyes })); } catch (e) { journal('[VigilanceIntl] sauvegarde :', e.message); } };

  async function diffuserTexte(texte) {
    const envois = [];
    for (const [k, canal] of etat.reglages.canaux.entries()) {
      if (k) await new Promise((r) => setTimeout(r, 600));
      try { await envoyer(canal, texte); envois.push({ canal, statut: 'envoye' }); } catch (e) { envois.push({ canal, statut: 'echec', erreur: e.message }); }
    }
    if (etat.reglages.canalMc && envoyerMc) {
      try { await envoyerMc(etat.reglages.canalMc, texte); envois.push({ canal: 'MeshCore ' + etat.reglages.canalMc, statut: 'envoye' }); } catch (e) { envois.push({ canal: 'MeshCore ' + etat.reglages.canalMc, statut: 'echec', erreur: e.message }); }
    }
    return envois;
  }
  function noterEnvoi(cle, par, envois) {
    const ok = (envois || []).filter((e) => e.statut === 'envoye').map((e) => e.canal);
    if (!ok.length) return;
    const avant = etat.envoyes[cle];
    etat.envoyes[cle] = { t: Date.now(), par, canaux: [...new Set([...(avant ? avant.canaux : []), ...ok])].slice(0, 8), fois: ((avant && avant.fois) || 0) + 1 };
    for (const [k, v] of Object.entries(etat.envoyes)) if (Date.now() - v.t > 7 * 86400000) delete etat.envoyes[k];
    sauver();
  }

  // Pays connu avec certitude à partir du code de zone de la carte : un département français (code numérique,
  // ou 2A/2B), ou une zone « sur mesure » US/CA/AU (US-CA, CA-ON+QC…) — le pays vient alors directement du code,
  // pas d'une estimation géographique. Ailleurs (carré « monde » générique, MN40W075…), le pays est inconnu :
  // on ne connaît que le centre de la carte, voir la recherche par distance ci-dessous.
  function paysConnuDeLaCarte() {
    const code = config.departement.code;
    if (estCodeRegion(code)) return paysDuCode(code).toLowerCase(); // 'us', 'ca' ou 'au'
    if (estCodeMonde(code)) return null; // carré générique hors France : pays non déterminé par le code
    return 'fr'; // ni carré monde, ni zone sur mesure : un département français
  }

  // Source CAP à interroger : réglage forcé (pays à 2 lettres) en premier, sinon le pays connu avec certitude
  // (département français ou zone sur mesure US/CA/AU), sinon à défaut la source la plus proche du centre de la
  // carte parmi celles marquées « operating » dans le registre (best-effort : le point de référence du registre
  // est celui de l'autorité, pas une frontière — peut se tromper de pays près d'une frontière ou dans un grand
  // pays ; le réglage « pays » permet de corriger une fois pour toutes si besoin)
  async function choisirSource() {
    const rep = await fetch(URL_REGISTRE, { headers: { 'User-Agent': 'carte-live-meshtastic' }, signal: AbortSignal.timeout(30000) });
    if (!rep.ok) throw new Error('registre OMM : HTTP ' + rep.status);
    const j = await rep.json();
    const sources = (j.sources || []).map((s) => s.source).filter((s) => s && s.capAlertFeed && s.capAlertFeedStatus === 'operating');
    if (!sources.length) throw new Error('registre OMM vide ou illisible');
    const force = String(etat.reglages.pays || '').trim().toLowerCase() || paysConnuDeLaCarte();
    const parPays = force ? sources.filter((s) => s.authorityCountry === force) : [];
    if (parPays.length) {
      // Plusieurs autorités pour un même pays (ex. États-Unis : NWS terrestre et maritime) : la plus proche du
      // centre de la carte, ou la première si aucune n'a de coordonnées exploitables
      const lat = config.carte.centreLat, lon = config.carte.centreLon;
      let meilleure = null;
      for (const s of parPays) {
        const [la, lo] = String(s.latlng || '').split(',').map(Number);
        const dist = Number.isFinite(la) && Number.isFinite(lo) ? distanceKm(lat, lon, la, lo) : Infinity;
        if (!meilleure || dist < meilleure.distanceKm) meilleure = { ...s, distanceKm: Number.isFinite(dist) ? Math.round(dist) : null, parPays: true };
      }
      return meilleure;
    }
    // Pays inconnu (carré monde générique) ou pays forcé introuvable dans le registre : estimation géographique
    const lat = config.carte.centreLat, lon = config.carte.centreLon;
    let meilleure = null;
    for (const s of sources) {
      const [la, lo] = String(s.latlng || '').split(',').map(Number);
      if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
      const dist = distanceKm(lat, lon, la, lo);
      if (!meilleure || dist < meilleure.distanceKm) meilleure = { ...s, distanceKm: Math.round(dist), estimee: true };
    }
    if (!meilleure) throw new Error('aucune source CAP géolocalisée dans le registre OMM');
    return meilleure;
  }

  // Lecture d'un flux CAP générique (Atom ou RSS, les deux encapsulent les mêmes éléments cap:* en ligne dans
  // chaque entrée — NWS, MeteoAlarm, DWD… partagent cette convention) : pas de parseur XML, juste les quelques
  // balises dont on a besoin (structure plate, pas d'imbrication du même nom à gérer pour ces champs-là)
  async function lireFlux(url) {
    const rep = await fetch(url, { headers: { 'User-Agent': 'carte-live-meshtastic' }, signal: AbortSignal.timeout(30000) });
    if (!rep.ok) throw new Error('HTTP ' + rep.status);
    const xml = await rep.text();
    const maintenant = Date.now();
    const vues = new Set();
    const liste = [];
    for (const e of xml.split(/<entry[ >]|<item[ >]/i).slice(1)) {
      const statut = balise(e, 'cap:status');
      if (statut && !/^Actual$/i.test(statut)) continue;
      const type = balise(e, 'cap:msgType') || balise(e, 'cap:message_type');
      if (type && !/^(Alert|Update)$/i.test(type)) continue;
      const severite = SEVERITE[balise(e, 'cap:severity')];
      if (!severite) continue;
      const fin = Date.parse(balise(e, 'cap:expires')) || null;
      if (fin && fin < maintenant) continue;
      const titre = decoderEntites(balise(e, 'title'));
      const evenement = decoderEntites(balise(e, 'cap:event')) || titre.replace(/^\W*/, '') || 'Alerte météo';
      const zone = decoderEntites(balise(e, 'cap:areaDesc')) || null;
      const identifiant = balise(e, 'cap:identifier') || balise(e, 'id') || balise(e, 'guid');
      const cle = (identifiant || `${evenement}|${zone || ''}`).replace(/\s+/g, ' ').trim().slice(0, 140);
      if (!cle || vues.has(cle)) continue;
      vues.add(cle);
      const debut = Date.parse(balise(e, 'cap:onset') || balise(e, 'cap:effective')) || null;
      liste.push({ cle, evenement, zone, severite, debut, fin });
    }
    return liste;
  }

  const nomSource = () => (etat.source ? etat.source.countryName : '');
  const texteAlerte = (a) => `${ICONE[a.severite]} ${a.evenement}${a.zone ? ' · ' + a.zone : ''} (${nomSource()}, vigilance internationale)`;
  const texteFin = (a) => `✅ Fin : ${a.evenement}${a.zone ? ' · ' + a.zone : ''} (retour à la normale, ${nomSource()})`;

  async function relire() {
    try {
      const paysVoulu = String(etat.reglages.pays || '').trim().toLowerCase() || paysConnuDeLaCarte();
      const centre = `${config.carte.centreLat},${config.carte.centreLon}`;
      if (!etat.source || etat.source.paysVoulu !== paysVoulu || etat.source.centre !== centre || Date.now() - (etat.source.choisiLe || 0) > DUREE_SOURCE_MS) {
        const s = await choisirSource();
        if (!etat.source || etat.source.sourceId !== s.sourceId) {
          journal(`[VigilanceIntl] source : ${s.countryName} (${s.sourceId})${s.estimee ? ` — estimée par proximité, à ${s.distanceKm} km du centre de la carte (réglage « pays » pour corriger)` : ' — déterminée depuis la zone de la carte'}`);
        }
        etat.source = { ...s, paysVoulu, centre, choisiLe: Date.now() };
        sauver();
      }
      const urls = String(etat.source.capAlertFeed).split(',').map((u) => u.trim()).filter(Boolean);
      let brute = [];
      for (const u of urls) { try { brute = [...brute, ...(await lireFlux(u))]; } catch (e) { journal(`[VigilanceIntl] flux « ${u} » illisible :`, e.message); } }
      if (!brute.length && !urls.length) throw new Error('aucun flux CAP pour cette source');
      // Une ligne par clé : la sévérité la plus forte si un même événement apparaît en double (plusieurs langues…)
      const garde = new Map();
      for (const a of brute) { const g = garde.get(a.cle); if (!g || RANG[a.severite] > RANG[g.severite]) garde.set(a.cle, a); }
      etat.alertes = [...garde.values()].sort((a, b) => RANG[b.severite] - RANG[a.severite]);
      etat.maj = Date.now(); etat.erreur = null;
      // Diffusion : nouvelle alerte, changement de sévérité/échéance, et retour à la normale — chacun une fois,
      // dans la foulée de la détection (pas de délai ni de regroupement selon l'heure, comme pour le reste de la carte)
      if (etat.reglages.diffuser) {
        const actifsParCle = new Map(etat.alertes.map((a) => [a.cle, a]));
        for (const k of new Set([...Object.keys(etat.suivi), ...actifsParCle.keys()])) {
          const avant = etat.suivi[k], a = actifsParCle.get(k);
          const avantAlerte = avant && RANG[avant.severite] >= RANG[etat.reglages.niveauMin];
          const aAlerte = a && RANG[a.severite] >= RANG[etat.reglages.niveauMin];
          let envoi = null;
          if (aAlerte && (!avant || avant.severite !== a.severite || avant.fin !== a.fin)) envoi = { ...a, genre: avantAlerte ? 'changement' : 'nouvelle' };
          else if (!aAlerte && avantAlerte) envoi = { ...avant, genre: 'fin' };
          if (envoi) {
            const texte = envoi.genre === 'fin' ? texteFin(envoi) : texteAlerte(envoi);
            const envois = await diffuserTexte(texte);
            noterEnvoi(`${envoi.genre === 'fin' ? 'fin:' : ''}${k}|${envoi.severite}|${envoi.fin}`, 'automatique', envois);
            journal(`[VigilanceIntl] diffusé (${envoi.genre}) : ${texte}`);
          }
          if (a) etat.suivi[k] = { evenement: a.evenement, zone: a.zone, severite: a.severite, fin: a.fin };
          else delete etat.suivi[k];
        }
        sauver();
      }
      diffuser({ genre: 'vigilance-internationale' });
    } catch (e) {
      etat.erreur = e.message;
      journal('[VigilanceIntl] lecture impossible :', e.message);
    }
  }
  setTimeout(relire, 25000).unref();
  const minuterie = setInterval(relire, PERIODE_MS);
  if (minuterie.unref) minuterie.unref();

  return {
    etat: () => ({
      source: etat.source ? { countryName: etat.source.countryName, authorityCountry: etat.source.authorityCountry, sourceId: etat.source.sourceId, distanceKm: etat.source.distanceKm, estimee: !!etat.source.estimee, metLink: etat.source.metLink || null } : null,
      alertes: etat.alertes.map((a) => ({ ...a, envoi: etat.envoyes[`${a.cle}|${a.severite}|${a.fin}`] || null })),
      reglages: etat.reglages, maj: etat.maj, erreur: etat.erreur,
    }),
    // Alertes génériques pour le tableau de bord (ALERTES, même format que les autres sources : cle/depuis/niveau)
    alertes() {
      if (!etat.reglages.diffuser && !etat.alertes.length) return []; // diffusion coupée ou rien à signaler
      return etat.alertes
        .filter((a) => RANG[a.severite] >= RANG[etat.reglages.niveauMin])
        .map((a) => ({
          cle: 'vigilance-intl:' + a.cle, type: 'vigilance-internationale', niveau: a.severite === 'extreme' || a.severite === 'severe' ? 'critique' : 'attention',
          depuis: a.debut || etat.maj || Date.now(), message: `${ICONE[a.severite]} ${a.evenement}${a.zone ? ' · ' + a.zone : ''} (${nomSource()})`,
        }));
    },
    regler(r) {
      if (typeof r.diffuser === 'boolean') etat.reglages.diffuser = r.diffuser;
      if (r.pays !== undefined) { const p = String(r.pays || '').trim().toLowerCase().slice(0, 2); if (p !== etat.reglages.pays) { etat.reglages.pays = p; etat.source = null; } }
      if (r.canalMc !== undefined) etat.reglages.canalMc = String(r.canalMc || '').trim().slice(0, 32);
      if (RANG[r.niveauMin]) etat.reglages.niveauMin = r.niveauMin;
      if (Array.isArray(r.canaux)) etat.reglages.canaux = r.canaux.map((c) => String(c).trim().slice(0, 12)).filter(Boolean).slice(0, 4);
      sauver();
      relire();
      return etat.reglages;
    },
    relire,
  };
}
module.exports = { creerVigilanceInternationale };
