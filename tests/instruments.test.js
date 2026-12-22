import test from "node:test";
import assert from "node:assert/strict";
import { lireCourbe, mesurerSignal, dephasage, mesurerBode, pente, calibreAuto, calibreVoisin } from "../js/instruments.js";
import { simuler, multimetre, reglageTemps, reglageBode, voieDe, analyser, serieE, bornesDe, MONTAGES } from "../js/circuit.js";
import { creerSimulateur } from "../js/simulateur.js";
import { valider } from "../js/stockage.js";

const proche = (a, b, tol) => assert.ok(a !== null && Math.abs(a - b) <= tol, `${a} au lieu de ${b} (± ${tol})`);
const charger = (id) => structuredClone(MONTAGES.find((m) => m.id === id).montage);
const regler = (m, id, p) => { Object.assign(m.composants.find((c) => c.id === id).params, p); return m; };
const axe = (duree, n) => Array.from({ length: n + 1 }, (_, k) => duree * k / n);

test("oscilloscope : sinus, carré et triangle contre les valeurs exactes", () => {
  const t = axe(0.00537, 2000), w = 2 * Math.PI * 1000;                   // nombre de périodes non entier
  const s = mesurerSignal(t, t.map((x) => 1 + 2 * Math.sin(w * x + 0.4)));
  proche(s.frequence, 1000, 0.05); proche(s.cac, 4, 1e-3); proche(s.moyenne, 1, 1e-4);
  proche(s.efficace, Math.sqrt(1 + 2), 1e-3); proche(s.efficaceAC, Math.SQRT2, 1e-3);
  const tri = mesurerSignal(t, t.map((x) => { const q = (x * 1000 + 0.1) % 1; return 3 * (q < 0.5 ? 4 * q - 1 : 3 - 4 * q); }));
  proche(tri.efficace, 3 / Math.sqrt(3), 5e-3); proche(tri.moyenne, 0, 5e-3);
  const carre = mesurerSignal(t, t.map((x) => ((x * 1000 + 0.1) % 1 < 0.5 ? 5 : -5)));
  proche(carre.efficace, 5, 0.03); proche(carre.frequence, 1000, 3); assert.equal(carre.cac, 10);
});

test("oscilloscope : ce qui n'est pas mesurable vaut null", () => {
  const t = axe(1, 100);
  const c = mesurerSignal(t, t.map(() => 3));
  assert.equal(c.frequence, null); proche(c.efficace, 3, 1e-12); assert.equal(c.cac, 0);
  assert.equal(mesurerSignal(t, t.map((x) => 1 - Math.exp(-5 * x))).frequence, null);
  assert.equal(mesurerSignal(t, t.map((x) => Math.sin(2 * Math.PI * x))).frequence, null);      // une seule période : rien à comparer
  assert.equal(mesurerSignal(t, t, { debut: 0.5, fin: 2 }).cac, null);
  assert.equal(mesurerSignal([], []).cac, null);
  assert.equal(dephasage(t, t.map(() => 1), t).degres, null);
  const s = t.map((x) => Math.sin(20 * Math.PI * x));
  assert.equal(dephasage(t, s, t.map(() => 1)).degres, null);
  assert.equal(lireCourbe(t, s, 1.2), null); assert.equal(lireCourbe([0, 1], [null, 2], 0.5), null);
});

test("RC à sa fréquence de coupure : −45° et gain 1/√2, en régime établi", () => {
  const m = regler(charger("rc-passe-bas"), "V1", { frequence: 1 / (2 * Math.PI * 1e-4) });
  const r = simuler({ ...m, analyse: { type: "temporelle", ...reglageTemps(m) } });
  const [e, s] = r.series.map((x) => x.valeurs), d = dephasage(r.axe, e, s);
  proche(d.degres, -45, 0.1); proche(d.retard, 1 / d.frequence / 8, 1e-6);
  proche(mesurerSignal(r.axe, s).cac / mesurerSignal(r.axe, e).cac, Math.SQRT1_2, 1e-3);
  proche(Math.abs(dephasage(r.axe, e, e.map((v) => -v)).degres), 180, 1e-6);
});

