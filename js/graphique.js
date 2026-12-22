// Graphiques SVG. Aucune couleur ici : tout vient des classes de css/style.css.
import { MODELES, puissanceDeDix } from "./calcul.js";
import { lireCourbe } from "./instruments.js";

const NS = "http://www.w3.org/2000/svg";
const fini = Number.isFinite;

function creer(nom, attributs = {}, ...enfants) {
  const e = document.createElementNS(NS, nom);
  for (const [k, v] of Object.entries(attributs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
  e.append(...enfants.filter((x) => x !== null && x !== undefined));
  return e;
}
const r1 = (x) => Math.round(x * 10) / 10;
const texteNombre = (x) => String(x).replace(".", ",").replace("-", "\u2212");

// ---------- Axes (fonctions pures, testées sans navigateur) ----------

/** Graduations régulières : pas de 1, 2 ou 5 × 10ⁿ. */
export function graduer(min, max, combien = 6) {
  const brut = (max - min) / combien;
  const p = 10 ** Math.floor(Math.log10(brut));
  const pas = p * ([1, 2, 5, 10].find((k) => k * p >= brut * 0.999) ?? 10);
  const vals = [];
  for (let k = Math.ceil(min / pas - 1e-9); k <= Math.floor(max / pas + 1e-9); k++) vals.push(Number((k * pas).toPrecision(12)));
  return vals;
}

export function etiqueter(x) {
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a >= 1e5 || a < 1e-3) {
    const e = Math.floor(Math.log10(a) + 1e-9);
    const m = Number((x / 10 ** e).toPrecision(6));
    return m === 1 ? puissanceDeDix(e) : m === -1 ? `\u2212${puissanceDeDix(e)}` : `${texteNombre(m)}·${puissanceDeDix(e)}`;
  }
  const t = texteNombre(Number(x.toPrecision(6)));
  return a >= 1e4 ? t.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f") : t;
}

/** Échelle d'un axe : { min, max, vers(x) dans [0, 1], depuis(t), majeures, mineures }. */
export function echelle(valeurs, log, combien = 6, marge = 0.05) {
  let v = valeurs.filter((x) => fini(x) && (!log || x > 0));
  if (!v.length) v = log ? [1, 10] : [0, 1];
  let min = v.reduce((a, b) => Math.min(a, b)), max = v.reduce((a, b) => Math.max(a, b));
  if (log) {
    let a = Math.log10(min), b = Math.log10(max);
    if (b - a < 1e-9) { a -= 0.5; b += 0.5; }
    const m = (b - a) * marge;
    a -= m; b += m;
    const majeures = [], mineures = [];
    for (let d = Math.floor(a); d <= Math.ceil(b); d++) for (let k = 1; k < 10; k++) {
      const x = Number(`${k}e${d}`), l = Math.log10(x);
      if (l < a - 1e-9 || l > b + 1e-9) continue;
      const nombre = b - a;
      const visible = k === 1 || (nombre < 1.7 && (k === 2 || k === 5)) ;
      (visible ? majeures : mineures).push(x);
    }
    const saut = Math.ceil((b - a) / 8);
    let etiquetees = majeures.filter((x) => saut < 2 || Math.round(Math.log10(x)) % saut === 0);
    if (etiquetees.length < 2) { etiquetees = graduer(10 ** a, 10 ** b, combien).filter((x) => x > 0); mineures.length = 0; }
    return { min: 10 ** a, max: 10 ** b, vers: (x) => (Math.log10(x) - a) / (b - a), depuis: (t) => 10 ** (a + t * (b - a)), majeures: etiquetees, mineures };
  }
  if (max - min <= 1e-12 * Math.max(Math.abs(min), Math.abs(max))) { const d = Math.abs(min) * 0.1 || 1; min -= d; max += d; }
  const m = (max - min) * marge;
  min -= m; max += m;
  return { min, max, vers: (x) => (x - min) / (max - min), depuis: (t) => min + t * (max - min), majeures: graduer(min, max, combien), mineures: [] };
}

const PREFIXES = [["G", 1e9], ["M", 1e6], ["k", 1e3], ["", 1], ["m", 1e-3], ["µ", 1e-6], ["n", 1e-9], ["p", 1e-12]];
const prefixe = (x) => PREFIXES.find(([, k]) => x >= k * 0.9999999) ?? PREFIXES.at(-1);
/**
 * Écriture d'un axe donné en unité SI (« s », « V », « Hz ») : un préfixe commun écrit dans le titre, ou un préfixe par graduation en échelle log.
 * Sans unité, les nombres sont écrits tels quels.
 */
export function habiller(ech, titre = "", unite = null, log = false) {
  if (!unite) return { ecrire: etiqueter, titre: titre ?? "" };
  if (log) return { titre: `${titre} (${unite})`, ecrire: (x) => { const [p, k] = prefixe(x); return etiqueter(Number((x / k).toPrecision(6))) + (p ? ` ${p}` : ""); } };
  const [p, k] = prefixe(Math.max(Math.abs(ech.min), Math.abs(ech.max)));
  return { titre: `${titre} (${p}${unite})`, ecrire: (x) => etiqueter(Number((x / k).toPrecision(6))) };
}

/** Zone visible après un zoom (facteur > 1 : grossir) autour de t, puis un déplacement ; t et decalage en fraction de l'axe. */
export function zoomerZone(ech, facteur = 1, t = 0.5, decalage = 0) {
  const a = ech.depuis(t - t / facteur - decalage), b = ech.depuis(t + (1 - t) / facteur - decalage);
  return fini(a) && fini(b) && b - a > 1e-9 * Math.max(Math.abs(a), Math.abs(b)) && b - a < 1e30 ? [a, b] : [ech.min, ech.max];
}

// ---------- Dessin commun ----------

const dernieres = new WeakMap();   // svg -> { largeur, hauteur, redessiner }
const observateur = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entrees) => {
  for (const { target } of entrees) {
    const d = dernieres.get(target);
    if (!d || !(target.getBoundingClientRect().width > 0)) continue;
    const { W, H } = taille(target, d.remplir, d.hauteur);
    if (Math.abs(W - d.largeur) > 4 || Math.abs(H - d.hauteur) > 4) requestAnimationFrame(d.redessiner);
  }
});
/** remplir : le graphique occupe exactement la place donnée par la page, un pixel pour une unité. */
function taille(svg, remplir, hauteur) {
  const r = svg.getBoundingClientRect();
  if (remplir && r.width > 0 && r.height > 0) return { W: Math.round(Math.max(200, r.width)), H: Math.round(Math.max(140, r.height)) };
  return { W: r.width > 0 ? Math.round(Math.min(720, Math.max(300, r.width))) : 640, H: hauteur };
}

