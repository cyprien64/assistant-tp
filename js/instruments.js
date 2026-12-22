// Mesures sur des courbes, comme sur un oscilloscope ou un analyseur de Bode. Fonctions pures, unités SI.
// Règle : ce qui n'est pas mesurable vaut null, jamais une valeur approchée sans fondement.

const fini = Number.isFinite;
const TROIS_DB = 10 * Math.log10(2);           // puissance divisée par deux : gain divisé par √2

/** Rang a tel que axe[a] <= x <= axe[a + 1], ou −1 hors du domaine. */
function intervalle(axe, x) {
  if (axe.length < 2 || !(x >= axe[0] - Math.abs(axe[0]) * 1e-12 && x <= axe.at(-1) + Math.abs(axe.at(-1)) * 1e-12)) return -1;
  let a = 0, b = axe.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (axe[m] <= x) a = m; else b = m; }
  return a;
}

/** Valeur de la courbe en x, par interpolation ; null hors du domaine ou dans un trou. log : axe des x logarithmique. */
export function lireCourbe(axe, valeurs, x, { log = false } = {}) {
  const a = intervalle(axe, x);
  if (a < 0 || !fini(valeurs[a]) || !fini(valeurs[a + 1])) return null;
  const t = log ? Math.log(x / axe[a]) / Math.log(axe[a + 1] / axe[a]) : (x - axe[a]) / (axe[a + 1] - axe[a]);
  return valeurs[a] + t * (valeurs[a + 1] - valeurs[a]);
}

/** Morceau de courbe entre deux instants, bords interpolés. */
function decouper(axe, valeurs, debut, fin) {
  const t = [debut], v = [lireCourbe(axe, valeurs, debut)];
  for (let k = intervalle(axe, debut) + 1; k < axe.length && axe[k] < fin; k++) if (axe[k] > debut) { t.push(axe[k]); v.push(valeurs[k]); }
  t.push(fin); v.push(lireCourbe(axe, valeurs, fin));
  return { t, v };
}

/** Passages montants par le niveau, avec hystérésis : une petite ondulation ne compte pas comme une période. */
function passages(t, v, niveau, marge) {
  const instants = [];
  let arme = false, dernier = null;
  for (let k = 0; k < v.length; k++) {
    if (v[k] <= niveau - marge) { arme = true; dernier = null; }
    if (arme && k && v[k - 1] < niveau && v[k] >= niveau) dernier = t[k - 1] + (t[k] - t[k - 1]) * (niveau - v[k - 1]) / (v[k] - v[k - 1]);
    if (arme && v[k] >= niveau + marge && dernier !== null) { instants.push(dernier); arme = false; }
  }
  return instants;
}

function extremes(v) {
  let min = Infinity, max = -Infinity;
  for (const y of v) { if (y < min) min = y; if (y > max) max = y; }
  return { min, max };
}

/** Valeur moyenne et crête à crête entre deux instants. */
function resumer(axe, valeurs, debut, fin) {
  const { t, v } = decouper(axe, valeurs, debut, fin);
  let s = 0;
  for (let k = 1; k < t.length; k++) s += (t[k] - t[k - 1]) * (v[k - 1] + v[k]) / 2;
  const { min, max } = extremes(v);
  return { moyenne: s / (fin - debut), cac: max - min };
}
/** Vrai si les deux dernières périodes avant « fin » se ressemblent à 0,3 % près : sinon le régime n'est pas établi. */
function repete(axe, valeurs, fin, periode) {
  const depart = fin - 2 * periode;
  if (depart < axe[0] - 1e-6 * periode) return false;
  const a = resumer(axe, valeurs, Math.max(axe[0], depart), fin - periode), b = resumer(axe, valeurs, fin - periode, fin), tol = 0.003 * Math.max(a.cac, b.cac);
  return Math.abs(a.moyenne - b.moyenne) <= tol && Math.abs(a.cac - b.cac) <= tol;
}

/** Période du signal, d'après les passages montants ou descendants : au moins deux intervalles égaux à 1 % près. */
function chercherPeriode(t, v) {
  const milieu = Math.floor(v.length / 2);
  for (const depart of [milieu, 0]) {
    const { min, max } = extremes(v.slice(depart)), cac = max - min, niveau = (min + max) / 2;
    if (!(cac > 1e-9 * Math.max(Math.abs(min), Math.abs(max), 1e-6))) continue;
    const u = t.slice(depart), w = v.slice(depart), listes = [passages(u, w, niveau, cac * 0.1), passages(u, w.map((y) => -y), -niveau, cac * 0.1)];
    const p = listes[0].length >= listes[1].length ? listes[0] : listes[1];
    if (p.length < 3) continue;
    const ecarts = p.slice(1).map((x, k) => x - p[k]), periode = (p.at(-1) - p[0]) / ecarts.length;
    if (ecarts.every((e) => Math.abs(e - periode) <= 0.01 * periode)) return { periode, fin: p.at(-1) };
  }
  return null;
}

