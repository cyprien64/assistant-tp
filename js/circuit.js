// Simulation de circuits par analyse nodale modifiée. Fonctions pures, unités SI.
// Temporel : méthode TR-BDF2 (ordre 2, stable), depuis le démarrage (condensateurs déchargés, bobines sans courant) ou en régime établi.

import { calibreAuto, calibreVoisin } from "./instruments.js";

const VT = 0.025852;          // tension thermique à 300 K
const GMIN = 1e-12;           // fuite minuscule vers la masse, évite les nœuds sans chemin continu
const GAIN_AOP = 1e6;         // gain de l'AOP « idéal »
const POINTS_MAX = 20000;
const AOP_MAX = 4;
const R_FERME = 1e-3;         // interrupteur fermé : 1 mΩ
const G_OUVERT = 1e-12;       // interrupteur ouvert : 1 TΩ
const POT_MIN = 1e-5;         // part minimale de piste gardée aux deux bouts d'un potentiomètre
const I_ZENER = 5e-3;         // courant inverse auquel la tension Zener est définie
const fini = Number.isFinite;

const DIPOLE = (a, b) => [{ nom: a, dx: -2, dy: 0 }, { nom: b, dx: 2, dy: 0 }];
/** Positions des bornes avant rotation, en pas de grille. */
export const BORNES = {
  masse: [{ nom: "masse", dx: 0, dy: 0 }],
  resistance: DIPOLE("1", "2"), condensateur: DIPOLE("1", "2"), bobine: DIPOLE("1", "2"),
  sourceTension: DIPOLE("+", "−"),
  sourceCourant: DIPOLE("+", "−"),        // le courant sort par la borne +
  diode: DIPOLE("anode", "cathode"),
  aop: [{ nom: "e−", dx: -3, dy: -1 }, { nom: "e+", dx: -3, dy: 1 }, { nom: "s", dx: 3, dy: 0 }],
  potentiometre: [...DIPOLE("1", "2"), { nom: "curseur", dx: 0, dy: -2 }],
  interrupteur: DIPOLE("1", "2"),
  zener: DIPOLE("anode", "cathode"), del: DIPOLE("anode", "cathode"),
  npn: [{ nom: "base", dx: -2, dy: 0 }, { nom: "collecteur", dx: 1, dy: -2 }, { nom: "émetteur", dx: 1, dy: 2 }],
  pnp: [{ nom: "base", dx: -2, dy: 0 }, { nom: "collecteur", dx: 1, dy: -2 }, { nom: "émetteur", dx: 1, dy: 2 }],
};
/**
 * Réglages de départ d'un composant neuf, à remplacer par ceux de la notice. Diode : modèle SPICE courant de la 1N4148.
 * potentiometre : position de 0 (curseur sur la borne 1) à 1 (sur la borne 2). zener : Vz à 5 mA. del : tension Vf au courant If.
 * npn, pnp : modèle d'Ebers-Moll, sans effet Early ni capacité ; Is, betaF et betaR valent les réglages par défaut de SPICE.
 */
export const PARAMS_DEFAUT = {
  masse: {}, resistance: { R: 1000 }, condensateur: { C: 1e-7 }, bobine: { L: 0.01 },
  sourceTension: { forme: "sinus", amplitude: 1, frequence: 1000, decalage: 0, phase: 0 },
  sourceCourant: { I: 0.001 }, diode: { Is: 2.52e-9, n: 1.752 }, aop: { vsatPlus: 13, vsatMoins: -13 },
  potentiometre: { R: 10000, position: 0.5 }, interrupteur: { ferme: true },
  zener: { Vz: 5.1, Is: 2.52e-9, n: 1.752 }, del: { Vf: 2, If: 0.02, n: 2 },
  npn: { betaF: 100, betaR: 1, Is: 1e-16 }, pnp: { betaF: 100, betaR: 1, Is: 1e-16 },
};

export function tourner(dx, dy, rotation) {
  switch (rotation) {
    case 90: return [-dy, dx];
    case 180: return [-dx, -dy];
    case 270: return [dy, -dx];
    default: return [dx, dy];
  }
}
export const bornesDe = (c) => (BORNES[c.type] ?? []).map((b) => { const [x, y] = tourner(b.dx, b.dy, c.rotation); return { nom: b.nom, x: c.x + x, y: c.y + y }; });
export const surFil = (f, x, y) => (f.x2 - f.x1) * (y - f.y1) === (f.y2 - f.y1) * (x - f.x1)
  && x >= Math.min(f.x1, f.x2) && x <= Math.max(f.x1, f.x2) && y >= Math.min(f.y1, f.y2) && y <= Math.max(f.y1, f.y2);

class Groupes {
  parent = new Map();
  ajouter(k) { if (!this.parent.has(k)) this.parent.set(k, k); }
  trouver(k) { this.ajouter(k); while (this.parent.get(k) !== k) { this.parent.set(k, this.parent.get(this.parent.get(k))); k = this.parent.get(k); } return k; }
  /** false si a et b étaient déjà reliés. */
  unir(a, b) { const ra = this.trouver(a), rb = this.trouver(b); if (ra === rb) return false; this.parent.set(ra, rb); return true; }
}

const POSITIF = (v) => v > 0, TRANSISTOR = [["betaF", POSITIF], ["betaR", POSITIF], ["Is", POSITIF]];
const LIMITES = {
  potentiometre: [["R", POSITIF]], zener: [["Vz", POSITIF], ["Is", POSITIF], ["n", POSITIF]], del: [["Vf", POSITIF], ["If", POSITIF], ["n", POSITIF]], npn: TRANSISTOR, pnp: TRANSISTOR,
  resistance: [["R", (v) => v > 0]], condensateur: [["C", (v) => v > 0]], bobine: [["L", (v) => v > 0]],
  sourceCourant: [["I", () => true]], diode: [["Is", (v) => v > 0], ["n", (v) => v > 0]], aop: [["vsatPlus", () => true], ["vsatMoins", () => true]],
};

/** Relie toutes les bornes d'un composant dans des groupes. */
const relier = (g, e) => e.noeuds.slice(1).forEach((n) => g.unir(e.noeuds[0], n));

// ---------- Liste des nœuds ----------

/**
 * Deux fils qui se croisent ne sont reliés que si l'extrémité de l'un touche l'autre.
 * noeuds[0] est la masse. elements[].noeuds suit l'ordre de BORNES.
 */
