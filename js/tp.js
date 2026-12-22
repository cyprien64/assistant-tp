// Opérations sur un TP. Fonctions pures : chacune rend un nouveau TP et ne modifie jamais celui qu'elle reçoit.
import { calculerTableau } from "./calcul.js";
import { compiler } from "./formule.js";
import { lireTexte } from "./import.js";

const fini = Number.isFinite;
const vide = (l) => l.every((v) => v === null);

/** Reclasse les lignes : ordre[k] est l'ancien rang de la ligne k, ou −1 pour une ligne neuve. Les exclusions suivent leur ligne. */
function reclasser(tp, ordre) {
  const place = new Map(ordre.map((ancien, k) => [ancien, k]));
  return {
    ...tp, lignes: ordre.map((k) => (k < 0 ? tp.colonnes.map(() => null) : tp.lignes[k])),
    exclus: (tp.exclus ?? []).filter((e) => place.has(e.ligne)).map((e) => ({ ...e, ligne: place.get(e.ligne) })).sort((a, b) => a.ligne - b.ligne),
  };
}
const rangs = (tp) => tp.lignes.map((_, k) => k);

/** Ligne vide au rang donné (0 : en tête ; nombre de lignes : à la fin). */
export function insererLigne(tp, rang = tp.lignes.length) { const o = rangs(tp); o.splice(rang, 0, -1); return reclasser(tp, o); }
export function supprimerLigne(tp, rang) { return reclasser(tp, rangs(tp).filter((k) => k !== rang)); }

/** Trie toutes les lignes d'après une colonne, mesurée ou calculée. Les cases vides restent à la fin, l'ordre des ex æquo est gardé. */
export function trier(tp, idColonne, sens = 1) {
  const j = tp.colonnes.findIndex((c) => c.id === idColonne);
  if (j < 0) return tp;
  const v = calculerTableau(tp).valeurs.map((l) => l[j]);
  return reclasser(tp, rangs(tp).sort((a, b) => (fini(v[a]) && fini(v[b]) ? sens * (v[a] - v[b]) : fini(v[b]) - fini(v[a])) || a - b));
}

/** Les graphiques qui utilisaient la colonne perdent cet axe ; les valeurs théoriques liées sont retirées. */
export function supprimerColonne(tp, idColonne) {
  const j = tp.colonnes.findIndex((c) => c.id === idColonne);
  if (j < 0) return tp;
  const axes = (g) => ({ ...g, x: g.x === idColonne ? null : g.x, y: g.y === idColonne ? null : g.y });
  return {
    ...tp, colonnes: tp.colonnes.filter((_, k) => k !== j), lignes: tp.lignes.map((l) => l.filter((_, k) => k !== j)),
    ...(tp.graphique ? { graphique: axes(tp.graphique) } : {}), ...(tp.graphiques ? { graphiques: tp.graphiques.map(axes) } : {}),
    theorie: (tp.theorie ?? []).filter((t) => t.x !== idColonne && t.y !== idColonne),
  };
}

/**
 * Colle un tableau à partir d'une case, comme dans un tableur ; des lignes sont ajoutées au besoin. Rien n'est perdu en silence :
 * code "TROP_LARGE" si le tableau dépasse à droite (rien n'est collé), ignorees compte les valeurs tombées sur une colonne calculée.
 */
export function coller(tp, ligne, colonne, texte) {
  const lu = lireTexte(texte, { garderVides: true }), rien = { ok: false, tp, entetes: [], ignorees: 0, avertissements: [] };
  if (!lu.ok) return { ...rien, code: "ILLISIBLE", erreur: lu.erreur };
  const largeur = Math.max(...lu.lignes.map((l) => l.length));
  if (colonne + largeur > tp.colonnes.length) return { ...rien, code: "TROP_LARGE", erreur: `Le tableau collé a ${largeur} colonnes : il ne tient pas à partir de cette case.` };
  const lignes = tp.lignes.map((l) => [...l]);
  let ignorees = 0;
  lu.lignes.forEach((l, i) => {
    while (lignes.length <= ligne + i) lignes.push(tp.colonnes.map(() => null));
    l.forEach((v, k) => { if (tp.colonnes[colonne + k].formule === null) lignes[ligne + i][colonne + k] = v; else if (v !== null) ignorees++; });
  });
  return { ok: true, code: null, erreur: null, tp: { ...tp, lignes }, entetes: lu.entetes.some((e) => e.nom || e.unite) ? lu.entetes : [], ignorees, avertissements: lu.avertissements };
}

/** Copie indépendante d'un TP ou d'un montage. Les photos ne sont pas copiées. */
export function dupliquer(doc) {
  const { revision, modifieLe, ...reste } = structuredClone(doc);
  return { ...reste, id: `${doc.genre === "montage" ? "montage" : "tp"}-${crypto.randomUUID()}`, titre: `${doc.titre} (copie)` };
}

