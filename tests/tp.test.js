import test from "node:test";
import assert from "node:assert/strict";
import { insererLigne, supprimerLigne, supprimerColonne, trier, coller, dupliquer, graphiquesDe, proposerSymbole, creerHistorique, versTP } from "../js/tp.js";
import { MODELES_TP, creerDepuisModele } from "../js/modeles-tp.js";
import { MODELES, calculerTableau, comparerModeles, unitesParametres } from "../js/calcul.js";
import { valider, exporterJSON } from "../js/stockage.js";
import { versHTML, versMarkdown, versWord } from "../js/rapport.js";
import { simuler, MONTAGES } from "../js/circuit.js";

const colonne = (id, symbole, formule = null) => ({ id, nom: symbole, symbole, unite: "", formule, incertitude: { type: "aucune" } });
const tp = () => ({
  version: 1, genre: "tp", id: "a", titre: "Essai", colonnes: [colonne("x", "x"), colonne("y", "y"), colonne("z", "z", "-x")],
  lignes: [[3, 30, null], [1, 10, null], [null, null, null], [2, 20, null]], exclus: [{ ligne: 0, raison: "r3" }, { ligne: 3, raison: "r2" }],
  graphique: { x: "x", y: "y", modele: "affine", logX: false, logY: false }, theorie: [{ parametre: "a", valeur: 1, x: "x", y: "y" }],
});
const xs = (t) => t.lignes.map((l) => l[0]);
/** Raison d'exclusion -> valeur de x : doit rester la même quoi qu'on déplace. */
const liens = (t) => Object.fromEntries(t.exclus.map((e) => [e.raison, t.lignes[e.ligne][0]]));

test("lignes : insérer, supprimer et trier sans perdre le lien des exclusions, ni toucher au TP d'origine", () => {
  const t = tp(), copie = structuredClone(t);
  assert.deepEqual(xs(insererLigne(t, 1)), [3, null, 1, null, 2]); assert.deepEqual(liens(insererLigne(t, 1)), { r3: 3, r2: 2 });
  assert.deepEqual(xs(supprimerLigne(t, 0)), [1, null, 2]); assert.deepEqual(liens(supprimerLigne(t, 0)), { r2: 2 });
  assert.deepEqual(xs(trier(t, "x")), [1, 2, 3, null]); assert.deepEqual(liens(trier(t, "x")), { r3: 3, r2: 2 });
  assert.deepEqual(xs(trier(t, "x", -1)), [3, 2, 1, null]); assert.deepEqual(xs(trier(t, "z")), [3, 2, 1, null]);
  assert.deepEqual(t, copie);
  const c = supprimerColonne(t, "x");
  assert.deepEqual([c.colonnes.length, c.lignes[0], c.graphique.x, c.graphique.y, c.theorie], [2, [30, null], null, "y", []]);
});

test("coller à partir d'une case : lignes ajoutées, trous gardés, colonne calculée protégée, rien de perdu en silence", () => {
  const t = tp();
  let r = coller(t, 3, 1, "7,5\n\n8,5\n");
  assert.ok(r.ok); assert.deepEqual(r.tp.lignes.map((l) => l[1]), [30, 10, null, 7.5, null, 8.5]); assert.equal(r.tp.lignes.length, 6);
  r = coller(t, 0, 0, "1\t2\t99\n3\t4\t99");
  assert.deepEqual([r.tp.lignes[0], r.tp.lignes[1], r.ignorees], [[1, 2, null], [3, 4, null], 2]);
  r = coller(t, 0, 2, "1\t2"); assert.deepEqual([r.ok, r.code, r.tp], [false, "TROP_LARGE", t]);
  assert.equal(coller(t, 0, 0, "abc").code, "ILLISIBLE");
  assert.deepEqual(coller(t, 0, 0, "f (Hz)\tU (V)\n10\t5").entetes, [{ nom: "f", unite: "Hz" }, { nom: "U", unite: "V" }]);
  assert.deepEqual(t, tp());
});

