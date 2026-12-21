import test from "node:test";
import assert from "node:assert/strict";
import { compiler } from "../js/formule.js";
import { incertitudeType, statistiques, calculerTableau, ajuster, suspects, comparer, formater, probaStudent, MODELES } from "../js/calcul.js";

const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1e-12, Math.abs(b)), `${a} au lieu de ${b}`);

test("formules : priorités, virgule, fonctions", () => {
  const v = (t, x = {}) => compiler(t).evaluer(x);
  assert.equal(v("2+3*4"), 14);
  assert.equal(v("-2^2"), -4);
  assert.equal(v("2^3^2"), 512);
  assert.equal(v("2^-1"), 0.5);
  assert.equal(v("8/4/2"), 1);
  assert.equal(v("1,5e2 × 2"), 300);
  assert.equal(v("3²+√".slice(0, 2)), 9);
  proche(v("20*log10(Us/Ue)", { Us: 1, Ue: 10 }), -20);
  assert.equal(v("log(1000)"), v("log10(1000)"));
  proche(v("sin(pi/2)+racine(4)"), 3);
  assert.deepEqual(compiler("R1*Ω_2+R1").variables, ["R1", "Ω_2"]);
});

test("formules : refus clairs, aucun code exécuté", () => {
  for (const t of ["", "2 x", "2*(3", "3)", "foo(2)", "sqrt 2", "a..b", "a;b", "a[0]", "+", "x*", "1,2,3", "(".repeat(600)]) {
    const f = compiler(t);
    assert.equal(f.ok, false, t);
    assert.ok(f.erreur, t);
  }
  assert.ok(Number.isNaN(compiler("constructor").evaluer({})));
  assert.ok(Number.isNaN(compiler("toString+1").evaluer({})));
});

test("formules : dérivées exactes contre différences finies", () => {
  const x = { a: 1.3, b: 0.7 };
  for (const t of ["a*b", "a/b", "a^b", "a^2", "sqrt(a)", "ln(a)", "log(a)", "exp(-b*a)", "sin(a)", "cos(a)", "tan(b)", "asin(b)", "acos(b)", "atan(a)", "abs(-a)", "1/(1+(a/b)²)"]) {
    const f = compiler(t), { derivees } = f.deriver(x);
    for (const s of f.variables) {
      const h = 1e-6;
      proche(derivees[s], (f.evaluer({ ...x, [s]: x[s] + h }) - f.evaluer({ ...x, [s]: x[s] - h })) / (2 * h), 1e-6);
    }
  }
  assert.equal(compiler("a^2").deriver({ a: 0 }).derivees.a, 0);
  assert.equal(compiler("a^3").deriver({ a: -2 }).derivees.a, 12);
});

test("incertitudes-types", () => {
  assert.equal(incertitudeType(5, { type: "aucune" }), null);
  assert.equal(incertitudeType(5, undefined), null);
  assert.equal(incertitudeType(null, { type: "absolue", valeur: 1 }), null);
  assert.equal(incertitudeType(-200, { type: "relative", pourcent: 1 }), 2);
  proche(incertitudeType(5, { type: "resolution", pas: 0.1 }), 0.0288675134594813);
  proche(incertitudeType(10, { type: "notice", pourcent: 0.5, digits: 2, pas: 0.01 }), 0.07 / Math.sqrt(3));
  assert.equal(incertitudeType(5, { type: "absolue", valeur: -1 }), null);
  assert.deepEqual(statistiques([1]), { n: 1, moyenne: 1, ecartType: null, uMoyenne: null });
  const s = statistiques([2, 4, 4, 4, 5, 5, 7, 9]);
  proche(s.ecartType, Math.sqrt(32 / 7)); proche(s.uMoyenne, Math.sqrt(4 / 7));
});