export function netliste(montage) {
  const erreurs = [], avertissements = [];
  const signaler = (code, message, composants = []) => erreurs.push({ code, message, composants });
  const { composants = [], fils = [], sondes = [] } = montage;
  const g = new Groupes(), cle = (x, y) => `${x},${y}`, points = new Map();
  const poser = (x, y) => { points.set(cle(x, y), [x, y]); g.ajouter(cle(x, y)); };
  const bornes = composants.map((c) => bornesDe(c));
  bornes.flat().forEach((b) => poser(b.x, b.y));
  for (const f of fils) { poser(f.x1, f.y1); poser(f.x2, f.y2); }
  for (const f of fils) for (const [k, [x, y]] of points) if (surFil(f, x, y)) g.unir(k, cle(f.x1, f.y1));
  const masses = composants.flatMap((c, i) => (c.type === "masse" ? [cle(bornes[i][0].x, bornes[i][0].y)] : []));
  masses.forEach((k) => g.unir(k, masses[0]));

  if (!composants.some((c) => c.type !== "masse")) signaler("VIDE", "Le montage est vide : pose des composants.");
  else if (!masses.length) signaler("PAS_DE_MASSE", "Il manque une masse : c'est la référence des tensions.");
  const noeuds = [], rang = new Map();
  const noeud = (k) => {
    const r = g.trouver(k);
    if (!rang.has(r)) { rang.set(r, noeuds.length); noeuds.push({ id: noeuds.length, masse: noeuds.length === 0 && masses.length > 0, points: [] }); }
    return rang.get(r);
  };
  if (masses.length) noeud(masses[0]);
  const elements = [];
  composants.forEach((c, i) => {
    if (!BORNES[c.type]) { signaler("TYPE", `Composant inconnu : ${c.type}.`, [c.id]); return; }
    if (c.type !== "masse") elements.push({ id: c.id, type: c.type, noeuds: bornes[i].map((b) => noeud(cle(b.x, b.y))), params: { ...PARAMS_DEFAUT[c.type], ...c.params } });
  });
  for (const [k, p] of points) noeuds[noeud(k)].points.push(p);

  for (const e of elements) {
    for (const [nom, test] of LIMITES[e.type] ?? []) if (!fini(e.params[nom]) || !test(e.params[nom])) signaler("VALEUR", `${e.id} : la valeur ${nom} doit être un nombre${test(-1) ? "" : " strictement positif"}.`, [e.id]);
    if (e.type === "sourceTension") {
      const p = e.params;
      if (!["continue", "sinus", "carre", "triangle"].includes(p.forme) || ![p.amplitude, p.decalage, p.phase].every(fini)) signaler("VALEUR", `${e.id} : réglage de la source incomplet.`, [e.id]);
      else if (p.forme !== "continue" && !(p.frequence > 0 && fini(p.frequence))) signaler("VALEUR", `${e.id} : la fréquence doit être strictement positive.`, [e.id]);
    }
    if (e.type === "potentiometre" && !(e.params.position >= 0 && e.params.position <= 1)) signaler("VALEUR", `${e.id} : la position du curseur va de 0 à 1.`, [e.id]);
    if (e.type === "aop" && e.params.vsatPlus <= e.params.vsatMoins) signaler("VALEUR", `${e.id} : la saturation haute doit dépasser la saturation basse.`, [e.id]);
  }
  const aops = elements.filter((e) => e.type === "aop");
  if (aops.length > AOP_MAX) signaler("TROP_D_AOP", `${AOP_MAX} AOP au maximum par montage.`, aops.map((e) => e.id));

  if (masses.length && elements.length) {
    // Une entrée d'AOP ne laisse passer aucun courant : elle ne relie rien.
    const liens = new Groupes(), usage = noeuds.map(() => 0);
    liens.ajouter(0);
    for (const e of elements) {
      e.noeuds.forEach((n) => usage[n]++);
      if (e.type === "aop") liens.unir(e.noeuds[2], 0); else relier(liens, e);
    }
    const flottants = new Set(noeuds.map((n) => n.id).filter((n) => usage[n] && liens.trouver(n) !== liens.trouver(0)));
    if (flottants.size) {
      const touches = elements.filter((e) => e.noeuds.some((n) => flottants.has(n))).map((e) => e.id);
      signaler("NOEUD_FLOTTANT", `Une partie du montage n'est pas reliée à la masse : vérifie ${touches.join(", ")}.`, touches);
    }
    // Boucle de sources de tension : la sortie d'un AOP en est une.
    const sources = new Groupes();
    for (const e of elements) if (e.type === "interrupteur" && e.params.ferme) sources.unir(...e.noeuds);
    for (const e of elements) {
      if (e.type !== "sourceTension" && e.type !== "aop") continue;
      const [a, b] = e.type === "aop" ? [e.noeuds[2], 0] : e.noeuds;
      if (!sources.unir(a, b)) signaler("BOUCLE_DE_SOURCES", `${e.id} est en court-circuit ou en parallèle avec une autre source de tension.`, [e.id]);
    }
    for (const e of elements) {
      if (e.type === "aop" || e.type === "sourceTension") continue;
      if (e.noeuds.length === 2 && e.noeuds[0] === e.noeuds[1]) avertissements.push({ code: "COURT_CIRCUIT", message: `${e.id} est court-circuité par un fil.`, composants: [e.id] });
      else if (e.type !== "potentiometre" && e.noeuds.some((n) => n !== 0 && usage[n] === 1) && !flottants.size) avertissements.push({ code: "BORNE_LIBRE", message: `${e.id} a une borne reliée à rien.`, composants: [e.id] });
    }
  }
  const reperes = sondes.map((s) => {
    const k = cle(s.x, s.y);
    const f = points.has(k) ? null : fils.find((x) => surFil(x, s.x, s.y));
    return { id: s.id, nom: s.nom, noeud: points.has(k) ? noeud(k) : f ? noeud(cle(f.x1, f.y1)) : null };
  });
  return { ok: erreurs.length === 0, erreurs, avertissements, noeuds, elements, sondes: reperes };
}

// ---------- Systèmes linéaires ----------

/** Décomposition LU avec pivot partiel ; null si le système est singulier. Matrices en Float64Array n × n. */
function factoriser(A, n) { return factoriserSurPlace(Float64Array.from(A), n, new Int32Array(n)); }
/** Même calcul sans copie : A est remplacée par sa décomposition. */
function factoriserSurPlace(m, n, perm) {
  for (let i = 0; i < n; i++) perm[i] = i;
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(m[i * n + k]) > Math.abs(m[p * n + k])) p = i;
    const pivot = m[p * n + k];
    if (!(Math.abs(pivot) > 1e-30) || !fini(pivot)) return null;
    if (p !== k) {
      for (let j = 0; j < n; j++) { const t = m[k * n + j]; m[k * n + j] = m[p * n + j]; m[p * n + j] = t; }
      const t = perm[k]; perm[k] = perm[p]; perm[p] = t;
    }
    for (let i = k + 1; i < n; i++) {
      const q = m[i * n + k] / pivot;
      if (q === 0) continue;
      m[i * n + k] = q;
      for (let j = k + 1; j < n; j++) m[i * n + j] -= q * m[k * n + j];
    }
  }
  return { m, perm, n };
}
function substituer({ m, perm, n }, b) {
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[perm[i]]; for (let j = 0; j < i; j++) s -= m[i * n + j] * x[j]; x[i] = s; }
  for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let j = i + 1; j < n; j++) s -= m[i * n + j] * x[j]; x[i] = s / m[i * n + i]; }
  return x;
}

/** Système complexe (A + jB)(x + jy) = b réel, écrit en réel de taille double. */
function resoudreComplexe(A, B, b, n) {
  const N = 2 * n, M = new Float64Array(N * N), s = new Float64Array(N);
  for (let i = 0; i < n; i++) {
    s[i] = b[i];
    for (let j = 0; j < n; j++) {
      M[i * N + j] = M[(i + n) * N + j + n] = A[i * n + j];
      M[i * N + j + n] = -B[i * n + j];
      M[(i + n) * N + j] = B[i * n + j];
    }
  }
  const lu = factoriser(M, N);
  return lu && substituer(lu, s);
}

// ---------- Mise en équations ----------

class Echec extends Error { constructor(code, message, composants = []) { super(message); this.code = code; this.composants = composants; } }

/** Valeur d'une source. « cote » est un instant du même palier que t : il lève l'ambiguïté sur un front. */
function valeurSource(p, t, cote = t) {
  if (p.forme === "continue") return p.amplitude + p.decalage;
  const tour = p.frequence * t + p.phase / 360;
  if (p.forme === "sinus") return p.decalage + p.amplitude * Math.sin(2 * Math.PI * tour);
  if (p.forme === "carre") { const c = p.frequence * cote + p.phase / 360; return p.decalage + (c - Math.floor(c) < 0.5 ? p.amplitude : -p.amplitude); }
  const q = tour + 0.25 - Math.floor(tour + 0.25);
  return p.decalage + p.amplitude * (q < 0.5 ? 4 * q - 1 : 3 - 4 * q);       // triangle, part de zéro en montant
}

/**
 * Jonctions d'un composant : I = Is·exp((v − V0) / nVt) − I0, avec v la tension entre les bornes a et b.
 * Ce courant suit chaque trajet [borne, borne, facteur] ; un transistor en a deux par jonction (base et collecteur-émetteur).
 */
function jonctions({ type, params: p }) {
  const simple = (a, b, Is, nVt, V0 = 0) => ({ bornes: [a, b], Is, nVt, V0, trajets: [[a, b, 1]] });
  switch (type) {
    case "diode": return [simple(0, 1, p.Is, p.n * VT)];
    case "del": return [simple(0, 1, p.If / Math.expm1(p.Vf / (p.n * VT)), p.n * VT)];
    case "zener": return [simple(0, 1, p.Is, p.n * VT), simple(1, 0, I_ZENER, VT, p.Vz)];
    case "npn": return [{ bornes: [0, 2], Is: p.Is, nVt: VT, V0: 0, trajets: [[0, 2, 1 / p.betaF], [1, 2, 1]] }, { bornes: [0, 1], Is: p.Is, nVt: VT, V0: 0, trajets: [[0, 1, 1 / p.betaR], [2, 1, 1]] }];
    case "pnp": return [{ bornes: [2, 0], Is: p.Is, nVt: VT, V0: 0, trajets: [[2, 0, 1 / p.betaF], [2, 1, 1]] }, { bornes: [1, 0], Is: p.Is, nVt: VT, V0: 0, trajets: [[1, 0, 1 / p.betaR], [1, 2, 1]] }];
    default: return [];
  }
}
/** Résistances de part et d'autre du curseur : borne 1 − curseur, curseur − borne 2. */
const pistes = (p) => { const x = Math.min(1 - POT_MIN, Math.max(POT_MIN, p.position)); return [p.R * x, p.R * (1 - x)]; };
const courantJonction = (d, v) => (d.V0 ? d.Is * Math.exp((v - d.V0) / d.nVt) - d.I0 : d.Is * Math.expm1(v / d.nVt));