function cadre(svg, hauteur, xs, ys, { titreX, titreY, uniteX = null, uniteY = null, logX, logY, legende, remplir = false, vignette = false, zoneX = null, zoneY = null, pasX = null, pasY = null, margeY = 0.07 }, redessiner) {
  const { W, H } = vignette ? { W: 240, H: 150 } : taille(svg, remplir, hauteur);
  const ex = zoneX ? echelle(zoneX, logX, W < 450 ? 4 : 7, 0) : echelle(xs, logX, W < 450 ? 4 : 7);
  const ey = zoneY ? echelle(zoneY, logY, H < 260 ? 4 : 6, 0) : echelle(ys, logY, H < 260 ? 4 : 6, margeY);
  for (const [e, pas, log] of [[ex, pasX, logX], [ey, pasY, logY]]) {      // graduations imposées : une par division d'oscilloscope
    if (!(pas > 0) || log || (e.max - e.min) / pas > 50) continue;
    e.majeures = [];
    for (let k = Math.ceil(e.min / pas - 1e-6); k <= Math.floor(e.max / pas + 1e-6); k++) e.majeures.push(Number((k * pas).toPrecision(12)));
  }
  if (vignette) {
    const g = 8, d = W - 8, h = 8, b = H - 8;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren(creer("path", { class: "g-axe", d: `M${g} ${h}V${b}H${d}` }));
    return { W, H, g, d, h, b, X: (x) => g + ex.vers(x) * (d - g), Y: (y) => b - ey.vers(y) * (b - h), ex, ey };
  }
  const hx = habiller(ex, titreX, uniteX, logX), hy = habiller(ey, titreY, uniteY, logY);
  const largeurTexte = Math.max(...ey.majeures.map((y) => hy.ecrire(y).length), 1) * 7.8;
  const g = Math.max(44, Math.min(92, largeurTexte + 32)), d = W - 25, h = legende ? 34 : 14, b = H - 50;
  const X = (x) => g + ex.vers(x) * (d - g), Y = (y) => b - ey.vers(y) * (b - h);
  const txt = (x, y, contenu, plus = {}) => { const t = creer("text", { x: r1(x), y: r1(y), class: "g-texte", "font-size": 14, ...plus }); t.textContent = contenu; return t; };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();
  const grille = creer("g"), axes = creer("g");
  let dernierX = -Infinity;
  for (const x of ex.mineures) grille.append(creer("path", { class: "g-grille", opacity: 0.5, d: `M${r1(X(x))} ${h}V${b}` }));
  for (const y of ey.mineures) grille.append(creer("path", { class: "g-grille", opacity: 0.5, d: `M${r1(g)} ${r1(Y(y))}H${d}` }));
  for (const x of ex.majeures) {
    grille.append(creer("path", { class: "g-grille", d: `M${r1(X(x))} ${h}V${b}` }));
    const demi = hx.ecrire(x).length * 4;
    if (X(x) - demi > dernierX + 6) { axes.append(txt(X(x), b + 19, hx.ecrire(x), { "text-anchor": "middle" })); dernierX = X(x) + demi; }
  }
  let dernierY = Infinity;
  for (const y of ey.majeures) {
    grille.append(creer("path", { class: "g-grille", d: `M${r1(g)} ${r1(Y(y))}H${d}` }));
    if (Y(y) < dernierY - 15) { axes.append(txt(g - 7, Y(y) + 5, hy.ecrire(y), { "text-anchor": "end" })); dernierY = Y(y); }
  }
  axes.append(creer("path", { class: "g-axe", d: `M${r1(g)} ${h}V${b}H${d}` }));
  axes.append(txt((g + d) / 2, H - 9, hx.titre, { "text-anchor": "middle" }));
  axes.append(txt(0, 0, hy.titre, { "text-anchor": "middle", transform: `translate(15 ${(h + b) / 2}) rotate(-90)` }));
  svg.append(grille, axes);
  dernieres.set(svg, { largeur: W, hauteur: H, remplir, redessiner });
  observateur?.observe(svg);
  return { W, H, g, d, h, b, X, Y, ex, ey, txt };
}

