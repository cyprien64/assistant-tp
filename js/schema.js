// Dessin du schéma. Symboles identiques à icons/composants.svg ; aucune couleur ici, tout vient de css/style.css.
import { bornesDe, ecrireValeur, surFil, voieDe } from "./circuit.js";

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
  potentiometre: "M-40 0h16M24 0h16M-24-9h48V9h-48zM0-40v29M-4-16l4 5 4-5",
  interrupteur: "M-40 0h22M-18 0L16-14M18 0h22M-18 0h.01M18 0h.01", ferme: "M-40 0h22M-18 0H18M18 0h22M-18 0h.01M18 0h.01",
  zener: "M-40 0h80M-11-12v24L11 0zM5-14l6 3v22l6 3",
  del: "M-40 0h80M-11-12v24L11 0zM11-12v24M4-17l7-8M7-25h4v4M14-15l7-8M17-23h4v4",
  npn: "M-40 0h28M-12-16v32M-12-7L20-24v-16M-12 7L20 24v16M9 24l11 0-6-9",
  pnp: "M-40 0h28M-12-16v32M-12-7L20-24v-16M-12 7L20 24v16M-1 6l-11 1 7 8",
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
    case "potentiometre": return `${ecrireValeur(p.R, "Ω")}, ${Math.round(100 * p.position)} %`;
    case "interrupteur": return p.ferme ? "fermé" : "ouvert";
    case "zener": return ecrireValeur(p.Vz, "V");
    case "npn": case "pnp": return `β ${ecrireValeur(p.betaF)}`;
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

/** Cadre serré sur le contenu, étiquettes comprises, élargi pour remplir une zone de proportions ratio = largeur / hauteur. */
export function ajusterVue(montage, ratio = 1.6, marge = 1) {
  const xs = [], ys = [];
  const boite = (x1, y1, x2, y2) => { xs.push(x1, x2); ys.push(y1, y2); };
  for (const c of montage.composants ?? []) {
    bornesDe(c).forEach((b) => boite(b.x, b.y, b.x, b.y));
    if (c.type === "masse") boite(c.x - 1, c.y, c.x + 1, c.y + 1.5);
    else if (c.type === "aop") boite(c.x - 2, c.y - 2, c.x + 2, c.y + 2);
    else if (c.rotation % 180) boite(c.x - 1, c.y - 1, c.x + 5, c.y + 1);
    else boite(c.x - 1.5, c.y - 2, c.x + 1.5, c.y + 2);
  }
  for (const f of montage.fils ?? []) boite(f.x1, f.y1, f.x2, f.y2);
  for (const s of montage.sondes ?? []) boite(s.x - 1, s.y - 1.4, s.x + 1, s.y + 0.4);
  if (!xs.length) boite(2, 2, 22, 14);
  const x = Math.min(...xs) - marge, y = Math.min(...ys) - marge, l = Math.max(...xs) + marge - x, h = Math.max(...ys) + marge - y;
  const largeur = Math.max(l, h * ratio), hauteur = largeur / ratio;
  return { x: x - (largeur - l) / 2, y: y - (hauteur - h) / 2, largeur, hauteur };
}
/** facteur > 1 : grossir. Le point (x, y) de la grille reste au même endroit de l'écran. */
export function zoomerVue(vue, facteur, x = vue.x + vue.largeur / 2, y = vue.y + vue.hauteur / 2) {
  const largeur = Math.min(200, Math.max(6, vue.largeur / facteur)), k = largeur / vue.largeur;
  return { x: x - (x - vue.x) * k, y: y - (y - vue.y) * k, largeur, hauteur: vue.hauteur * k };
}
export const deplacerVue = (vue, dx, dy) => ({ ...vue, x: vue.x + dx, y: vue.y + dy });

const courantDe = (mesures, id) => { const m = mesures?.ok ? mesures.composants.find((k) => k.id === id) : null; return m ? ecrireValeur(Math.abs(m.courant) < 1e-11 ? 0 : m.courant, "A") : ""; };
const tensionDe = (noeud) => ecrireValeur(Math.abs(noeud.tension) < 1e-8 ? 0 : noeud.tension, "V");

/** Met à jour les valeurs écrites sans redessiner : à utiliser pendant une glissière. */
export function actualiserValeurs(svg, montage, { mesures = null } = {}) {
  const composants = new Map((montage.composants ?? []).map((c) => [c.id, c]));
  for (const t of svg.querySelectorAll("[data-valeur]")) { const c = composants.get(t.dataset.valeur); if (c) t.textContent = valeurDe(c); }
  for (const t of svg.querySelectorAll("[data-courant]")) t.textContent = courantDe(mesures, t.dataset.courant);
  for (const t of svg.querySelectorAll("[data-tension]")) { const n = mesures?.ok ? mesures.noeuds.find((k) => String(k.id) === t.dataset.tension) : null; t.textContent = n ? tensionDe(n) : ""; }
}