/** G·x + diodes(x) + C·dx/dt = s(t). Inconnues : tensions des nœuds (sauf masse), puis courants de branche. */
function assembler(net) {
  const nv = net.noeuds.length - 1;
  const branches = net.elements.filter((e) => ["sourceTension", "bobine", "aop"].includes(e.type));
  const n = nv + branches.length;
  const G = new Float64Array(n * n), C = new Float64Array(n * n);
  const plus = (M, i, j, v) => { if (i >= 0 && j >= 0) M[i * n + j] += v; };
  const conductance = (M, a, b, v) => { plus(M, a, a, v); plus(M, b, b, v); plus(M, a, b, -v); plus(M, b, a, -v); };
  for (let i = 0; i < nv; i++) G[i * n + i] += GMIN;
  const sources = [], courants = [], diodes = [], aops = [];
  for (const e of net.elements) {
    const noeud = e.noeuds.map((k) => k - 1), [a, b, c] = noeud, p = e.params, l = nv + branches.indexOf(e);
    switch (e.type) {
      case "resistance": conductance(G, a, b, 1 / p.R); break;
      case "condensateur": conductance(C, a, b, p.C); break;
      case "bobine":
        plus(G, a, l, 1); plus(G, b, l, -1); plus(G, l, a, 1); plus(G, l, b, -1); C[l * n + l] -= p.L; break;
      case "sourceTension":
        plus(G, a, l, 1); plus(G, b, l, -1); plus(G, l, a, 1); plus(G, l, b, -1); sources.push({ e, l, p }); break;
      case "sourceCourant": courants.push({ a, b, I: p.I }); break;
      case "potentiometre": { const [r1, r2] = pistes(p); conductance(G, a, c, 1 / r1); conductance(G, c, b, 1 / r2); break; }
      case "interrupteur": conductance(G, a, b, p.ferme ? 1 / R_FERME : G_OUVERT); break;
      case "aop": plus(G, c, l, 1); aops.push({ e, m: a, p: b, s: c, l, haut: p.vsatPlus, bas: p.vsatMoins }); break;   // la ligne l dépend de l'état
    }
    for (const j of jonctions(e)) diodes.push({ e, a: noeud[j.bornes[0]], b: noeud[j.bornes[1]], Is: j.Is, nVt: j.nVt, V0: j.V0, I0: j.Is * Math.exp(-j.V0 / j.nVt), trajets: j.trajets.map(([u, v, k]) => ({ a: noeud[u], b: noeud[v], k })) });
  }
  const dynamique = Array.from({ length: n }, (_, i) => { for (let j = 0; j < n; j++) if (C[i * n + j]) return true; return false; });
  const second = (t, cote) => {
    const s = new Float64Array(n);
    for (const { l, p } of sources) s[l] = valeurSource(p, t, cote);
    for (const { a, b, I } of courants) { if (a >= 0) s[a] += I; if (b >= 0) s[b] -= I; }
    return s;
  };
  return { n, nv, G, C, sources, diodes, aops, dynamique, second };
}

const tension = (x, i) => (i < 0 ? 0 : x[i]);

/** Toutes les combinaisons d'états d'AOP, de la plus proche de l'état précédent à la plus éloignée. 1 et −1 : saturé, 0 : linéaire. */
function* combinaisons(avant, k) {
  if (avant) yield avant;
  const toutes = [];
  for (let c = 0; c < 3 ** k; c++) toutes.push(Array.from({ length: k }, (_, i) => [1, -1, 0][Math.floor(c / 3 ** i) % 3]));
  if (avant) toutes.sort((u, v) => u.filter((e, i) => e !== avant[i]).length - v.filter((e, i) => e !== avant[i]).length);
  for (const c of toutes) if (!avant || c.some((e, i) => e !== avant[i])) yield c;
}

class Solveur {
  constructor(sys) {
    this.sys = sys; this.cache = new Map();
    this.M = new Float64Array(sys.n * sys.n); this.s = new Float64Array(sys.n); this.perm = new Int32Array(sys.n);      // réutilisés à chaque tour de Newton
    this.critiques = sys.diodes.map((d) => d.nVt * Math.log(d.nVt / (Math.SQRT2 * d.Is)));
  }

  matrice(alpha, etats) {
    if (this.derniere && this.derniere.alpha === alpha && this.derniere.etats === etats) return this.derniere.r;
    const cle = `${alpha}|${etats}`;
    let r = this.cache.get(cle);
    if (r) { this.derniere = { alpha, etats, r }; return r; }
    const { n, G, C, aops } = this.sys;
    const M = G.map((g, k) => g + alpha * C[k]);
    aops.forEach((o, i) => {
      if (o.s >= 0) M[o.l * n + o.s] += etats[i] === 0 ? 1 / GAIN_AOP : 1;
      if (etats[i] === 0) { if (o.p >= 0) M[o.l * n + o.p] -= 1; if (o.m >= 0) M[o.l * n + o.m] += 1; }
    });
    r = { M, lu: null };
    if (this.cache.size > 60) this.cache.clear();
    this.cache.set(cle, r);
    this.derniere = { alpha, etats, r };
    return r;
  }

  /** Newton sur les diodes, états d'AOP fixés. Rend null si le calcul ne converge pas. */
  newton(alpha, b, x0, etats, fuite = 0) {
    const { n, diodes } = this.sys;
    const mat = this.matrice(alpha, etats);
    if (!diodes.length) { mat.lu ??= factoriser(mat.M, n); return mat.lu && substituer(mat.lu, b); }
    let x = x0;
    const v = diodes.map((d, k) => Math.min(tension(x0, d.a) - tension(x0, d.b) - d.V0, this.critiques[k] + 5 * d.nVt));
    for (let tour = 0; tour < 150; tour++) {
      const { M, s } = this;
      M.set(mat.M); s.set(b);
      for (let k = 0; k < diodes.length; k++) {
        const d = diodes[k];
        const ex = d.Is * Math.exp(Math.max(-700, v[k] / d.nVt)), g = ex / d.nVt, vrai = v[k] + d.V0, i0 = ex - d.I0 - g * vrai, perte = GMIN + fuite;
        if (d.a >= 0) M[d.a * n + d.a] += perte;
        if (d.b >= 0) M[d.b * n + d.b] += perte;
        if (d.a >= 0 && d.b >= 0) { M[d.a * n + d.b] -= perte; M[d.b * n + d.a] -= perte; }
        for (const t of d.trajets) {
          if (t.a >= 0) { s[t.a] -= t.k * i0; if (d.a >= 0) M[t.a * n + d.a] += t.k * g; if (d.b >= 0) M[t.a * n + d.b] -= t.k * g; }
          if (t.b >= 0) { s[t.b] += t.k * i0; if (d.a >= 0) M[t.b * n + d.a] -= t.k * g; if (d.b >= 0) M[t.b * n + d.b] += t.k * g; }
        }
      }
      const lu = factoriserSurPlace(M, n, this.perm);
      if (!lu) return null;
      x = substituer(lu, s);
      let fin = true, bouge = 0;
      for (let k = 0; k < diodes.length; k++) {
        const d = diodes[k];
        const w = tension(x, d.a) - tension(x, d.b) - d.V0, critique = this.critiques[k];
        let u = w;
        if (w > critique && Math.abs(w - v[k]) > 2 * d.nVt) {               // limitation usuelle de SPICE (pnjlim)
          if (v[k] > 0) { const q = 1 + (w - v[k]) / d.nVt; u = q > 0 ? v[k] + d.nVt * Math.log(q) : critique; } else u = d.nVt * Math.log(w / d.nVt);
        }
        if (!(Math.abs(w - v[k]) <= 1e-9 + 1e-9 * Math.abs(w))) fin = false;
        bouge = Math.max(bouge, Math.abs(w - v[k]));
        v[k] = u;
      }
      if (!x.every(fini)) return null;
      if (fin || (tour > 25 && bouge < 1e-6)) return x;      // une bobine fait trembler les tensions au niveau des arrondis
    }
    return null;
  }

  diodes(alpha, b, x0, etats) {
    const direct = this.newton(alpha, b, x0, etats);
    if (direct || !this.sys.diodes.length) return direct;
    let x = x0;                                                            // départ difficile : on retire peu à peu une fuite ajoutée aux diodes
    for (let f = 1e-1; f > 1e-13; f /= 10) { const y = this.newton(alpha, b, x, etats, f); if (!y) return null; x = y; }
    return this.newton(alpha, b, x, etats);
  }

  valide(x, etats) {
    return this.sys.aops.every((o, i) => {
      const s = tension(x, o.s), d = tension(x, o.p) - tension(x, o.m), tol = 1e-9 * (o.haut - o.bas);
      if (etats[i] === 0) return s <= o.haut + tol && s >= o.bas - tol;
      return etats[i] === 1 ? d * GAIN_AOP >= o.haut - 1e-6 * Math.abs(o.haut) : d * GAIN_AOP <= o.bas + 1e-6 * Math.abs(o.bas);
    });
  }