const FORMES = {
  mesure: (x, y) => creer("circle", { class: "g-point", cx: r1(x), cy: r1(y), r: 4.5 }),
  suspect: (x, y) => creer("path", { class: "g-point g-suspect", d: `M${r1(x)} ${r1(y - 7.5)}l7.5 7.5l-7.5 7.5l-7.5 -7.5z` }),
  exclu: (x, y) => creer("path", { class: "g-point g-exclu", d: `M${r1(x - 5.5)} ${r1(y - 5.5)}l11 11m0 -11l-11 11` }),
};

function barres(c, p, genre) {
  const cl = `g-erreur${genre === "mesure" ? "" : ` g-${genre}`}`;
  const borneX = (x) => Math.min(c.d, Math.max(c.g, x)), borneY = (y) => Math.min(c.b, Math.max(c.h, y));
  const traits = [];
  const [x, y] = [c.X(p.x), c.Y(p.y)];
  if (p.uy > 0) {
    const bas = borneY(fini(c.Y(p.y - p.uy)) ? c.Y(p.y - p.uy) : c.b), haut = borneY(c.Y(p.y + p.uy));
    if (bas - haut > 1) traits.push(`M${r1(x)} ${r1(bas)}V${r1(haut)}M${r1(x - 4)} ${r1(bas)}h8M${r1(x - 4)} ${r1(haut)}h8`);
  }
  if (p.ux > 0) {
    const gauche = borneX(fini(c.X(p.x - p.ux)) ? c.X(p.x - p.ux) : c.g), droite = borneX(c.X(p.x + p.ux));
    if (droite - gauche > 1) traits.push(`M${r1(gauche)} ${r1(y)}H${r1(droite)}M${r1(gauche)} ${r1(y - 4)}v8M${r1(droite)} ${r1(y - 4)}v8`);
  }
  return traits.length ? creer("path", { class: cl, d: traits.join("") }) : null;
}

/** Tracé d'une ligne : interrompu aux trous et coupé aux bords du cadre (sans clipPath, dont l'id serait en double dans le compte rendu). */
function chemin(c, points) {
  let d = "", avant = null, plume = null;
  for (const p of points) {
    const q = { x: c.X(p.x), y: c.Y(p.y) };
    if (!fini(q.x) || !fini(q.y)) { avant = null; continue; }
    if (avant) {
      const dx = q.x - avant.x, dy = q.y - avant.y;
      let t0 = 0, t1 = 1;                                  // partie visible du segment (Liang et Barsky)
      for (const [k, m] of [[-dx, avant.x - c.g], [dx, c.d - avant.x], [-dy, avant.y - c.h], [dy, c.b - avant.y]]) {
        if (k === 0) { if (m < 0) t1 = -1; } else if (k < 0) t0 = Math.max(t0, m / k); else t1 = Math.min(t1, m / k);
      }
      if (t0 <= t1) {
        const debut = `${r1(avant.x + t0 * dx)} ${r1(avant.y + t0 * dy)}`, fin = `${r1(avant.x + t1 * dx)} ${r1(avant.y + t1 * dy)}`;
        d += `${plume === debut ? "" : `M${debut}`}L${fin}`;
        plume = fin;
      }
    }
    avant = q;
  }
  return d;
}

