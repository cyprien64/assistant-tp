// Dessin du schéma. Symboles identiques à icons/composants.svg ; aucune couleur ici, tout vient de css/style.css.
import { bornesDe, ecrireValeur, surFil } from "./circuit.js";

/** Unités SVG par pas de grille. */
export const PAS = 20;
const NS = "http://www.w3.org/2000/svg";
const CERCLE = "M-40 0h22M18 0h22M-18 0a18 18 0 1 0 36 0a18 18 0 1 0-36 0";
const SYMBOLES = {
  masse: "M0 0v14M-16 14h32M-10 20h20M-4 26h8",
  resistance: "M-40 0h16M24 0h16M-24-9h48V9h-48z",
  condensateur: "M-40 0h35M5 0h35M-5-16v32M5-16v32",
  bobine: "M-40 0h16a6 6 0 0 1 12 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0h16",
  diode: "M-40 0h80M-11-12v24L11 0zM11-12v24",
  aop: "M-60-20h26M-60 20h26M36 0h24M-34-36v72L36 0zM-28-20h10M-28 20h10M-23 15v10",
  sourceCourant: `${CERCLE}M0-18v36M-29-5l-6 5l6 5`,            // la flèche montre le courant qui sort par la borne +
  continue: "M-40 0h80M-18 0a18 18 0 1 0 36 0a18 18 0 1 0-36 0",
  sinus: `${CERCLE}M-10 0c3-9 7-9 10 0s7 9 10 0`,
  carre: `${CERCLE}M-10 6v-12h10v12h10v-12`,
  triangle: `${CERCLE}M-11 5l6-11 10 12 6-11`,
};

function creer(nom, attributs = {}, ...enfants) {
  const e = document.createElementNS(NS, nom);
  for (const [k, v] of Object.entries(attributs)) e.setAttribute(k, v);
  e.append(...enfants.filter(Boolean));
  return e;
}
const texte = (contenu, x, y, classe, ancre = "start") => creer("text", { x, y, class: classe, "font-size": 13, "text-anchor": ancre }, contenu);

function valeurDe({ type, params: p = {} }) {
  switch (type) {
    case "resistance": return ecrireValeur(p.R, "Ω");
    case "condensateur": return ecrireValeur(p.C, "F");
    case "bobine": return ecrireValeur(p.L, "H");
    case "sourceCourant": return ecrireValeur(p.I, "A");
    case "sourceTension": return p.forme === "continue" ? ecrireValeur(p.amplitude + (p.decalage || 0), "V") : `${ecrireValeur(p.amplitude, "V")}, ${ecrireValeur(p.frequence, "Hz")}`;
    default: return "";
  }
}

/** Cadre du schéma en pas de grille. Il grandit par blocs de 4 pas, donc il ne bouge pas à chaque petit déplacement. */
export function cadrer(montage) {
  const xs = [], ys = [];
  const poser = (x, y) => { xs.push(x); ys.push(y); };
  for (const c of montage.composants ?? []) { bornesDe(c).forEach((b) => poser(b.x, b.y)); poser(c.x, c.y); if (c.type === "masse") poser(c.x, c.y + 1); if (c.rotation % 180 && valeurDe(c)) poser(c.x + 4, c.y); }
  for (const f of montage.fils ?? []) { poser(f.x1, f.y1); poser(f.x2, f.y2); }
  for (const s of montage.sondes ?? []) poser(s.x, s.y);
  const bas = (l, defaut) => Math.floor((Math.min(defaut, ...l) - 2) / 4) * 4, haut = (l, defaut) => Math.ceil((Math.max(defaut, ...l) + 2) / 4) * 4;
  const x = bas(xs, 2), y = bas(ys, 2);
  return { x, y, largeur: haut(xs, 22) - x, hauteur: haut(ys, 14) - y };
}

