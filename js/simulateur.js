// Simulation en direct : le calcul se fait hors du fil principal, et seule la dernière demande compte.
import { analyser } from "./circuit.js";

const TROP_LONG = { code: "TROP_LONG", message: "Le calcul est trop long : réduis la durée affichée ou simplifie le montage.", composants: [] };
const refus = (analyses, erreur) => Object.fromEntries(Object.keys(analyses).filter((k) => analyses[k]).map((k) => [k, { ok: false, erreurs: [erreur], avertissements: [], axe: [], unite: "", series: [], noeuds: [], composants: [] }]));

/**
 * surResultat({ numero, duree, repos, temporelle, frequentielle }) : seules les analyses demandées sont présentes.
 * demander(montage, analyses) rend le numéro de la demande. Pendant un calcul, une nouvelle demande remplace celle qui attend ;
 * au-delà de « patience » ms, le calcul en cours est abandonné, mais jamais deux fois de suite : des courbes arrivent donc toujours pendant un geste. Un résultat d'un autre montage n'est jamais rendu.
 */
export function creerSimulateur({ surResultat, patience = 1000, limite = 8000, heure = () => performance.now(), ouvrir = () => new Worker(new URL("./simulateur-worker.js", import.meta.url), { type: "module" }) }) {
  let ouvrier = null, enCours = null, attente = null, minuteur = 0, compteur = 0, sansOuvrier = false, vientDAbandonner = false;

  const preparer = () => {
    if (sansOuvrier || ouvrier) return;
    try {
      const o = ouvrier = ouvrir();
      o.onmessage = ({ data }) => { if (data.numero === enCours?.numero) { vientDAbandonner = false; finir(data.resultat); } };
      o.onerror = (e) => { e.preventDefault?.(); if (o !== ouvrier) return; fermer(); sansOuvrier = true; attente ??= enCours; lancer(); };   // navigateur sans module dans un Worker : calcul sur place
    } catch { sansOuvrier = true; }
  };
  const lancer = () => {
    clearTimeout(minuteur);
    enCours = attente;
    attente = null;
    if (!enCours) return;
    enCours.depart = heure();
    preparer();
    const { numero, montage, analyses } = enCours;
    if (sansOuvrier) { minuteur = setTimeout(() => finir(analyser(montage, analyses)), 0); return; }
    ouvrier.postMessage({ numero, montage, analyses });
    minuteur = setTimeout(() => { fermer(); finir(refus(analyses, TROP_LONG)); }, limite);
  };
  const fermer = () => { ouvrier?.terminate(); ouvrier = null; };
  const finir = (resultat) => {
    const { numero, montage, depart } = enCours, perime = attente && attente.montage.id !== montage.id;
    lancer();
    if (!perime) surResultat({ numero, duree: heure() - depart, ...resultat });
  };

  preparer();      // le Worker démarre tout de suite, avant la première demande
  return {
    demander(montage, analyses) {
      attente = { numero: ++compteur, montage: structuredClone(montage), analyses: { ...analyses } };
      if (!enCours) lancer();
      else if (!sansOuvrier && !vientDAbandonner) {
        clearTimeout(minuteur);
        minuteur = setTimeout(() => { vientDAbandonner = true; fermer(); lancer(); }, Math.max(0, enCours.depart + patience - heure()));
      }
      return compteur;
    },
    /** Oublie tout ce qui est demandé ou en cours : plus aucun résultat n'arrive. */
    arreter() { clearTimeout(minuteur); fermer(); enCours = attente = null; },
  };
}