/** Bulle des valeurs du point le plus proche. Rend montrer(x, y) -> repère trouvé ou null, et cacher(). */
function infobulle(svg, c, reperes) {
  const bulle = creer("g", { class: "g-infobulle", "pointer-events": "none", visibility: "hidden" });
  const fond = creer("rect", { rx: 6, height: 27 }), texte = creer("text", { "font-size": 14, "text-anchor": "middle" });
  bulle.append(fond, texte);
  svg.append(bulle);
  const cacher = () => bulle.setAttribute("visibility", "hidden");
  const montrer = (x, y) => {
    let mieux = null, dmin = 30;
    for (const r of reperes) { const d = Math.hypot(r.px - x, r.py - y); if (d < dmin) { dmin = d; mieux = r; } }
    if (!mieux) { cacher(); return null; }
    bulle.setAttribute("visibility", "visible");
    texte.textContent = mieux.texte;
    const l = Math.max(texte.getComputedTextLength(), 20) + 18;
    const cx = Math.min(c.W - l / 2 - 2, Math.max(l / 2 + 2, mieux.px)), haut = mieux.py > 48 ? mieux.py - 38 : mieux.py + 14;
    fond.setAttribute("x", r1(cx - l / 2)); fond.setAttribute("y", r1(haut)); fond.setAttribute("width", r1(l));
    texte.setAttribute("x", r1(cx)); texte.setAttribute("y", r1(haut + 18.5));
    return mieux;
  };
  return { montrer, cacher, enlever: () => bulle.remove() };
}

const gestes = new WeakMap();      // svg -> geste en cours ; il survit aux redessins
const parImage = (f) => { let attend = false; return () => { if (!attend) { attend = true; requestAnimationFrame(() => { attend = false; f(); }); } }; };

/**
 * Souris, doigts, molette et clavier. Tout passe par le svg, jamais par un élément redessiné : un geste n'est pas coupé par une mise à jour.
 * etat() rend { c, options, bulle } du dessin affiché.
 */