// Vraies valeurs en régime établi : gain 1/√(1 + (ωRC)²), déphasage −atan(ωRC), moyenne égale au décalage.
test("régime établi : juste dès la première période affichée, même quand R·C dure cent périodes", () => {
  for (const [R, decalage] of [[1e4, 0], [1e4, 2], [1e5, 2]]) {
    const m = regler(regler(charger("rc-passe-bas"), "R1", { R }), "V1", { decalage }), x = 2 * Math.PI * 1000 * R * 1e-7, cac = 2 / Math.hypot(1, x);
    const r = simuler({ ...m, analyse: { type: "temporelle", ...reglageTemps(m) } }), [e, s] = r.series.map((v) => v.valeurs), mes = mesurerSignal(r.axe, s);
    assert.equal(r.etabli, true); assert.equal(mes.etabli, true);
    proche(mes.cac, cac, cac * 0.005); proche(mes.moyenne, decalage, 0.005 * cac); proche(mes.frequence, 1000, 0.5);
    proche(dephasage(r.axe, e, s).degres, -Math.atan(x) * 180 / Math.PI, 0.1);
    // Depuis le démarrage, avec un transitoire long : signalé, et rien de faux n'est affirmé.
    const d = simuler({ ...m, analyse: { type: "temporelle", ...reglageTemps(m), regime: "demarrage" } }), us = d.series[1].valeurs, md = mesurerSignal(d.axe, us);
    assert.deepEqual([md.etabli, md.frequence, dephasage(d.axe, d.series[0].valeurs, us).degres], [false, null, null]);
  }
  for (const { id, montage } of MONTAGES.filter((k) => k.id !== "pont-diviseur")) {
    const r = simuler({ ...montage, analyse: { type: "temporelle", ...reglageTemps(montage) } }), f = montage.composants.find((c) => c.id === "V1").params.frequence;
    assert.equal(r.etabli, true, id); assert.ok(!r.avertissements.some((a) => a.code === "PRECISION"), id);
    for (const s of r.series) proche(mesurerSignal(r.axe, s.valeurs).frequence, f, f * 0.003);
  }
});

test("régime établi non linéaire : redresseur avec condensateur, comparé à une longue attente", () => {
  const m = charger("rc-passe-bas");
  Object.assign(m.composants.find((c) => c.id === "R1"), { type: "diode", params: { Is: 2.52e-9, n: 1.752 } });
  regler(m, "V1", { amplitude: 5 }); regler(m, "C1", { C: 1e-6 });
  m.composants.push({ id: "R9", type: "resistance", x: 18, y: 9, rotation: 90, params: { R: 1e4 } });
  m.fils.push({ x1: 14, y1: 4, x2: 18, y2: 4 }, { x1: 18, y1: 4, x2: 18, y2: 7 }, { x1: 18, y1: 11, x2: 18, y2: 13 }, { x1: 18, y1: 13, x2: 14, y2: 13 });
  const r = simuler({ ...m, analyse: { type: "temporelle", ...reglageTemps(m) } });
  const long = simuler({ ...m, analyse: { type: "temporelle", duree: 0.1, pas: 1e-5 } });
  assert.equal(r.etabli, true);
  const a = mesurerSignal(r.axe, r.series[1].valeurs), b = mesurerSignal(long.axe, long.series[1].valeurs);
  proche(a.moyenne, b.moyenne, 0.005); proche(a.cac, b.cac, 0.01);
});

/** Montage décrit par ses nœuds : [type, params, nœud, nœud, …]. Chaque borne est reliée à un point propre à son nœud. */
function parNoeuds(elements, sondes = ["e", "s"]) {
  const lieux = {}, lieu = (n) => (lieux[n] ??= { x: -1009 - Object.keys(lieux).length * 211, y: 7001 + Object.keys(lieux).length * 577 }), composants = [], fils = [];
  [...elements, ["masse", {}, "0"]].forEach(([type, params, ...noeuds], i) => {
    const c = { id: `${type}${i}`, type, x: i * 101, y: i * i * 13, rotation: 0, params };
    composants.push(c);
    bornesDe(c).forEach((b, j) => { const l = lieu(noeuds[j]); fils.push({ x1: b.x, y1: b.y, x2: l.x, y2: l.y }); });
  });
  return { composants, fils, sondes: sondes.map((nom, i) => ({ id: `P${i}`, nom, ...lieu(nom) })) };
}
const DIODE = { Is: 2.52e-9, n: 1.752 }, source = (p) => ["sourceTension", { forme: "sinus", amplitude: 5, frequence: 1000, decalage: 0, phase: 0, ...p }, "e", "0"];
const auto = (m, plus) => simuler({ ...m, analyse: { type: "temporelle", ...reglageTemps(m), ...plus } });