/**
 * options : selection (id ou liste d'id), erreurs (liste d'id à signaler), vue { x, y, largeur, hauteur } en pas de grille,
 * mesures (résultat de multimetre(), écrit sur le schéma), vignette (ni grille ni texte, cadre serré). Rend la vue utilisée.
 */
export function dessinerSchema(svg, montage, { selection = null, erreurs = [], vue = null, vignette = false, mesures = null } = {}) {
  const choisis = new Set([selection].flat().filter(Boolean)), fautifs = new Set(erreurs);
  const classe = (base, id) => `${base}${choisis.has(id) ? " s-selection" : ""}${fautifs.has(id) ? " s-erreur" : ""}`;
  const { composants = [], fils = [], sondes = [] } = montage;
  const v = vue ?? (vignette ? ajusterVue(montage) : cadrer(montage));
  svg.setAttribute("viewBox", `${v.x * PAS} ${v.y * PAS} ${v.largeur * PAS} ${v.hauteur * PAS}`);

  let points = "";
  const saut = v.largeur * v.hauteur > 6000 ? 5 : 1, premier = (a) => Math.ceil(a / saut) * saut;      // vue très large : un point sur cinq
  if (!vignette) for (let y = premier(v.y); y <= v.y + v.hauteur; y += saut) for (let x = premier(v.x); x <= v.x + v.largeur; x += saut) points += `M${x * PAS} ${y * PAS}h.01`;
  const grille = creer("path", { class: "s-grille", d: points, "stroke-linecap": "round", style: "stroke-width:2.5" });

  const liens = creer("g");
  fils.forEach((f, k) => liens.append(creer("path", { class: classe("s-fil", `fil:${k}`), "data-id": `fil:${k}`, d: `M${f.x1 * PAS} ${f.y1 * PAS}L${f.x2 * PAS} ${f.y2 * PAS}` })));

  const pieces = creer("g"), textes = creer("g");
  for (const c of composants) {
    const symbole = c.type === "sourceTension" ? SYMBOLES[c.params?.forme] ?? SYMBOLES.sinus : c.type === "interrupteur" && c.params?.ferme ? SYMBOLES.ferme : SYMBOLES[c.type];
    const X = c.x * PAS, Y = c.y * PAS;
    pieces.append(creer("g", { class: classe("s-composant", c.id), "data-id": c.id, transform: `translate(${X} ${Y}) rotate(${c.rotation || 0})` }, creer("path", { d: symbole })));
    if (c.type === "masse" || vignette) continue;
    const valeur = valeurDe(c), debout = c.rotation === 90 || c.rotation === 270;
    const ecrire = (contenu, x, y, ancre, donnee) => { const t = texte(contenu, x, y, donnee === "data-courant" ? "s-mesure" : "s-valeur", ancre); if (donnee) t.setAttribute(donnee, c.id); textes.append(t); };
    if (c.type === "aop") { ecrire(c.id, X + 10, Y - 26); if (mesures) ecrire(courantDe(mesures, c.id), X + 10, Y + 38, "start", "data-courant"); }
    else {
      const [x, ancre] = debout ? [X + 24, "start"] : [X, "middle"];
      ecrire(c.id, x, debout ? Y - 4 : Y - (c.type.startsWith("source") ? 24 : 20), ancre);
      if (valeur) ecrire(valeur, x, debout ? Y + 13 : Y + 32, ancre, "data-valeur");
      if (mesures) ecrire(courantDe(mesures, c.id), x, (debout ? Y + 13 : Y + 32) + (valeur ? 17 : 0), ancre, "data-courant");
    }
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
  if (mesures?.ok && !vignette) for (const n of mesures.noeuds) if (!n.masse) { const t = texte(tensionDe(n), n.x * PAS + 7, n.y * PAS + 17, "s-mesure"); t.setAttribute("data-tension", n.id); textes.append(t); }
  const voie = (s) => { const v = voieDe(montage, s.id); return v ? ` g-serie-${v} voie-${v}` : ""; };
  sondes.forEach((s) => reperes.append(creer("g", { class: `${classe("s-sonde", s.id)}${voie(s)}`, "data-id": s.id, transform: `translate(${s.x * PAS} ${s.y * PAS})` },
    creer("circle", { r: 7 }), vignette ? null : texte(s.nom || s.id, 0, -13, "", "middle"))));
  svg.replaceChildren(grille, liens, noeuds, pieces, textes, reperes);
  return v;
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