  /** (G + alpha·C)·x + diodes(x) = b, en cherchant les états d'AOP cohérents. toutes : compte toutes les solutions. */
  resoudre(alpha, b, x0, avant, toutes = false) {
    const { aops, n } = this.sys;
    let solution = null, nombre = 0;
    for (const etats of combinaisons(avant, aops.length)) {
      const s = Float64Array.from(b);
      aops.forEach((o, i) => { s[o.l] = etats[i] === 0 ? 0 : etats[i] === 1 ? o.haut : o.bas; });
      const x = this.diodes(alpha, s, x0 ?? new Float64Array(n), etats);
      if (!x || !this.valide(x, etats)) continue;
      solution ??= { x, etats };
      if (!toutes) break;
      if (etats.every((e) => e !== 0)) nombre++;
    }
    if (!solution) throw new Echec("PAS_DE_CONVERGENCE", "Le calcul n'a pas trouvé de solution pour ce montage. Vérifie les valeurs et les liaisons.");
    if (solution.x.subarray(0, this.sys.nv).some((v) => Math.abs(v) > 1e7)) throw new Echec("TENSION_IRREALISTE", "Des tensions énormes apparaissent : le courant d'une source n'a sans doute pas de chemin.");
    solution.nombre = nombre;
    return solution;
  }
}

// ---------- Analyses ----------

function pointDeRepos(net, sys, solveur, avertissements) {
  const g = new Groupes();
  for (const e of net.elements) if (e.type === "sourceTension" || e.type === "bobine" || e.type === "aop") {
    const [a, b] = e.type === "aop" ? [e.noeuds[2], 0] : e.noeuds;
    if (!g.unir(a, b)) throw new Echec("BOUCLE_DE_SOURCES", `En continu, une bobine se comporte comme un fil : ${e.id} forme une boucle sans résistance.`, [e.id]);
  }
  const liens = new Groupes();
  for (const e of net.elements) { if (e.type === "aop") liens.unir(e.noeuds[2], 0); else if (e.type !== "condensateur" && e.type !== "sourceCourant") relier(liens, e); }
  const isoles = net.elements.filter((e) => e.type === "condensateur" && e.noeuds.some((n) => liens.trouver(n) !== liens.trouver(0))).map((e) => e.id);
  if (isoles.length) avertissements.push({ code: "REPOS_INDETERMINE", message: `En continu, un nœud n'est relié que par des condensateurs (${isoles.join(", ")}) : sa tension est prise égale à 0 V.`, composants: isoles });
  const b = sys.second(0, 0);
  for (const { l, p } of sys.sources) b[l] = p.forme === "continue" ? p.amplitude + p.decalage : p.decalage;
  const r = solveur.resoudre(0, b, null, null, true);
  if (r.nombre > 1) avertissements.push({ code: "PLUSIEURS_ETATS", message: "Ce montage a plusieurs états stables : un seul est affiché.", composants: sys.aops.map((o) => o.e.id) });
  return r;
}

function signalerSaturation(sys, etats, avertissements, quand) {
  const ids = sys.aops.filter((_, i) => etats[i] !== 0).map((o) => o.e.id);
  if (ids.length) avertissements.push({ code: "AOP_SATURE", message: `${ids.join(", ")} : sortie saturée ${quand}.`, composants: ids });
}

function temporelle(net, sys, sondes, { duree, pas, regime = "demarrage" }, avertissements) {
  if (!(duree > 0) || !(pas > 0) || !fini(duree) || !fini(pas) || pas > duree) throw new Echec("ANALYSE", "La durée et le pas doivent être positifs, avec un pas plus petit que la durée.");
  const nb = Math.round(duree / pas);
  if (nb > POINTS_MAX) throw new Echec("ANALYSE", `Plus de ${POINTS_MAX} points : augmente le pas ou réduis la durée.`);
  const variables = sys.sources.filter(({ p }) => p.forme !== "continue");
  for (const { e, p } of variables) {
    if (pas * p.frequence > 0.25) throw new Echec("PAS_TROP_GRAND", `Le pas est trop grand pour la fréquence de ${e.id} : prends au plus ${ecrireValeur(0.05 / p.frequence, "s")}.`, [e.id]);
    if (pas * p.frequence > 0.0501) avertissements.push({ code: "PAS_GROSSIER", message: `Moins de 20 points par période de ${e.id} : la courbe sera anguleuse.`, composants: [e.id] });
  }
  // Fronts des carrés et sommets des triangles : le calcul s'arrête exactement dessus.
  const coupuresJusqua = (nb, pas) => {
  const coupures = new Map();
  for (const { p } of variables) {
    if (p.forme === "sinus") continue;
    const phase = p.phase / 360 + (p.forme === "triangle" ? 0.25 : 0);
    for (let k = Math.ceil(2 * phase + 1e-9); ; k++) {
      const t = (k / 2 - phase) / p.frequence;
      if (t >= nb * pas - 1e-9 * pas) break;
      if (t > 1e-9 * pas) coupures.set(t, coupures.get(t) || p.forme === "carre");
    }
  }
  return [...coupures].sort((a, b) => a[0] - b[0]);
  };

  /** Avance de nb pas depuis l'état (x, etats). noter(k, x) reçoit chaque point. */
  const marcher = ({ x: x0, etats: e0 }, nb, pas, arrets, sous, noter) => {
    const solveur = new Solveur(sys), { n, G, C, dynamique } = sys;
    const gamma = 2 - Math.SQRT2, c1 = 1 / (gamma * (2 - gamma)), c0 = (1 - gamma) ** 2 * c1;
    let x = x0, etats = e0, sature = false;
    const parC = (v) => { const r = new Float64Array(n); for (let i = 0; i < n; i++) if (dynamique[i]) { let s = 0; for (let j = 0; j < n; j++) s += C[i * n + j] * v[j]; r[i] = s; } return r; };
    const courantDiodes = (v, r) => { for (const d of sys.diodes) { const u = tension(v, d.a) - tension(v, d.b), i = courantJonction(d, u); if (d.a >= 0) r[d.a] += GMIN * u; if (d.b >= 0) r[d.b] -= GMIN * u; for (const t of d.trajets) { if (t.a >= 0) r[t.a] += t.k * i; if (t.b >= 0) r[t.b] -= t.k * i; } } };
    const avancer = (alpha, b, depart) => { const s = solveur.resoudre(alpha, b, depart, etats); etats = s.etats; if (etats.some((e) => e !== 0)) sature = true; return s.x; };
    // Après un front : petit pas implicite, les condensateurs gardent leur charge et le reste s'ajuste.
    const recaler = (t, cote) => {
      const alpha = 1 / (pas * 1e-5), cx = parC(x), b = sys.second(t, cote);
      for (let i = 0; i < n; i++) b[i] += alpha * cx[i];
      x = avancer(alpha, b, x);
    };
    const pasDeTemps = (t, h, cote) => {
      const alpha = 2 / (gamma * h), cx = parC(x), s0 = sys.second(t, cote), b1 = sys.second(t + gamma * h, cote), f0 = new Float64Array(n);
      for (let i = 0; i < n; i++) if (dynamique[i]) { let s = -s0[i]; for (let j = 0; j < n; j++) s += G[i * n + j] * x[j]; f0[i] = s; }
      const id = new Float64Array(n);
      courantDiodes(x, id);
      for (let i = 0; i < n; i++) if (dynamique[i]) b1[i] += alpha * cx[i] - f0[i] - id[i];
      const x1 = avancer(alpha, b1, x), cx1 = parC(x1), b2 = sys.second(t + h, cote);
      for (let i = 0; i < n; i++) b2[i] += alpha * (c1 * cx1[i] - c0 * cx[i]);
      x = avancer(alpha, b2, x1);
    };
    recaler(0, Math.min(pas, arrets[0]?.[0] ?? pas) / 2);
    noter(0, x);
    let a = 0;
    for (let k = 0; k < nb; k++) {
      let t = k * pas;
      const fin = (k + 1) * pas;
      while (t < fin) {
        const arret = a < arrets.length && arrets[a][0] <= fin + 1e-9 * pas ? arrets[a] : null;
        const but = arret ? Math.min(arret[0], fin) : fin, entier = !arret && t === k * pas;
        const m = entier ? sous : Math.max(1, Math.ceil(sous * (but - t) / pas)), h = entier ? pas / sous : (but - t) / m, cote = (t + but) / 2;
        for (let q = 0; q < m; q++) pasDeTemps(t + q * h, h, cote);
        t = fin - but < 1e-9 * pas ? fin : but;
        if (arret) { a++; if (arret[1]) recaler(arret[0], (arret[0] + Math.min(arrets[a]?.[0] ?? Infinity, arret[0] + pas)) / 2); }
      }
      noter(k + 1, x);
    }
    return { x, etats, sature };
  };

  // Régime établi : on cherche l'état de départ que l'on retrouve après une période commune (méthode de tir),
  // au lieu d'attendre la fin du régime transitoire, qui peut durer des centaines de périodes.
  const T = regime === "etabli" && variables.length ? periodeCommune(variables.map(({ p }) => p.frequence)) : null;
  const actifs = sys.dynamique.flatMap((d, i) => (d ? [i] : [])), nT = T ? Math.ceil(T / pas - 1e-9) : 0;
  const repos = { x: new Float64Array(sys.n), etats: null };
  let depart = null, inverse = null;
  const tirer = (sous) => {
    const arretsT = coupuresJusqua(nT, T / nT), periode = (e) => marcher(e, nT, T / nT, arretsT, sous, () => {});
    const ecart = (e, f) => { let m = 0, g = 1e-9; for (const i of actifs) { m = Math.max(m, Math.abs(f.x[i] - e.x[i])); g = Math.max(g, Math.abs(f.x[i])); } return m / g; };
    let e = depart ?? periode(repos), avant = Infinity;
    for (let tour = 0; tour < 12; tour++) {
      const f = periode(e), d = ecart(e, f);
      if (d < 1e-7) return f;
      if (!inverse || d > 0.3 * avant) {                    // matrice I − ∂(état après une période)/∂(état de départ)
        const M = new Float64Array(sys.n * sys.n);
        for (let i = 0; i < sys.n; i++) M[i * sys.n + i] = 1;
        const taille = Math.max(1e-3, ...actifs.map((i) => Math.abs(e.x[i])));
        for (const j of actifs) {
          const h = 1e-4 * taille, y = Float64Array.from(e.x);
          y[j] += h;
          const g = periode({ x: y, etats: e.etats });
          for (let i = 0; i < sys.n; i++) M[i * sys.n + j] -= (g.x[i] - f.x[i]) / h;
        }
        inverse = factoriser(M, sys.n);
        if (!inverse) return null;
        // Un écart qui met plus de 5000 périodes à s'effacer (intégrateur sans fuite) : le régime dépend du départ, il n'est pas unique.
        for (const j of actifs) { const u = new Float64Array(sys.n); u[j] = 1; if (substituer(inverse, u).some((v) => !(Math.abs(v) < 5000))) return null; }
      }
      avant = d;
      const pasNewton = substituer(inverse, f.x.map((v, i) => v - e.x[i]));
      if (!pasNewton.every((v) => fini(v) && Math.abs(v) < 1e6)) return null;
      e = { x: e.x.map((v, i) => v + pasNewton[i]), etats: f.etats };
    }
    return null;
  };
  let etabli = T !== null && nT * (actifs.length + 1) <= 60000;
  const arrets = coupuresJusqua(nb, pas);
  const derouler = (sous) => {
    if (etabli && actifs.length) {
      try { depart = tirer(sous); } catch (e) { if (!(e instanceof Echec)) throw e; depart = null; }
      etabli = depart !== null;
    }
    const sorties = sondes.map(() => new Float64Array(nb + 1));
    const partir = () => marcher(depart ?? repos, nb, pas, arrets, sous, (k, x) => sondes.forEach((s, i) => { sorties[i][k] = tension(x, s.noeud - 1); }));
    let r;
    try { r = partir(); } catch (e) {                         // le régime trouvé ne se laisse pas parcourir : retour au démarrage
      if (!(e instanceof Echec) || !depart) throw e;
      depart = null; etabli = false;
      r = partir();
    }
    return { sorties, etabli, ...r };
  };


  // Le pas interne est divisé par deux jusqu'à ce que la courbe ne bouge plus.
  let sous = 1, avant = derouler(1), stable = false;
  while (!stable && sous < 64 && nb * sous * 2 <= 400000) {
    sous *= 2;
    const apres = derouler(sous);
    stable = apres.etabli === avant.etabli && apres.sorties.every((s, i) => identiques(avant.sorties[i], s, 1e-3));
    avant = apres;
  }
  if (!stable) avertissements.push({ code: "PRECISION", message: "La courbe change encore quand le calcul s'affine : réduis le pas pour t'y fier.", composants: [] });
  if (regime === "etabli" && variables.length && !etabli) avertissements.push({ code: "REGIME_TRANSITOIRE", message: "Le régime établi n'a pas pu être calculé : la courbe part de condensateurs déchargés et de bobines sans courant.", composants: [] });
  if (avant.sature) avertissements.push({ code: "AOP_SATURE", message: "Une sortie d'AOP a saturé pendant la simulation.", composants: sys.aops.map((o) => o.e.id) });
  return { axe: Array.from({ length: nb + 1 }, (_, k) => k * pas), unite: "s", etabli, series: sondes.map((s, i) => ({ sondeId: s.id, nom: s.nom, valeurs: Array.from(avant.sorties[i]) })) };
}

