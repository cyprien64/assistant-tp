// Incertitudes, colonnes calculées, ajustements et points suspects. Fonctions pures.
// Références : JCGM 100:2008 (GUM) pour les incertitudes et la propagation au premier ordre.
import { compiler } from "./formule.js";

const fini = Number.isFinite;

// ---------- Incertitudes ----------

/** Incertitude-type d'une valeur lue ; null si elle est inconnue (ce n'est pas zéro). */
export function incertitudeType(x, incertitude) {
  const inc = incertitude ?? { type: "aucune" };
  if (!fini(x)) return null;
  let u;
  switch (inc.type) {
    case "absolue": u = inc.valeur; break;
    case "relative": u = Math.abs(x) * inc.pourcent / 100; break;
    case "resolution": u = inc.pas / Math.sqrt(12); break;             // loi rectangulaire de largeur « pas » (GUM F.2.2.1)
    case "notice": u = (Math.abs(x) * inc.pourcent / 100 + inc.digits * inc.pas) / Math.sqrt(3); break;   // demi-largeur / √3 (GUM 4.3.7)
    default: return null;
  }
  return fini(u) && u >= 0 ? u : null;
}

export function statistiques(valeurs) {
  const v = valeurs.filter(fini);
  const n = v.length;
  if (!n) return { n: 0, moyenne: null, ecartType: null, uMoyenne: null };
  const moyenne = v.reduce((s, x) => s + x, 0) / n;
  if (n < 2) return { n, moyenne, ecartType: null, uMoyenne: null };
  const ecartType = Math.sqrt(v.reduce((s, x) => s + (x - moyenne) ** 2, 0) / (n - 1));
  return { n, moyenne, ecartType, uMoyenne: ecartType / Math.sqrt(n) };
}

// ---------- Colonnes calculées ----------

/**
 * Valeurs et incertitudes-types de toutes les cases. Les dérivées sont ramenées aux colonnes mesurées :
 * deux colonnes calculées à partir de la même mesure ne sont donc pas traitées comme indépendantes.
 * erreurs[].colonne est l'index de la colonne ; ligne est null si toute la colonne est concernée.
 */
export function calculerTableau(tp) {
  const { colonnes, lignes } = tp;
  const erreurs = [];
  const parSymbole = new Map(colonnes.map((c, j) => [c.symbole, j]));
  const formules = colonnes.map((c) => (c.formule === null || c.formule === undefined ? null : compiler(c.formule)));
  const etat = colonnes.map(() => 0);   // 0 pas vue, 1 en cours, 2 prête, 3 en erreur
  const ordre = [];
  const signaler = (colonne, message, ligne = null) => erreurs.push({ ligne, colonne, message });

  const visiter = (j) => {
    if (etat[j] !== 0) return;
    const f = formules[j];
    if (!f) { etat[j] = 2; return; }
    if (!f.ok) { etat[j] = 3; signaler(j, f.erreur); return; }
    etat[j] = 1;
    let bonne = true;
    for (const s of f.variables) {
      const k = parSymbole.get(s);
      if (k === undefined) { signaler(j, `Symbole inconnu : « ${s} ».`); bonne = false; continue; }
      if (etat[k] === 1) { signaler(j, "Cette formule dépend d'elle-même."); bonne = false; continue; }
      visiter(k);
      if (etat[k] === 3) { signaler(j, `La colonne « ${s} » contient une erreur.`); bonne = false; }
    }
    etat[j] = bonne ? 2 : 3;
    if (bonne) ordre.push(j);
  };
  colonnes.forEach((_, j) => visiter(j));

  const valeurs = [], u = [];
  lignes.forEach((ligne, i) => {
    const v = colonnes.map((_, j) => (formules[j] ? null : (fini(ligne[j]) ? ligne[j] : null)));
    const incert = colonnes.map((c, j) => (formules[j] ? null : incertitudeType(v[j], c.incertitude)));
    const grad = colonnes.map((_, j) => (formules[j] ? null : new Map([[j, 1]])));   // colonne mesurée -> dérivée
    for (const j of ordre) {
      const vars = formules[j].variables;
      const sources = vars.map((s) => parSymbole.get(s));
      if (sources.some((k) => v[k] === null)) continue;
      const r = formules[j].deriver(Object.fromEntries(vars.map((s, n) => [s, v[sources[n]]])));
      if (!fini(r.valeur)) { signaler(j, "Calcul impossible (division par zéro, racine ou logarithme hors domaine).", i); continue; }
      v[j] = r.valeur;
      const g = new Map();
      vars.forEach((s, n) => { for (const [base, d] of grad[sources[n]]) g.set(base, (g.get(base) ?? 0) + r.derivees[s] * d); });
      grad[j] = g;
      let somme = 0;
      for (const [base, d] of g) somme = incert[base] === null ? NaN : somme + (incert[base] === 0 ? 0 : (d * incert[base]) ** 2);
      incert[j] = g.size && fini(somme) ? Math.sqrt(somme) : (g.size ? null : 0);
    }
    valeurs.push(v);
    u.push(incert);
  });
  return { valeurs, u, erreurs };
}

