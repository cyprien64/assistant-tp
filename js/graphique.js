// Graphiques SVG. Aucune couleur ici : tout vient des classes de css/style.css.
import { MODELES, puissanceDeDix } from "./calcul.js";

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

// ---------- Dessin commun ----------

const dernieres = new WeakMap();   // svg -> { largeur, redessiner }
const observateur = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entrees) => {
  for (const { target } of entrees) {
    const d = dernieres.get(target);
    const l = target.getBoundingClientRect().width;
    if (d && l > 0 && Math.abs(largeurUtile(target) - d.largeur) > 4) requestAnimationFrame(d.redessiner);
  }
});
const largeurUtile = (svg) => { const l = svg.getBoundingClientRect().width; return l > 0 ? Math.round(Math.min(720, Math.max(300, l))) : 640; };

function cadre(svg, hauteur, xs, ys, { titreX, titreY, logX, logY, legende }, redessiner) {
  const W = largeurUtile(svg), H = hauteur;
  const ex = echelle(xs, logX, W < 450 ? 4 : 7);
  const ey = echelle(ys, logY, 6, 0.07);
  const largeurTexte = Math.max(...ey.majeures.map((y) => etiqueter(y).length), 1) * 7.8;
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
    const demi = etiqueter(x).length * 4;
    if (X(x) - demi > dernierX + 6) { axes.append(txt(X(x), b + 19, etiqueter(x), { "text-anchor": "middle" })); dernierX = X(x) + demi; }
  }
  let dernierY = Infinity;
  for (const y of ey.majeures) {
    grille.append(creer("path", { class: "g-grille", d: `M${r1(g)} ${r1(Y(y))}H${d}` }));
    if (Y(y) < dernierY - 15) { axes.append(txt(g - 7, Y(y) + 5, etiqueter(y), { "text-anchor": "end" })); dernierY = Y(y); }
  }
  axes.append(creer("path", { class: "g-axe", d: `M${r1(g)} ${h}V${b}H${d}` }));
  axes.append(txt((g + d) / 2, H - 9, titreX ?? "", { "text-anchor": "middle" }));
  axes.append(txt(0, 0, titreY ?? "", { "text-anchor": "middle", transform: `translate(15 ${(h + b) / 2}) rotate(-90)` }));
  svg.append(grille, axes);
  dernieres.set(svg, { largeur: W, redessiner });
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

/** Tracé d'une ligne : interrompu aux trous et coupé au bord du cadre (sans clipPath, dont l'id serait en double dans le compte rendu). */
function chemin(c, points) {
  let d = "", avant = null, plume = null;
  const dedans = (y) => y >= c.h && y <= c.b;
  const aller = (x, y) => { if (plume !== `${x} ${y}`) d += `M${r1(x)} ${r1(y)}`; };
  for (const p of points) {
    const q = { x: c.X(p.x), y: c.Y(p.y) };
    if (!fini(q.x) || !fini(q.y)) { avant = null; continue; }
    if (avant && (dedans(avant.y) || dedans(q.y) || (avant.y < c.h) !== (q.y < c.h))) {
      const couper = (m, n) => { const y = Math.max(c.h, Math.min(c.b, m.y)); return y === m.y ? m : { x: m.x + (n.x - m.x) * (y - m.y) / (n.y - m.y), y }; };
      const m = couper(avant, q), n = couper(q, avant);
      aller(m.x, m.y);
      d += `L${r1(n.x)} ${r1(n.y)}`;
      plume = `${n.x} ${n.y}`;
    }
    avant = q;
  }
  return d;
}

/** Toucher ou survoler : valeurs du point le plus proche. */
function infobulle(svg, c, reperes) {
  const bulle = creer("g", { class: "g-infobulle", "pointer-events": "none", visibility: "hidden" });
  const fond = creer("rect", { rx: 6, height: 27 }), texte = creer("text", { "font-size": 14, "text-anchor": "middle" });
  bulle.append(fond, texte);
  svg.append(bulle);
  const montrer = (ev) => {
    const cadreEcran = svg.getBoundingClientRect(), k = c.W / cadreEcran.width;
    const x = (ev.clientX - cadreEcran.left) * k, y = (ev.clientY - cadreEcran.top) * k;
    let mieux = null, dmin = 30;
    for (const r of reperes) { const d = Math.hypot(r.px - x, r.py - y); if (d < dmin) { dmin = d; mieux = r; } }
    bulle.setAttribute("visibility", mieux ? "visible" : "hidden");
    if (!mieux) return;
    texte.textContent = mieux.texte;
    const l = Math.max(texte.getComputedTextLength(), 20) + 18;
    const cx = Math.min(c.W - l / 2 - 2, Math.max(l / 2 + 2, mieux.px)), haut = mieux.py > 48 ? mieux.py - 38 : mieux.py + 14;
    fond.setAttribute("x", r1(cx - l / 2)); fond.setAttribute("y", r1(haut)); fond.setAttribute("width", r1(l));
    texte.setAttribute("x", r1(cx)); texte.setAttribute("y", r1(haut + 18.5));
  };
  svg.onpointermove = montrer;
  svg.onpointerdown = montrer;
  svg.onpointerleave = () => bulle.setAttribute("visibility", "hidden");
}