/** Plus petite durée contenant un nombre entier de périodes de chaque source ; null s'il en faut plus de 1000 de la plus lente. */
function periodeCommune(f) {
  const lente = Math.min(...f);
  for (let k = 1; k <= 1000; k++) if (f.every((x) => { const n = x / lente * k; return Math.abs(n - Math.round(n)) < 1e-9 * n; })) return k / lente;
  return null;
}

/** Écart toléré : une fraction de l'amplitude, ou un front décalé de moins d'un point. */
function identiques(a, b, tol) {
  let min = Infinity, max = -Infinity;
  for (const v of b) { if (v < min) min = v; if (v > max) max = v; }
  const marge = tol * (max - min) + 1e-9 * Math.max(Math.abs(min), Math.abs(max)) + 1e-15;
  for (let k = 0; k < b.length; k++) {
    if (Math.abs(a[k] - b[k]) <= marge) continue;
    const saut = Math.abs(b[Math.min(k + 1, b.length - 1)] - b[Math.max(k - 1, 0)]) > 0.3 * (max - min);
    const voisins = [a[Math.max(k - 1, 0)], a[k], a[Math.min(k + 1, a.length - 1)]];
    if (!saut || b[k] < Math.min(...voisins) - marge || b[k] > Math.max(...voisins) + marge) return false;
  }
  return true;
}

function frequentielle(net, sys, sondes, { fMin, fMax, pointsParDecade = 20 }, avertissements) {
  if (!(fMin > 0) || !(fMax > fMin) || !fini(fMax) || !(pointsParDecade >= 1)) throw new Echec("ANALYSE", "Il faut 0 < fréquence minimale < fréquence maximale.");
  const entrees = sys.sources.filter(({ p }) => p.forme !== "continue");
  if (!entrees.length) throw new Echec("AUCUNE_ENTREE", "Il faut une source sinus, carrée ou triangle : elle sert d'entrée pour le gain.");
  if (entrees.length > 1) avertissements.push({ code: "PLUSIEURS_ENTREES", message: `Le gain est calculé par rapport à ${entrees[0].e.id} seule ; les autres sources variables sont éteintes.`, composants: entrees.map((s) => s.e.id) });
  const { n, G, C } = sys, A = Float64Array.from(G);
  if (sys.diodes.length || sys.aops.length) {
    const { x, etats } = pointDeRepos(net, sys, new Solveur(sys), avertissements);
    for (const d of sys.diodes) {
      const g = d.Is * Math.exp((tension(x, d.a) - tension(x, d.b) - d.V0) / d.nVt) / d.nVt;
      const poser = (i, k) => { if (i < 0) return; if (d.a >= 0) A[i * n + d.a] += k; if (d.b >= 0) A[i * n + d.b] -= k; };
      poser(d.a, GMIN); poser(d.b, -GMIN);
      for (const t of d.trajets) { poser(t.a, t.k * g); poser(t.b, -t.k * g); }
    }
    sys.aops.forEach((o, i) => {
      if (o.s >= 0) A[o.l * n + o.s] += etats[i] === 0 ? 1 / GAIN_AOP : 1;
      if (etats[i] === 0) { if (o.p >= 0) A[o.l * n + o.p] -= 1; if (o.m >= 0) A[o.l * n + o.m] += 1; }
    });
    signalerSaturation(sys, etats, avertissements, "au point de repos, donc le gain calculé est nul");
  }
  const decades = Math.log10(fMax / fMin), nb = Math.max(1, Math.ceil(decades * pointsParDecade - 1e-9));
  if (nb > 5000) throw new Echec("ANALYSE", "Trop de points : réduis le nombre de points par décade.");
  const grille = Array.from({ length: nb + 1 }, (_, k) => (k === nb ? fMax : fMin * 10 ** (decades * k / nb)));
  const b = new Float64Array(n);
  b[entrees[0].l] = 1;
  const calculer = (f) => {
    const x = resoudreComplexe(A, C.map((c) => c * 2 * Math.PI * f), b, n);
    if (!x) throw new Echec("PAS_DE_CONVERGENCE", "Ce montage n'a pas de solution unique à certaines fréquences.");
    return { f, voies: sondes.map((s) => {
      const re = tension(x, s.noeud - 1), im = s.noeud === 0 ? 0 : x[s.noeud - 1 + n], module = Math.hypot(re, im), nul = module < 1e-10;
      return { module, gainDB: nul ? null : 20 * Math.log10(module), phase: nul ? null : Math.atan2(im, re) * 180 / Math.PI };
    }) };
  };
  // Une résonance étroite passe entre les points d'une grille régulière : on coupe les intervalles tant que leur milieu s'écarte de la droite.
  const droit = (g, m, d) => g.voies.every((v, i) => {
    const u = m.voies[i], w = d.voies[i];
    if ([v, u, w].some((z) => z.gainDB === null)) return true;
    const tour = (p) => p - 360 * Math.round((p - v.phase) / 360), ep = u.phase - (v.phase + tour(w.phase)) / 2;
    return Math.abs(u.gainDB - (v.gainDB + w.gainDB) / 2) < 0.02 && Math.abs(ep - 360 * Math.round(ep / 360)) < 1;
  });
  const points = [calculer(grille[0])];
  let reste = 4000;
  const couper = (g, d, niveau) => {
    const m = niveau < 16 && reste > 0 ? calculer(Math.sqrt(g.f * d.f)) : null;
    if (m) reste--;
    if (m && !droit(g, m, d)) { couper(g, m, niveau + 1); couper(m, d, niveau + 1); } else points.push(d);
  };
  for (const f of grille.slice(1)) couper(points.at(-1), calculer(f), 0);
  const axe = points.map((p) => p.f);
  const series = sondes.map((s, i) => {
    let avant = null;
    const phase = points.map(({ voies }) => {
      let p = voies[i].phase;
      if (p !== null && avant !== null) p += 360 * Math.round((avant - p) / 360);      // pas de saut artificiel de 360°
      avant = p;
      return p;
    });
    return { sondeId: s.id, nom: s.nom, module: points.map((p) => p.voies[i].module), gainDB: points.map((p) => p.voies[i].gainDB), phase };
  });
  return { axe, unite: "Hz", entree: entrees[0].e.id, series };
}