/**
 * Mesures d'une voie. Si le signal est périodique et établi (deux périodes successives identiques), tout est mesuré sur un nombre
 * entier de périodes à la fin de la fenêtre. Sinon, etabli vaut false, frequence et periode valent null,
 * et les autres valeurs portent sur toute la fenêtre : elles décrivent ce qui est à l'écran, pas un régime établi.
 * efficace : √(moyenne de v²), composante continue comprise ; efficaceAC : sans la composante continue.
 */
export function mesurerSignal(axe, valeurs, { debut = axe[0], fin = axe.at(-1) } = {}) {
  const rien = { min: null, max: null, cac: null, moyenne: null, efficace: null, efficaceAC: null, frequence: null, periode: null, etabli: false, fenetre: null };
  if (!(fin > debut) || intervalle(axe, debut) < 0 || intervalle(axe, fin) < 0) return rien;
  let { t, v } = decouper(axe, valeurs, debut, fin);
  if (!v.every(fini)) return rien;
  const { min: bas, max: haut } = extremes(v), constant = haut - bas <= 1e-9 * Math.max(Math.abs(bas), Math.abs(haut), 1e-6);
  let p = constant ? null : chercherPeriode(t, v), fenetre = [debut, fin];
  if (p && !repete(t, v, p.fin, p.periode)) p = null;
  if (p) {
    const nombre = Math.max(1, Math.floor((p.fin - (debut + fin) / 2) / p.periode + 1e-6));
    fenetre = [Math.max(debut, p.fin - nombre * p.periode), p.fin];
    ({ t, v } = decouper(axe, valeurs, ...fenetre));
  }
  let somme = 0, carres = 0;
  for (let k = 1; k < t.length; k++) {
    const h = t[k] - t[k - 1], a = v[k - 1], b = v[k];
    somme += h * (a + b) / 2;
    carres += h * (a * a + a * b + b * b) / 3;      // intégrale exacte du carré d'un segment
  }
  const T = t.at(-1) - t[0], moyenne = somme / T, { min, max } = extremes(v);
  return {
    min, max, cac: max - min, moyenne, efficace: Math.sqrt(carres / T), efficaceAC: Math.sqrt(Math.max(0, carres / T - moyenne ** 2)),
    frequence: p ? 1 / p.periode : null, periode: p ? p.periode : null, etabli: constant || p !== null, fenetre,
  };
}

/** Composante de fréquence f d'un signal : amplitude et phase (rad). */
function fondamental(t, v, f) {
  let re = 0, im = 0;
  const w = 2 * Math.PI * f, m = v.reduce((a, b) => a + b, 0) / v.length;
  for (let k = 1; k < t.length; k++) {
    const h = (t[k] - t[k - 1]) / 2;
    re += h * ((v[k - 1] - m) * Math.cos(w * t[k - 1]) + (v[k] - m) * Math.cos(w * t[k]));
    im -= h * ((v[k - 1] - m) * Math.sin(w * t[k - 1]) + (v[k] - m) * Math.sin(w * t[k]));
  }
  const T = t.at(-1) - t[0];
  return { amplitude: 2 * Math.hypot(re, im) / T, phase: Math.atan2(im, re) };
}

/**
 * Déphasage de « valeurs » par rapport à « reference », à la fréquence de la référence, sur les fondamentaux.
 * degres entre −180 et 180, négatif si la voie est en retard (même signe que la phase du diagramme de Bode).
 * retard en secondes, positif si la voie est en retard. null tant qu'une des deux voies n'est pas en régime établi.
 */
export function dephasage(axe, reference, valeurs, options) {
  const rien = { degres: null, retard: null, frequence: null };
  const { frequence, periode, fenetre, cac } = mesurerSignal(axe, reference, options);
  if (!frequence) return rien;
  const r = decouper(axe, reference, ...fenetre), s = decouper(axe, valeurs, ...fenetre);
  if (!s.v.every(fini) || !repete(axe, valeurs, fenetre[1], periode)) return rien;
  const a = fondamental(r.t, r.v, frequence), b = fondamental(s.t, s.v, frequence), etendue = extremes(s.v);
  // Voie continue, ou d'une autre fréquence que la référence : pas de déphasage.
  if (!(b.amplitude > 1e-9 * cac) || b.amplitude < 0.05 * (etendue.max - etendue.min)) return rien;
  let degres = (b.phase - a.phase) * 180 / Math.PI;
  degres -= 360 * Math.ceil((degres - 180) / 360);
  return { degres, retard: -degres / 360 / frequence, frequence };
}