function poser(svg, c, points, genre, reperes, avecBarres = true) {
  const g = creer("g");
  for (const p of points) {
    const px = c.X(p.x), py = c.Y(p.y);
    if (!fini(px) || !fini(py)) continue;                 // valeur négative ou nulle sur une échelle log
    if (avecBarres) { const b = barres(c, p, genre); if (b) g.append(b); }
    const forme = FORMES[genre](px, py);
    const quoi = `${Number.isInteger(p.i) ? `Ligne ${p.i + 1} : ` : ""}${etiqueter(Number(p.x.toPrecision(5)))} ; ${etiqueter(Number(p.y.toPrecision(4)))}`;
    forme.append(Object.assign(creer("title"), { textContent: `${quoi}${genre === "mesure" ? "" : genre === "exclu" ? " (exclu)" : " (à vérifier)"}` }));
    g.append(forme);
    reperes.push({ px, py, texte: quoi });
  }
  svg.append(g);
}

// ---------- Fonctions du contrat ----------

export function dessiner(svg, options) {
  const { points = [], exclus = [], suspects = [], ajustement = null, series = [], logX = false, logY = false } = options;
  const mesures = [...points, ...exclus];
  const lignes = series.slice(0, 3);
  const avecLegende = lignes.length > 1 || (lignes.length > 0 && mesures.length > 0);   // au-dessus du cadre
  const xs = [], ys = [];
  for (const p of mesures) {
    xs.push(p.x, p.x - (p.ux || 0), p.x + (p.ux || 0));
    ys.push(p.y, p.y - (p.uy || 0), p.y + (p.uy || 0));
  }
  for (const s of lignes) for (const p of s.points) if (fini(p.y)) { xs.push(p.x); ys.push(p.y); }
  // Une barre d'erreur qui descend sous zéro ne doit pas étirer une échelle log.
  const c = cadre(svg, 400, logX ? xs.filter((x) => x > 0) : xs, logY ? mesures.map((p) => p.y).concat(lignes.flatMap((s) => s.points.map((p) => p.y))) : ys, { ...options, logX, logY, legende: avecLegende }, () => dessiner(svg, options));
  const courbes = creer("g");
  if (ajustement?.ok !== false && ajustement?.modele && MODELES[ajustement.modele]) {
    const { f } = MODELES[ajustement.modele], p = ajustement.parametres.map((q) => q.valeur);
    const trace = Array.from({ length: 241 }, (_, k) => { const x = c.ex.depuis(k / 240); return { x, y: f(x, p) }; });
    courbes.append(creer("path", { class: "g-courbe", d: chemin(c, trace) }));
  }
  lignes.forEach((s, k) => courbes.append(creer("path", { class: `g-courbe g-serie-${k + 1}`, d: chemin(c, alleger(s.points, c)) })));
  svg.append(courbes);
  if (avecLegende) {
    let x = c.g;
    lignes.forEach((s, k) => {
      const nom = String(s.nom ?? "").slice(0, 18);
      svg.append(creer("path", { class: `g-courbe g-serie-${k + 1}`, d: `M${r1(x)} ${c.h - 18}h26` }), c.txt(x + 32, c.h - 13, nom));
      x += 48 + nom.length * 8;
    });
  }
  const douteux = new Set(suspects.map((s) => s.i)), reperes = [];
  poser(svg, c, exclus, "exclu", reperes);
  poser(svg, c, points.filter((p) => !douteux.has(p.i)), "mesure", reperes);
  poser(svg, c, points.filter((p) => douteux.has(p.i)), "suspect", reperes);
  infobulle(svg, c, reperes);
}

/** Courbes simulées très denses : garde le minimum et le maximum de chaque colonne de pixels, donc aucun pic perdu. */
function alleger(points, c) {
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
  infobulle(svg, c, reperes);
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
