// Défauts trouvés par l'Audit de la v1 : un test par cas.
import test from "node:test";
import assert from "node:assert/strict";
import { ajuster, calculerTableau, comparer, unitesParametres, MODELES, suspects } from "../js/calcul.js";
import { versMarkdown } from "../js/rapport.js";
import { lireTexte } from "../js/import.js";

const col = (id, unite, incertitude = { type: "aucune" }) => ({ id, nom: id, symbole: id, unite, formule: null, incertitude });
function rapport(colonnes, lignes, modele, theorie = [], plus = {}) {
  const tp = { titre: "essai", colonnes, lignes, exclus: [], graphique: { x: colonnes[0].id, y: colonnes[1].id, modele, ...plus }, theorie };
  const tableau = calculerTableau(tp);
  const ajustement = ajuster(tableau.valeurs.map((l, i) => ({ x: l[0], y: l[1], ux: tableau.u[i][0], uy: tableau.u[i][1], i })), modele);
  const unites = unitesParametres(modele, colonnes[0].unite, colonnes[1].unite);
  const comparaisons = theorie.map((t) => { const k = ajustement.parametres.findIndex((q) => q.nom === t.parametre), { valeur, u } = ajustement.parametres[k]; return { parametre: t.parametre, valeur, u, reference: t.valeur, uRef: t.u, unite: unites[k], ...comparer(valeur, u, t.valeur, t.u) }; });
  const masques = lignes.flatMap((l, i) => (plus.logX && l[0] <= 0 ? [i] : []));
  return { ajustement, comparaisons, texte: versMarkdown(tp, { tableau, ajustement, suspects: suspects(ajustement), comparaisons, unites, masques, svg: null }) };
}
const KHZ = [[0.1, 0], [0.5, -0.4], [1, -1.4], [2, -4.2], [5, -10.4], [10, -16]];

test("1. l'unité du paramètre vient des axes", () => {
  const r = rapport([col("f", "kHz"), col("G", "dB")], KHZ, "passeBas1dB", [{ parametre: "fc", valeur: 1.592, u: null }]);
  assert.match(r.texte, /\| fc \| \(1,589 ± 0,012\) kHz \|/);
  assert.doesNotMatch(r.texte, /1,589[^|]* Hz/);
  assert.match(r.texte, /1,592 kHz \(incertitude inconnue\)/);
});

test("1. unités de chaque modèle", () => {
  for (const [id, m] of Object.entries(MODELES)) assert.equal(unitesParametres(id, "s", "V").filter((u) => u === null).length, id === "puissance" ? 1 : 0, id);
  const u = (id, x, y) => unitesParametres(id, x, y);
  assert.deepEqual(u("affine", "s", "V"), ["V/s", "V"]); assert.deepEqual(u("affine", "m/s", "V"), ["V/(m/s)", "V"]);
  assert.deepEqual(u("affine", "V", "V"), ["", "V"]); assert.deepEqual(u("affine", "", "V"), ["V", "V"]);
  assert.deepEqual(u("parabole", "s", "m"), ["m/s²", "m/s", "m"]); assert.deepEqual(u("exponentielle", "s", "V"), ["V", "1/s"]);
  assert.deepEqual(u("chargeRC", "ms", "V"), ["V", "ms"]); assert.deepEqual(u("puissance", "s", "V"), [null, ""]);
  assert.deepEqual(u("inconnu", "s", "V"), []);
});

test("3. incertitude nulle : raison et lignes données", () => {
  const u = { type: "relative", pourcent: 1 };
  const r = rapport([col("t", "s"), col("U", "V", u)], [[0, 0], [1, 2.05], [2, 3.9], [3, 6.1], [4, 7.95]], "affine");
  assert.deepEqual(r.ajustement.nonPondere, { cause: "nulle", lignes: [0] });
  assert.match(r.texte, /incertitude nulle sur la ligne 1/);
  const v = rapport([col("t", "s"), col("U", "V")], [[0, 0], [1, 2.05], [2, 3.9]], "affine");
  assert.equal(v.ajustement.nonPondere.cause, "inconnue");
});

test("4. point masqué par l'échelle log : dit dans le compte rendu", () => {
  const r = rapport([col("t", "s"), col("U", "V")], [[0, 30], [1, 2], [2, 4], [3, 6]], "affine", [], { logX: true });
  assert.match(r.texte, /invisible sur l'échelle logarithmique mais prise en compte dans l'ajustement : la ligne 1/);
});

test("5. incertitudes inconnues : signalées", () => {
  const r = rapport([col("t", "s"), col("U", "V", { type: "absolue", valeur: 0.1 })], [[0, 0], [1, 2.05], [2, 3.9]], "affine", [{ parametre: "a", valeur: 2, u: null, unite: "" }]);
  assert.equal(r.ajustement.uxInconnue, true);
  assert.match(r.texte, /abscisse n'est pas renseignée/);
  assert.match(r.texte, /est supposée exacte/);
});

test("7. imports ambigus : refusés ou signalés", () => {
  assert.equal(lireTexte("1 000 4,98\n2 500 3,1").ok, false);
  assert.equal(lireTexte("f,Us\n1,5,4,98\n2,5,3,1").ok, false);
  assert.match(lireTexte("1 500 4,98\n2 500 3,1").avertissements.join(), /coupé en deux/);
  assert.match(lireTexte("1,5,4,98\n2,5,3,1").avertissements.join(), /séparateur/);
  assert.deepEqual(lireTexte("100 4,98\n200 3,1").avertissements, []);
  assert.deepEqual(lireTexte("1.5,4.98\n2.5,3.1").avertissements, []);
});

test("10. mesures brutes : aucun chiffre perdu", () => {
  const r = rapport([col("t", "s"), col("U", "V")], [[0, 12.345678], [1, 13], [2, 14]], "affine");
  assert.match(r.texte, /12,345678/);
});