test("intégrateur sans résistance de fuite : régime non unique, donc signalé", () => {
  const m = charger("aop-integrateur");
  m.composants = m.composants.filter((c) => c.id !== "R2");
  regler(m, "C1", { C: 1e-7 });
  const r = auto(m);
  assert.equal(r.ok, true); assert.equal(r.etabli, false); assert.ok(r.avertissements.some((a) => a.code === "REGIME_TRANSITOIRE"));
});

test("roue libre : bobine et diodes, en créneau et en sinus, au démarrage et en régime établi", () => {
  for (const forme of ["carre", "sinus"]) for (const L of [0.1, 0.01]) for (const decalage of [0, 5]) for (const regime of ["demarrage", "etabli"]) {
    const m = parNoeuds([source({ forme, decalage }), ["diode", DIODE, "e", "s"], ["diode", DIODE, "0", "s"], ["bobine", { L }, "s", "a"], ["resistance", { R: 100 }, "a", "0"]], ["e", "s", "a"]);
    const r = auto(m, { regime }), nom = `${forme} ${L} ${decalage} ${regime}`;
    assert.ok(r.ok, `${nom} ${JSON.stringify(r.erreurs)}`); assert.equal(r.etabli, regime === "etabli", nom);
    // En régime établi, la bobine a une tension moyenne nulle : moyenne de s = moyenne de a.
    if (r.etabli) { const [s, a] = [1, 2].map((k) => mesurerSignal(r.axe, r.series[k].valeurs).moyenne); proche(s, a, 0.02); }
  }
});

const bode = (m) => { const r = simuler({ ...m, analyse: { type: "frequentielle", ...reglageBode(m) } }), s = r.series.at(-1); return { ...mesurerBode(r.axe, s.gainDB, s.phase), axe: r.axe, gain: s.gainDB }; };

test("Bode : coupures, pentes, bande passante et facteur de qualité", () => {
  const bas = bode(charger("rc-passe-bas")), fc = 1 / (2 * Math.PI * 1e-4);
  assert.equal(bas.coupures.length, 1); assert.equal(bas.coupures[0].sens, "haute");
  proche(bas.coupures[0].f, fc, fc * 2e-3); proche(bas.coupures[0].phase, -45, 0.1);
  proche(bas.penteBas, 0, 0.1); proche(bas.penteHaut, -20, 0.1); assert.equal(bas.bande, null);
  proche(pente(bas.axe, bas.gain, 1e4, 1e5), -20, 0.2);
  const haut = bode(charger("rc-passe-haut"));
  assert.equal(haut.coupures[0].sens, "basse"); proche(haut.coupures[0].f, fc, fc * 2e-3); proche(haut.penteBas, 20, 0.1);
  // RLC série, tension aux bornes de R : passe-bande, f0 = 1/(2π√LC), Q = √(L/C)/R
  const rlc = charger("rlc-serie"), [r, , c] = ["R1", "L1", "C1"].map((id) => rlc.composants.find((x) => x.id === id));
  [r.type, c.type, r.params, c.params] = ["condensateur", "resistance", { C: 1e-7 }, { R: 100 }];
  const b = bode(rlc), f0 = 1 / (2 * Math.PI * Math.sqrt(1e-9));
  assert.deepEqual(b.coupures.map((x) => x.sens), ["basse", "haute"]);
  proche(b.fMax, f0, f0 * 0.01); proche(b.gainMax, 0, 0.01); proche(b.qualite, Math.sqrt(0.01 / 1e-7) / 100, 0.03);
  // Résonances étroites, tension aux bornes de C : maximum Q/√(1 − 1/4Q²)
  for (const R of [20, 2, 0.1]) {
    const e = bode(regler(charger("rlc-serie"), "R1", { R })), Q = Math.sqrt(0.01 / 1e-7) / R;
    proche(e.gainMax, 20 * Math.log10(Q / Math.sqrt(1 - 1 / (4 * Q * Q))), 0.05); proche(e.qualite, Q, Q * 0.01);
    assert.ok(e.axe.length < 2500);
  }
  assert.deepEqual(mesurerBode([1, 10, 100, 1000, 1e4], [0, 1, 30, 1, 0]).qualite, null);
  // Gain encore croissant au bord : pas de fausse coupure.
  const f = [1, 10, 100, 1000];
  assert.deepEqual(mesurerBode(f, [60, 40, 20, 0]).coupures, []);
  assert.deepEqual(mesurerBode(f, [null, null, null, null]).gainMax, null);
});