// ---------- Modèles ----------

const grilleLog = (min, max, n) => Array.from({ length: n }, (_, k) => min * (max / min) ** (k / (n - 1)));
const etendue = (pts) => {
  const xs = pts.map((p) => Math.abs(p.x)).filter((x) => x > 0);
  return xs.length ? [Math.min(...xs), Math.max(...xs)] : [1, 1];
};
const grilleX = (pts) => { const [a, b] = etendue(pts); return grilleLog(a / 100, b * 100, 160); };
const poidsDe = (pts) => (pts.every((p) => p.uy > 0) ? pts.map((p) => 1 / p.uy ** 2) : pts.map(() => 1));

/** Départ robuste : on balaie le paramètre de forme q ; l'amplitude (ou le décalage) se calcule directement. */
function balayer(forme, grille, additif = false) {
  return (pts) => {
    const w = poidsDe(pts);
    let mieux = null;
    for (const q of grille(pts)) {
      const g = pts.map((p) => forme(p.x, q));
      if (!g.every(fini)) continue;
      let a, b = 0, c = 0;
      if (additif) { pts.forEach((p, i) => { b += w[i] * (p.y - g[i]); c += w[i]; }); }
      else pts.forEach((p, i) => { b += w[i] * p.y * g[i]; c += w[i] * g[i] ** 2; });
      if (!(c > 0) || !fini(a = b / c)) continue;
      const s = pts.reduce((t, p, i) => t + w[i] * (p.y - (additif ? a + g[i] : a * g[i])) ** 2, 0);
      if (!mieux || s < mieux.s) mieux = { s, p: [a, q] };
    }
    return mieux?.p ?? null;
  };
}

/** Moindres carrés linéaires, pour les modèles polynomiaux. */
const lineaire = (base) => (pts) => {
  const w = poidsDe(pts).map(Math.sqrt);
  const r = resoudreQR(pts.map((p, i) => base(p.x).map((b) => b * w[i])), pts.map((p, i) => p.y * w[i]));
  return r?.x ?? null;
};

const amplitude = (nom, equation, param, forme, grille) => ({
  nom, equation, parametres: param, f: (x, [a, q]) => a * forme(x, q), estimer: balayer(forme, grille),
});
const passeBas = (x, fc) => 1 / Math.sqrt(1 + (x / fc) ** 2);
const passeHaut = (x, fc) => Math.abs(x / fc) / Math.sqrt(1 + (x / fc) ** 2);
const dB = (g) => (x, fc) => 20 * Math.log10(g(x, fc));
const gainDB = (nom, equation, g) => ({
  nom, equation, parametres: ["G0", "fc"], f: (x, [g0, fc]) => g0 + dB(g)(x, fc), estimer: balayer(dB(g), grilleX, true),
});