test("symboles proposés : usuels, uniques, toujours acceptés dans une formule", () => {
  assert.deepEqual(["Intensité", "Tension", "Tension d'entrée", "Tension de sortie", "Fréquence", "Température", "Temps", "Us", "pi", "", "2x", "Déphasage"].map((n) => proposerSymbole(n)), ["I", "U", "Ue", "Us", "f", "T", "t", "Us", "v_pi", "v_", "x", "phi"]);
  assert.equal(proposerSymbole("Tension", ["U", "U_2"]), "U_3");
});

test("annuler et rétablir : frappe regroupée, branche abandonnée, limite, états indépendants", () => {
  let t = 0;
  const h = creerHistorique({ v: 0 }, { limite: 3, heure: () => t }), e = { v: 1 };
  h.noter(e, "case"); e.v = 99; t = 200; h.noter({ v: 2 }, "case"); t = 5000; h.noter({ v: 3 }, "case");
  assert.deepEqual([h.annuler(), h.annuler(), h.annuler()], [{ v: 2 }, { v: 0 }, null]);
  assert.deepEqual([h.retablir(), h.peutRetablir], [{ v: 2 }, true]);
  h.noter({ v: 4 }); assert.equal(h.peutRetablir, false); assert.deepEqual(h.annuler(), { v: 2 });
  for (let k = 0; k < 9; k++) h.noter({ v: k });
  let n = 0; while (h.annuler()) n++;
  assert.equal(n, 3);
});

test("dupliquer et graphiques multiples : aller-retour dans la sauvegarde, ancien TP toujours lisible", () => {
  const t = tp(), d = dupliquer({ ...t, revision: "r", modifieLe: 3 });
  assert.notEqual(d.id, t.id); assert.equal(d.titre, "Essai (copie)"); assert.equal(d.revision, undefined); assert.equal(d.modifieLe, undefined);
  assert.equal(graphiquesDe(t).length, 1); assert.equal(graphiquesDe(t)[0].x, "x");
  const n = valider(JSON.parse(exporterJSON({ ...t, graphiques: [{ id: "g1", titre: "A", ...t.graphique }, { id: "g2", titre: "B", ...t.graphique, x: "z", pirate: 1 }] })));
  assert.deepEqual(n.graphiques.map((g) => [g.id, g.titre, g.x, g.pirate]), [["g1", "A", "x", undefined], ["g2", "B", "z", undefined]]);
  assert.equal("graphiques" in valider(JSON.parse(exporterJSON(t))), false);
});

test("modèles de TP : utilisables, sans aucune valeur, enregistrables", () => {
  assert.equal(new Set(MODELES_TP.map((m) => m.id)).size, MODELES_TP.length);
  for (const { id } of MODELES_TP) {
    const t = creerDepuisModele(id);
    assert.ok(t.lignes.flat().every((v) => v === null) && t.theorie.length === 0 && !t.objectif && !t.conclusion, id);
    assert.deepEqual(calculerTableau(t).erreurs, [], id);
    for (const g of t.graphiques) assert.ok(t.colonnes.some((c) => c.id === g.x) && t.colonnes.some((c) => c.id === g.y) && (g.modele === "" || MODELES[g.modele]), id);
    assert.deepEqual(valider(JSON.parse(exporterJSON(t))), t, id);
    assert.equal(new Set(t.colonnes.map((c) => c.symbole)).size, t.colonnes.length);
  }
  assert.equal(creerDepuisModele("inconnu"), null);
  const p = creerDepuisModele("pendule"); p.lignes[0] = [1, 20, null, null];
  assert.deepEqual(calculerTableau(p).valeurs[0], [1, 20, 2, 4]);
});