/** Rend { ok, erreurs, avertissements, axe, unite, series }. Jamais de courbe si ok est faux. */
export function simuler(montage) {
  const net = netliste(montage);
  const refus = (erreurs, avertissements = net.avertissements) => ({ ok: false, erreurs, avertissements, axe: [], unite: "", series: [] });
  if (!net.ok) return refus(net.erreurs);
  const avertissements = [...net.avertissements];
  const libres = net.sondes.filter((s) => s.noeud === null);
  if (libres.length) avertissements.push({ code: "SONDE_LIBRE", message: `Sonde posée dans le vide : ${libres.map((s) => s.nom || s.id).join(", ")}.`, composants: libres.map((s) => s.id) });
  const sondes = net.sondes.filter((s) => s.noeud !== null);
  if (!sondes.length) return refus([{ code: "AUCUNE_SONDE", message: "Pose au moins une sonde sur un fil : elle indique la tension à afficher.", composants: [] }], avertissements);
  const analyse = montage.analyse ?? { type: "repos" };
  try {
    const sys = assembler(net);
    let r;
    if (analyse.type === "temporelle") r = temporelle(net, sys, sondes, analyse, avertissements);
    else if (analyse.type === "frequentielle") r = frequentielle(net, sys, sondes, analyse, avertissements);
    else if (analyse.type === "repos") {
      const { x, etats } = pointDeRepos(net, sys, new Solveur(sys), avertissements);
      signalerSaturation(sys, etats, avertissements, "au point de repos");
      r = { axe: [0], unite: "", series: sondes.map((s) => ({ sondeId: s.id, nom: s.nom, valeurs: [tension(x, s.noeud - 1)] })) };
    } else throw new Echec("ANALYSE", "Type d'analyse inconnu.");
    if (r.series.some((s) => (s.valeurs ?? s.module).some((v) => !fini(v)))) throw new Echec("PAS_DE_CONVERGENCE", "Le calcul a donné une valeur infinie : vérifie le montage.");
    return { ok: true, erreurs: [], avertissements, ...r };
  } catch (e) {
    if (e instanceof Echec) return refus([{ code: e.code, message: e.message, composants: e.composants }], avertissements);
    throw e;
  }
}

// ---------- Multimètre, réglages automatiques, analyses en direct ----------

const avecI0 = (j) => ({ ...j, I0: j.Is * Math.exp(-j.V0 / j.nVt) });
/** Courant d'une diode, d'une DEL ou d'une Zener, de l'anode vers la cathode. */
const dipole = (e, u) => jonctions(e).reduce((i, j) => i + (j.bornes[0] === 0 ? courantJonction(avecI0(j), u) : -courantJonction(avecI0(j), -u)), 0);
/** Grandeurs d'un transistor au repos : v = tensions de base, de collecteur et d'émetteur. */
function transistor(e, v) {
  const entrant = [0, 0, 0], sens = e.type === "npn" ? 1 : -1;
  for (const j of jonctions(e).map(avecI0)) { const i = courantJonction(j, v[j.bornes[0]] - v[j.bornes[1]]); for (const [a, b, k] of j.trajets) { entrant[a] += k * i; entrant[b] -= k * i; } }
  const vbe = v[0] - v[2], vce = v[1] - v[2], be = sens * vbe > 0.4, bc = sens * (v[0] - v[1]) > 0.4;      // 0,4 V : une jonction de silicium commence à conduire
  return { id: e.id, type: e.type, tension: vce, courant: entrant[1], puissance: vce * entrant[1] + vbe * entrant[0], convention: "recepteur",
    vbe, ib: entrant[0], ie: -entrant[2], etat: be ? (bc ? "sature" : "lineaire") : bc ? "inverse" : "bloque" };
}

/**
 * Tensions des nœuds et courants des composants au repos (sources variables à leur décalage). Aucune sonde nécessaire.
 * convention "recepteur" : courant de la borne 1 (anode) vers la borne 2, puissance reçue.
 * convention "generateur" (sources, AOP) : courant sortant de la borne + (ou de la sortie), puissance fournie ; celle d'un AOP est null.
 * tension : borne 1 moins borne 2 ; pour un AOP, tension de sortie.
 * Transistor : tension = VCE, courant = IC (entrant par le collecteur), et en plus vbe, ib, ie (sortant par l'émetteur), etat "bloque" | "lineaire" | "sature" | "inverse".
 * Potentiomètre : courant entrant par la borne 1, puissance totale, et en plus curseur : tension du curseur par rapport à la borne 2.
 */
export function multimetre(montage) {
  const net = netliste(montage), avertissements = [...net.avertissements];
  const refus = (erreurs) => ({ ok: false, erreurs, avertissements, noeuds: [], composants: [] });
  if (!net.ok) return refus(net.erreurs);
  try {
    const sys = assembler(net), { x, etats } = pointDeRepos(net, sys, new Solveur(sys), avertissements);
    signalerSaturation(sys, etats, avertissements, "au point de repos");
    if (!x.every(fini)) throw new Echec("PAS_DE_CONVERGENCE", "Le calcul a donné une valeur infinie : vérifie le montage.");
    const v = (n) => tension(x, n - 1), utiles = new Set(net.elements.flatMap((e) => e.noeuds));
    const noeuds = net.noeuds.filter((n) => utiles.has(n.id)).map((n) => {
      const [px, py] = [...n.points].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
      return { id: n.id, masse: n.masse, x: px, y: py, tension: v(n.id) };
    });
    let ligne = sys.nv;
    const composants = net.elements.map((e) => {
      const branche = ["sourceTension", "bobine", "aop"].includes(e.type) ? x[ligne++] : 0, p = e.params;
      if (e.type === "npn" || e.type === "pnp") return transistor(e, e.noeuds.map(v));
      if (e.type === "potentiometre") {
        const [v1, v2, vc] = e.noeuds.map(v), [r1, r2] = pistes(p), i1 = (v1 - vc) / r1, i2 = (vc - v2) / r2;
        return { id: e.id, type: e.type, tension: v1 - v2, courant: i1, puissance: i1 * (v1 - vc) + i2 * (vc - v2), convention: "recepteur", curseur: vc - v2 };
      }
      const u = e.type === "aop" ? v(e.noeuds[2]) : v(e.noeuds[0]) - v(e.noeuds[1]);
      const courant = {
        resistance: () => u / p.R, condensateur: () => 0, bobine: () => branche, interrupteur: () => (p.ferme ? u / R_FERME : u * G_OUVERT), diode: () => dipole(e, u), del: () => dipole(e, u), zener: () => dipole(e, u),
        sourceTension: () => -branche, sourceCourant: () => p.I, aop: () => -branche,
      }[e.type]() + 0;
      const generateur = ["sourceTension", "sourceCourant", "aop"].includes(e.type);
      return { id: e.id, type: e.type, tension: u, courant, puissance: e.type === "aop" ? null : u * courant, convention: generateur ? "generateur" : "recepteur" };
    });
    return { ok: true, erreurs: [], avertissements, noeuds, composants };
  } catch (e) {
    if (e instanceof Echec) return refus([{ code: e.code, message: e.message, composants: e.composants }]);
    throw e;
  }
}

