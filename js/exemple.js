// EXEMPLE FICTIF : mesures inventées pour la démonstration (filtre RC passe-bas), aucun TP réel.

const mesures = [   // f (Hz), Ue (V), Us (V)
  [100, 5.01, 5.00], [200, 5.01, 4.96], [500, 5.00, 4.78], [1000, 5.00, 4.22], [1500, 4.99, 3.65],
  [2000, 5.00, 2.72], [3000, 5.00, 2.35], [5000, 4.99, 1.50], [10000, 4.99, 0.79], [20000, 4.98, 0.40],
];
const voltmetre = () => ({ type: "notice", pourcent: 1, digits: 3, pas: 0.01 });

export const EXEMPLE = {
  version: 1, genre: "tp", fictif: true, id: "exemple-filtre-rc",
  titre: "Filtre RC passe-bas (exemple fictif)", date: "2026-01-15",
  objectif: "Tracer le gain d'un filtre RC passe-bas en fonction de la fréquence et en déduire sa fréquence de coupure.",
  materiel: "Générateur de fonctions, multimètre, résistance de 1,0 kΩ (± 1 %), condensateur de 100 nF (± 5 %). Matériel et mesures inventés.",
  protocole: "On règle la fréquence du générateur, puis on relève les tensions efficaces d'entrée Ue et de sortie Us.",
  analyse: "", conclusion: "",
  colonnes: [
    { id: "c-f", nom: "Fréquence", symbole: "f", unite: "Hz", formule: null, incertitude: { type: "relative", pourcent: 0.5 } },
    { id: "c-ue", nom: "Tension d'entrée", symbole: "Ue", unite: "V", formule: null, incertitude: voltmetre() },
    { id: "c-us", nom: "Tension de sortie", symbole: "Us", unite: "V", formule: null, incertitude: voltmetre() },
    { id: "c-g", nom: "Gain", symbole: "G", unite: "dB", formule: "20*log10(Us/Ue)", incertitude: { type: "aucune" } },
  ],
  lignes: mesures.map((l) => [...l, null]),
  exclus: [],
  graphique: { x: "c-f", y: "c-g", modele: "passeBas1dB", logX: true, logY: false },
  // fc = 1 / (2πRC) ; tolérances lues comme des lois rectangulaires (divisées par √3)
  theorie: [{ parametre: "fc", valeur: 1592, u: 47, unite: "Hz", modele: "passeBas1dB", x: "c-f", y: "c-g" }],
};