export const MODELES = {
  affine: { nom: "Droite", equation: "y = a·x + b", parametres: ["a", "b"], f: (x, [a, b]) => a * x + b, estimer: lineaire((x) => [x, 1]) },
  proportionnel: { nom: "Droite passant par l'origine", equation: "y = a·x", parametres: ["a"], f: (x, [a]) => a * x, estimer: lineaire((x) => [x]) },
  parabole: { nom: "Parabole", equation: "y = a·x² + b·x + c", parametres: ["a", "b", "c"], f: (x, [a, b, c]) => (a * x + b) * x + c, estimer: lineaire((x) => [x * x, x, 1]) },
  puissance: amplitude("Loi de puissance", "y = a·xⁿ", ["a", "n"], (x, n) => x ** n, () => Array.from({ length: 161 }, (_, k) => (k - 80) / 10)),
  exponentielle: amplitude("Exponentielle", "y = a·exp(b·x)", ["a", "b"], (x, b) => Math.exp(b * x), (pts) => {
    const g = grilleX(pts).map((t) => 1 / t);
    return [...g.map((b) => -b), ...g];
  }),
  chargeRC: amplitude("Charge d'un condensateur", "y = E·(1 − exp(−x/τ))", ["E", "τ"], (x, t) => -Math.expm1(-x / t), grilleX),
  dechargeRC: amplitude("Décharge d'un condensateur", "y = E·exp(−x/τ)", ["E", "τ"], (x, t) => Math.exp(-x / t), grilleX),
  passeBas1: amplitude("Passe-bas du 1er ordre (gain)", "y = G0 / √(1 + (x/fc)²)", ["G0", "fc"], passeBas, grilleX),
  passeHaut1: amplitude("Passe-haut du 1er ordre (gain)", "y = G0·(x/fc) / √(1 + (x/fc)²)", ["G0", "fc"], passeHaut, grilleX),
  passeBas1dB: gainDB("Passe-bas du 1er ordre (gain en dB)", "y = G0 − 10·log(1 + (x/fc)²)", passeBas),
  passeHaut1dB: gainDB("Passe-haut du 1er ordre (gain en dB)", "y = G0 + 20·log(x/fc) − 10·log(1 + (x/fc)²)", passeHaut),
};
const POSITIFS = new Set(["τ", "fc"]);

// ---------- Unités des paramètres ----------

/** [exposant de l'unité de y, exposant de l'unité de x] ; null : dépend de l'exposant ajusté. */
const DIMENSIONS = {
  affine: { a: [1, -1], b: [1, 0] }, proportionnel: { a: [1, -1] }, parabole: { a: [1, -2], b: [1, -1], c: [1, 0] },
  puissance: { a: null, n: [0, 0] }, exponentielle: { a: [1, 0], b: [0, -1] },
  chargeRC: { E: [1, 0], "τ": [0, 1] }, dechargeRC: { E: [1, 0], "τ": [0, 1] },
  passeBas1: { G0: [1, 0], fc: [0, 1] }, passeHaut1: { G0: [1, 0], fc: [0, 1] },
  passeBas1dB: { G0: [1, 0], fc: [0, 1] }, passeHaut1dB: { G0: [1, 0], fc: [0, 1] },
};

/** null si l'unité ne peut pas être écrite : amplitude d'une loi de puissance, ou unité de y non renseignée alors que celle de x l'est. */
function uniteParametre(idModele, parametre, uniteX, uniteY) {
  const d = DIMENSIONS[idModele]?.[parametre];
  if (!d) return null;
  const x = (uniteX ?? "").trim(), y = d[0] ? (uniteY ?? "").trim() : "";
  if (d[1] === 0) return y;
  if (!x) return y;
  if (d[0] && !y) return null;                               // unité de y à renseigner, plutôt que « 1/A »
  if (d[1] === 1) return x;
  if (d[1] === -1 && x === y) return "";
  const bas = /[/·.*^\s²³⁻-]/.test(x) ? `(${x})` : x;
  return `${y || "1"}/${bas}${d[1] === -2 ? "²" : ""}`;
}

/** Unités des paramètres, dans l'ordre de MODELES[idModele].parametres. "" : sans unité ; null : inconnue. */
export const unitesParametres = (idModele, uniteX, uniteY) => (Object.hasOwn(MODELES, idModele) ? MODELES[idModele].parametres.map((p) => uniteParametre(idModele, p, uniteX, uniteY)) : []);

// ---------- Algèbre ----------