const col = (symbole, formule = null, incertitude = { type: "aucune" }) => ({ id: symbole, nom: symbole, symbole, unite: "", formule, incertitude });
test("tableau : propagation, corrélations, erreurs", () => {
  const abs = (valeur) => ({ type: "absolue", valeur });
  let r = calculerTableau({ colonnes: [col("a", null, abs(0.3)), col("b", null, abs(0.4)), col("s", "a+b"), col("d", "s-b"), col("p", "a*a")], lignes: [[10, 2, null, null, null]] });
  assert.deepEqual(r.valeurs[0], [10, 2, 12, 10, 100]);
  proche(r.u[0][2], 0.5);
  proche(r.u[0][3], 0.3);        // (a + b) − b : l'incertitude de b disparaît
  proche(r.u[0][4], 6);          // 2·a·u(a), pas √2·a·u(a)
  r = calculerTableau({ colonnes: [col("a", null, abs(1)), col("b"), col("q", "a/b")], lignes: [[1, 2, null], [1, 0, null], [null, 1, null]] });
  assert.equal(r.valeurs[0][2], 0.5); assert.equal(r.u[0][2], null);   // u(b) inconnue
  assert.equal(r.valeurs[1][2], null);
  assert.deepEqual(r.erreurs.map((e) => [e.ligne, e.colonne]), [[1, 2]]);
  r = calculerTableau({ colonnes: [col("a", "b+1"), col("b", "a+1"), col("c", "zz")], lignes: [[null, null, null]] });
  assert.ok(r.erreurs.length >= 3); assert.deepEqual(r.valeurs[0], [null, null, null]);
});

// Références : SciPy 1.17, scipy.optimize.curve_fit(f, x, y, p0, sigma, absolute_sigma, xtol=ftol=gtol=1e-14)
const pts = (x, y, uy, ux) => x.map((v, i) => ({ x: v, y: y[i], uy: uy?.[i] ?? null, ux: ux?.[i] ?? null, i }));
const X6 = [1, 2, 3, 4, 5, 6], Y6 = [2.1, 3.9, 6.2, 7.8, 10.1, 11.8];
const T = [0, 1, 2, 3, 5, 8, 12], F = [100, 300, 1000, 1600, 3000, 10000], G = [0.995, 0.985, 0.84, 0.71, 0.46, 0.16];
const DECH = [5.02, 3.05, 1.83, 1.12, 0.42, 0.08, 0.02];
for (const [m, points, p, u, tol = 2e-6] of [
  ["affine", pts(X6, Y6), [1.962857143, 0.1133333333], [0.04212063269, 0.1640363587]],
  ["affine", pts(X6, Y6, [0.1, 0.1, 0.2, 0.2, 0.3, 0.3]), [1.958704036, 0.08651665661], [0.04505853468, 0.1159541502]],
  ["proportionnel", pts(X6, Y6), [1.989010989], [0.01747909202]],
  ["parabole", pts(X6, Y6), [-0.00892857143, 2.025357143, 0.03], [0.03289797111, 0.2352453279, 0.3595769855]],
  ["chargeRC", pts(T, [0.02, 1.95, 3.15, 3.85, 4.62, 4.89, 5.01]), [5.0142861, 2.029103977], [0.01705000163, 0.02192251733]],
  ["dechargeRC", pts(T, DECH), [5.021273058, 1.9955984], [0.009748160306, 0.007777789651]],
  ["exponentielle", pts(T, DECH), [5.021273058, -0.5011028271], [0.009748160306, 0.001953034424]],
  ["passeBas1", pts(F, G), [0.9992591623, 1581.892967], [0.004211074163, 21.04861562]],
  ["passeHaut1", pts(F, [...G].reverse()), [0.9609472304, 674.8487198], [0.04453992498, 126.4688119]],
  ["passeBas1dB", pts(F, [-0.05, -0.12, -1.4, -3.05, -6.6, -16.1]), [0.01207557182, 1585.174996], [0.02115106584, 6.860196853]],
  ["puissance", pts(X6, [1.1, 2.7, 5.3, 7.9, 11.3, 14.6]), [1.009623248, 1.493210376], [0.04178096364, 0.02534516499]],
]) test(`ajustement ${m} contre SciPy${points[0].uy ? " (pondéré)" : ""}`, () => {
  const r = ajuster(points, m);
  assert.ok(r.ok, r.erreur);
  r.parametres.forEach((q, j) => { proche(q.valeur, p[j], tol); proche(q.u, u[j], 1e-4); });
  assert.equal(r.pondere, points[0].uy !== null);
});

test("ajustement avec erreurs sur x et y : données de Pearson, poids de York", () => {
  // Droite de référence de York (1966) : pente −0,480533, ordonnée 5,479910, χ² réduit 1,4833 ; confirmée avec scipy.odr
  const wx = [1000, 1000, 500, 800, 200, 80, 60, 20, 1.8, 1], wy = [1, 1.8, 4, 8, 20, 20, 70, 70, 100, 500];
  const r = ajuster(pts([0, 0.9, 1.8, 2.6, 3.3, 4.4, 5.2, 6.1, 6.5, 7.4], [5.9, 5.4, 4.4, 4.6, 3.5, 3.7, 2.8, 2.8, 2.4, 1.5],
    wy.map((w) => 1 / Math.sqrt(w)), wx.map((w) => 1 / Math.sqrt(w))), "affine");
  proche(r.parametres[0].valeur, -0.480533407, 1e-5);
  proche(r.parametres[1].valeur, 5.47991022, 1e-5);
  proche(r.chi2Reduit, 1.48329415, 1e-5);
  proche(r.parametres[0].u, 0.058, 0.05);
});