test("comparer les modèles : le bon en tête, les paramètres en trop pénalisés, unités respectées", () => {
  const bruit = [0.3, -0.5, 0.1, 0.6, -0.4, -0.2, 0.5, -0.3, 0.2, -0.1];
  const pts = (f, s) => bruit.map((b, i) => ({ x: i + 1, y: f(i + 1) + s * b, ux: 0, uy: 0.5 * s, i }));
  const de = (l, m) => l.find((e) => e.modele === m);
  let c = comparerModeles(pts((x) => 3 * x + 10, 0.2));
  assert.equal(c[0].modele, "affine"); assert.equal(c[0].ecart, 0); assert.ok(de(c, "parabole").ecart > 2 && !de(c, "proportionnel").proche);
  assert.equal(comparerModeles(pts((x) => 5 * (1 - Math.exp(-x / 3)), 0.02))[0].modele, "chargeRC");
  c = comparerModeles(pts((x) => -10 * Math.log10(1 + (x / 3) ** 2), 0.05), { uniteY: "dB" });
  assert.equal(c[0].modele, "passeBas1dB"); assert.equal(de(c, "passeBas1"), undefined);
  assert.equal(de(comparerModeles(pts((x) => x, 1)), "passeBas1dB"), undefined);
  // Sans incertitudes : AICc = n·ln(SCR/n) + 2k + 2k(k+1)/(n−k−1), k compte la dispersion.
  c = comparerModeles(pts((x) => 3 * x + 10, 0.2).map((p) => ({ ...p, uy: null })));
  const a = de(c, "affine"), scr = a.resultat.residus.reduce((s, r) => s + r.residu ** 2, 0);
  assert.ok(Math.abs(a.aicc - (10 * Math.log(scr / 10) + 6 + 24 / 6)) < 1e-9);
  assert.ok(comparerModeles([{ x: 1, y: 1, i: 0 }, { x: 2, y: 2, i: 1 }, { x: 3, y: 3, i: 2 }]).every((e) => !e.ok));
  assert.ok(comparerModeles([]).every((e) => !e.ok));
});

test("unités : « 1/A » n'est plus écrit quand l'unité de y manque", () => {
  assert.deepEqual(unitesParametres("affine", "A", ""), [null, ""]); assert.deepEqual(unitesParametres("affine", "", "V"), ["V", "V"]);
  assert.deepEqual(unitesParametres("affine", "A", "V"), ["V/A", "V"]); assert.deepEqual(unitesParametres("affine", "", ""), ["", ""]);
  assert.deepEqual(unitesParametres("exponentielle", "s", ""), ["", "1/s"]);
});

test("du Labo vers un TP : marqué « valeurs simulées » partout", async () => {
  const m = MONTAGES.find((x) => x.id === "rc-passe-bas").montage, t = versTP(simuler(m), m);
  assert.ok(t.lignes.length <= 100 && t.simule && /simulées/.test(t.titre));
  assert.deepEqual([t.lignes[0][0], t.lignes.at(-1)[0]], [10, 100000]);
  assert.equal(valider(JSON.parse(exporterJSON(t))).simule, true);
  assert.match(versMarkdown(t, { tableau: calculerTableau(t) }), /ce ne sont pas des mesures/); assert.deepEqual(calculerTableau(t).erreurs, []);
});

test("compte rendu : plusieurs graphiques et images, adresses d'image filtrées", async () => {
  const t = tp(), tableau = calculerTableau(t);
  const r = { tableau, graphiques: [{ titre: "Un", svg: "<svg id='1'></svg>" }, { titre: "<b>", svg: null }], images: [{ legende: "Montage", src: "data:image/png;base64,AA" }, { legende: "", src: "javascript:alert(1)" }] };
  const html = versHTML(t, r);
  assert.match(html, /Graphique 1 et ajustement : Un/); assert.match(html, /Graphique 2 et ajustement : &lt;b&gt;/); assert.ok(html.includes("<svg id='1'>") && html.includes("data:image/png") && !html.includes("javascript:"));
  assert.equal(html.match(/Points exclus/g).length, 1);
  const png = new Uint8Array(40); png.set([0x89, 0x50, 0x4e, 0x47]); png[19] = 200; png[23] = 100;
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0, 50, 0, 100, 3, 0, 0, 0, 0]);
  const word = new TextDecoder().decode(await (await versWord(t, r, { graphiques: [new Blob([png]), null], images: [new Blob([jpeg]), new Blob(["x"])] })).arrayBuffer());
  assert.ok(word.includes("word/media/image1.jpeg") && word.includes("word/media/image2.png") && !word.includes("image3"));
  assert.equal(word.match(/<w:drawing>/g).length, 2); assert.ok(word.includes('cx="5700000" cy="2850000"'));
});