test("multimètre : lois des nœuds et bilan de puissance", () => {
  const m = charger("pont-diviseur");
  m.sondes = [];
  const r = multimetre(m), de = (id) => r.composants.find((c) => c.id === id), i = 10 / 3200;
  assert.ok(r.ok);
  proche(de("R1").courant, i, 1e-9); proche(de("V1").courant, i, 1e-9); proche(de("R2").tension, 2200 * i, 1e-6);
  proche(de("V1").puissance, de("R1").puissance + de("R2").puissance, 1e-9);
  assert.equal(r.noeuds.length, 3); assert.equal(r.noeuds.find((n) => n.masse).tension, 0);
  const aop = multimetre(regler(charger("aop-inverseur"), "V1", { forme: "continue", amplitude: 1 })), U = aop.composants.find((c) => c.id === "U1");
  proche(U.tension, -10, 1e-3); proche(U.courant, -1e-3, 1e-6); assert.equal(U.puissance, null);
  const l = charger("rlc-serie"); regler(l, "V1", { forme: "continue", amplitude: 5 });
  Object.assign(l.composants.find((c) => c.id === "C1"), { type: "resistance", params: { R: 900 } });
  proche(multimetre(l).composants.find((c) => c.id === "L1").courant, 5e-3, 1e-8);
  assert.equal(multimetre({ composants: [] }).ok, false);
});

test("réglages automatiques : tous les montages simulables, sans lenteur anormale", () => {
  for (const { id, montage } of MONTAGES) {
    const analyses = { repos: true, temporelle: reglageTemps(montage), ...(id === "pont-diviseur" ? {} : { frequentielle: reglageBode(montage) }) };
    analyser(montage, analyses);
    const durees = [];
    for (let k = 0; k < 5; k++) { const t = performance.now(), r = analyser(montage, analyses); durees.push(performance.now() - t); for (const [type, x] of Object.entries(r)) assert.ok(x.ok, `${id} ${type} ${JSON.stringify(x.erreurs)}`); }
    // Mesuré à 11 à 47 ms ici ; la marge évite un échec sur une machine lente. Le calcul se fait hors du fil principal.
    assert.ok(Math.min(...durees) < 200, `${id} : ${Math.min(...durees)} ms`);
  }
  assert.deepEqual([reglageTemps(charger("rc-passe-bas")).calibre, reglageTemps(charger("rc-passe-bas")).duree], [5e-4, 5e-3]);
  const double = charger("aop-sommateur"); regler(double, "V1", { frequence: 50 }); regler(double, "V2", { forme: "sinus", amplitude: 1, frequence: 1e6 });
  assert.ok(simuler({ ...double, analyse: { type: "temporelle", ...reglageTemps(double) } }).ok);
  const rapide = reglageTemps({ composants: [{ type: "sourceTension", params: { forme: "sinus", frequence: 1 } }, { type: "sourceTension", params: { forme: "sinus", frequence: 1e3 } }] });
  assert.ok(rapide.pas > 0 && rapide.duree / rapide.pas <= 20000.5);
});

test("voies : la couleur d'une sonde ne change pas quand une autre disparaît", () => {
  const m = { sondes: [{ id: "S1" }, { id: "S2", voie: 2 }, { id: "S3" }, { id: "S4" }] };
  assert.deepEqual(m.sondes.map((s) => voieDe(m, s.id)), [1, 2, 3, null]);
  m.sondes.shift();
  assert.equal(voieDe(m, "S2"), 2);
  const p = charger("rc-passe-bas"); p.sondes[1].voie = 3; p.sondes[0].voie = 9;
  assert.deepEqual(valider(p).sondes.map((s) => s.voie), [undefined, 3]);
});