/** Pente moyenne entre deux fréquences, en dB par décade. */
export function pente(axe, gainDB, f1, f2) {
  const a = lireCourbe(axe, gainDB, f1, { log: true }), b = lireCourbe(axe, gainDB, f2, { log: true });
  return a === null || b === null || !(f1 > 0) || !(f2 > 0) || f1 === f2 ? null : (b - a) / Math.log10(f2 / f1);
}

/**
 * Mesures sur un diagramme de Bode. Les coupures sont prises à −3 dB du gain maximal.
 * coupures : sens "basse" (le gain monte avant elle, passe-haut) ou "haute" (il descend après elle, passe-bas).
 * Si le gain est encore en train de varier au bord où il est maximal, le vrai maximum est ailleurs : aucune coupure n'est donnée.
 * penteBas et penteHaut : pentes sur le dernier tiers de décade de chaque côté. bande et qualite : seulement avec deux coupures.
 */
export function mesurerBode(axe, gainDB, phase = null) {
  const rien = { gainMax: null, fMax: null, coupures: [], penteBas: null, penteHaut: null, bande: null, qualite: null };
  let k0 = -1;
  gainDB.forEach((g, k) => { if (fini(g) && (k0 < 0 || g > gainDB[k0])) k0 = k; });
  if (k0 < 0 || axe.length < 3) return rien;
  const n = axe.length - 1, bord = Math.min(10 ** (1 / 3), Math.sqrt(axe[n] / axe[0]));
  const penteBas = pente(axe, gainDB, axe[0], axe[0] * bord), penteHaut = pente(axe, gainDB, axe[n] / bord, axe[n]);
  let gainMax = gainDB[k0], fMax = axe[k0];
  if (k0 > 0 && k0 < n && fini(gainDB[k0 - 1]) && fini(gainDB[k0 + 1])) {      // sommet de la parabole passant par trois points
    const [a, b, c] = [gainDB[k0 - 1], gainMax, gainDB[k0 + 1]], courbure = a - 2 * b + c;
    const d = courbure < 0 ? 0.5 * (a - c) / courbure : 0;
    gainMax = b - 0.25 * (a - c) * d;
    fMax = axe[k0] * (d < 0 ? axe[k0] / axe[k0 - 1] : axe[k0 + 1] / axe[k0]) ** d;
  }
  const plat = (p) => p !== null && Math.abs(p) < 1;
  const connu = gainMax - TROIS_DB, coupures = [];
  if ((k0 > 0 || plat(penteBas)) && (k0 < n || plat(penteHaut))) {
    for (let k = 1; k <= n; k++) {
      const a = gainDB[k - 1], b = gainDB[k];
      if (!fini(a) || !fini(b) || (a < connu) === (b < connu)) continue;
      const f = axe[k - 1] * (axe[k] / axe[k - 1]) ** ((connu - a) / (b - a));
      coupures.push({ f, sens: b > a ? "basse" : "haute", phase: phase ? lireCourbe(axe, phase, f, { log: true }) : null });
    }
  }
  // Deux points de part et d'autre du sommet à plus de 3 dB : la résonance est trop étroite pour ces points, donc rien n'est affirmé.
  if (k0 > 0 && k0 < n && gainDB[k0] - gainDB[k0 - 1] > TROIS_DB && gainDB[k0] - gainDB[k0 + 1] > TROIS_DB) return { ...rien, penteBas, penteHaut };
  const passeBande = coupures.length === 2 && coupures[0].sens === "basse" && coupures[1].sens === "haute";
  const bande = passeBande ? coupures[1].f - coupures[0].f : null;
  return { gainMax, fMax, coupures, penteBas, penteHaut, bande, qualite: passeBande ? Math.sqrt(coupures[0].f * coupures[1].f) / bande : null };
}

// ---------- Calibres d'oscilloscope : 1, 2, 5 × 10ⁿ par division ----------

/** Plus petit calibre qui fait tenir « etendue » dans l'écran (8 divisions en hauteur, 10 en largeur). null si l'étendue n'est pas positive. */
export function calibreAuto(etendue, divisions = 8) {
  if (!(etendue > 0) || !fini(etendue)) return null;
  const x = etendue / divisions, d = Math.floor(Math.log10(x));
  return [1, 2, 5, 10, 20].map((k) => Number(`${k}e${d}`)).find((c) => c >= x * (1 - 1e-9));
}
/** Calibre suivant (sens 1) ou précédent (sens −1). */
export function calibreVoisin(calibre, sens) {
  if (!(calibre > 0) || !fini(calibre)) return null;
  const d = Math.floor(Math.log10(calibre)), tous = [d - 1, d, d + 1].flatMap((e) => [1, 2, 5].map((k) => Number(`${k}e${e}`)));
  return sens > 0 ? tous.find((c) => c > calibre * (1 + 1e-9)) : tous.findLast((c) => c < calibre * (1 - 1e-9));
}
