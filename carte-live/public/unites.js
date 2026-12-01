// Unités d'affichage : métrique (km, °C, m) ou impérial (mi, °F, ft), pour l'édition World de la carte.
// Choix indépendant de la langue, mémorisé comme elle (voir langue.js) dans localStorage, sous la clé
// « carte_live_unites » (valeurs 'metric' ou 'imperial'), lu ici avant tout autre script pour que
// window.UNITES existe dès le premier rendu. Par défaut : impérial seulement pour un navigateur réglé pile en
// « en-US » (anglais des États-Unis) ; métrique partout ailleurs, y compris pour un navigateur en anglais
// britannique, canadien, australien… — un visiteur peut changer ce choix à tout moment (voir les sélecteurs
// « Unités » de l'interface) via window.choisirUnites(u).
//
// Important : les données restent toujours en mètres et en degrés Celsius côté serveur, dans l'API et dans la
// base — seules les fonctions ci-dessous (formatDistance, formatTemperature, formatAltitude) convertissent, et
// seulement à l'affichage. Rien n'est jamais stocké converti.
//
// Même convention « double environnement » que public/mgrs.js : la logique pure (conversions, choix par
// défaut) est exportée pour les tests Node (tests/unites.js) ; la lecture/écriture de localStorage et
// l'exposition sur window ne tournent que dans un navigateur.
(function (racine) {
  'use strict';
  const MI_PAR_KM = 0.621371; // 1 km = 0,621371 mi (facteur demandé tel quel ; inverse ≈ 1,609344 km par mile)
  const FT_PAR_M = 3.28084; // 1 m = 3,28084 ft

  // Unité par défaut selon la langue du navigateur : impérial seulement pour « en-US » exactement (anglais des
  // États-Unis) ; métrique pour tout le reste, y compris un anglais britannique, canadien ou australien.
  function unitesParDefaut(langueNavigateur) {
    return langueNavigateur === 'en-US' ? 'imperial' : 'metric';
  }

  // Choix initial (métrique ou impérial) à partir d'une valeur déjà mémorisée (localStorage, ou null si
  // aucune) et de la langue du navigateur : la valeur mémorisée l'emporte toujours sur la langue.
  function choixInitial(valeurMemorisee, langueNavigateur) {
    if (valeurMemorisee === 'metric' || valeurMemorisee === 'imperial') return valeurMemorisee;
    return unitesParDefaut(langueNavigateur);
  }

  // Distance en mètres (toujours la donnée brute, jamais convertie en amont) → chaîne déjà localisée avec son
  // unité (« 3,2 km », « 2.0 mi », « 850 m », « 120 ft »). options.decimalesKm : décimales utilisées à partir
  // du kilomètre/mile (défaut 1) ; sous ce seuil, m/ft sont toujours arrondis à l'entier.
  function formatDistance(metres, unites, options) {
    if (metres == null || Number.isNaN(Number(metres))) return '–';
    const m = Number(metres);
    const dec = (options && options.decimalesKm) != null ? options.decimalesKm : 1;
    if (unites === 'imperial') {
      const ft = m * FT_PAR_M;
      if (ft < 1000) return `${Math.round(ft)} ft`; // sous le mile : pieds, comme le mètre en dessous du km
      return `${(ft / 5280).toFixed(dec)} mi`;
    }
    if (m < 1000) return `${Math.round(m)} m`;
    return `${(m / 1000).toFixed(dec)} km`;
  }

  // Température en °C (toujours la donnée brute) → chaîne avec l'unité choisie. F = C × 9/5 + 32 (exact).
  function formatTemperature(celsius, unites) {
    if (celsius == null || Number.isNaN(Number(celsius))) return '–';
    const c = Number(celsius);
    return unites === 'imperial' ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c * 10) / 10}°C`;
  }

  // Altitude en mètres (toujours la donnée brute) → mètres ou pieds, arrondis à l'entier le plus proche.
  function formatAltitude(metres, unites) {
    if (metres == null || Number.isNaN(Number(metres))) return '–';
    const m = Number(metres);
    return unites === 'imperial' ? `${Math.round(m * FT_PAR_M)} ft` : `${Math.round(m)} m`;
  }

  // Distance en kilomètres → nombre seul (sans unité) dans l'unité choisie, pour les colonnes de tableau dont
  // l'en-tête porte déjà l'unité (voir uniteDistanceAbbr ci-dessous).
  function distanceValeur(km, unites, d = 1) {
    if (km == null || Number.isNaN(Number(km))) return null;
    const v = unites === 'imperial' ? Number(km) * MI_PAR_KM : Number(km);
    return Number(v.toFixed(d));
  }

  const api = { MI_PAR_KM, FT_PAR_M, unitesParDefaut, choixInitial, formatDistance, formatTemperature, formatAltitude, distanceValeur };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---- Partie navigateur : lecture/écriture localStorage, exposition sur window.* ---------------------------
  const lire = () => { try { return localStorage.getItem('carte_live_unites'); } catch { return null; } };
  const choix = choixInitial(lire(), String(navigator.language || ''));
  racine.UNITES = choix;
  // Persiste le choix puis recharge la page, exactement comme window.choisirLangue (langue.js)
  racine.choisirUnites = (u) => { try { localStorage.setItem('carte_live_unites', u === 'imperial' ? 'imperial' : 'metric'); } catch { /* navigation privée */ } location.reload(); };
  // Liste <option> pour les sélecteurs de l'interface (même esprit que window.optionsLangues de langue.js) ;
  // passe par tr() quand il existe déjà (langue.js chargé avant) pour que le libellé suive la langue choisie.
  racine.optionsUnites = () => {
    const t = (s) => (racine.tr ? racine.tr(s) : s);
    return `<option value="metric" ${choix === 'metric' ? 'selected' : ''}>${t('Métrique (km, °C)')}</option>` +
      `<option value="imperial" ${choix === 'imperial' ? 'selected' : ''}>${t('Impérial (mi, °F)')}</option>`;
  };
  // Abréviation de l'unité de distance courante, pour les en-têtes de tableau (« km » ou « mi »)
  racine.uniteDistanceAbbr = () => (racine.UNITES === 'imperial' ? 'mi' : 'km');
  racine.formatDistance = (metres, options) => formatDistance(metres, racine.UNITES, options);
  racine.formatTemperature = (celsius) => formatTemperature(celsius, racine.UNITES);
  racine.formatAltitude = (metres) => formatAltitude(metres, racine.UNITES);
  racine.distanceValeur = (km, d) => distanceValeur(km, racine.UNITES, d);
})(typeof window !== 'undefined' ? window : globalThis);