test("simulation en direct : dernière demande gagnante, abandon, repli sans Worker", (t) => {
  // Temps simulé : le résultat ne dépend pas de la vitesse de la machine.
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const heure = () => Date.now(), attendre = (ms) => { for (let k = 0; k < ms; k++) t.mock.timers.tick(1); }, ouverts = [];
  const faux = (lent) => () => { const o = { recu: [], fini: false, postMessage(m) { this.recu.push(m.numero); if (!lent.has(m.numero)) setTimeout(() => this.fini || this.onmessage({ data: { numero: m.numero, resultat: { repos: m.numero } } }), 5); }, terminate() { this.fini = true; } }; ouverts.push(o); return o; };
  let recus = [];
  let s = creerSimulateur({ heure, surResultat: (r) => recus.push(r.repos), ouvrir: faux(new Set()) });
  for (let k = 0; k < 5; k++) s.demander({ id: "a" }, { repos: true });
  attendre(40);
  assert.deepEqual(recus, [1, 5]); assert.equal(ouverts.length, 1);
  recus = []; s.demander({ id: "a" }, { repos: true }); s.demander({ id: "b" }, { repos: true });
  attendre(40);
  assert.deepEqual(recus, [7], "jamais la courbe du montage précédent");
  recus = []; s.demander({ id: "b" }, { repos: true }); s.arreter();
  attendre(20); assert.deepEqual(recus, []);
  // Calcul bloqué : abandonné dès qu'une nouvelle demande attend depuis « patience » ms, ou à la limite.
  recus = []; s = creerSimulateur({ heure, surResultat: (r) => recus.push(r.repos), patience: 20, limite: 60, ouvrir: faux(new Set([1, 3])) });
  s.demander({ id: "a" }, { repos: true }); s.demander({ id: "a" }, { repos: true });
  attendre(50); assert.deepEqual(recus, [2]);
  s.demander({ id: "a" }, { repos: true });
  attendre(90); assert.equal(recus[1].erreurs[0].code, "TROP_LONG");
  // Calculs plus longs que la patience, pendant un geste continu : des courbes arrivent quand même.
  recus = [];
  s = creerSimulateur({ heure, surResultat: (r) => recus.push(r.repos), patience: 20, ouvrir: () => { const o = { postMessage(m) { setTimeout(() => o.fini || o.onmessage({ data: { numero: m.numero, resultat: { repos: m.numero } } }), 35); }, terminate() { o.fini = true; } }; return o; } });
  for (let k = 0; k < 40; k++) { s.demander({ id: "a" }, { repos: true }); attendre(5); }
  assert.ok(recus.length >= 2, `${recus.length} courbes pendant le geste`);
  s.arreter();
  // Sans Worker, le calcul se fait sur place.
  let resultat = null;
  creerSimulateur({ heure, surResultat: (r) => { resultat = r; }, ouvrir: () => { throw new Error("absent"); } }).demander(charger("pont-diviseur"), { repos: true });
  attendre(2);
  assert.ok(resultat.repos.ok);
});

test("valeurs normalisées : plus proche, suivante, précédente, changement de décade", () => {
  assert.deepEqual([serieE(1000), serieE(1050), serieE(4.8e3), serieE(9.5e-8)], [1000, 1000, 4700, 1e-7]);
  assert.deepEqual([serieE(1000, "E12", 1), serieE(1000, "E12", -1), serieE(8200, "E12", 1), serieE(1e-7, "E24", -1), serieE(5e3, "E24", 1)], [1200, 820, 10000, 9.1e-8, 5100]);
  assert.deepEqual([serieE(0), serieE(-3), serieE(NaN), serieE(1, "E7")], [null, null, null, null]);
});

test("calibres d'oscilloscope 1-2-5", () => {
  assert.deepEqual([calibreAuto(8), calibreAuto(8.1), calibreAuto(0.003, 10), calibreAuto(40), calibreAuto(41), calibreAuto(0)], [1, 2, 5e-4, 5, 10, null]);
  assert.deepEqual([calibreVoisin(5, 1), calibreVoisin(1, -1), calibreVoisin(2e-3, 1), calibreVoisin(1e-3, -1), calibreVoisin(3, 1)], [10, 0.5, 5e-3, 5e-4, 5]);
});
