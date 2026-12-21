import test from "node:test";
import assert from "node:assert/strict";
import { EXEMPLE } from "../js/exemple.js";
import { calculerTableau, ajuster, suspects, comparer, unitesParametres } from "../js/calcul.js";
import { versHTML, versMarkdown, versWord } from "../js/rapport.js";
import { valider, exporterJSON } from "../js/stockage.js";
import { echelle, graduer, etiqueter } from "../js/graphique.js";

function analyser(tp) {
  const tableau = calculerTableau(tp);
  const [jx, jy] = [tp.graphique.x, tp.graphique.y].map((id) => tp.colonnes.findIndex((c) => c.id === id));
  const points = tableau.valeurs.map((l, i) => ({ x: l[jx], y: l[jy], ux: tableau.u[i][jx], uy: tableau.u[i][jy], i })).filter((p) => !tp.exclus.some((e) => e.ligne === p.i));
  const ajustement = ajuster(points, tp.graphique.modele);
  const unites = unitesParametres(ajustement.modele, tp.colonnes[jx].unite, tp.colonnes[jy].unite);
  const comparaisons = tp.theorie.map((t) => { const p = ajustement.parametres.find((x) => x.nom === t.parametre); return { parametre: p.nom, valeur: p.valeur, u: p.u, reference: t.valeur, uRef: t.u, unite: t.unite, ...comparer(p.valeur, p.u, t.valeur, t.u) }; });
  return { tableau, ajustement, suspects: suspects(ajustement), comparaisons, unites, masques: [], svg: "<svg></svg>" };
}

test("exemple fictif : le point douteux ressort, puis l'exclusion rapproche fc de la théorie", () => {
  const tp = structuredClone(EXEMPLE);
  const avant = analyser(tp);
  assert.deepEqual(avant.tableau.erreurs, []);
  assert.deepEqual(avant.suspects.map((s) => s.i), [5]);
  tp.exclus.push({ ligne: 5, raison: "lecture à refaire" });
  const apres = analyser(tp);
  assert.deepEqual(apres.suspects, []);
  assert.ok(apres.comparaisons[0].ecartNormalise < 2, String(apres.comparaisons[0].ecartNormalise));
  assert.match(versMarkdown(tp, apres), /Ligne 6 : lecture à refaire/);
});

test("HTML : tout texte saisi est échappé", () => {
  const mal = `<img src=x onerror="alert(1)">'&`;
  const tp = structuredClone(EXEMPLE);
  Object.assign(tp, { titre: mal, objectif: mal, conclusion: mal, exclus: [{ ligne: 0, raison: mal }] });
  tp.colonnes[0].nom = mal; tp.colonnes[0].unite = mal;
  tp.theorie[0].unite = mal;
  const r = analyser(tp);
  r.suspects = [{ i: 1, raison: mal }];
  const html = versHTML(tp, r);
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img"));
  assert.ok(!versMarkdown(tp, r).includes("<img".replace("<", "\n<")));
});

test("ce qui manque s'affiche à compléter, sans conclusion inventée", () => {
  const vide = { titre: "", colonnes: [{ id: "a", nom: "x", symbole: "x", unite: "", formule: null, incertitude: { type: "aucune" } }], lignes: [[null]], exclus: [], graphique: {}, theorie: [] };
  const html = versHTML(vide, { tableau: calculerTableau(vide), ajustement: null, suspects: [], comparaisons: [], svg: null });
  assert.equal(html.match(/à compléter/g).length, 7);
});

test("Word : archive cohérente", async () => {
  const b = await versWord(EXEMPLE, analyser(EXEMPLE), null);
  const o = new Uint8Array(await b.arrayBuffer());
  assert.deepEqual([...o.slice(0, 4)], [0x50, 0x4b, 3, 4]);
  assert.match(new TextDecoder().decode(o), /<w:body>.*Filtre RC/s);
});

test("sauvegarde JSON : aller-retour et fichiers abîmés", () => {
  assert.deepEqual(valider(JSON.parse(exporterJSON({ ...EXEMPLE, modifieLe: 5 }))), EXEMPLE);
  for (const x of [null, [], 3, {}, { version: 2 }, { version: 1 }, { version: 1, colonnes: [], lignes: [] }, { version: 1, colonnes: [{ id: "a" }, { id: "a" }], lignes: [] },
    { version: 1, colonnes: [{ id: "a" }], lignes: [3] }, { version: 1, genre: "montage", composants: [{ id: "x", type: "bombe", x: 0, y: 0 }] }]) assert.throws(() => valider(x));
  const t = valider({ version: 1, id: "a", colonnes: [{ nom: "x", symbole: "x" }], lignes: [["texte", 5], [2]], exclus: [{ ligne: 99, raison: "" }], pirate: 1 });
  assert.deepEqual(t.lignes, [[null], [2]]); assert.deepEqual(t.exclus, []); assert.equal(t.pirate, undefined);
});

test("axes", () => {
  assert.deepEqual(graduer(0, 10, 5), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(graduer(-0.35, 0.35, 6), [-0.2, 0, 0.2]);
  assert.deepEqual(echelle([100, 10000], true).majeures, [100, 1000, 10000]);
  assert.ok(echelle([3, 3.2], true).majeures.length >= 2);
  assert.ok(echelle([5, 5], false).max > 5);
  assert.ok(echelle([], true).majeures.length);
  const e = echelle([-1, 0, 10, 1000], true); assert.ok(e.min > 1);
  assert.equal(etiqueter(10000), "10\u202f000"); assert.equal(etiqueter(1e-6), "10⁻⁶"); assert.equal(etiqueter(-2.5e6), "−2,5·10⁶"); assert.equal(etiqueter(0.1 + 0.2), "0,3");
});
