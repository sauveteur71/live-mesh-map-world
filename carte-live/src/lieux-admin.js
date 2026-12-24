'use strict';
// Lieux administratifs (commune, ville, village, municipalité… selon le pays) : recherche et contour officiel,
// pour l'étude de couverture par lieu (voir relief.js, planZone — cette fonctionnalité réutilise le même algorithme,
// appliqué au contour du lieu trouvé plutôt qu'à une zone dessinée à la main).
//
// Contrairement à la carte France (API Découpage administratif de l'État, propre à la France), cette édition
// couvre tous les pays : la source est Nominatim (OpenStreetMap, gratuite, sans clé), qui connaît les limites
// administratives du monde entier, avec une précision qui dépend de ce que les contributeurs locaux ont dessiné
// (très bon en Europe, plus inégal ailleurs — un lieu sans contour publié renvoie une erreur claire).
// Le contour est mis en cache sur le disque (il ne change presque jamais) ; la recherche ne l'est pas en local,
// mais reste rare par nature (quelques requêtes par saisie).
//
// Politique d'usage de Nominatim (nominatim.org/release-docs/latest/api/Usage-Policy) : un seul appel à la fois,
// pas plus d'une requête par seconde, User-Agent identifiable. Les appels sont donc mis en file et espacés ici,
// pour tous les visiteurs de cette carte à la fois (pas par visiteur) — NOMINATIM_URL permet de pointer vers une
// instance auto-hébergée si ce débit devient trop juste pour une carte très visitée.

const path = require('path');
const fs = require('fs');
const { ecrireSur, lireJson } = require('./fichiers');

const BASE = (process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
const CACHE_JOURS = 180; // le contour d'un lieu ne change presque jamais (fusions rarissimes)
const UA = { 'User-Agent': 'live-mesh-map-world/1.0 (+https://github.com/sauveteur71/live-mesh-map-world)' };
// Code interne : première lettre du type OSM (N/W/R) + identifiant OSM, ex. « R123456 » (relation 123456)
const RE_ID = /^([NWR])(\d{1,12})$/i;
// Classes/types OSM gardés à la recherche : limites administratives, et lieux habités (dont le contour, s'il
// existe, est en général celui de la commune/municipalité correspondante)
const CLASSES_GARDEES = new Set(['boundary', 'place']);

// File d'attente : un seul appel à Nominatim à la fois, espacé d'au moins 1,1 s (politique d'usage)
let dernierAppel = 0, enCours = Promise.resolve();
function appelerNominatim(url) {
  const tache = enCours.then(async () => {
    const attente = dernierAppel + 1100 - Date.now();
    if (attente > 0) await new Promise((r) => setTimeout(r, attente));
    dernierAppel = Date.now();
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(`Nominatim (OpenStreetMap) indisponible (HTTP ${r.status})`);
    return r.json();
  });
  enCours = tache.catch(() => {}); // une erreur ne bloque pas la file pour les appels suivants
  return tache;
}

function distanceM(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Aire signée d'un anneau [[lat, lon], …] (sert seulement à classer les anneaux par taille, pas à une surface exacte)
function aireAnneau(a) {
  let s = 0;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j][1] + a[i][1]) * (a[j][0] - a[i][0]);
  return Math.abs(s / 2);
}

// Simplification de Douglas-Peucker (degrés décimaux) : réduit le nombre de points d'un contour administratif
// (souvent plusieurs centaines, voire milliers pour un grand pays) tout en gardant sa forme.
function douglasPeucker(pts, tolerance) {
  if (pts.length <= 2) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const long2 = dx * dx + dy * dy;
  const distSeg = (p) => {
    if (!long2) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long2));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };
  let iMax = -1, dMax = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = distSeg(pts[i]); if (d > dMax) { dMax = d; iMax = i; } }
  if (dMax <= tolerance) return [a, b];
  const g = douglasPeucker(pts.slice(0, iMax + 1), tolerance), d2 = douglasPeucker(pts.slice(iMax), tolerance);
  return g.slice(0, -1).concat(d2);
}
// Simplifie un anneau fermé jusqu'à tenir dans maxPoints (tolérance croissante), sans descendre sous 3 points
function simplifierAnneau(anneau, maxPoints) {
  let a = anneau.slice();
  if (a.length > 1 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1]) a = a.slice(0, -1); // fermeture GeoJSON
  let tol = 0.00005; // ≈ 5 m
  for (let essai = 0; essai < 25 && a.length > maxPoints; essai++) { a = douglasPeucker([...a, a[0]], tol).slice(0, -1); tol *= 1.6; }
  return a.length >= 3 ? a : anneau.slice(0, Math.max(3, maxPoints));
}