const positifs = (montage, type, cle) => (montage.composants ?? []).filter((c) => c.type === type).map((c) => c.params?.[cle]).filter((v) => v > 0 && fini(v));
const frequences = (montage) => (montage.composants ?? []).filter((c) => c.type === "sourceTension" && c.params?.forme !== "continue").map((c) => c.params?.frequence).filter((f) => f > 0 && fini(f));

/**
 * Durée, pas et régime adaptés au montage. La durée vaut dix divisions d'un calibre 1-2-5.
 * Avec une source variable : au moins trois périodes de la plus lente, en régime établi
 * (moins si une autre source est bien plus rapide : il faut assez de points pour elle). Sinon : cinq constantes de temps, depuis le démarrage.
 */
export function reglageTemps(montage, duree = null) {
  const f = frequences(montage), R = [...positifs(montage, "resistance", "R"), ...positifs(montage, "potentiometre", "R")], C = positifs(montage, "condensateur", "C"), L = positifs(montage, "bobine", "L");
  const constantes = [...R.flatMap((r) => C.map((c) => r * c)), ...R.flatMap((r) => L.map((l) => l / r))];
  const plafond = f.length ? POINTS_MAX * 0.04 / Math.max(...f) : Infinity;
  let calibre = duree > 0 ? duree / 10 : calibreAuto(f.length ? 3 / Math.min(...f) : constantes.length ? 5 * Math.max(...constantes) : 0.001, 10);
  while (!(duree > 0) && 10 * calibre > plafond) calibre = calibreVoisin(calibre, -1);
  const d = duree > 0 ? duree : Number((10 * calibre).toPrecision(12));
  const propre = L.length && C.length ? 2 * Math.PI * Math.sqrt(Math.min(...L) * Math.min(...C)) : Infinity;
  const pas = Math.min(d / 1200, f.length ? 0.02 / Math.max(...f) : Infinity, Math.max(propre / 20, d / 5000));
  return { duree: d, pas: d / Math.min(POINTS_MAX, 12 * Math.ceil(d / pas / 12 - 1e-9)), regime: f.length ? "etabli" : "demarrage", calibre };
}

/** Fréquences de balayage : au moins une décade et demie de chaque côté des fréquences caractéristiques possibles du montage. */
export function reglageBode(montage) {
  const R = [...positifs(montage, "resistance", "R"), ...positifs(montage, "potentiometre", "R")], C = positifs(montage, "condensateur", "C"), L = positifs(montage, "bobine", "L"), T = 2 * Math.PI;
  const f = [...R.flatMap((r) => [...C.map((c) => 1 / (T * r * c)), ...L.map((l) => r / (T * l))]), ...L.flatMap((l) => C.map((c) => 1 / (T * Math.sqrt(l * c))))];
  if (!f.length) return { fMin: 10, fMax: 1e5, pointsParDecade: 40 };
  const borne = (x) => Math.max(-3, Math.min(10, x));
  return { fMin: 10 ** borne(Math.floor(Math.log10(Math.min(...f)) - 1.5)), fMax: 10 ** borne(Math.ceil(Math.log10(Math.max(...f)) + 1.5)), pointsParDecade: 40 };
}

/** Voie (1 à 3) d'une sonde : celle enregistrée dans sonde.voie, sinon la première libre dans l'ordre des sondes ; null au-delà de trois. */
export function voieDe(montage, sondeId) {
  const sondes = montage.sondes ?? [], voies = new Map(), prises = new Set();
  for (const s of sondes) if ([1, 2, 3].includes(s.voie) && !prises.has(s.voie)) { voies.set(s.id, s.voie); prises.add(s.voie); }
  for (const s of sondes) if (!voies.has(s.id)) { const v = [1, 2, 3].find((k) => !prises.has(k)); if (v) { voies.set(s.id, v); prises.add(v); } }
  return voies.get(sondeId) ?? null;
}

/** Valeurs d'un balayage, de min à max compris (2 à 9), réparties en rapport constant si log. */
export function valeursBalayage(min, max, nombre = 5, log = false) {
  const n = Math.min(9, Math.max(2, Math.round(nombre)));
  if (!fini(min) || !fini(max) || min === max || (log && !(min > 0 && max > 0))) return [];
  return Array.from({ length: n }, (_, k) => (k === 0 ? min : k === n - 1 ? max : Number((log ? min * (max / min) ** (k / (n - 1)) : min + (max - min) * k / (n - 1)).toPrecision(4))));
}

/**
 * Plusieurs analyses du même montage : analyses = { repos: true, temporelle: { duree, pas }, frequentielle: { … } }. Ne lève jamais d'exception.
 * balayage : { composant, param, valeurs, analyse: { type, … } } rend r.balayage = [{ valeur, resultat }], le montage n'est pas modifié.
 */
export function analyser(montage, analyses) {
  const r = {};
  if (analyses.balayage) {
    const { composant, param, valeurs, analyse } = analyses.balayage, type = analyse.type;
    r.balayage = valeurs.slice(0, 9).map((valeur) => {
      const m = { ...montage, composants: montage.composants.map((k) => (k.id === composant ? { ...k, params: { ...k.params, [param]: valeur } } : k)) };
      return { valeur, resultat: analyser(m, { [type]: type === "repos" ? true : analyse })[type] };
    });
  }
  for (const type of ["repos", "temporelle", "frequentielle"]) {
    if (!analyses[type]) continue;
    try { r[type] = type === "repos" ? multimetre(montage) : simuler({ ...montage, analyse: { ...analyses[type], type } }); }
    catch { r[type] = { ok: false, erreurs: [{ code: "INTERNE", message: "Le calcul a échoué sur ce montage.", composants: [] }], avertissements: [], axe: [], unite: "", series: [], noeuds: [], composants: [] }; }
  }
  return r;
}

// ---------- Comparaison aux mesures ----------

/**
 * points : [{ x, y, ux, uy, i }], x en secondes ou en hertz. options : { sondeId, grandeur: "tension" | "gainDB" | "phase" }.
 * Interpolation linéaire (logarithmique en fréquence) ; les points hors du domaine simulé sont comptés, jamais extrapolés.
 */
export function superposer(simulation, points, options = {}) {
  const serie = simulation.series.find((s) => s.sondeId === options.sondeId) ?? simulation.series[0];
  const valeurs = serie && { gainDB: serie.gainDB, phase: serie.phase }[options.grandeur] || serie?.valeurs;
  const { axe } = simulation, log = simulation.unite === "Hz";
  if (!valeurs || axe.length < 2) return { ecarts: [], rms: null, horsDomaine: points.length };
  const lire = (x) => {
    if (!(x >= axe[0] * (1 - 1e-12) && x <= axe.at(-1) * (1 + 1e-12))) return null;
    let a = 0, b = axe.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (axe[m] <= x) a = m; else b = m; }
    if (!fini(valeurs[a]) || !fini(valeurs[b])) return null;
    const t = log ? Math.log(x / axe[a]) / Math.log(axe[b] / axe[a]) : (x - axe[a]) / (axe[b] - axe[a]);
    return { v: valeurs[a] + t * (valeurs[b] - valeurs[a]), pente: (valeurs[b] - valeurs[a]) / (axe[b] - axe[a]) };
  };
  const ecarts = [];
  for (const p of points) {
    const s = fini(p.x) && fini(p.y) ? lire(p.x) : null;
    if (!s) continue;
    let ecart = p.y - s.v;
    if (options.grandeur === "phase") ecart -= 360 * Math.round(ecart / 360);
    const u = fini(p.uy) ? Math.hypot(p.uy, (p.ux || 0) * s.pente) : null;
    ecarts.push({ i: p.i, x: p.x, mesure: p.y, simule: s.v, ecart, normalise: u > 0 ? ecart / u : null });
  }
  return { ecarts, rms: ecarts.length ? Math.sqrt(ecarts.reduce((t, e) => t + e.ecart ** 2, 0) / ecarts.length) : null, horsDomaine: points.length - ecarts.length };
}

// ---------- Valeurs avec préfixe ----------