function ecouter(svg, etat) {
  if (gestes.has(svg)) return;
  const doigts = new Map(), g = { mode: null, molette: 1, zone: null };
  gestes.set(svg, g);
  const lieu = (ev) => { const { c } = etat(), r = svg.getBoundingClientRect(), k = Math.min(r.width / c.W, r.height / c.H) || 1; return { x: (ev.clientX - r.left - (r.width - c.W * k) / 2) / k, y: (ev.clientY - r.top - (r.height - c.H * k) / 2) / k }; };
  const tx = (c, x) => (x - c.g) / (c.d - c.g), ty = (c, y) => (c.b - y) / (c.b - c.h);
  const avertir = parImage(() => { if (g.zone) { const z = g.zone; g.zone = null; etat().options.surZone?.(z); } });
  const bouger = (id, x) => { const { c, options } = etat(), t = Math.min(1, Math.max(0, tx(c, x))), v = c.ex.depuis(t); const k = options.curseurs.find((u) => u.id === id); if (k) k.x = v; placerCurseurs(svg, etat()); options.surCurseur?.(id, v); };
  const depart = () => {
    const l = [...doigts.values()], { c, options } = etat();
    if (l.length === 2 && options.surZone) Object.assign(g, { mode: "pincer", c, ecart: Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) || 1, x: (l[0].x + l[1].x) / 2, y: (l[0].y + l[1].y) / 2 });
    else if (l.length === 1) Object.assign(g, { mode: "attente", c, x: l[0].x, y: l[0].y });
    else g.mode = null;
  };
  svg.addEventListener("pointerdown", (ev) => {
    if (ev.button > 0) return;
    const p = lieu(ev), { c, options, bulle } = etat();
    doigts.set(ev.pointerId, p);
    depart();
    if (doigts.size > 1) { bulle.cacher(); return; }
    const pres = (options.curseurs ?? []).map((k) => ({ id: k.id, d: Math.abs(c.X(k.x) - p.x) })).filter((k) => k.d <= (ev.pointerType === "mouse" ? 8 : 22)).sort((a, b) => a.d - b.d)[0];
    if (pres && options.surCurseur && p.y <= c.b + 10) { g.mode = "curseur"; g.curseur = pres.id; g.bouge = false; svg.setPointerCapture(ev.pointerId); ev.preventDefault(); return; }
    bulle.montrer(p.x, p.y);
  });
  svg.addEventListener("pointermove", (ev) => {
    const p = lieu(ev), { options, bulle } = etat();
    if (!doigts.has(ev.pointerId)) { bulle.montrer(p.x, p.y); return; }
    doigts.set(ev.pointerId, p);
    if (g.mode === "curseur") { g.bouge ||= Math.abs(p.x - g.x) > 3; if (g.bouge) bouger(g.curseur, p.x); return; }
    if (g.mode === "attente" && Math.hypot(p.x - g.x, p.y - g.y) > 6) { g.mode = options.surZone ? "glisser" : "fini"; if (options.surZone) { svg.setPointerCapture(ev.pointerId); bulle.cacher(); } }
    const { c } = g;
    if (g.mode === "glisser") g.zone = { zoneX: zoomerZone(c.ex, 1, 0.5, (p.x - g.x) / (c.d - c.g)), zoneY: zoomerZone(c.ey, 1, 0.5, (g.y - p.y) / (c.b - c.h)) };
    else if (g.mode === "pincer" && doigts.size === 2) {
      const [a, b] = [...doigts.values()], f = Math.max(0.05, Math.hypot(a.x - b.x, a.y - b.y) / g.ecart);
      g.zone = { zoneX: zoomerZone(c.ex, f, tx(c, g.x), ((a.x + b.x) / 2 - g.x) / (c.d - c.g) / f), zoneY: zoomerZone(c.ey, f, ty(c, g.y), (g.y - (a.y + b.y) / 2) / (c.b - c.h) / f) };
    } else { if (g.mode !== "pincer") bulle.montrer(p.x, p.y); return; }
    avertir();
  });
  const lever = (ev) => {
    if (!doigts.delete(ev.pointerId)) return;
    if ((g.mode === "attente" || (g.mode === "curseur" && !g.bouge)) && ev.type === "pointerup") { const r = etat().bulle.montrer(g.x, g.y); if (r && Number.isInteger(r.i)) etat().options.surPoint?.(r.i); }
    depart();
    if (doigts.size) g.mode = "fini";                       // le doigt qui reste après un pincement ne déplace rien
  };
  svg.addEventListener("pointerup", lever);
  svg.addEventListener("pointercancel", lever);
  svg.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") etat().bulle.cacher(); });      // au doigt, la bulle reste lisible
  const grossir = (f, p) => { const { c } = etat(); g.zone = { zoneX: zoomerZone(c.ex, f, tx(c, p.x)), zoneY: zoomerZone(c.ey, f, ty(c, p.y)) }; };
  svg.addEventListener("wheel", (ev) => {
    if (!etat().options.surZone) return;
    ev.preventDefault();
    if (!g.zone) g.molette = 1;
    g.molette *= Math.exp(-Math.max(-60, Math.min(60, ev.deltaY * (ev.deltaMode ? 16 : 1))) * (ev.ctrlKey ? 0.01 : 0.003));
    grossir(g.molette, lieu(ev));
    avertir();
  }, { passive: false });
  // Pincement au pavé tactile dans Safari sur Mac.
  let echelleGeste = null;
  svg.addEventListener("gesturestart", (ev) => { if (etat().options.surZone && !doigts.size) { ev.preventDefault(); echelleGeste = etat().c; } });
  svg.addEventListener("gesturechange", (ev) => {
    if (!echelleGeste || doigts.size) return;
    ev.preventDefault();
    const c = echelleGeste, p = lieu(ev);
    g.zone = { zoneX: zoomerZone(c.ex, ev.scale, tx(c, p.x)), zoneY: zoomerZone(c.ey, ev.scale, ty(c, p.y)) };
    avertir();
  });
  svg.addEventListener("gestureend", () => { echelleGeste = null; });
  svg.addEventListener("dblclick", () => etat().options.surZone?.(null));
  svg.addEventListener("keydown", (ev) => {
    const id = ev.target.closest?.(".g-curseur")?.dataset.id, sens = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key];
    if (id === undefined || !sens) return;
    ev.preventDefault();
    const { c, options } = etat();
    bouger(id, c.X(options.curseurs.find((k) => String(k.id) === id).x) + sens * (c.d - c.g) * (ev.shiftKey ? 0.05 : 0.005));
  });
}