/** Résout min ‖A x − b‖ par Gram-Schmidt réorthogonalisé. Rend { x, Rinv } ou null si les colonnes sont liées. */
function resoudreQR(A, b) {
  const m = A.length, n = A[0].length;
  const echelle = Array.from({ length: n }, (_, j) => Math.hypot(...A.map((l) => l[j])));
  if (echelle.some((e) => !(e > 0) || !fini(e))) return null;
  const Q = Array.from({ length: n }, (_, j) => A.map((l) => l[j] / echelle[j]));
  const R = Array.from({ length: n }, () => new Array(n).fill(0));
  const pscal = (p, q) => { let s = 0; for (let i = 0; i < m; i++) s += p[i] * q[i]; return s; };
  for (let j = 0; j < n; j++) {
    for (let passe = 0; passe < 2; passe++) for (let k = 0; k < j; k++) {
      const r = pscal(Q[k], Q[j]);
      R[k][j] += r;
      for (let i = 0; i < m; i++) Q[j][i] -= r * Q[k][i];
    }
    const norme = Math.sqrt(pscal(Q[j], Q[j]));
    if (!(norme > 1e-11)) return null;
    R[j][j] = norme;
    for (let i = 0; i < m; i++) Q[j][i] /= norme;
  }
  const Rinv = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let c = 0; c < n; c++) for (let l = c; l >= 0; l--) {
    let s = l === c ? 1 : 0;
    for (let k = l + 1; k <= c; k++) s -= R[l][k] * Rinv[k][c];
    Rinv[l][c] = s / R[l][l];
  }
  const qb = Q.map((q) => pscal(q, b));
  const x = Rinv.map((l, i) => l.reduce((s, r, k) => s + r * qb[k], 0) / echelle[i]);
  return { x, Q, covariance: Rinv.map((li, i) => Rinv.map((lj, j) => li.reduce((s, r, k) => s + r * lj[k], 0) / (echelle[i] * echelle[j]))) };
}

// ---------- Ajustement ----------

/**
 * Moindres carrés (Levenberg-Marquardt). Si toutes les incertitudes sur y sont connues, chaque écart est divisé par
 * √(uy² + (dy/dx · ux)²) (variance effective) et les incertitudes des paramètres viennent de celles des mesures.
 * Sinon tous les points ont le même poids et les incertitudes viennent de la dispersion autour de la courbe.
 */