const PREFIXES = { p: 1e-12, n: 1e-9, "µ": 1e-6, "μ": 1e-6, u: 1e-6, m: 1e-3, "": 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

/** "4,7k" -> 4700 ; "4k7" -> 4700 ; "100 nF" -> 1e-7 ; texte illisible -> null. m = milli, M = méga. */
export function lireValeur(texte) {
  const t = String(texte ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(/\u2212/g, "-").replace(",", ".");
  const unite = "(?:Ω|\u2126|[oO]hms?|Hz|[FHVAs°])?";
  let m = new RegExp(`^([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?)([pnµμumkKMG]?)${unite}$`).exec(t);
  if (m) return Number(`${m[1]}`) * PREFIXES[m[2]];
  m = new RegExp(`^(\\d+)([pnµμumkKMG])(\\d+)${unite}$`).exec(t);
  return m ? Number(`${m[1]}.${m[3]}`) * PREFIXES[m[2]] : null;
}

export function ecrireValeur(x, unite = "") {
  if (!fini(x)) return "";
  const nombre = (v) => String(Number(v.toPrecision(4))).replace(".", ",").replace("-", "\u2212");
  if (x === 0) return `0${unite ? ` ${unite}` : ""}`;
  const a = Number(Math.abs(x).toPrecision(4));
  const [p, k] = [["G", 1e9], ["M", 1e6], ["k", 1e3], ["", 1], ["m", 1e-3], ["µ", 1e-6], ["n", 1e-9], ["p", 1e-12]].find(([, f]) => a >= f * 0.9999999) ?? ["p", 1e-12];
  return `${nombre(x / k)}${p || unite ? " " : ""}${p}${unite}`;
}

// Valeurs normalisées, norme CEI 60063.
const SERIES = {
  E12: [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82],
  E24: [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91],
};
/** Valeur normalisée la plus proche (sens 0, écart relatif), juste au-dessus (1) ou juste au-dessous (−1). null si la valeur n'est pas positive. */
export function serieE(valeur, serie = "E12", sens = 0) {
  if (!(valeur > 0) || !fini(valeur) || !SERIES[serie]) return null;
  const d = Math.floor(Math.log10(valeur)), voisines = [d - 1, d, d + 1].flatMap((e) => SERIES[serie].map((m) => Number(`${m}e${e - 1}`)));
  if (sens > 0) return voisines.find((v) => v > valeur * (1 + 1e-9));
  if (sens < 0) return voisines.findLast((v) => v < valeur * (1 - 1e-9));
  return voisines.reduce((a, b) => (Math.abs(Math.log(b / valeur)) < Math.abs(Math.log(a / valeur)) ? b : a));
}

// ---------- Montages prêts à charger ----------

const c = (id, type, x, y, rotation = 0, params = {}) => ({ id, type, x, y, rotation, params: { ...PARAMS_DEFAUT[type], ...params } });
const trace = (...lignes) => lignes.flatMap((l) => l.slice(1).map(([x2, y2], k) => ({ x1: l[k][0], y1: l[k][1], x2, y2 })));
const sonde = (id, nom, x, y) => ({ id, nom, x, y });
const montage = (id, titre, composants, fils, sondes, analyse) => ({ id, titre, montage: { version: 1, genre: "montage", id, titre, composants, fils, sondes, analyse, mesures: null } });
const BODE = { type: "frequentielle", fMin: 10, fMax: 100000, pointsParDecade: 30 };
const TEMPS = { type: "temporelle", duree: 0.003, pas: 0.000005 };

/** Source à gauche, dipôles en série en haut, un dernier composant vers la masse à droite. */
function enSerie(id, titre, source, serie, derivation, analyse) {
  const fin = 8 + 6 * serie.length;
  const fils = trace([[4, 7], [4, 4], [6, 4]], [[4, 11], [4, 13], [fin, 13], [fin, 11]], [[fin - 4, 4], [fin, 4], [fin, 7]]);
  serie.slice(1).forEach((_, k) => fils.push(...trace([[10 + 6 * k, 4], [12 + 6 * k, 4]])));
  return montage(id, titre, [c("V1", "sourceTension", 4, 9, 90, source), ...serie.map(([n, t, p], k) => c(n, t, 8 + 6 * k, 4, 0, p)), c(derivation[0], derivation[1], fin, 9, 90, derivation[2]), c("M1", "masse", 4, 13)],
    fils, [sonde("S1", "Ue", 4, 4), sonde("S2", "Us", fin, 4)], analyse);
}
/** Entrée sur e− à travers une résistance, e+ à la masse, contre-réaction au-dessus de l'AOP. */
function inverseur(id, titre, source, r1, retours, analyse, plus = [], filsPlus = []) {
  const composants = [c("V1", "sourceTension", 5, 11, 90, source), c("R1", "resistance", 9, 9, 0, { R: r1 }), c("U1", "aop", 16, 10), c("M1", "masse", 5, 15)];
  const fils = trace([[5, 9], [7, 9]], [[11, 9], [13, 9], [13, 6], [14, 6]], [[18, 6], [19, 6], [19, 10], [22, 10]], [[13, 11], [13, 15], [5, 15], [5, 13]]);
  retours.forEach(([n, t, p], k) => {
    composants.push(c(n, t, 16, 6 - 4 * k, 0, p));
    if (k) fils.push(...trace([[13, 6], [13, 2], [14, 2]], [[18, 2], [19, 2], [19, 6]]));
  });
  return montage(id, titre, [...composants, ...plus], [...fils, ...filsPlus], [sonde("S1", "Ue", 5, 9), sonde("S2", "Us", 22, 10)], analyse);
}
const sinus = (amplitude, frequence = 1000) => ({ forme: "sinus", amplitude, frequence });

export const MONTAGES = [
  enSerie("pont-diviseur", "Pont diviseur", { forme: "continue", amplitude: 10 }, [["R1", "resistance", { R: 1000 }]], ["R2", "resistance", { R: 2200 }], { type: "repos" }),
  enSerie("rc-passe-bas", "Filtre RC passe-bas", sinus(1), [["R1", "resistance", { R: 1000 }]], ["C1", "condensateur", { C: 1e-7 }], { ...BODE }),
  enSerie("rc-passe-haut", "Filtre RC passe-haut", sinus(1), [["C1", "condensateur", { C: 1e-7 }]], ["R1", "resistance", { R: 1000 }], { ...BODE }),
  enSerie("rlc-serie", "RLC série", { forme: "carre", amplitude: 1, frequence: 500 }, [["R1", "resistance", { R: 100 }], ["L1", "bobine", { L: 0.01 }]], ["C1", "condensateur", { C: 1e-7 }], { type: "temporelle", duree: 0.004, pas: 0.000005 }),
  montage("aop-suiveur", "AOP suiveur", [c("V1", "sourceTension", 5, 13, 90, sinus(1)), c("U1", "aop", 13, 10), c("R1", "resistance", 20, 13, 90, { R: 1000 }), c("M1", "masse", 5, 17)],
    trace([[5, 11], [10, 11]], [[10, 9], [10, 6], [16, 6], [16, 10], [20, 10], [20, 11]], [[20, 15], [20, 17], [5, 17], [5, 15]]), [sonde("S1", "Ue", 5, 11), sonde("S2", "Us", 20, 10)], { ...TEMPS }),
  inverseur("aop-inverseur", "AOP inverseur", sinus(1), 1000, [["R2", "resistance", { R: 10000 }]], { ...TEMPS }),
  montage("aop-non-inverseur", "AOP non inverseur", [c("V1", "sourceTension", 4, 13, 90, sinus(1)), c("R1", "resistance", 9, 9, 0, { R: 1000 }), c("R2", "resistance", 16, 6, 0, { R: 10000 }), c("U1", "aop", 16, 10), c("M1", "masse", 6, 9), c("M2", "masse", 4, 16)],
    trace([[4, 11], [13, 11]], [[6, 9], [7, 9]], [[11, 9], [13, 9], [13, 6], [14, 6]], [[18, 6], [19, 6], [19, 10], [22, 10]], [[4, 15], [4, 16]]), [sonde("S1", "Ue", 4, 11), sonde("S2", "Us", 22, 10)], { ...TEMPS }),
  inverseur("aop-sommateur", "AOP sommateur", sinus(1), 1000, [["R3", "resistance", { R: 1000 }]], { ...TEMPS },
    [c("V2", "sourceTension", 2, 7, 90, { forme: "continue", amplitude: 2 }), c("R2", "resistance", 9, 5, 0, { R: 1000 })], trace([[2, 5], [7, 5]], [[11, 5], [11, 9]], [[2, 9], [2, 15], [5, 15]])),
  inverseur("aop-integrateur", "AOP intégrateur", { forme: "carre", amplitude: 1, frequence: 1000 }, 10000, [["C1", "condensateur", { C: 1e-8 }], ["R2", "resistance", { R: 1000000 }]], { ...TEMPS }),
  montage("aop-comparateur", "AOP comparateur", [c("V1", "sourceTension", 4, 13, 90, sinus(5)), c("V2", "sourceTension", 9, 7, 270, { forme: "continue", amplitude: 2 }), c("U1", "aop", 16, 10), c("M1", "masse", 7, 5), c("M2", "masse", 4, 16)],
    trace([[4, 11], [13, 11]], [[9, 9], [13, 9]], [[9, 5], [7, 5]], [[4, 15], [4, 16]], [[19, 10], [22, 10]]), [sonde("S1", "Ue", 4, 11), sonde("S2", "Us", 22, 10)], { ...TEMPS }),
];