test("tous les modèles retrouvent des paramètres exacts, à plusieurs échelles", () => {
  for (const [id, m] of Object.entries(MODELES)) for (const ech of [1e-6, 1, 1e5]) {
    const vrai = { puissance: [2, 1.5], exponentielle: [3, -0.4 / ech], parabole: [3 / ech ** 2, 1.3 / ech, -0.4] }[id] ?? m.parametres.map((n, j) => (n === "τ" || n === "fc" ? 2.2 * ech : 3 - j * 1.7));
    const x = [0.3, 0.7, 1.5, 2.5, 4, 6, 9].map((v) => v * ech);
    const r = ajuster(pts(x, x.map((v) => m.f(v, vrai))), id);
    assert.ok(r.ok, `${id} ${ech} : ${r.erreur}`);
    r.parametres.forEach((q, j) => proche(q.valeur, vrai[j], 1e-5));
    assert.deepEqual(suspects(r), [], `${id} ${ech}`);
  }
});

test("ajustement : refus", () => {
  assert.equal(ajuster(pts([1], [1]), "affine").ok, false);
  assert.equal(ajuster(pts([1, 1, 1], [1, 2, 3]), "affine").ok, false);
  assert.equal(ajuster(pts([-1, 1, 2], [1, 2, 3]), "puissance").ok, false);
  assert.equal(ajuster([], "affine").ok, false);
  assert.equal(ajuster(pts(X6, Y6), "constructor").ok, false);
  const deux = ajuster(pts([1, 2], [1, 3]), "affine");
  assert.ok(deux.ok); assert.equal(deux.parametres[0].u, null);
});

test("points suspects : signalés, jamais retirés", () => {
  proche(probaStudent(2.5, 5), 0.05449009934, 1e-8); proche(probaStudent(0.3, 1), 0.8144528418, 1e-8); proche(probaStudent(12, 3), 0.00124501580, 1e-7);
  const y = [2.01, 3.98, 6.03, 9.5, 10.02, 11.97, 14.01];
  const points = pts([1, 2, 3, 4, 5, 6, 7], y);
  const r = ajuster(points, "affine");
  assert.deepEqual(suspects(r).map((s) => s.i), [3]);
  assert.equal(r.residus.length, 7);
  assert.deepEqual(suspects(ajuster(pts(X6, Y6), "affine")), []);
  const w = suspects(ajuster(pts([1, 2, 3, 4, 5], [1, 2, 3.5, 4, 5], [0.1, 0.1, 0.1, 0.1, 0.1]), "affine"));
  assert.deepEqual(w.map((s) => s.i), [2]);
  assert.deepEqual(suspects({ ok: false }), []);
});

test("comparer et formater", () => {
  const c = comparer(10.2, 0.3, 10, 0.4);
  proche(c.ecart, 0.2, 1e-9); proche(c.ecartRelatif, 0.02, 1e-9); proche(c.ecartNormalise, 0.4, 1e-9);
  assert.equal(comparer(1, null, 1, 0.1).ecartNormalise, null);
  assert.equal(comparer(1, 0.1, 0, null).ecartRelatif, null);
  assert.equal(formater(12.3412, 0.0498, "V"), "(12,341 ± 0,050) V");
  assert.equal(formater(1.0, 0.0996, "V"), "(1,00 ± 0,10) V");
  assert.equal(formater(1234, 118, "Hz"), "(1230 ± 120) Hz");
  assert.equal(formater(-0.0000123, 0.0000004, "F"), "(−1,230 ± 0,040) × 10⁻⁵ F");
  assert.equal(formater(1.5e6, 2e4, ""), "(1,500 ± 0,020) × 10⁶");
  assert.equal(formater(-0.001, 0.2, ""), "0,00 ± 0,20");
  assert.equal(formater(4.98, null, "V"), "4,98 V");
  assert.equal(formater(0, 0, ""), "0");
  assert.equal(formater(null, 1, ""), "");
});