function creerLieuxAdmin(dossier, journal) {
  const dCache = path.join(dossier, 'lieux-admin-cache');
  try { fs.mkdirSync(dCache, { recursive: true }); } catch { /* existe déjà */ }
  const fCache = (id) => path.join(dCache, `${id.toUpperCase()}.json`);

  // Recherche par nom (autocomplétion) : 2 à 10 résultats, lieux habités ou limites administratives seulement
  async function rechercher(q) {
    const texte = String(q || '').trim();
    if (texte.length < 2) return [];
    const url = `${BASE}/search?format=jsonv2&q=${encodeURIComponent(texte)}&addressdetails=1&extratags=1&limit=10&accept-language=fr`;
    let liste;
    try { liste = await appelerNominatim(url); } catch (e) { journal('[LieuxAdmin] recherche :', e.message); return []; }
    return (Array.isArray(liste) ? liste : [])
      // jsonv2 nomme ce champ « category » (l'ancien format v1 l'appelait « class ») ; on accepte les deux par prudence
      .filter((l) => CLASSES_GARDEES.has(l.category || l.class) && l.osm_type && l.osm_id)
      .map((l) => ({
        id: `${l.osm_type[0].toUpperCase()}${l.osm_id}`,
        nom: l.name || (l.display_name || '').split(',')[0],
        pays: (l.address && l.address.country) || null,
        detail: [l.address && l.address.state, l.address && l.address.country].filter(Boolean).join(' · '),
        population: (l.extratags && l.extratags.population && parseInt(String(l.extratags.population).replace(/[^\d]/g, ''), 10)) || null,
        centre: Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lon)) ? { lat: Number(l.lat), lon: Number(l.lon) } : null,
      }))
      // dédoublonne (un même lieu peut apparaître pour plusieurs libellés d'adresse proches)
      .filter((r, i, t) => t.findIndex((x) => x.id === r.id) === i)
      .slice(0, 10);
  }

  // Contour administratif d'un lieu, simplifié (≤ 190 points par anneau, 10 anneaux au plus : au-delà, les plus
  // petits (îlots, enclaves) sont écartés — limitation acceptée pour cette première version, voir le résumé).
  async function contour(id) {
    const c = String(id || '').toUpperCase();
    const m = RE_ID.exec(c);
    if (!m) throw new Error('Identifiant de lieu invalide');
    let brut;
    try {
      brut = lireJson(fCache(c));
      if (!brut || !brut.date || Date.now() - brut.date > CACHE_JOURS * 86400000) throw new Error('cache expiré');
    } catch {
      const url = `${BASE}/lookup?osm_ids=${c}&format=jsonv2&addressdetails=1&extratags=1&polygon_geojson=1`;
      const liste = await appelerNominatim(url);
      const j = Array.isArray(liste) ? liste[0] : null;
      if (!j) throw new Error(`Lieu ${c} introuvable (peut-être renommé ou fusionné entre-temps)`);
      if (!j.geojson || (j.geojson.type !== 'Polygon' && j.geojson.type !== 'MultiPolygon')) {
        throw new Error(`Contour indisponible pour « ${j.name || j.display_name || c} » — pas de limite administrative publiée sur OpenStreetMap pour ce lieu`);
      }
      brut = {
        date: Date.now(), id: c, nom: j.name || (j.display_name || '').split(',')[0],
        pays: (j.address && j.address.country) || null,
        population: (j.extratags && j.extratags.population && parseInt(String(j.extratags.population).replace(/[^\d]/g, ''), 10)) || null,
        surfaceKm2: null, // Nominatim ne publie pas de surface officielle (contrairement à l'API Géo française)
        centre: Number.isFinite(Number(j.lat)) && Number.isFinite(Number(j.lon)) ? { lat: Number(j.lat), lon: Number(j.lon) } : null,
        geometrie: j.geojson,
      };
      try { ecrireSur(fCache(c), JSON.stringify(brut)); } catch (e) { journal('[LieuxAdmin] cache illisible :', e.message); }
    }
    const geom = brut.geometrie;
    let anneauxLonLat = geom.type === 'Polygon' ? [geom.coordinates[0]] : geom.coordinates.map((p) => p[0]); // anneaux extérieurs seulement (pas de trous)
    let anneaux = anneauxLonLat.map((a) => a.map(([lon, lat]) => [lat, lon])); // [lon, lat] (GeoJSON) → [lat, lon] (convention de la carte)
    if (anneaux.length > 10) anneaux = anneaux.sort((a, b) => aireAnneau(b) - aireAnneau(a)).slice(0, 10);
    const polygones = anneaux.map((a) => simplifierAnneau(a, 190));
    return { id: brut.id, nom: brut.nom, pays: brut.pays, population: brut.population, surfaceKm2: brut.surfaceKm2, centre: brut.centre, polygones, anneauxEcartes: anneauxLonLat.length - anneaux.length };
  }

  return { rechercher, contour, distanceM };
}

module.exports = { creerLieuxAdmin };
