'use strict';
// Messages-balises : une liste de messages courts tout prêts, à envoyer en un clic sur un canal, pensée pour un
// bénévole non-radioamateur qui ne sait pas composer un message technique (pas de jargon, pas de clavier à
// manier sous la pluie). Même esprit que les « messages rapides » déjà proposés aux opérateurs radio (voir
// public/app.js, ameliorerSaisie), mais :
//  - un jeu de modèles fixé par l'administrateur pour toute la carte (pas une liste propre à chaque navigateur) ;
//  - une partie marquée « alerte » (evacuation needed, medical help…) : la balise envoyée porte alors le marqueur
//    🆘 (voir alertes-messages.js) pour remonter en priorité dans l'interface de tous les membres ;
//  - un pictogramme à côté de chaque modèle (voir ICONES), pour une compréhension sans lire le texte (barrière
//    de langue, enfant, visiteur étranger) — essentiel pour cette édition monde.
//
// Catalogue intégré (INTEGREES), par défaut en anglais et volontairement générique (pas centré sur un pays), non
// modifiable, plus des balises propres à la carte (perso, dans balises.json) : même répartition que modeles.js
// pour les modèles de programmation. L'administrateur peut ajouter ses propres textes, dans sa langue.

const path = require('path');
const { ecrireSur, lireJson } = require('./fichiers');

// Pictogrammes universels (émoji, déjà la convention de l'interface) plutôt qu'un jeu d'icônes SVG à ajouter :
// aucune dépendance nouvelle, même rendu sur tous les navigateurs et téléphones, compréhensible sans traduction.
const ICONES = {
  evacuation: '🆘', secours: '🚑', eau: '💧', route: '🚧', feu: '🔥', abri: '🏠', ok: '✅', materiel: '🔋',
};

const INTEGREES = [
  { id: 'evacuation', icone: 'evacuation', alerte: true, texte: 'Evacuation needed', integre: true },
  { id: 'secours', icone: 'secours', alerte: true, texte: 'Medical help needed (injury)', integre: true },
  { id: 'feu', icone: 'feu', alerte: true, texte: 'Fire reported', integre: true },
  { id: 'eau', icone: 'eau', alerte: false, texte: 'Drinking water available', integre: true },
  { id: 'route', icone: 'route', alerte: false, texte: 'Road blocked here', integre: true },
  { id: 'abri', icone: 'abri', alerte: false, texte: 'Shelter / meeting point here', integre: true },
  { id: 'ok', icone: 'ok', alerte: false, texte: 'All clear here', integre: true },
  { id: 'materiel', icone: 'materiel', alerte: false, texte: 'Need supplies or power', integre: true },
];

function creerBalises(dossierDonnees, { icones = ICONES } = {}) {
  const fichier = path.join(dossierDonnees, 'balises.json');
  let perso = [];
  try { perso = lireJson(fichier); } catch { /* premier démarrage : aucune balise propre à la carte */ }
  const sauver = () => { try { ecrireSur(fichier, JSON.stringify(perso, null, 1)); } catch { /* lecture seule */ } };

  const liste = () => [...INTEGREES, ...perso].map((b) => ({ ...b, emoji: icones[b.icone] || '📣' }));
  const obtenir = (id) => liste().find((b) => b.id === String(id));

  function enregistrer(b, auteur) {
    const texte = String(b.texte || '').trim();
    if (!texte) throw new Error('Donnez un texte à la balise');
    const octets = Buffer.from(texte, 'utf8').length;
    // Marge pour le marqueur 🆘 (4 octets) éventuellement ajouté à l'envoi, sous la limite de 200 octets d'un
    // message Meshtastic (voir administration.envoyerTexte)
    if (octets > 190) throw new Error(`Texte trop long (${octets} octets, 190 au maximum pour une balise)`);
    if (!icones[b.icone]) throw new Error('Pictogramme inconnu');
    const id = b.id && perso.some((x) => x.id === b.id) ? b.id : 'perso-' + Date.now().toString(36);
    const balise = { id, texte, icone: b.icone, alerte: !!b.alerte, integre: false, auteur, maj: Date.now() };
    perso = perso.filter((x) => x.id !== id).concat(balise);
    sauver();
    return balise;
  }
  function supprimer(id) {
    if (!perso.some((b) => b.id === id)) throw new Error('Balise intégrée ou inconnue : elle ne peut pas être supprimée');
    perso = perso.filter((b) => b.id !== id);
    sauver();
  }

  return { ICONES: icones, liste, obtenir, enregistrer, supprimer };
}

module.exports = { creerBalises, ICONES, INTEGREES };