/** Curseurs de lecture verticaux, avec un repère sur chaque courbe simulée. Les éléments sont déplacés, pas recréés : le clavier garde sa place. */
function placerCurseurs(svg, { c, options, calque }) {
  const vus = new Set();
  for (const k of options.curseurs ?? []) {
    const px = c.X(k.x);
    if (!fini(px) || px < c.g - 0.5 || px > c.d + 0.5) continue;
    vus.add(String(k.id));
    let e = [...calque.children].find((n) => n.dataset.id === String(k.id));
    if (!e) {
      e = creer("g", { class: "g-curseur", "data-id": k.id, tabindex: 0, role: "slider" }, creer("path", { class: "g-curseur-trait" }), creer("g"), creer("rect", { class: "g-curseur-poignee", width: 24, height: 20, rx: 6 }), creer("text", { "font-size": 13, "text-anchor": "middle" }));
      calque.append(e);
    }
    const [trait, lectures, poignee, nom] = e.children, titre = String(k.nom ?? k.id);
    trait.setAttribute("d", `M${r1(px)} ${c.h}V${c.b}`);
    poignee.setAttribute("x", r1(px - 12)); poignee.setAttribute("y", c.b - 22);
    nom.setAttribute("x", r1(px)); nom.setAttribute("y", c.b - 7.5); nom.textContent = titre.slice(0, 2);
    for (const [a, v] of Object.entries({ "aria-label": `Curseur ${titre}`, "aria-valuemin": c.ex.min, "aria-valuemax": c.ex.max, "aria-valuenow": k.x, "aria-valuetext": `${etiqueter(Number(k.x.toPrecision(4)))} ${options.uniteX ?? options.titreX ?? ""}`.trim() })) e.setAttribute(a, v);
    lectures.replaceChildren(...seriesDe(options).flatMap((s) => {
      s.axe ??= s.points.map((p) => p.x); s.ordonnees ??= s.points.map((p) => p.y);
      const y = lireCourbe(s.axe, s.ordonnees, k.x, { log: options.logX }), py = y === null ? NaN : c.Y(y);
      return py >= c.h && py <= c.b ? [creer("circle", { class: `g-lecture ${classeSerie(s)}`, cx: r1(px), cy: r1(py), r: 4.5 })] : [];
    }));
  }
  for (const e of [...calque.children]) if (!vus.has(e.dataset.id)) e.remove();
}

/** Trois courbes au plus ; la couleur suit la voie, pas l'ordre. */
const seriesDe = (options) => (options.lignes ??= (options.series ?? []).slice(0, 3).map((s, k) => ({ nom: s.nom, points: s.points, voie: s.voie ?? k + 1 })));
const classeSerie = (s) => `g-serie-${s.voie} voie-${s.voie}`;

function poser(svg, c, points, genre, reperes, avecBarres = true) {
  const g = creer("g");
  for (const p of points) {
    const px = c.X(p.x), py = c.Y(p.y);
    if (!(px >= c.g - 1 && px <= c.d + 1 && py >= c.h - 1 && py <= c.b + 1)) continue;      // hors de la zone, ou valeur négative ou nulle sur une échelle log
    if (avecBarres) { const b = barres(c, p, genre); if (b) g.append(b); }
    const forme = FORMES[genre](px, py);
    const quoi = `${Number.isInteger(p.i) ? `Ligne ${p.i + 1} : ` : ""}${etiqueter(Number(p.x.toPrecision(5)))} ; ${etiqueter(Number(p.y.toPrecision(4)))}`;
    forme.append(Object.assign(creer("title"), { textContent: `${quoi}${genre === "mesure" ? "" : genre === "exclu" ? " (exclu)" : " (à vérifier)"}` }));
    g.append(forme);
    reperes.push({ px, py, i: p.i, texte: quoi });
  }
  svg.append(g);
}

// ---------- Fonctions du contrat ----------

const etats = new WeakMap();       // svg -> { c, options, contenu, calque, bulle }

/** Valeurs à montrer sur chaque axe. Avec une zone en x imposée, l'axe des y s'adapte à ce qui est visible. */
function etendue({ points = [], exclus = [], logX, logY, zoneX, ...reste }) {
  const xs = [], ys = [], visible = (x) => !zoneX || (x >= zoneX[0] && x <= zoneX[1]);
  for (const p of [...points, ...exclus]) {
    xs.push(p.x, p.x - (p.ux || 0), p.x + (p.ux || 0));
    if (visible(p.x)) ys.push(p.y, ...(logY ? [] : [p.y - (p.uy || 0), p.y + (p.uy || 0)]));      // une barre d'erreur qui passe sous zéro ne doit pas étirer une échelle log
  }
  for (const s of seriesDe(reste)) for (const p of s.points) if (fini(p.y)) { xs.push(p.x); if (visible(p.x)) ys.push(p.y); }
  return { xs: logX ? xs.filter((x) => x > 0) : xs, ys };
}
const avecLegende = (o) => { const n = seriesDe(o).length; return !o.vignette && (n > 1 || (n > 0 && (o.points ?? []).length + (o.exclus ?? []).length > 0)); };