/** Graphiques du TP. Un TP de la première version n'en a qu'un, dans tp.graphique. */
export const graphiquesDe = (tp) => (tp.graphiques?.length ? tp.graphiques : [{ id: "g1", titre: "", ...tp.graphique }]);

// ---------- Symboles ----------

const USUELS = [
  [/tension.*(entree|\be\b)/, "Ue"], [/tension.*(sortie|\bs\b)/, "Us"], [/tension|voltage/, "U"], [/intensite|courant/, "I"], [/resistance/, "R"],
  [/frequence/, "f"], [/periode/, "T"], [/temperature/, "T"], [/temps|duree|instant/, "t"], [/dephasage|phase/, "phi"], [/angle/, "theta"], [/gain/, "G"],
  [/longueur d.?onde/, "lambda"], [/longueur|inductance/, "L"], [/capacite/, "C"], [/puissance/, "P"], [/energie/, "E"], [/pression/, "p"], [/volume/, "V"],
  [/masse/, "m"], [/hauteur|altitude/, "h"], [/distance/, "d"], [/vitesse/, "v"], [/force|poids/, "F"],
];
/** Symbole proposé d'après le nom d'une colonne (« Intensité » → I). pris : symboles déjà utilisés. Toujours utilisable dans une formule. */
export function proposerSymbole(nom, pris = []) {
  const texte = String(nom ?? "").trim(), simple = texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  let s = texte.length > 3 ? USUELS.find(([motif]) => motif.test(simple))?.[1] : null;
  s ??= texte.replace(/[^\p{L}\d_]/gu, "").replace(/^[\d_]+/, "").slice(0, 12);
  if (!s || !compiler(s).variables?.includes(s)) s = `v_${s}`;
  let essai = s;
  for (let n = 2; pris.includes(essai); n++) essai = `${s}_${n}`;
  return essai;
}

// ---------- Annuler et rétablir ----------

/**
 * noter(etat, cle) après chaque changement ; deux changements de suite avec la même clé, à moins de « delai » ms, n'en font qu'un (frappe dans une case, glissière).
 * annuler() et retablir() rendent l'état à afficher, ou null.
 */
export function creerHistorique(depart, { limite = 100, delai = 1000, heure = () => Date.now() } = {}) {
  let etats = [structuredClone(depart)], k = 0, derniere = null, quand = 0;
  const aller = (n) => { if (n < 0 || n >= etats.length) return null; k = n; derniere = null; return structuredClone(etats[k]); };
  return {
    noter(etat, cle = null) {
      const t = heure(), suite = cle !== null && cle === derniere && t - quand < delai && k > 0;
      etats = etats.slice(0, suite ? k : k + 1);
      etats.push(structuredClone(etat));
      if (etats.length > limite + 1) etats.shift();
      k = etats.length - 1; derniere = cle; quand = t;
    },
    annuler: () => aller(k - 1), retablir: () => aller(k + 1),
    get peutAnnuler() { return k > 0; }, get peutRetablir() { return k < etats.length - 1; },
  };
}

// ---------- Du Labo vers un TP ----------

/** Tableau de valeurs simulées, marqué simule: true et nommé comme tel : jamais confondu avec des mesures. « lignes » points au plus. */
export function versTP(simulation, montage, { lignes = 100, date = "" } = {}) {
  const frequentielle = simulation.unite === "Hz", n = simulation.axe.length, arrondi = (v) => (fini(v) ? Number(v.toPrecision(6)) : null);
  const choisis = n <= lignes ? simulation.axe.map((_, k) => k) : Array.from({ length: lignes }, (_, k) => Math.round(k * (n - 1) / (lignes - 1)));
  const colonnes = [], donnees = [];
  const ajouter = (nom, symbole, unite, valeurs) => {
    colonnes.push({ id: `c-${colonnes.length + 1}`, nom, symbole: proposerSymbole(symbole, colonnes.map((c) => c.symbole)), unite, formule: null, incertitude: { type: "aucune" } });
    donnees.push(valeurs);
  };
  ajouter(frequentielle ? "Fréquence" : "Temps", frequentielle ? "f" : "t", simulation.unite, simulation.axe);
  for (const s of simulation.series) {
    if (frequentielle) { ajouter(`Gain ${s.nom} (simulé)`, `G_${s.nom}`, "dB", s.gainDB); ajouter(`Phase ${s.nom} (simulée)`, `phi_${s.nom}`, "°", s.phase); }
    else ajouter(`${s.nom} (simulée)`, s.nom, "V", s.valeurs);
  }
  return {
    version: 1, genre: "tp", simule: true, id: `tp-${crypto.randomUUID()}`, titre: `${montage.titre || "Montage"} (valeurs simulées)`, date,
    objectif: "", materiel: "", protocole: "", analyse: "", conclusion: "", colonnes, lignes: choisis.map((k) => donnees.map((d) => arrondi(d[k]))), exclus: [],
    graphique: { x: "c-1", y: colonnes.at(frequentielle ? -2 : -1).id, modele: "", logX: frequentielle, logY: false }, theorie: [],
  };
}
