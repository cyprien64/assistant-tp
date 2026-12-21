import test from "node:test";
import assert from "node:assert/strict";
import { simuler, netliste, superposer, lireValeur, ecrireValeur, MONTAGES, BORNES } from "../js/circuit.js";
import { valider } from "../js/stockage.js";

const proche = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} au lieu de ${b} (± ${tol})`);
const charger = (id) => structuredClone(MONTAGES.find((m) => m.id === id).montage);
const lancer = (m) => { const r = simuler(m); assert.ok(r.ok, JSON.stringify(r.erreurs)); return r; };
const serie = (r, nom = "Us") => r.series.find((s) => s.nom === nom);
const regler = (m, id, p) => { Object.assign(m.composants.find((c) => c.id === id).params, p); return m; };
const codes = (l) => l.map((e) => e.code);

test("montages prêts : chargeables, simulés sans erreur, valides après sauvegarde", () => {
  assert.equal(MONTAGES.length, 10);
  for (const { id, montage } of MONTAGES) {
    const r = lancer(montage);
    assert.deepEqual(codes(r.avertissements).filter((x) => x !== "AOP_SATURE"), [], id);
    assert.deepEqual(valider(JSON.parse(JSON.stringify(montage))).composants, montage.composants);
  }
});

test("repos : pont diviseur, diode, source de courant", () => {
  proche(lancer(charger("pont-diviseur")).series[1].valeurs[0], 10 * 2200 / 3200, 1e-6);
  // V = 5 V, R = 1 kΩ, diode : solution de (5 − v)/R = Is·(exp(v/(n·VT)) − 1), par dichotomie
  const m = charger("pont-diviseur");
  regler(m, "V1", { amplitude: 5 });
  const d = m.composants.find((c) => c.id === "R2");
  Object.assign(d, { type: "diode", params: { Is: 1e-12, n: 1 } });
  let a = 0, b = 1;
  for (let k = 0; k < 80; k++) { const v = (a + b) / 2; if ((5 - v) / 1000 > 1e-12 * Math.expm1(v / 0.025852)) a = v; else b = v; }
  proche(lancer(m).series[1].valeurs[0], a, 1e-7);
  Object.assign(d, { rotation: 270 });
  proche(lancer(m).series[1].valeurs[0], 5, 1e-6);
  const i = charger("pont-diviseur");
  Object.assign(i.composants.find((c) => c.id === "V1"), { type: "sourceCourant", params: { I: 0.002 } });
  proche(lancer(i).series[1].valeurs[0], 4.4, 1e-6);
});

test("fréquentiel : RC et RLC contre les formules", () => {
  for (const [id, h] of [["rc-passe-bas", (x) => [1 / Math.hypot(1, x), -Math.atan(x)]], ["rc-passe-haut", (x) => [x / Math.hypot(1, x), Math.PI / 2 - Math.atan(x)]]]) {
    const r = lancer(charger(id)), s = serie(r);
    r.axe.forEach((f, k) => { const [g, phi] = h(2 * Math.PI * f * 1e-4); proche(s.gainDB[k], 20 * Math.log10(g), 1e-5); proche(s.phase[k], phi * 180 / Math.PI, 1e-4); });
  }
  const m = charger("rlc-serie");
  m.analyse = { type: "frequentielle", fMin: 100, fMax: 1e5, pointsParDecade: 40 };
  const r = lancer(m), s = serie(r);
  r.axe.forEach((f, k) => { const w = 2 * Math.PI * f; proche(s.module[k], 1 / Math.hypot(1 - 1e-9 * w * w, 1e-5 * w), 1e-5); });
  assert.ok(s.phase.at(-1) < -170 && s.phase.at(-1) > -180);
});

test("temporel : charge RC, RLC amorti, sinus, contre les solutions exactes", () => {
  const m = regler(charger("rc-passe-bas"), "V1", { forme: "continue", amplitude: 5 });
  m.analyse = { type: "temporelle", duree: 5e-4, pas: 5e-6 };
  let r = lancer(m);
  r.axe.forEach((t, k) => proche(serie(r).valeurs[k], 5 * -Math.expm1(-t / 1e-4), 5e-3));
  // réponse à un échelon de −1 à +1 : après t = 0, sous-amortie, depuis 0
  m.composants = charger("rlc-serie").composants; Object.assign(m, { fils: charger("rlc-serie").fils, sondes: charger("rlc-serie").sondes });
  r = lancer(m);
  const al = 100 / 0.02, w = Math.sqrt(1e9 - al * al);
  r.axe.forEach((t, k) => proche(serie(r).valeurs[k], 1 - Math.exp(-al * t) * (Math.cos(w * t) + al / w * Math.sin(w * t)), 2e-3));
  // régime sinusoïdal : transitoire compris
  const s = charger("rc-passe-bas");
  s.analyse = { type: "temporelle", duree: 2e-3, pas: 1e-5 };
  r = lancer(s);
  const x = 2 * Math.PI * 0.1, g = 1 / (1 + x * x);
  r.axe.forEach((t, k) => proche(serie(r).valeurs[k], g * (Math.sin(2000 * Math.PI * t) - x * Math.cos(2000 * Math.PI * t) + x * Math.exp(-t / 1e-4)), 1e-3));
});

test("temporel : front carré exact, même hors de la grille de temps", () => {
  const m = regler(charger("rc-passe-bas"), "V1", { forme: "carre", frequence: 700 });
  m.analyse = { type: "temporelle", duree: 3e-3, pas: 1e-5 };
  const r = lancer(m), tau = 1e-4, demi = 1 / 1400;
  const exact = (t) => { let v = 0, e = 1, t0 = 0; while (t - t0 > demi) { v = e + (v - e) * Math.exp(-demi / tau); e = -e; t0 += demi; } return e + (v - e) * Math.exp(-(t - t0) / tau); };
  r.axe.forEach((t, k) => proche(serie(r).valeurs[k], exact(t), 3e-3));
});

test("AOP : gains, sommateur, intégrateur, comparateur, saturation", () => {
  const max = (l) => l.reduce((a, b) => Math.max(a, b)), min = (l) => l.reduce((a, b) => Math.min(a, b));
  const compare = (id, attendu, tol) => { const r = lancer(charger(id)); r.axe.forEach((t, k) => proche(serie(r).valeurs[k], attendu(Math.sin(2000 * Math.PI * t)), tol)); };
  compare("aop-suiveur", (e) => e, 1e-4);
  compare("aop-inverseur", (e) => -10 * e, 1e-3);
  compare("aop-non-inverseur", (e) => 11 * e, 1e-3);
  compare("aop-sommateur", (e) => -(e + 2), 1e-3);
  let r = simuler(regler(charger("aop-inverseur"), "V1", { amplitude: 2 }));
  proche(max(serie(r).valeurs), 13, 1e-6); proche(min(serie(r).valeurs), -13, 1e-6);
  assert.ok(codes(r.avertissements).includes("AOP_SATURE"));
  r = lancer(charger("aop-integrateur"));      // R2 en parallèle : −100·(1 − exp(−t/10 ms)) pendant la première alternance
  proche(serie(r).valeurs[100], 100 * Math.expm1(-0.05), 1e-3);
  r = lancer(charger("aop-comparateur"));
  r.axe.forEach((t, k) => { const e = 5 * Math.sin(2000 * Math.PI * t) - 2; if (Math.abs(e) > 0.2) proche(serie(r).valeurs[k], 13 * Math.sign(e), 1e-6); });
  const b = charger("aop-inverseur"); b.analyse = { type: "frequentielle", fMin: 10, fMax: 1e4, pointsParDecade: 10 };
  serie(lancer(b)).gainDB.forEach((v) => proche(v, 20, 1e-3));
});

test("trigger de Schmitt : hystérésis conservée", () => {
  // comparateur inverseur : e+ relié à la sortie par R2 et à la masse par R1, seuils ± 13·R1/(R1+R2) = ± 6,5 V
  const m = charger("aop-non-inverseur");
  const u = m.composants.find((c) => c.id === "U1");
  u.params = { vsatPlus: 13, vsatMoins: -13 };
  // échange des entrées : on retourne les fils d'entrée
  m.composants = [
    { id: "V1", type: "sourceTension", x: 0, y: 11, rotation: 90, params: { forme: "triangle", amplitude: 10, frequence: 100, decalage: 0, phase: 0 } }, u,
    { id: "R1", type: "resistance", x: 13, y: 15, rotation: 90, params: { R: 1000 } }, { id: "R2", type: "resistance", x: 16, y: 13, rotation: 0, params: { R: 1000 } },
    { id: "M1", type: "masse", x: 0, y: 13, rotation: 0, params: {} }, { id: "M2", type: "masse", x: 13, y: 17, rotation: 0, params: {} }];
  m.fils = [[0, 9, 13, 9], [13, 11, 13, 13], [13, 13, 14, 13], [18, 13, 19, 13], [19, 13, 19, 10]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 }));
  m.sondes = [{ id: "a", nom: "Ue", x: 0, y: 9 }, { id: "b", nom: "Us", x: 19, y: 10 }];
  m.analyse = { type: "temporelle", duree: 0.02, pas: 2e-5 };
  const r = lancer(m), ue = serie(r, "Ue").valeurs, us = serie(r).valeurs;
  const bascules = us.flatMap((v, k) => (k && v * us[k - 1] < 0 ? [ue[k]] : []));
  assert.equal(bascules.length, 4);
  bascules.forEach((v, k) => proche(v, k % 2 ? -6.5 : 6.5, 0.15));
  m.analyse = { type: "repos" };
  assert.ok(codes(lancer(m).avertissements).includes("PLUSIEURS_ETATS"));
});

test("redresseur à diode avec condensateur : cohérent quand on affine le pas", () => {
  const m = regler(charger("rc-passe-bas"), "V1", { amplitude: 10, frequence: 50 });
  Object.assign(m.composants.find((c) => c.id === "R1"), { type: "diode", params: { Is: 2.52e-9, n: 1.752 } });
  m.composants.push({ id: "R2", type: "resistance", x: 18, y: 9, rotation: 90, params: { R: 10000 } });
  regler(m, "C1", { C: 1e-5 });
  m.fils.push({ x1: 14, y1: 4, x2: 18, y2: 4 }, { x1: 18, y1: 4, x2: 18, y2: 7 }, { x1: 18, y1: 11, x2: 18, y2: 13 }, { x1: 18, y1: 13, x2: 14, y2: 13 });
  m.analyse = { type: "temporelle", duree: 0.04, pas: 1e-4 };
  const a = lancer(m); m.analyse.pas = 1e-5; const b = lancer(m);
  serie(a).valeurs.forEach((v, k) => proche(v, serie(b).valeurs[10 * k], 0.02));
  const pic = Math.max(...serie(b).valeurs); assert.ok(pic > 9 && pic < 9.7, String(pic));
});

test("erreurs dites clairement, sans courbe", () => {
  const cas = (f, code) => { const m = charger("rc-passe-bas"); f(m); const r = simuler(m); assert.equal(r.ok, false, code); assert.ok(codes(r.erreurs).includes(code), `${code} : ${codes(r.erreurs)}`); assert.deepEqual(r.series, []); };
  const enlever = (m, id) => { m.composants = m.composants.filter((c) => c.id !== id); };
  cas((m) => enlever(m, "M1"), "PAS_DE_MASSE");
  cas((m) => { m.composants = []; }, "VIDE");
  cas((m) => { m.sondes = []; }, "AUCUNE_SONDE");
  cas((m) => { m.composants.push({ id: "R9", type: "resistance", x: 40, y: 40, rotation: 0, params: { R: 1 } }); }, "NOEUD_FLOTTANT");
  cas((m) => { m.composants.push({ id: "V2", type: "sourceTension", x: 4, y: 9, rotation: 90, params: { forme: "continue", amplitude: 1 } }); }, "BOUCLE_DE_SOURCES");
  cas((m) => { m.fils.push({ x1: 4, y1: 4, x2: 4, y2: 13 }); }, "BOUCLE_DE_SOURCES");
  cas((m) => regler(m, "R1", { R: 0 }), "VALEUR");
  cas((m) => regler(m, "C1", { C: null }), "VALEUR");
  cas((m) => regler(m, "V1", { forme: "continue" }), "AUCUNE_ENTREE");
  cas((m) => { m.analyse = { type: "temporelle", duree: 0.01, pas: 0.001 }; }, "PAS_TROP_GRAND");
  cas((m) => { m.analyse = { type: "temporelle", duree: 1, pas: 1e-9 }; }, "ANALYSE");
  cas((m) => { m.analyse = { type: "frequentielle", fMin: 0, fMax: 10 }; }, "ANALYSE");
  cas((m) => { Object.assign(m.composants.find((c) => c.id === "R1"), { type: "bobine", params: { L: 0.01 } }); Object.assign(m.composants.find((c) => c.id === "C1"), { type: "bobine", params: { L: 0.01 } }); m.analyse = { type: "repos" }; }, "BOUCLE_DE_SOURCES");
  const i = charger("rc-passe-bas");
  Object.assign(i.composants.find((c) => c.id === "V1"), { type: "sourceCourant", params: { I: 0.001 } });
  i.analyse = { type: "repos" };
  assert.deepEqual(codes(simuler(i).erreurs), ["TENSION_IRREALISTE"]);
});

test("nœuds : croisement sans liaison, liaison en T, rotation", () => {
  const f = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
  const base = { composants: [{ id: "M1", type: "masse", x: 0, y: 5, rotation: 0 }, { id: "R1", type: "resistance", x: 5, y: 8, rotation: 90, params: { R: 1 } }], sondes: [] };
  const relie = (fils) => netliste({ ...base, fils }).elements[0].noeuds[0] === 0;
  assert.equal(relie([f(0, 5, 10, 5), f(5, 6, 5, 2)]), false);     // croisement
  assert.equal(relie([f(0, 5, 10, 5), f(5, 6, 5, 5)]), true);      // liaison en T
  for (const [t, b] of Object.entries(BORNES)) assert.ok(b.every((q) => Number.isInteger(q.dx) && Number.isInteger(q.dy)), t);
});

test("superposition des mesures", () => {
  const r = lancer(charger("rc-passe-bas"));
  const s = superposer(r, [{ x: 1591.549, y: -3.0103, uy: 0.1, ux: 0, i: 4 }, { x: 1e7, y: 0, i: 5 }, { x: 159.1549, y: 0.9568, uy: null, i: 6 }], { sondeId: "S2", grandeur: "gainDB" });
  assert.deepEqual(s.ecarts.map((e) => e.i), [4, 6]); assert.equal(s.horsDomaine, 1);
  proche(s.ecarts[0].ecart, 0, 0.005); proche(s.ecarts[1].ecart, 1, 0.005); assert.equal(s.ecarts[1].normalise, null);
  proche(superposer(r, [{ x: 1591.549, y: 315, i: 0 }], { sondeId: "S2", grandeur: "phase" }).ecarts[0].ecart, 0, 0.1);
});

test("valeurs avec préfixe", () => {
  for (const [t, v] of [["4,7k", 4700], ["4k7", 4700], ["100 nF", 1e-7], ["10µ", 1e-5], ["10uF", 1e-5], ["1M", 1e6], ["1m", 1e-3], ["2.2 kΩ", 2200], ["-3,5", -3.5], ["1e3", 1000]]) proche(lireValeur(t), v, Math.abs(v) * 1e-12);
  for (const t of ["", "abc", "1k2k", "1,2,3", "5x"]) assert.equal(lireValeur(t), null, t);
  for (const [v, t] of [[4700, "4,7 kΩ"], [999.99999, "1 kΩ"], [0, "0 Ω"], [1e6, "1 MΩ"], [47, "47 Ω"]]) assert.equal(ecrireValeur(v, "Ω"), t);
  assert.equal(ecrireValeur(1e-7, "F"), "100 nF"); assert.equal(ecrireValeur(-0.002, "A"), "−2 mA");
});