export function ajuster(points, idModele) {
  const refus = (erreur) => ({ ok: false, erreur, parametres: [], covariance: null, r2: null, chi2Reduit: null, ddl: null, pondere: false, residus: [] });
  const modele = Object.hasOwn(MODELES, idModele) ? MODELES[idModele] : null;
  if (!modele) return refus("Modèle inconnu.");
  const pts = points.filter((p) => fini(p.x) && fini(p.y));
  const n = pts.length, np = modele.parametres.length;
  if (n < np) return refus(`Il faut au moins ${np} points pour ce modèle.`);
  if (new Set(pts.map((p) => p.x)).size < np) return refus(`Il faut au moins ${np} valeurs différentes en abscisse.`);
  if (["puissance", "passeBas1dB", "passeHaut1dB", "passeBas1", "passeHaut1"].includes(idModele) && pts.some((p) => p.x <= 0)) {
    return refus("Ce modèle demande des abscisses strictement positives.");
  }
  if (["chargeRC", "dechargeRC"].includes(idModele) && pts.some((p) => p.x < 0)) return refus("Ce modèle demande des temps positifs : mets l'origine au début de la charge ou de la décharge.");

  const { f } = modele;
  const largeurX = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  const pente = (x, p) => {
    const h = 1e-5 * (x !== 0 ? Math.abs(x) : largeurX || 1);
    return (f(x + h, p) - f(x - h, p)) / (2 * h);
  };
  const uyConnus = pts.every((p) => fini(p.uy) && p.uy >= 0);
  const sigma = (pt, p) => (pt.ux > 0 ? Math.hypot(pt.uy, pente(pt.x, p) * pt.ux) : pt.uy);

  let p = modele.estimer(pts);
  if (!p || !p.every(fini)) return refus("Impossible de trouver un point de départ pour ce modèle.");
  // Pourquoi les points ne sont pas pondérés : incertitude inconnue, ou nulle (poids infini).
  const enCause = (test) => pts.filter(test).map((pt) => pt.i);
  const nonPondere = !uyConnus ? { cause: "inconnue", lignes: enCause((pt) => !(fini(pt.uy) && pt.uy >= 0)) }
    : pts.some((pt) => !(sigma(pt, p) > 0)) ? { cause: "nulle", lignes: enCause((pt) => !(sigma(pt, p) > 0)) } : null;
  const pondere = nonPondere === null;
  const ecarts = (q) => pts.map((pt) => (pt.y - f(pt.x, q)) / (pondere ? sigma(pt, q) : 1));
  const cout = (r) => r.reduce((s, x) => s + x * x, 0);
  const admis = (q) => q.every((v, j) => fini(v) && (!POSITIFS.has(modele.parametres[j]) || v > 0));
  const derivee = (g, q, j) => {
    const autre = Math.max(...q.map(Math.abs));
    const h = 6e-6 * (Math.abs(q[j]) || autre || 1);
    const plus = [...q], moins = [...q];
    plus[j] += h; moins[j] -= h;
    const a = g(plus), b = g(moins);
    return a.map((v, i) => (v - b[i]) / (plus[j] - moins[j]));
  };
  const jacobienne = (g, q) => {
    const cols = q.map((_, j) => derivee(g, q, j));
    return pts.map((_, i) => cols.map((c) => c[i]));
  };

  let r = ecarts(p), c = cout(r), lambda = 1e-3, fin = false;
  if (!fini(c)) return refus("Ce modèle ne peut pas être calculé avec ces points.");
  for (let tour = 0; tour < 200 && !fin; tour++) {
    const J = jacobienne(ecarts, p);
    const D = p.map((_, j) => Math.hypot(...J.map((l) => l[j])) || 1e-300);
    fin = true;
    for (let essai = 0; essai < 40; essai++) {
      const amorti = D.map((d, j) => p.map((_, k) => (k === j ? Math.sqrt(lambda) * d : 0)));
      const s = resoudreQR([...J, ...amorti], [...r.map((x) => -x), ...p.map(() => 0)]);
      if (!s) { lambda = Math.max(lambda * 10, 1e-12); continue; }
      const q = p.map((v, j) => v + s.x[j]);
      const rq = admis(q) ? ecarts(q) : null, cq = rq ? cout(rq) : NaN;
      const petit = s.x.every((d, j) => Math.abs(d) <= 1e-10 * (Math.abs(p[j]) + 1e-300));
      if (cq <= c) {
        const gain = c - cq;
        p = q; r = rq; c = cq; lambda = Math.max(lambda / 10, 1e-15);
        fin = petit || gain <= 1e-15 * c;
        break;
      }
      if (petit) break;            // plus aucun progrès possible à la précision du calcul
      lambda = Math.min(lambda * 10, 1e12);
    }
    if (tour === 199 && !fin) return refus("L'ajustement n'a pas convergé. Essaie un autre modèle ou vérifie tes points.");
  }

  const poids = pts.map((pt) => (pondere ? 1 / sigma(pt, p) : 1));
  const J = jacobienne((q) => pts.map((pt, i) => f(pt.x, q) * poids[i]), p);
  const s = resoudreQR(J, r);
  if (!s) return refus("Ces points ne suffisent pas à déterminer tous les paramètres de ce modèle.");
  const ddl = n - np;
  const s2 = ddl > 0 ? c / ddl : null;
  const facteur = pondere ? 1 : s2;
  const covariance = facteur === null ? null : s.covariance.map((l) => l.map((v) => v * facteur));
  const bruts = pts.map((pt) => pt.y - f(pt.x, p));
  const my = pts.reduce((t, pt) => t + pt.y, 0) / n;
  const total = pts.reduce((t, pt) => t + (pt.y - my) ** 2, 0);
  const ampleur = Math.max(...pts.map((pt) => Math.abs(pt.y)), 0);
  const residus = pts.map((pt, i) => {
    const levier = Math.min(1, s.Q.reduce((t, q) => t + q[i] ** 2, 0));
    const reste = Math.max(0, c - r[i] ** 2 / Math.max(1 - levier, 1e-12));
    const student = ddl >= 2 && 1 - levier > 1e-9 && Math.abs(bruts[i]) > 1e-9 * ampleur
      ? Math.abs(r[i]) / Math.sqrt((1 - levier) * reste / (ddl - 1)) : null;      // résidu studentisé, point retiré
    return { i: pt.i, x: pt.x, residu: bruts[i], sigma: pondere ? sigma(pt, p) : null, normalise: pondere ? r[i] : (s2 > 0 ? r[i] / Math.sqrt(s2) : null), student };
  });
  return {
    ok: true, erreur: null, modele: idModele,
    parametres: modele.parametres.map((nom, j) => ({ nom, valeur: p[j], u: covariance ? Math.sqrt(covariance[j][j]) : null })),
    covariance, r2: total > 0 ? 1 - bruts.reduce((t, e) => t + e * e, 0) / total : null,
    chi2Reduit: pondere && ddl > 0 ? c / ddl : null, ddl, pondere, nonPondere,
    uxInconnue: pts.some((pt) => !fini(pt.ux)), residus,
  };
}