/** options : { selection: id ou liste d'id, erreurs: liste d'id à signaler }. Fixe le viewBox en unités SVG (grille × PAS). */
export function dessinerSchema(svg, montage, { selection = null, erreurs = [] } = {}) {
  const choisis = new Set([selection].flat().filter(Boolean)), fautifs = new Set(erreurs);
  const classe = (base, id) => `${base}${choisis.has(id) ? " s-selection" : ""}${fautifs.has(id) ? " s-erreur" : ""}`;
  const { composants = [], fils = [], sondes = [] } = montage;
  const v = cadrer(montage);
  svg.setAttribute("viewBox", `${v.x * PAS} ${v.y * PAS} ${v.largeur * PAS} ${v.hauteur * PAS}`);

  let points = "";
  for (let y = v.y; y <= v.y + v.hauteur; y++) for (let x = v.x; x <= v.x + v.largeur; x++) points += `M${x * PAS} ${y * PAS}h.01`;
  const grille = creer("path", { class: "s-grille", d: points, "stroke-linecap": "round", style: "stroke-width:2.5" });

  const liens = creer("g");
  fils.forEach((f, k) => liens.append(creer("path", { class: classe("s-fil", `fil:${k}`), "data-id": `fil:${k}`, d: `M${f.x1 * PAS} ${f.y1 * PAS}L${f.x2 * PAS} ${f.y2 * PAS}` })));

  const pieces = creer("g"), textes = creer("g");
  for (const c of composants) {
    const symbole = c.type === "sourceTension" ? SYMBOLES[c.params?.forme] ?? SYMBOLES.sinus : SYMBOLES[c.type];
    const X = c.x * PAS, Y = c.y * PAS;
    pieces.append(creer("g", { class: classe("s-composant", c.id), "data-id": c.id, transform: `translate(${X} ${Y}) rotate(${c.rotation || 0})` }, creer("path", { d: symbole })));
    if (c.type === "masse") continue;
    const valeur = valeurDe(c), debout = c.rotation === 90 || c.rotation === 270;
    if (c.type === "aop") textes.append(texte(c.id, X + 10, Y - 26, "s-valeur"));
    else if (debout) { textes.append(texte(c.id, X + 24, Y - 4, "s-valeur")); if (valeur) textes.append(texte(valeur, X + 24, Y + 16, "s-valeur")); }
    else { textes.append(texte(c.id, X, Y - (c.type.startsWith("source") ? 24 : 20), "s-valeur", "middle")); if (valeur) textes.append(texte(valeur, X, Y + 32, "s-valeur", "middle")); }
    if (c.type === "sourceTension") {
      const b = bornesDe(c)[0], sx = Math.sign(b.x - c.x), sy = Math.sign(b.y - c.y);
      textes.append(texte("+", X + sx * 28 - (debout ? 11 : 0), Y + sy * 28 + (debout ? 5 : -6), "s-valeur", "middle"));
    }
  }

  // Un point marque une vraie liaison : au moins trois branches au même endroit.
  const branches = new Map(), ajouter = (x, y, n = 1) => branches.set(`${x},${y}`, (branches.get(`${x},${y}`) ?? 0) + n);
  composants.forEach((c) => bornesDe(c).forEach((b) => ajouter(b.x, b.y)));
  fils.forEach((f) => { ajouter(f.x1, f.y1); ajouter(f.x2, f.y2); });
  const noeuds = creer("g");
  for (const [k, n] of branches) {
    const [x, y] = k.split(",").map(Number);
    const traverse = fils.filter((f) => surFil(f, x, y) && !(f.x1 === x && f.y1 === y) && !(f.x2 === x && f.y2 === y)).length;
    if (n + 2 * traverse >= 3) noeuds.append(creer("circle", { class: "s-noeud", cx: x * PAS, cy: y * PAS, r: 4 }));
  }

  const reperes = creer("g");
  sondes.forEach((s, k) => reperes.append(creer("g", { class: `${classe("s-sonde", s.id)} g-serie-${Math.min(k, 2) + 1}`, "data-id": s.id, transform: `translate(${s.x * PAS} ${s.y * PAS})` },
    creer("circle", { r: 7 }), texte(s.nom || s.id, 0, -13, "", "middle"))));
  svg.replaceChildren(grille, liens, noeuds, pieces, textes, reperes);
}

/** Élément sous un point en coordonnées de grille décimales : sonde, composant, puis « fil:n ». */
export function composantSous(montage, x, y) {
  const sonde = (montage.sondes ?? []).map((s) => ({ id: s.id, d: Math.hypot(s.x - x, s.y - y) })).filter((s) => s.d < 0.6).sort((a, b) => a.d - b.d)[0];
  if (sonde) return sonde.id;
  let mieux = null, dmin = Infinity;
  for (const c of montage.composants ?? []) {
    const dx = x - c.x, dy = y - c.y;
    // rotation inverse, pour se ramener au symbole horizontal
    const [u, v] = { 90: [dy, -dx], 180: [-dx, -dy], 270: [-dy, dx] }[c.rotation] ?? [dx, dy];
    const dedans = c.type === "aop" ? Math.abs(u) <= 2.6 && Math.abs(v) <= 1.9 : c.type === "masse" ? Math.abs(u) <= 1 && v >= -0.2 && v <= 1.6 : Math.abs(u) <= 1.7 && Math.abs(v) <= 1.1;
    const d = Math.hypot(dx, dy);
    if (dedans && d < dmin) { dmin = d; mieux = c.id; }
  }
  if (mieux) return mieux;
  dmin = 0.6;
  (montage.fils ?? []).forEach((f, k) => {
    const lx = f.x2 - f.x1, ly = f.y2 - f.y1, l2 = lx * lx + ly * ly;
    const t = l2 ? Math.max(0, Math.min(1, ((x - f.x1) * lx + (y - f.y1) * ly) / l2)) : 0;
    const d = Math.hypot(x - f.x1 - t * lx, y - f.y1 - t * ly);
    if (d < dmin) { dmin = d; mieux = `fil:${k}`; }
  });
  return mieux;
}