/**
 * En plus du contrat de départ : uniteX, uniteY (voir habiller), zoneX, zoneY ([min, max] visibles), pasX, pasY (écart entre graduations), remplir (occupe toute la place donnée), vignette (sans texte ni geste),
 * curseurs: [{ id, x, nom }] et surCurseur(id, x), surZone({ zoneX, zoneY } | null) pour zoomer et déplacer, surPoint(i) quand un point est touché.
 */
export function dessiner(svg, options) {
  const o = { ...options, lignes: null, curseurs: (options.curseurs ?? []).map((k) => ({ ...k })) };
  const { xs, ys } = etendue(o), actif = svg.contains(document.activeElement) ? document.activeElement.closest?.(".g-curseur")?.dataset.id : null;
  const c = cadre(svg, 400, xs, ys, { ...o, legende: avecLegende(o) }, () => dessiner(svg, etats.get(svg).options));
  const etat = { c, options: o, contenu: creer("g"), calque: creer("g") };
  svg.append(etat.contenu);
  etats.set(svg, etat);
  remplirCadre(svg, etat);
  if (o.vignette) return;
  svg.append(etat.calque);
  placerCurseurs(svg, etat);
  svg.style.touchAction = o.surZone ? "none" : o.surCurseur ? "pan-y" : "";
  ecouter(svg, () => etats.get(svg));
  if (actif) [...etat.calque.children].find((e) => e.dataset.id === actif)?.focus();
}

/** Mise à jour rapide pendant une glissière : les axes ne bougent que si la courbe en sort ou devient trop petite. Terminer par dessiner(). */
export function actualiser(svg, options) {
  const avant = etats.get(svg);
  if (!avant || avant.options.vignette || options.vignette) return dessiner(svg, options);
  const o = { ...options, lignes: null, curseurs: (options.curseurs ?? []).map((k) => ({ ...k })) }, { c } = avant, { xs, ys } = etendue(o);
  const pareil = ["logX", "logY", "remplir"].every((k) => Boolean(o[k]) === Boolean(avant.options[k])) && ["titreX", "titreY", "uniteX", "uniteY", "pasX", "pasY"].every((k) => o[k] === avant.options[k])
    && ["zoneX", "zoneY"].every((k) => String(o[k] ?? "") === String(avant.options[k] ?? "")) && avecLegende(o) === avecLegende(avant.options)
    && seriesDe(o).map((s) => s.nom + s.voie).join() === seriesDe(avant.options).map((s) => s.nom + s.voie).join();
  const tient = (ech, valeurs, zone) => {
    if (zone) return true;
    let a = Infinity, b = -Infinity;
    for (const v of valeurs) if (fini(v)) { const t = ech.vers(v); if (t < a) a = t; if (t > b) b = t; }
    return a >= -1e-9 && b <= 1 + 1e-9 && b - a > 0.4;
  };
  if (!pareil || !tient(c.ex, xs, o.zoneX) || !tient(c.ey, ys, o.zoneY)) return dessiner(svg, { ...options, margeY: 0.2 });      // marge large : pas de nouveau saut tout de suite
  avant.options = o;
  avant.contenu.replaceChildren();
  avant.bulle.enlever();
  remplirCadre(svg, avant);
  placerCurseurs(svg, avant);
}