// ---------- Comparaison des modèles ----------

/**
 * Ajuste tous les modèles et les classe par critère d'Akaike corrigé (AICc ; Burnham et Anderson, Model Selection and Multimodel Inference, 2002) :
 * il récompense la fidélité aux points et pénalise les paramètres en trop. ecart : AICc moins celui du meilleur ; proche : moins de 2, les points ne départagent pas.
 * C'est une aide au choix : un modèle se justifie d'abord par la physique. Modèles en dB seulement si uniteY vaut « dB », et inversement.
 */
export function comparerModeles(points, { uniteY = "" } = {}) {
  const pts = points.filter((p) => fini(p.x) && fini(p.y)), n = pts.length, enDB = uniteY.trim() === "dB";
  const ampleur = Math.max(...pts.map((p) => Math.abs(p.y)), 0);
  const essais = Object.keys(MODELES).filter((id) => (/dB$/.test(id) ? enDB : !(enDB && /^passe/.test(id)))).map((modele) => {
    const resultat = ajuster(points, modele);
    if (!resultat.ok) return { modele, ok: false, erreur: resultat.erreur, resultat, aicc: null };
    // Pondéré : −2·ln(vraisemblance) avec les incertitudes connues. Sinon la dispersion est un paramètre de plus.
    const k = resultat.parametres.length + (resultat.pondere ? 0 : 1);
    if (n - k - 1 <= 0) return { modele, ok: false, erreur: "Pas assez de points pour juger ce modèle.", resultat, aicc: null };
    const carres = resultat.residus.reduce((s, r) => s + r.residu ** 2, 0) / n, plancher = (1e-9 * ampleur) ** 2 || 1e-300;
    const ecartAjuste = resultat.pondere ? resultat.residus.reduce((s, r) => s + r.normalise ** 2 + 2 * Math.log(r.sigma), 0) : n * Math.log(Math.max(carres, plancher));
    return { modele, ok: true, erreur: null, resultat, aicc: ecartAjuste + 2 * k + 2 * k * (k + 1) / (n - k - 1) };
  });
  // Un classement mélangeant ajustements pondérés et non pondérés n'aurait pas de sens.
  const poids = new Set(essais.filter((e) => e.ok).map((e) => e.resultat.pondere)), comparables = poids.size <= 1;
  const min = Math.min(...essais.filter((e) => e.ok).map((e) => e.aicc));
  return essais.map((e) => ({ ...e, ecart: e.ok && comparables ? e.aicc - min : null, proche: e.ok && comparables && e.aicc - min < 2 }))
    .sort((a, b) => b.ok - a.ok || (a.ok ? a.aicc - b.aicc : 0));
}

// ---------- Points suspects ----------

