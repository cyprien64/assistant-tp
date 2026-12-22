// Modèles de TP classiques : colonnes, unités, formules et graphique. Aucune mesure, aucune valeur théorique, aucun résultat.
// rappel : relation de cours que le graphique permet d'exploiter.

const colonne = (nom, symbole, unite, formule = null) => ({ nom, symbole, unite, formule });
const graphe = (x, y, modele = "", { logX = false, logY = false, titre = "" } = {}) => ({ x, y, modele, logX, logY, titre });
const FILTRE = [colonne("Fréquence", "f", "Hz"), colonne("Tension d'entrée", "Ue", "V"), colonne("Tension de sortie", "Us", "V"), colonne("Déphasage", "phi", "°"), colonne("Gain", "G", "dB", "20*log10(Us/Ue)")];
const bode = (modele) => [graphe("f", "G", modele, { logX: true, titre: "Gain" }), graphe("f", "phi", "", { logX: true, titre: "Phase" })];

const liste = [
  ["loi-ohm", "Loi d'Ohm", "Électricité", "U = R·I : la pente de la droite est la résistance R.", [colonne("Intensité", "I", "A"), colonne("Tension", "U", "V")], [graphe("I", "U", "affine")]],
  ["diode", "Caractéristique d'une diode", "Électronique", "En direct, I ≈ Is·exp(U/(n·V_T)) quand I est grand devant Is.", [colonne("Tension", "U", "V"), colonne("Intensité", "I", "A")], [graphe("U", "I", "exponentielle")]],
  ["filtre-rc", "Filtre RC passe-bas", "Électronique", "fc = 1/(2π·R·C) ; au-delà, le gain baisse de 20 dB par décade.", FILTRE, bode("passeBas1dB")],
  ["filtre-cr", "Filtre RC passe-haut", "Électronique", "fc = 1/(2π·R·C) ; en dessous, le gain baisse de 20 dB par décade.", FILTRE, bode("passeHaut1dB")],
  ["filtre-rl", "Filtre RL passe-bas (sortie sur R)", "Électronique", "fc = R/(2π·L), avec R la résistance totale du circuit ; la sortie est prise sur la résistance.", FILTRE, bode("passeBas1dB")],
  ["rlc", "Résonance d'un circuit RLC série", "Électronique", "f0 = 1/(2π·√(L·C)) ; le facteur de qualité est f0 divisé par la bande passante à −3 dB.", FILTRE, bode("")],
  ["charge", "Charge d'un condensateur", "Électricité", "u = E·(1 − exp(−t/τ)), avec τ = R·C.", [colonne("Temps", "t", "s"), colonne("Tension", "U", "V")], [graphe("t", "U", "chargeRC")]],
  ["decharge", "Décharge d'un condensateur", "Électricité", "u = E·exp(−t/τ), avec τ = R·C.", [colonne("Temps", "t", "s"), colonne("Tension", "U", "V")], [graphe("t", "U", "dechargeRC")]],
  ["aop-gain", "Amplificateur à AOP : gain", "Électronique", "Hors saturation, Us = A·Ue. Inverseur : A = −R2/R1. Non inverseur : A = 1 + R2/R1.", [colonne("Tension d'entrée", "Ue", "V"), colonne("Tension de sortie", "Us", "V")], [graphe("Ue", "Us", "affine")]],
  ["pendule", "Pendule simple", "Mécanique", "T = 2π·√(L/g) aux petits angles : T² est proportionnel à L, de pente 4π²/g.", [colonne("Longueur", "L", "m"), colonne("Durée de 10 périodes", "t10", "s"), colonne("Période", "T", "s", "t10/10"), colonne("Période au carré", "T2", "s²", "T^2")], [graphe("L", "T2", "affine")]],
  ["chute-libre", "Chute libre", "Mécanique", "Sans vitesse initiale ni frottement, h = ½·g·t² : h est proportionnel à t², de pente g/2.", [colonne("Durée", "t", "s"), colonne("Hauteur de chute", "h", "m"), colonne("Durée au carré", "t2", "s²", "t^2")], [graphe("t2", "h", "affine")]],
  ["lentille", "Focale d'une lentille mince", "Optique", "1/OA′ − 1/OA = 1/f′, en valeurs algébriques : OA est négatif pour un objet réel. L'ordonnée à l'origine est 1/f′.", [colonne("Position de l'objet OA", "OA", "m"), colonne("Position de l'image OA′", "OAi", "m"), colonne("1/OA", "x", "1/m", "1/OA"), colonne("1/OA′", "y", "1/m", "1/OAi")], [graphe("x", "y", "affine")]],
  ["etalonnage", "Étalonnage d'un capteur", "Mesure", "La droite relie la grandeur de référence à l'indication du capteur : la pente est la sensibilité.", [colonne("Grandeur de référence", "x", ""), colonne("Indication du capteur", "y", "")], [graphe("x", "y", "affine")]],
];

export const MODELES_TP = liste.map(([id, titre, domaine, rappel, colonnes, graphiques]) => ({ id, titre, domaine, rappel, colonnes, graphiques }));

/** Nouveau TP vide d'après un modèle ; null si l'identifiant est inconnu. */
export function creerDepuisModele(id, { date = "", lignes = 5 } = {}) {
  const m = MODELES_TP.find((x) => x.id === id);
  if (!m) return null;
  const idDe = (symbole) => `c-${m.colonnes.findIndex((c) => c.symbole === symbole) + 1}`;
  const graphiques = m.graphiques.map((g, k) => ({ id: `g${k + 1}`, ...g, x: idDe(g.x), y: idDe(g.y) }));
  const { x, y, modele, logX, logY } = graphiques[0];
  return {
    version: 1, genre: "tp", id: `tp-${crypto.randomUUID()}`, titre: m.titre, date, objectif: "", materiel: "", protocole: "", analyse: "", conclusion: "",
    colonnes: m.colonnes.map((c, k) => ({ id: `c-${k + 1}`, ...c, incertitude: { type: "aucune" } })),
    lignes: Array.from({ length: lignes }, () => m.colonnes.map(() => null)), exclus: [], graphique: { x, y, modele, logX, logY }, graphiques, theorie: [],
  };
}