function remplirCadre(svg, etat) {
  const { c, options: o, contenu } = etat, { points = [], exclus = [], suspects = [], ajustement = null } = o, lignes = seriesDe(o);
  const courbes = creer("g");
  if (ajustement?.ok !== false && ajustement?.modele && MODELES[ajustement.modele]) {
    const { f } = MODELES[ajustement.modele], p = ajustement.parametres.map((q) => q.valeur);
    const trace = Array.from({ length: 241 }, (_, k) => { const x = c.ex.depuis(k / 240); return { x, y: f(x, p) }; });
    courbes.append(creer("path", { class: "g-courbe", d: chemin(c, trace) }));
  }
  lignes.forEach((s) => courbes.append(creer("path", { class: `g-courbe ${classeSerie(s)}`, d: chemin(c, alleger(s.points, c)) })));
  contenu.append(courbes);
  if (avecLegende(o)) {
    let x = c.g;
    lignes.forEach((s) => {
      const nom = String(s.nom ?? "").slice(0, 18);
      contenu.append(creer("path", { class: `g-courbe ${classeSerie(s)}`, d: `M${r1(x)} ${c.h - 18}h26` }), c.txt(x + 32, c.h - 13, nom));
      x += 48 + nom.length * 8;
    });
  }
  const douteux = new Set(suspects.map((s) => s.i)), reperes = [];
  poser(contenu, c, exclus, "exclu", reperes, !o.vignette);
  poser(contenu, c, points.filter((p) => !douteux.has(p.i)), "mesure", reperes, !o.vignette);
  poser(contenu, c, points.filter((p) => douteux.has(p.i)), "suspect", reperes, !o.vignette);
  if (!o.vignette) etat.bulle = infobulle(svg, c, reperes);
}

/** Courbes simulées très denses : garde le minimum et le maximum de chaque colonne de pixels, donc aucun pic perdu. */
function alleger(tous, c) {
  let a = 0, b = tous.length;
  if (b > 2) { while (a < b - 2 && tous[a + 1].x < c.ex.min) a++; while (b > a + 2 && tous[b - 2].x > c.ex.max) b--; }
  const points = a || b < tous.length ? tous.slice(a, b) : tous;
  if (points.length < 3 * c.W) return points;
  const garde = [];
  let colonne = null, bas, haut;
  const vider = () => { if (bas) garde.push(...(bas === haut ? [bas] : bas.k < haut.k ? [bas, haut] : [haut, bas])); };
  points.forEach((p, k) => {
    const n = Math.floor(c.X(p.x)), q = { ...p, k };
    if (n !== colonne) { vider(); colonne = n; bas = haut = q; } else { if (q.y < bas.y) bas = q; if (q.y > haut.y) haut = q; }
  });
  vider();
  return garde;
}

export function dessinerResidus(svg, options) {
  const { residus, suspects = [], titreX, titreY } = options;
  const points = residus.map((r) => ({ x: r.x, y: r.residu, i: r.i }));
  const c = cadre(svg, 260, points.map((p) => p.x), [0, ...points.map((p) => p.y)], { titreX, titreY }, () => dessinerResidus(svg, options));
  svg.append(creer("path", { class: "g-axe", d: `M${r1(c.g)} ${r1(c.Y(0))}H${c.d}` }));
  const douteux = new Set(suspects.map((s) => s.i)), reperes = [];
  poser(svg, c, points.filter((p) => !douteux.has(p.i)), "mesure", reperes, false);
  poser(svg, c, points.filter((p) => douteux.has(p.i)), "suspect", reperes, false);
  etats.set(svg, { c, options: { curseurs: [] }, calque: null, bulle: infobulle(svg, c, reperes) });
  ecouter(svg, () => etats.get(svg));
}

const STYLES = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight", "text-anchor"];

/** Image PNG sur fond blanc, en thème clair, deux fois plus fine que l'écran. */
export async function versPNG(svg) {
  const [, , W, H] = svg.getAttribute("viewBox").split(" ").map(Number);
  const copie = svg.cloneNode(true);
  copie.querySelectorAll(".g-infobulle").forEach((e) => e.remove());
  copie.removeAttribute("id");
  copie.classList.add("theme-clair");
  copie.setAttribute("xmlns", NS);
  copie.setAttribute("width", W);
  copie.setAttribute("height", H);
  const coulisse = document.createElement("div");
  coulisse.setAttribute("aria-hidden", "true");
  coulisse.style.cssText = "position:fixed;left:-9999px;top:0";
  coulisse.append(copie);
  document.body.append(coulisse);
  for (const e of copie.querySelectorAll("path,circle,rect,text")) {
    const s = getComputedStyle(e);
    for (const nom of STYLES) e.style.setProperty(nom, s.getPropertyValue(nom));
  }
  coulisse.remove();
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copie)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise((ok, ko) => { image.onload = ok; image.onerror = () => ko(new Error("Image impossible à créer.")); image.src = url; });
    const toile = document.createElement("canvas");
    toile.width = W * 2; toile.height = H * 2;
    const ctx = toile.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, toile.width, toile.height);
    ctx.drawImage(image, 0, 0, toile.width, toile.height);
    return await new Promise((ok, ko) => toile.toBlob((b) => (b ? ok(b) : ko(new Error("Image impossible à créer."))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