/** Probabilité bilatérale P(|T| > t) de la loi de Student (fraction continue de la bêta incomplète). */
export function probaStudent(t, ddl) {
  if (!fini(t)) return 0;
  const x = ddl / (ddl + t * t), a = ddl / 2, b = 0.5;
  const beta = (z, p, q) => {
    let c = 1, d = 1 - (p + q) * z / (p + 1);
    d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d);
    let h = d;
    for (let m = 1; m <= 500; m++) {
      for (const k of [m * (q - m) * z / ((p + 2 * m - 1) * (p + 2 * m)), -(p + m) * (p + q + m) * z / ((p + 2 * m) * (p + 2 * m + 1))]) {
        d = 1 + k * d; d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d);
        c = 1 + k / c; if (Math.abs(c) < 1e-300) c = 1e-300;
        h *= d * c;
      }
      if (Math.abs(d * c - 1) < 1e-14) break;
    }
    return h / p;
  };
  const front = Math.exp(a * Math.log(x) + b * Math.log1p(-x) + lnGamma(a + b) - lnGamma(a) - lnGamma(b));
  return x < (a + 1) / (a + b + 2) ? front * beta(x, a, b) : 1 - front * beta(1 - x, b, a);
}
function lnGamma(z) {
  let s = 0;
  while (z < 10) { s -= Math.log(z); z++; }
  return s + (z - 0.5) * Math.log(z) - z + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * z) - 1 / (360 * z ** 3) + 1 / (1260 * z ** 5);
}

/**
 * Signale, ne supprime jamais. Deux critères :
 * - l'écart dépasse 3 fois l'incertitude du point (seulement si les incertitudes sont connues) ;
 * - résidu studentisé, seuil de 5 % partagé entre les n points (test de Bonferroni).
 */
export function suspects(resultat) {
  if (!resultat?.ok) return [];
  const { residus, ddl, pondere } = resultat;
  return residus.flatMap(({ i, normalise, student }) => {
    if (pondere && Math.abs(normalise) > 3) {
      return [{ i, score: Math.abs(normalise), raison: `Écart à la courbe égal à ${virgule(Math.abs(normalise), 2)} fois l'incertitude-type de ce point.` }];
    }
    if (student !== null && ddl >= 2 && probaStudent(student, ddl - 1) * residus.length < 0.05) {
      return [{ i, score: fini(student) ? student : Number.MAX_VALUE, raison: "Ce point s'écarte de la courbe beaucoup plus que les autres." }];
    }
    return [];
  }).sort((a, b) => b.score - a.score);
}
const virgule = (x, chiffres) => String(Number(x.toPrecision(chiffres))).replace(".", ",");

// ---------- Comparaison et affichage ----------

/** écart = valeur − référence. L'écart normalisé est null si l'incertitude de la mesure est inconnue ; uRef inconnue = référence supposée exacte. */
export function comparer(valeur, u, reference, uRef) {
  const ecart = valeur - reference;
  const total = fini(u) ? Math.hypot(u, fini(uRef) ? uRef : 0) : null;
  return { ecart, ecartRelatif: reference !== 0 ? ecart / Math.abs(reference) : null, ecartNormalise: total > 0 ? Math.abs(ecart) / total : null };
}

const EXP = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
export const puissanceDeDix = (n) => `10${[...String(n)].map((c) => EXP[c]).join("")}`;
const ecrire = (x, decimales) => {
  const t = decimales >= 0 ? x.toFixed(Math.min(decimales, 100)) : String(Math.round(x / 10 ** -decimales) * 10 ** -decimales);
  return (Number(t) === 0 ? t.replace("-", "") : t).replace(".", ",").replace("-", "\u2212");
};

/** "(12,340 ± 0,050) V" : incertitude à 2 chiffres significatifs, valeur arrondie au même rang. Sans incertitude : « chiffres » au plus. */
export function formater(valeur, u, unite = "", chiffres = 6) {
  if (!fini(valeur)) return "";
  const suite = unite ? ` ${unite}` : "";
  const avecU = fini(u) && u > 0;
  const grand = Math.max(Math.abs(valeur), avecU ? u : 0);
  let e = grand > 0 ? Math.floor(Math.log10(grand)) : 0;
  if (e > -4 && e < 5) e = 0;
  const v = e ? valeur / 10 ** e : valeur;
  const fois = e ? ` × ${puissanceDeDix(e)}` : "";
  if (!avecU) return `${String(Number(v.toPrecision(chiffres))).replace(".", ",").replace("-", "\u2212")}${fois}${suite}`;
  const us = Number((u / (e ? 10 ** e : 1)).toPrecision(2));
  const decimales = 1 - Math.floor(Math.log10(us) + 1e-12);
  const texte = `${ecrire(v, decimales)} ± ${ecrire(us, decimales)}`;
  return fois || suite ? `(${texte})${fois}${suite}` : texte;
}
