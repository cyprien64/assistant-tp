// Écran et événements du Labo. La simulation est dans circuit.js et simulateur.js, les mesures dans instruments.js, le dessin dans schema.js.
import { superposer, MONTAGES, PARAMS_DEFAUT, bornesDe, surFil, lireValeur, ecrireValeur, reglageTemps, reglageBode, voieDe, serieE } from "./circuit.js";
import { creerSimulateur } from "./simulateur.js";
import { mesurerSignal, dephasage, mesurerBode, lireCourbe, calibreAuto, calibreVoisin } from "./instruments.js";
import { PAS, ajusterVue, zoomerVue, deplacerVue, dessinerSchema, actualiserValeurs, composantSous } from "./schema.js";
import { calculerTableau } from "./calcul.js";
import { dessiner, actualiser, versPNG } from "./graphique.js";
import * as stockage from "./stockage.js";
import { onglets, repliable, feuille, grandEcran, surBascule } from "./coquille.js";
import { T, L, COMPOSANTS, FORMES, OUTILS, LIMITES } from "./textes.js";
import { $, el, ecrireNombre, choisirDans, alerter, confirmer, telecharger, nomFichier, nouvelId, retarder, enFile } from "./outils-ui.js";

const CLE_DERNIER = "assistant-tp:montage";
const NS = "http://www.w3.org/2000/svg";
const ANALYSE_DEFAUT = { type: "temporelle", duree: 0.005, pas: 0.00001, fMin: 10, fMax: 100000, pointsParDecade: 40 };
const svg = $("svg-schema");

let montage = null;
let selection = null;
let outil = "choisir";        // choisir, fil, sonde, ou poser:<type>
let departFil = null;
let geste = null;
let passe = [], futur = [];   // annuler et rétablir
let resultat = {};            // dernier résultat du simulateur : { repos, temporelle, frequentielle }
let fautifs = [];
let tps = [];
let pret = false;
let onglet = "temporelle";
let enGlissiere = false;      // la durée automatique attend la fin du geste, pour que l'on voie la courbe bouger
let calibreY = { valeur: 1, fixe: false };   // volts par division
let zones = { temps: {}, bode: null };   // parties visibles des graphiques, après un zoom
let curseurs = { temps: null, bode: null };
let sondeLue = null;          // courbe mesurée dans l'onglet Bode
let surSchema = false;        // tensions et courants au repos écrits sur le schéma

// ---------- Enregistrement ----------

let aEnregistrer = false;
const programmer = retarder(() => enregistrerMaintenant(), 400);

function aSauver() {
  aEnregistrer = true;
  $("labo-etat").textContent = T.enregistrement;
  programmer();
}

const enregistrerMaintenant = enFile(async () => {
  programmer.annuler();
  if (!montage || !aEnregistrer) return;
  aEnregistrer = false;
  const doc = montage;
  try {
    try {
      doc.modifieLe = await stockage.enregistrer(doc);
    } catch (e) {
      if (e?.name !== "Conflit") throw e;   // modifié dans un autre onglet : garde les deux versions
      doc.id = nouvelId("montage");
      doc.titre = `${doc.titre || L.sansTitre}${T.suffixeCopie}`;
      delete doc.modifieLe;
      doc.modifieLe = await stockage.enregistrer(doc);
      if (doc === montage) $("labo-nom").value = doc.titre;
      alerter(T.conflit(doc.titre), "attention");
    }
    try { localStorage.setItem(CLE_DERNIER, montage.id); } catch { /* navigation privée */ }
    if (!aEnregistrer) $("labo-etat").textContent = T.enregistre;
  } catch {
    aEnregistrer = true;
    $("labo-etat").textContent = T.echecEnregistrement;
  }
});
addEventListener("pagehide", enregistrerMaintenant);
addEventListener("hashchange", enregistrerMaintenant);
document.addEventListener("visibilitychange", () => { if (document.hidden) enregistrerMaintenant(); });

// ---------- Ouverture ----------

let poserHauteur, ouvrirOnglet;

export async function ouvrir(id, modele) {
  if (!pret) { preparer(); pret = true; }
  $("labo-etat").textContent = "";
  tps = (await stockage.lister().catch(() => [])).filter((x) => x.genre !== "montage");
  if (modele) { await enregistrerMaintenant(); installer(depuisModele(modele)); }
  else if (id || !montage) {
    let dernier = id;
    try { dernier ??= localStorage.getItem(CLE_DERNIER); } catch { /* navigation privée */ }
    const lu = dernier ? await stockage.charger(dernier).catch(() => null) : null;
    installer(lu ?? depuisModele("rc-passe-bas"));
  } else {
    recentrer();
    afficherInstrument();   // les mesures ont pu changer dans l'Assistant
  }
}

function depuisModele(id) {
  const m = MONTAGES.find((x) => x.id === id)?.montage
    ?? { version: 1, genre: "montage", titre: L.copie, composants: [], fils: [], sondes: [], analyse: {}, mesures: null };
  const copie = structuredClone(m);
  return { ...copie, id: nouvelId("montage"), analyse: { ...ANALYSE_DEFAUT, ...copie.analyse, autoTemps: 1, autoBode: 1 } };
}

function installer(m) {
  montage = m;
  montage.analyse = { ...ANALYSE_DEFAUT, ...montage.analyse };
  // Sur Mac, un composant réglable est déjà choisi. Sur iPhone, les glissières sont dans la feuille.
  selection = grandEcran() ? montage.composants.find((c) => PRINCIPAL[c.type])?.id ?? null : null;
  passe = []; futur = []; departFil = null; outil = "choisir"; resultat = {}; fautifs = [];
  curseurs = { temps: null, bode: null }; zones = { temps: {}, bode: null }; sondeLue = null; calibreY = { valeur: 1, fixe: false };
  $("labo-nom").value = montage.titre ?? "";
  reglerAuto();
  vueManuelle = false;
  rafraichir();
  recentrer();
  ouvrirOnglet(["temporelle", "frequentielle", "repos"].includes(montage.analyse.type) ? montage.analyse.type : "temporelle", true);
}

function icone(id, fichier = "composants") {
  const s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
  s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", `icons/${fichier}.svg#${id}`);
  s.append(u);
  return s;
}

function preparer() {
  $("labo-outils").replaceChildren(
    el("button", { type: "button", classe: "bouton", id: "labo-ajouter", "aria-expanded": "false", "aria-controls": "labo-composants", onclick: () => montrerPalette($("labo-ajouter").getAttribute("aria-expanded") !== "true") }, icone("plus", "interface"), el("span", {}, L.ajouter)),
    ...OUTILS.map(([id, nom]) => el("button", { type: "button", classe: "bouton", "data-outil": id, onclick: () => { if (performance.now() - finPose > 80) actionner(id); }, onpointerdown: id === "sonde" ? (ev) => prendre(ev, "sonde") : null }, icone(id === "sonde" ? "sonde" : `outil-${id}`), el("span", {}, nom))));
  $("labo-composants").replaceChildren(...Object.entries(COMPOSANTS).map(([type, c]) => el("button", {
    type: "button", classe: "touche", "data-outil": `poser:${type}`, title: c.nom,
    onclick: () => { if (performance.now() - finPose > 80) actionner(`poser:${type}`); },
    onpointerdown: (ev) => prendre(ev, type),
  }, icone(type === "sourceTension" ? "sourceTension-sinus" : type), el("span", {}, c.court ?? c.nom))));
  for (const id of ["annuler", "retablir"]) document.querySelector(`[data-outil="${id}"]`).onclick = () => actionner(id);
  $("labo-limites").replaceChildren(...LIMITES.map((t) => el("li", {}, t)));
  const instruments = $("panneau-instruments");
  poserHauteur = feuille(instruments, () => { recentrer(true); redessinerCourbes(); });
  repliable(instruments, () => { recentrer(true); redessinerCourbes(); });
  ouvrirOnglet = onglets($("labo-onglets"), (id) => {
    onglet = id;
    if (id !== "mesures" && montage.analyse.type !== id) { montage.analyse.type = id; if (montage.modifieLe) aSauver(); }
    afficherInstrument();
    simuler();
  });
  // Toucher un onglet de la feuille repliée la relève : on veut voir l'instrument.
  $("labo-onglets").addEventListener("click", () => {
    if (grandEcran() || instruments.dataset.hauteur !== "poignee") return;
    montrerPalette(false);
    if (instruments.dataset.hauteur === "poignee") poserHauteur("mi");
  });
  new ResizeObserver(() => recentrer(true)).observe(svg);
  placerMessages();
  surBascule(() => { montrerPalette(false); placerMessages(); recentrer(); });
  document.addEventListener("themechange", () => afficherInstrument());
}

/** Les messages sont sur le schéma ; sur téléphone, dans la feuille, pour ne pas cacher un petit montage. */
function placerMessages() {
  if (grandEcran()) document.querySelector(".labo-annonces").prepend($("labo-messages"));
  else $("instrument-vide").before($("labo-messages"));
}

let hauteurAvant = null;
function montrerPalette(ouverte) {
  $("labo-ajouter").setAttribute("aria-expanded", String(ouverte));
  document.querySelector(".palette").dataset.ouverte = String(ouverte);
  if (grandEcran() || !montage) return;
  // Sur téléphone, les instruments se replient le temps de construire, puis reviennent.
  if (ouverte && !hauteurAvant) { hauteurAvant = $("panneau-instruments").dataset.hauteur; poserHauteur("poignee"); }
  else if (!ouverte && hauteurAvant) {
    if (vueManuelle === "pose") vueManuelle = false;   // construction finie : tout le montage revient à l'écran
    const h = hauteurAvant; hauteurAvant = null; if ($("panneau-instruments").dataset.hauteur === "poignee") poserHauteur(h); }
}

// ---------- Montages enregistrés et modèles ----------

function vignette(m, titre, action, note = "") {
  const dessin = document.createElementNS(NS, "svg");
  dessin.setAttribute("aria-hidden", "true");
  if (m.composants.length) dessinerSchema(dessin, m, { vignette: true });
  return el("button", { type: "button", classe: "vignette", onclick: action }, dessin, el("span", { classe: "vignette-titre" }, titre), note ? el("small", {}, note) : null);
}

$("labo-montages").onclick = async () => {
  await enregistrerMaintenant();
  const liste = (await stockage.lister().catch(() => [])).filter((x) => x.genre === "montage");
  const ouvrirIci = (m) => async () => { $("dialogue-montages").close(); await enregistrerMaintenant(); installer(m()); };
  $("galerie-modeles").replaceChildren(
    vignette({ composants: [] }, L.montageVide, ouvrirIci(() => depuisModele("vide"))),
    ...MONTAGES.map((m) => vignette(m.montage, m.titre, ouvrirIci(() => depuisModele(m.id)))));
  $("montages-vide").hidden = liste.length > 0;
  $("galerie-montages").replaceChildren(...liste.map((m) => vignette(m, m.titre || L.sansTitre, ouvrirIci(() => m))));
  $("labo-supprimer-montage").hidden = !liste.some((m) => m.id === montage.id);
  $("dialogue-montages").showModal();
  $("dialogue-montages").scrollTop = 0;
};
$("montages-fermer").onclick = () => $("dialogue-montages").close();
$("labo-nom").oninput = (ev) => { montage.titre = ev.target.value; aSauver(); };
$("labo-exporter").onclick = () => telecharger(stockage.exporterJSON(montage), nomFichier(montage.titre || "montage", "json"), "application/json");
$("labo-dupliquer").onclick = async () => {
  $("dialogue-montages").close();
  await enregistrerMaintenant();
  const copie = structuredClone(montage);
  delete copie.modifieLe;
  installer({ ...copie, id: nouvelId("montage"), titre: `${montage.titre || L.sansTitre}${L.suffixeCopie}` });
  aSauver();
};
$("labo-image").onclick = async () => {
  const dessin = document.createElementNS(NS, "svg");
  dessinerSchema(dessin, montage);
  dessin.querySelector(".s-grille")?.remove();
  await enregistrerImage(dessin, "schema");
};
async function enregistrerImage(dessin, suffixe) {
  try { telecharger(await versPNG(dessin), nomFichier(`${montage.titre || "montage"} ${suffixe}`, "png")); }
  catch { alerter(L.imageRatee); }
}
$("labo-supprimer-montage").onclick = async () => {
  if (!await confirmer(L.supprimerMontage(montage.titre || L.sansTitre), T.supprimer)) return;
  $("dialogue-montages").close();
  programmer.annuler();
  aEnregistrer = false;
  await stockage.supprimer(montage.id);
  installer(depuisModele("vide"));
};

// ---------- Vue du schéma ----------

let vue = { x: 0, y: 0, largeur: 24, hauteur: 16 };   // en pas de grille
let vueManuelle = false;

/** Zone du schéma qui n'est pas couverte par les panneaux, en pixels depuis le coin du schéma. */
function zoneLibre() {
  const r = svg.getBoundingClientRect(), i = $("panneau-instruments").getBoundingClientRect();
  const p = document.querySelector(".palette").getBoundingClientRect(), t = document.querySelector(".labo-tete").getBoundingClientRect();
  if (grandEcran()) {
    const replie = $("panneau-instruments").dataset.replie === "true";
    return { gauche: p.right - r.left + 8, haut: t.bottom - r.top + 8, droite: (replie ? r.right - 24 : i.left - 8) - r.left, bas: r.height - 24 };
  }
  const couvert = { poignee: 88, mi: r.height * 0.5, plein: r.height * 0.5 }[$("panneau-instruments").dataset.hauteur] ?? 0;   // hauteur d'arrivée, pas celle de l'animation
  const haut = $("panneau-choix").hidden ? p : $("panneau-choix").getBoundingClientRect();   // le composant choisi prend la place de la palette
  return { gauche: 8, haut: haut.bottom - r.top + 4, droite: r.width - 8, bas: r.height - couvert - 8 };
}

/** Montre tout le montage dans la zone libre. doux : garde la vue choisie par l'utilisateur, à la même échelle. */
function recentrer(doux = false) {
  const r = svg.getBoundingClientRect();
  if (!montage || !r.width) return;
  if (doux && vueManuelle) {
    const e = vue.largeur / (recentrer.largeur || r.width);
    vue = { ...vue, largeur: r.width * e, hauteur: r.height * e };
  } else {
    vueManuelle = false;
    const z = zoneLibre(), l = Math.max(80, z.droite - z.gauche), h = Math.max(80, z.bas - z.haut);
    const cadre = montage.composants.length ? ajusterVue(montage, l / h) : { x: 0, y: 0, largeur: 18, hauteur: 18 * h / l };
    const e = Math.max(cadre.largeur / l, 1 / 46), cx = cadre.x + cadre.largeur / 2, cy = cadre.y + cadre.hauteur / 2;   // 46 px par pas au plus
    vue = { x: cx - (z.gauche + l / 2) * e, y: cy - (z.haut + h / 2) * e, largeur: r.width * e, hauteur: r.height * e };
  }
  recentrer.largeur = r.width;
  tracerSchema();
}

/** facteur > 1 : grossir, en gardant le point (x, y) de la grille à sa place. */
function zoomer(facteur, x, y) {
  vue = zoomerVue(vue, Math.max(vue.largeur / 160, Math.min(vue.largeur / 6, facteur)), x, y);
  vueManuelle = true;
  tracerSchema();
}
const zoomerAuCentre = (f) => { const z = zoneLibre(), e = vue.largeur / svg.getBoundingClientRect().width; zoomer(f, vue.x + (z.gauche + z.droite) / 2 * e, vue.y + (z.haut + z.bas) / 2 * e); };
$("vue-plus").onclick = () => zoomerAuCentre(1.25);
$("vue-moins").onclick = () => zoomerAuCentre(0.8);
$("vue-centrer").onclick = () => recentrer();

svg.addEventListener("wheel", (ev) => {
  ev.preventDefault();
  const e = vue.largeur / svg.getBoundingClientRect().width, p = versGrille(ev), k = ev.deltaMode === 1 ? 16 : 1;
  // Pavé tactile : pincer zoome (ctrlKey), glisser à deux doigts déplace. Molette de souris : zoom.
  if (ev.ctrlKey || (ev.deltaX === 0 && Math.abs(ev.deltaY * k) >= 100)) { zoomer(Math.exp(-Math.max(-0.3, Math.min(0.3, ev.deltaY * k * (ev.ctrlKey ? 0.01 : 0.002)))), p.x, p.y); return; }
  vue = deplacerVue(vue, ev.deltaX * k * e, ev.deltaY * k * e);
  vueManuelle = true;
  tracerSchema();
}, { passive: false });

// ---------- Modifications ----------

const instantane = () => JSON.stringify({ composants: montage.composants, fils: montage.fils, sondes: montage.sondes });

/** À appeler avant chaque changement du schéma. */
function memoriser(etat = instantane()) {
  if (passe.at(-1) !== etat) passe.push(etat);
  if (passe.length > 100) passe.shift();
  futur = [];
}

function change() {
  reglerAuto();
  rafraichir();
  simuler();
  aSauver();
}

function voyager(depuis, vers) {
  if (!depuis.length) return;
  vers.push(instantane());
  Object.assign(montage, JSON.parse(depuis.pop()));
  if (!composant(selection) && !sondeDe(selection)) selection = null;
  change();
}

function actionner(id) {
  departFil = null;
  if (id === "annuler") return voyager(passe, futur);
  if (id === "retablir") return voyager(futur, passe);
  outil = outil === id ? "choisir" : id;
  if (outil !== "choisir") selection = null;
  if (!grandEcran()) montrerPalette(false);
  rafraichir();
}

const composant = (id) => montage.composants.find((c) => c.id === id);
const sondeDe = (id) => montage.sondes.find((s) => s.id === id);

/** Déplace ou tourne un composant ; les fils et les sondes posés sur ses bornes le suivent. */
function transformer(c, nouveau) {
  couperAuxPoints(c);
  const avant = bornesDe(c);
  const autres = montage.composants.filter((x) => x !== c).flatMap(bornesDe);
  Object.assign(c, nouveau);
  const apres = bornesDe(c);
  const cible = (x, y) => {
    const k = avant.findIndex((b) => b.x === x && b.y === y);
    return k < 0 || autres.some((b) => b.x === x && b.y === y) ? null : apres[k];
  };
  for (const f of montage.fils) {
    const a = cible(f.x1, f.y1), b = cible(f.x2, f.y2);
    if (a) { f.x1 = a.x; f.y1 = a.y; }
    if (b) { f.x2 = b.x; f.y2 = b.y; }
  }
  for (const s of montage.sondes) { const a = cible(s.x, s.y); if (a) { s.x = a.x; s.y = a.y; } }
  montage.fils = montage.fils.filter((f) => f.x1 !== f.x2 || f.y1 !== f.y2);
}

function tournerChoix() {
  const c = composant(selection);
  if (!c) return;
  memoriser();
  transformer(c, { rotation: ((c.rotation || 0) + 90) % 360 });
  redresser(c);
  change();
}

function effacerChoix() {
  if (!selection) return;
  memoriser();
  if (selection.startsWith("fil:")) montage.fils.splice(Number(selection.slice(4)), 1);
  else {
    montage.composants = montage.composants.filter((c) => c.id !== selection);
    montage.sondes = montage.sondes.filter((s) => s.id !== selection);
  }
  selection = null;
  change();
}

function dupliquerChoix() {
  const c = composant(selection);
  if (!c) return;
  let { x, y } = c;
  do { y += 5; } while (montage.composants.some((o) => Math.abs(o.x - x) < 4 && Math.abs(o.y - y) < 3));
  memoriser();
  const id = idLibre(COMPOSANTS[c.type].prefixe);
  montage.composants.push({ ...structuredClone(c), id, x, y });
  selection = id;
  change();
}

function idLibre(prefixe) {
  const pris = new Set([...montage.composants, ...montage.sondes].map((c) => c.id));
  let n = 1;
  while (pris.has(prefixe + n)) n++;
  return prefixe + n;
}

const boutsLibres = () => [...montage.composants.flatMap(bornesDe), ...montage.fils.flatMap((f) => [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }])];

/** Place un composant ; une borne à moins d'un pas d'une autre s'y accroche, ce qui évite un fil. */
function poser(type, px, py) {
  const c = { id: idLibre(COMPOSANTS[type].prefixe), type, x: Math.round(px), y: Math.round(py), rotation: type.startsWith("source") ? 90 : 0, params: { ...PARAMS_DEFAUT[type] } };
  let mieux = null, dmin = 1.3;
  const cibles = boutsLibres();
  for (const b of bornesDe(c)) for (const q of cibles) {
    const d = Math.hypot(b.x + px - c.x - q.x, b.y + py - c.y - q.y);
    if (d < dmin) { dmin = d; mieux = { x: q.x - b.x, y: q.y - b.y }; }
  }
  if (mieux) { c.x += mieux.x; c.y += mieux.y; }
  vueManuelle ||= "pose";   // la grille ne bouge pas pendant qu'on construit
  memoriser();
  montage.composants.push(c);
  selection = grandEcran() ? c.id : null;   // sur téléphone, la palette reste là pour le composant suivant
  outil = "choisir";
  change();
}

/** Nom proposé selon la place : Ue à la borne + d'une source, Us à la sortie d'un AOP ou ailleurs. */
function nomPropose(p) {
  const pris = new Set(montage.sondes.map((s) => s.nom));
  const entree = montage.composants.some((c) => c.type === "sourceTension" && bornesDe(c)[0].x === p.x && bornesDe(c)[0].y === p.y);
  const base = entree ? "Ue" : "Us";
  if (!pris.has(base)) return base;
  let n = 2;
  while (pris.has(base + n)) n++;
  return base + n;
}

function poserSonde(p, choisir = true) {
  memoriser();
  const id = idLibre("S");
  montage.sondes.push({ id, nom: nomPropose(p), x: p.x, y: p.y });
  selection = choisir ? id : null;
  outil = "choisir";
  change();
}

/** Points de grille occupés par un composant, bornes comprises : un fil ne doit pas passer dessus. */
function emprise(c) {
  const b = bornesDe(c), xs = b.map((p) => p.x), ys = b.map((p) => p.y), l = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let y = Math.min(...ys); y <= Math.max(...ys); y++) l.push({ x, y });
  return l;
}

/** Trajet en angle droit, le plus court parmi ceux qui touchent le moins d'autres bornes, composants ou fils. */
export function trajet(a, b, bornes = [], fils = [], sansContact = false) {
  const extremite = (p) => (p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y);
  const bouts = [...bornes, ...fils.flatMap((f) => [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }])].filter((p) => !extremite(p));
  const essai = (...coudes) => {
    const l = [a, ...coudes, b], segments = [];
    for (let k = 1; k < l.length; k++) if (l[k].x !== l[k - 1].x || l[k].y !== l[k - 1].y) segments.push({ x1: l[k - 1].x, y1: l[k - 1].y, x2: l[k].x, y2: l[k].y });
    const contacts = bouts.filter((p) => segments.some((s) => surFil(s, p.x, p.y))).length
      + coudes.filter((p) => !extremite(p) && fils.some((f) => surFil(f, p.x, p.y))).length;
    const longueur = segments.reduce((n, s) => n + Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1), 0);
    return { segments, contacts, prix: contacts * 1000 + longueur + segments.length / 10 };
  };
  const essais = [essai({ x: b.x, y: a.y }), essai({ x: a.x, y: b.y })];   // un seul coude d'abord
  if (essais.every((e) => e.contacts)) {   // sinon deux coudes, au besoin en contournant de 3 pas au plus
    for (let x = Math.min(a.x, b.x) - 3; x <= Math.max(a.x, b.x) + 3; x++) essais.push(essai({ x, y: a.y }, { x, y: b.y }));
    for (let y = Math.min(a.y, b.y) - 3; y <= Math.max(a.y, b.y) + 3; y++) essais.push(essai({ x: a.x, y }, { x: b.x, y }));
  }
  const mieux = essais.reduce((m, e) => (e.prix < m.prix ? e : m));
  return sansContact && mieux.contacts ? null : mieux.segments;
}

const memePoint = (p, q) => p.x === q.x && p.y === q.y;
const boutsDe = (f) => [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }];

/** Coupe les fils accrochés à un composant là où une sonde, une borne ou un autre fil les touche : ces points restent en place. */
function couperAuxPoints(c) {
  const siennes = bornesDe(c);
  const points = [...montage.sondes, ...montage.composants.filter((o) => o !== c).flatMap(bornesDe), ...montage.fils.flatMap(boutsDe)];
  montage.fils = montage.fils.flatMap((f) => {
    const [a, b] = boutsDe(f);
    if (!siennes.some((p) => memePoint(p, a) || memePoint(p, b))) return [f];
    const d = (p) => Math.abs(p.x - a.x) + Math.abs(p.y - a.y);
    const l = [a, ...points.filter((p) => surFil(f, p.x, p.y) && !memePoint(p, a) && !memePoint(p, b)).sort((p, q) => d(p) - d(q)), b];
    return l.slice(1).map((p, k) => ({ x1: l[k].x, y1: l[k].y, x2: p.x, y2: p.y })).filter((s) => s.x1 !== s.x2 || s.y1 !== s.y2);
  });
}

/** Retrace à angle droit les liaisons du composant déplacé, de sa borne jusqu'à la prochaine borne, sonde ou jonction. */
function redresser(c) {
  if (!c) return;
  const fixes = [...montage.sondes, ...montage.composants.flatMap(bornesDe)], liaisons = [];
  let fils = montage.fils;
  for (const borne of bornesDe(c)) {
    for (;;) {
      const chemin = [];
      let bout = borne;
      for (;;) {
        const suivants = fils.filter((f) => !chemin.includes(f) && boutsDe(f).some((p) => memePoint(p, bout)));
        if (chemin.length && (suivants.length !== 1 || fixes.some((p) => memePoint(p, bout)) || fils.some((f) => !chemin.includes(f) && f !== suivants[0] && surFil(f, bout.x, bout.y)))) break;
        if (!suivants.length) break;
        const [p, q] = boutsDe(suivants[0]);
        chemin.push(suivants[0]);
        bout = memePoint(p, bout) ? q : p;
      }
      if (!chemin.length) break;
      fils = fils.filter((f) => !chemin.includes(f));
      if (!memePoint(borne, bout)) liaisons.push({ a: bout, b: borne, chemin });
    }
  }
  const obstacles = montage.composants.flatMap(emprise);
  for (const { a, b, chemin } of liaisons) fils = [...fils, ...(trajet(a, b, obstacles, fils, true) ?? chemin)];
  montage.fils = fils;
}
console.assert(trajet({ x: 0, y: 0 }, { x: 4, y: 0 }).length === 1, "trajet droit");
console.assert(trajet({ x: 0, y: 0 }, { x: 4, y: 3 }, [{ x: 2, y: 0 }])[0].x2 === 0, "trajet qui évite une borne");
console.assert(trajet({ x: 0, y: 0 }, { x: 4, y: 0 }, [{ x: 2, y: 0 }]).length === 3, "trajet qui contourne");

function relier(a, b) {
  if (a.x === b.x && a.y === b.y) return false;
  memoriser();
  montage.fils.push(...trajet(a, b, montage.composants.flatMap(emprise), montage.fils));
  departFil = null;
  change();
  return true;
}

// ---------- Doigt, souris et clavier ----------

function versGrille(ev) {
  const r = svg.getBoundingClientRect();
  return { x: vue.x + (ev.clientX - r.left) / r.width * vue.largeur, y: vue.y + (ev.clientY - r.top) / r.height * vue.hauteur };
}

/** Borne ou bout de fil le plus proche, sinon point de grille : un doigt n'a pas besoin d'être précis. */
function accrocher(p) {
  const bouts = [...montage.composants.flatMap(bornesDe), ...montage.fils.flatMap((f) => [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }])];
  let mieux = null, dmin = 1.2;
  for (const b of bouts) { const d = Math.hypot(b.x - p.x, b.y - p.y); if (d < dmin) { dmin = d; mieux = b; } }
  return mieux ? { x: mieux.x, y: mieux.y } : { x: Math.round(p.x), y: Math.round(p.y) };
}

// Un doigt choisit, déplace, relie ou fait glisser la grille ; deux doigts zooment.
svg.style.touchAction = "none";
const doigts = new Map();
let pince = null, dernierToucher = { id: null, t: 0 };

function borneSous(p, large) {
  let mieux = null, dmin = large ? 0.9 : 0.6;
  for (const b of boutsLibres()) { const d = Math.hypot(b.x - p.x, b.y - p.y); if (d < dmin) { dmin = d; mieux = { x: b.x, y: b.y }; } }
  return mieux;
}

svg.addEventListener("pointerdown", (ev) => {
  if (ev.button > 1) return;
  doigts.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });
  if (doigts.size === 2) {
    abandonnerGeste();
    const [a, b] = [...doigts.values()];
    pince = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), p: versGrille({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }), largeur: vue.largeur };
    return;
  }
  if (doigts.size > 2 || geste) return;
  svg.setPointerCapture(ev.pointerId);
  if (document.activeElement !== svg) svg.focus({ preventScroll: true });
  const p = versGrille(ev), base = { pointeur: ev.pointerId, p, ex: ev.clientX, ey: ev.clientY, vue: { ...vue }, bouge: false };
  const id = composantSous(montage, p.x, p.y);
  if (ev.button === 1 || (outil !== "choisir" && outil !== "fil")) { geste = { ...base, type: "grille" }; return; }
  if (outil === "fil") { geste = { ...base, type: "fil", depart: departFil ?? accrocher(p), garde: true, id }; montrerFil(p); return; }
  const borne = borneSous(p, ev.pointerType === "touch" && !id);
  const dejaChoisi = id && id === selection && !id.startsWith("fil:");
  if (id?.startsWith("fil:") || (borne && !(dejaChoisi && sondeDe(id)))) { geste = { ...base, type: "fil", depart: borne ?? accrocher(p), id: id ?? montage.composants.find((c) => bornesDe(c).some((b) => b.x === borne.x && b.y === borne.y))?.id ?? null }; return; }
  if (id) { geste = { ...base, type: "objet", id, avant: selection, etat: instantane(), x: (composant(id) ?? sondeDe(id)).x, y: (composant(id) ?? sondeDe(id)).y }; return; }
  geste = { ...base, type: "grille" };
});

/** Rend l'état d'avant le geste, sans rien enregistrer ni ajouter à l'historique. */
function abandonnerGeste() {
  if (!geste) return;
  const g = geste;
  geste = null;
  if (g.type === "objet" && g.bouge) { Object.assign(montage, JSON.parse(g.etat)); selection = g.avant; }
  rafraichir();
}

svg.addEventListener("pointermove", (ev) => {
  if (doigts.has(ev.pointerId)) doigts.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });
  if (pince && doigts.size === 2) {
    const [a, b] = [...doigts.values()], r = svg.getBoundingClientRect();
    const largeur = Math.max(6, Math.min(160, pince.largeur * pince.d / Math.max(10, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)))), e = largeur / r.width;
    vue = { x: pince.p.x - ((a.clientX + b.clientX) / 2 - r.left) * e, y: pince.p.y - ((a.clientY + b.clientY) / 2 - r.top) * e, largeur, hauteur: r.height * e };
    vueManuelle = true;
    tracerSchema();
    return;
  }
  if (!geste || ev.pointerId !== geste.pointeur) return;
  const dx = ev.clientX - geste.ex, dy = ev.clientY - geste.ey;
  if (!geste.bouge && Math.hypot(dx, dy) < (ev.pointerType === "touch" ? 8 : 4)) return;
  geste.bouge = true;
  if (geste.type === "grille") {
    const e = geste.vue.largeur / svg.getBoundingClientRect().width;
    vue = deplacerVue(geste.vue, -dx * e, -dy * e);
    vueManuelle = true;
    tracerSchema();
    return;
  }
  const p = versGrille(ev);
  if (geste.type === "fil") { montrerFil(p); return; }
  const x = geste.x + Math.round(p.x - geste.p.x), y = geste.y + Math.round(p.y - geste.p.y);
  const objet = composant(geste.id) ?? sondeDe(geste.id);
  if (x === objet.x && y === objet.y) return;
  // Repart de l'état initial : passer sur une autre borne pendant le trajet n'accroche rien.
  Object.assign(montage, JSON.parse(geste.etat));
  selection = geste.id;
  if (composant(geste.id)) transformer(composant(geste.id), { x, y }); else Object.assign(sondeDe(geste.id), { x, y });
  tracerSchema();
});

/** Trait provisoire entre la borne de départ et le doigt. */
function montrerFil(p) {
  tracerSchema();
  const but = accrocher(p), d = geste.depart;
  const trace = trajet(d, but, montage.composants.flatMap(emprise), montage.fils).map((s) => `M${s.x1 * PAS} ${s.y1 * PAS}L${s.x2 * PAS} ${s.y2 * PAS}`).join("");
  const poserForme = (nom, attributs) => { const e = document.createElementNS(NS, nom); for (const [k, v] of Object.entries(attributs)) e.setAttribute(k, v); svg.append(e); };
  if (trace) poserForme("path", { class: "s-fil s-selection", d: trace });
  for (const q of [d, but]) poserForme("circle", { class: "s-noeud s-selection", cx: q.x * PAS, cy: q.y * PAS, r: 7 });
}

function finirGeste(ev) {
  doigts.delete(ev.pointerId);
  if (pince) { if (!doigts.size) pince = null; return; }
  if (!geste || ev.pointerId !== geste.pointeur) return;
  if (ev.type === "pointercancel") { abandonnerGeste(); return; }
  const g = geste, p = versGrille(ev);
  geste = null;
  if (g.type === "objet" && g.bouge) { memoriser(g.etat); redresser(composant(g.id)); change(); return; }
  if (g.type === "fil") {
    if (g.bouge && relier(g.depart, accrocher(p))) return;
    if (g.garde) { if (!departFil) departFil = g.depart; else if (!relier(departFil, accrocher(p))) departFil = null; rafraichir(); return; }
  }
  if (g.bouge) { rafraichir(); return; }
  if (outil === "sonde") { poserSonde(accrocher(p)); return; }
  if (outil.startsWith("poser:")) { poser(outil.slice(6), p.x, p.y); return; }
  const id = g.id ?? null, double = id && id === dernierToucher.id && ev.timeStamp - dernierToucher.t < 350;
  dernierToucher = { id: double ? null : id, t: ev.timeStamp };
  selection = id;
  if (double && composant(id)) tournerChoix(); else rafraichir();
}
svg.addEventListener("pointerup", finirGeste);
svg.addEventListener("pointercancel", finirGeste);

// Glisser depuis la palette. Un simple toucher choisit le composant, puis un toucher sur la grille le pose.
let finPose = -1e9;
function prendre(ev, type) {
  if (ev.button > 0 || !ev.isPrimary) return;
  const bouton = ev.currentTarget, x0 = ev.clientX, y0 = ev.clientY;
  let fantome = null;
  bouton.setPointerCapture(ev.pointerId);
  const suivre = (e) => {
    if (!fantome && Math.hypot(e.clientX - x0, e.clientY - y0) < 8) return;
    if (!fantome) { fantome = el("div", { classe: "fantome" }, icone(type === "sourceTension" ? "sourceTension-sinus" : type)); document.body.append(fantome); }
    fantome.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  };
  const lacher = (e) => {
    for (const [n, f] of ecoutes) bouton.removeEventListener(n, f);
    if (!fantome) return;
    fantome.remove();
    finPose = performance.now();
    if (e.type === "pointercancel" || document.elementFromPoint(e.clientX, e.clientY)?.closest("#svg-schema") !== svg) return;
    const p = versGrille(e);
    if (type === "sonde") poserSonde(accrocher(p), grandEcran()); else poser(type, p.x, p.y);
  };
  const ecoutes = [["pointermove", suivre], ["pointerup", lacher], ["pointercancel", lacher]];
  for (const [n, f] of ecoutes) bouton.addEventListener(n, f);
}

document.addEventListener("keydown", (ev) => {
  if ($("labo").hidden || document.querySelector("dialog[open]") || ev.target.closest("input, select, textarea, [role=tab]")) return;
  const cmd = ev.metaKey || ev.ctrlKey, touche = ev.key.toLowerCase();
  if (cmd && touche === "z") { ev.preventDefault(); actionner(ev.shiftKey ? "retablir" : "annuler"); return; }
  if (cmd || ev.altKey) return;
  const pas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
  const objet = composant(selection) ?? sondeDe(selection);
  if (pas && objet) {
    ev.preventDefault();
    memoriser();
    const but = { x: objet.x + pas[0], y: objet.y + pas[1] };
    if (objet.type) { transformer(objet, but); redresser(objet); } else Object.assign(objet, but);
    change();
  } else if (touche === "r") tournerChoix();
  else if (touche === "d") dupliquerChoix();
  else if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); effacerChoix(); }
  else if (ev.key === "Escape") { outil = "choisir"; departFil = null; selection = null; montrerPalette(false); rafraichir(); }
  else if (ev.key === "Enter" && ev.target === svg && outil.startsWith("poser:")) {
    ev.preventDefault();
    const z = zoneLibre(), e = vue.largeur / svg.getBoundingClientRect().width;
    let x = vue.x + (z.gauche + z.droite) / 2 * e, y = vue.y + (z.haut + z.bas) / 2 * e;
    while (montage.composants.some((c) => Math.abs(c.x - x) < 5 && Math.abs(c.y - y) < 4)) y += 5;
    poser(outil.slice(6), x, y);
  }
});

// ---------- Affichage du schéma et de l'élément choisi ----------

function tracerSchema() {
  dessinerSchema(svg, montage, { selection, erreurs: fautifs, vue, mesures: surSchema && resultat.repos?.ok ? resultat.repos : null });
  // Le quadrillage est un fond en CSS : il suit la vue par ces trois variables.
  const pas = svg.getBoundingClientRect().width / vue.largeur, plan = $("labo").style;
  plan.setProperty("--pas", `${pas}px`);
  plan.setProperty("--ox", `${-vue.x * pas}px`);
  plan.setProperty("--oy", `${-vue.y * pas}px`);
  if (departFil) {
    const c = document.createElementNS(NS, "circle");
    for (const [k, v] of Object.entries({ class: "s-noeud s-selection", cx: departFil.x * PAS, cy: departFil.y * PAS, r: 7 })) c.setAttribute(k, v);
    svg.append(c);
  }
}

function rafraichir() {
  tracerSchema();
  for (const b of document.querySelectorAll("[data-outil]")) {
    const id = b.dataset.outil;
    if (id === "annuler") b.disabled = !passe.length;
    else if (id === "retablir") b.disabled = !futur.length;
    else b.setAttribute("aria-pressed", String(id === outil));
  }
  const consigne = outil === "fil" ? (departFil ? L.consigneFil2 : L.consigneFil1)
    : outil === "sonde" ? L.consigneSonde
      : outil.startsWith("poser:") ? L.consignePoser(COMPOSANTS[outil.slice(6)].nom)
        : montage.composants.length ? "" : L.consigneVide;
  $("labo-consigne").textContent = consigne;
  $("labo-consigne").hidden = !consigne;
  afficherChoix();
  if (pret) afficherGlissieres();
}

let choixPour = null;
function afficherChoix(force = false) {
  const zone = $("panneau-choix"), cle = selection && `${montage.id}/${selection}`;
  // Ne reconstruit pas le panneau pendant une saisie : le clavier de l'iPhone se fermerait.
  if (!force && cle && cle === choixPour && zone.contains(document.activeElement) && document.activeElement.matches("input")) return;
  choixPour = cle;
  zone.hidden = !selection;
  if (selection) zone.replaceChildren(...contenuChoix());
  if (!grandEcran() && !geste) recentrer(true);   // le panneau couvre une partie du schéma
}

function contenuChoix() {
  const c = composant(selection), sonde = sondeDe(selection);
  const bouton = (nom, icon, action) => el("button", { type: "button", classe: "bouton-icone", title: nom, "aria-label": nom, onclick: action }, icone(...icon));
  const tete = el("div", { classe: "panneau-tete" },
    el("h2", {}, c ? `${c.id} · ${COMPOSANTS[c.type].court ?? COMPOSANTS[c.type].nom}` : sonde ? sonde.nom : L.fil),
    c ? bouton(L.tourner, ["outil-tourner"], tournerChoix) : null,
    c ? bouton(L.dupliquer, ["dupliquer", "interface"], dupliquerChoix) : null,
    bouton(L.effacer, ["outil-supprimer"], effacerChoix),
    bouton(L.fermer, ["fermer", "interface"], () => { selection = null; rafraichir(); }));
  const corps = el("div", { classe: "panneau-corps" });
  if (sonde) {
    corps.append(el("label", { classe: "champ" }, L.nomSonde, el("input", {
      type: "text", value: sonde.nom, maxLength: 18, autocomplete: "off",
      oninput: (ev) => { sonde.nom = ev.target.value.trim() || sonde.id; tete.firstChild.textContent = sonde.nom; tracerSchema(); simuler(); aSauver(); },
    })));
  } else if (c) {
    if (c.type === "masse") corps.append(el("p", { classe: "aide" }, L.masseAide));
    let { champs } = COMPOSANTS[c.type];
    if (c.type === "sourceTension") {
      corps.append(el("div", { classe: "segment", role: "group", "aria-label": L.forme }, FORMES.map(([forme, nom]) => el("button", {
        type: "button", "aria-pressed": String(c.params.forme === forme),
        onclick: () => {
          memoriser();
          c.params.forme = forme;
          if (forme === "continue") c.params.decalage = 0;
          change();
          afficherChoix(true);
        },
      }, nom))));
      if (c.params.forme === "continue") champs = champs.filter(([cle]) => cle === "amplitude");
    }
    corps.append(...champs.map((champ) => reglage(c.id, champ)));
  }
  return corps.childNodes.length ? [tete, corps] : [tete];
}

/** Bornes d'une glissière autour de la valeur : une décade de chaque côté, ou les limites prévues, élargies au besoin. */
export function etendueGlissiere(v, { genre, min, max }) {
  if (genre === "log") { const x = v > 0 ? v : 1; return { min: x / 10, max: x * 10 }; }
  if (genre === "signe") { const m = Math.max(max, Math.abs(v)); return { min: -m, max: m }; }
  return { min: Math.min(min, v), max: Math.max(max, v) };
}
console.assert(Math.abs(etendueGlissiere(1000, { genre: "log" }).max - 10000) < 1e-6 && etendueGlissiere(12, { genre: "lin", min: 0, max: 10 }).max === 12, "étendue de la glissière");

/** Réglage d'une valeur : saisie (4,7k, 100n…), valeurs normalisées voisines et glissière qui agit en direct. */
function reglage(id, [cle, nom, unite, g], court = false) {
  const lire = () => composant(id).params[cle];
  let e = etendueGlissiere(lire(), g), commence = false;
  const pos = (v) => (g.genre === "log" ? Math.log(Math.max(v, 1e-30) / e.min) / Math.log(e.max / e.min) : (v - e.min) / (e.max - e.min)) * 1000;
  const val = (t) => { const v = g.genre === "log" ? e.min * (e.max / e.min) ** (t / 1000) : e.min + (e.max - e.min) * t / 1000; return Number(v.toPrecision(g.genre === "log" ? 3 : 2)); };
  const erreur = el("span", { classe: "aide", hidden: true }, L.valeurIllisible);
  const ecrire = (v) => { if (!commence) { memoriser(); commence = true; } composant(id).params[cle] = v; };
  const saisie = el("input", {
    type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: false, value: ecrireValeur(lire()),
    "aria-label": unite ? `${nom} (${unite})` : nom,
    onfocus: () => { commence = false; },
    oninput: () => {
      const v = lireValeur(saisie.value);
      erreur.hidden = v !== null;
      saisie.toggleAttribute("aria-invalid", false);
      if (v === null) { saisie.setAttribute("aria-invalid", "true"); return; }
      ecrire(v);
      e = etendueGlissiere(v, g);
      curseur.value = pos(v);
      curseur.style.setProperty("--p", pos(v) / 10);
      change();
    },
    onchange: () => { if (lireValeur(saisie.value) !== null) saisie.value = ecrireValeur(lire()); },
  });
  const curseur = el("input", {
    type: "range", min: 0, max: 1000, step: 1, value: pos(lire()), "aria-label": `${nom}, glissière`,
    onpointerdown: () => { commence = false; },
    onkeydown: () => { commence = false; },
    oninput: () => {
      enGlissiere = true;
      ecrire(val(Number(curseur.value)));
      montrer();
      actualiserValeurs(svg, montage);
      simuler();
    },
    onchange: () => { enGlissiere = false; e = etendueGlissiere(lire(), g); curseur.value = pos(lire()); montrer(); commence = false; change(); },
  });
  const montrer = () => { curseur.style.setProperty("--p", Math.max(0, Math.min(100, pos(lire()) / 10))); saisie.value = ecrireValeur(lire()); erreur.hidden = true; saisie.removeAttribute("aria-invalid"); curseur.setAttribute("aria-valuetext", ecrireValeur(lire(), unite)); };
  const voisine = (sens) => () => { commence = false; ecrire(serieE(lire(), g.serie, sens) ?? lire()); e = etendueGlissiere(lire(), g); curseur.value = pos(lire()); montrer(); change(); };
  montrer();
  if (court) {
    const valeur = el("output", { classe: "chiffre" }, ecrireValeur(lire(), unite));
    curseur.setAttribute("aria-label", `${id}, ${nom}`);
    curseur.addEventListener("input", () => { valeur.textContent = ecrireValeur(lire(), unite); });
    return el("label", { classe: "glissiere glissiere-courte" }, cle === "amplitude" || cle === "frequence" ? `${id}, ${nom.toLowerCase()}` : id, valeur, curseur);
  }
  return el("div", { classe: "glissiere" },
    el("span", { classe: "glissiere-nom" }, nom),
    g.serie ? el("button", { type: "button", classe: "bouton-icone", "aria-label": L.normaliseeAvant, title: L.normaliseeAvant, onclick: voisine(-1) }, icone("moins", "interface")) : null,
    el("span", { classe: "glissiere-valeur" }, saisie, unite ? el("span", { classe: "glissiere-unite" }, unite) : null),
    g.serie ? el("button", { type: "button", classe: "bouton-icone", "aria-label": L.normaliseeApres, title: L.normaliseeApres, onclick: voisine(1) }, icone("plus", "interface")) : null,
    curseur, erreur);
}

// ---------- Simulation en direct ----------

let attente = 0;   // certains montages à diodes demandent plus d'une seconde
const simulateur = creerSimulateur({
  surResultat: (r) => {
    clearTimeout(attente); $("labo-calcul").hidden = true;
    resultat = r;
    const actif = r[analyseActive()];
    // Les erreurs du montage sont communes à toutes les analyses : une seule fois chacune.
    const uniques = (cle) => [...new Map([r.repos, actif].flatMap((x) => x?.[cle] ?? []).map((e) => [e.message, e])).values()];
    const erreurs = uniques("erreurs").filter((e) => e.code !== "VIDE"), avertissements = uniques("avertissements");
    const avant = fautifs.join();
    fautifs = erreurs.flatMap((e) => e.composants ?? []);
    $("labo-messages").replaceChildren(
      ...erreurs.map((e) => el("p", { classe: `message ${e.code === "AUCUNE_SONDE" ? "message-attention" : "message-erreur"}`, role: "alert" }, e.message)),
      ...(erreurs.length ? [] : avertissements.map((e) => el("p", { classe: "message message-attention" }, e.message))));
    if (avant !== fautifs.join() || surSchema) { if (!geste) tracerSchema(); }
    afficherInstrument();
  },
});

/** Analyse dont dépend l'onglet ouvert. */
function analyseActive() {
  if (onglet !== "mesures") return onglet;
  return !montage.mesures ? "repos" : montage.mesures.grandeur === "tension" ? "temporelle" : "frequentielle";
}
const simulationDe = (grandeur) => resultat[grandeur === "tension" ? "temporelle" : "frequentielle"];

function simuler() {
  const { duree, pas, regime, fMin, fMax, pointsParDecade } = montage.analyse, type = analyseActive();
  clearTimeout(attente);
  attente = setTimeout(() => { $("labo-calcul").hidden = false; }, 250);
  simulateur.demander(montage, { repos: true, temporelle: type === "temporelle" ? { duree, pas, regime } : null, frequentielle: type === "frequentielle" ? { fMin, fMax, pointsParDecade } : null });
}

function reglerAuto() {
  if (enGlissiere) return;
  const a = montage.analyse;
  if (a.autoTemps) Object.assign(a, reglageTemps(montage));
  if (a.autoBode) Object.assign(a, reglageBode(montage));
}

// ---------- Instruments ----------

/** 4,7 kΩ -> un grand nombre et une petite unité. Ce qui n'est pas mesurable est écrit en toutes lettres. */
/** Un nombre court avec son unité ; les préfixes (m, µ, k) seulement là où ils ont un sens. */
const mettreEnForme = (x, n, unite) => (unite === "dB" || unite === "°" ? `${ecrireNombre(x, n)} ${unite}` : ecrireValeur(Math.abs(x) < 1e-12 ? 0 : Number(x.toPrecision(n)), unite));

function chiffre(nom, x, unite, voie = null, transitoire = false) {
  const classe = voie ? `chiffre voie-${voie}` : "chiffre", titre = el("span", { classe: "chiffre-nom" }, nom);
  if (!Number.isFinite(x)) return el("div", { classe }, titre, el("span", { classe: "chiffre-absent" }, transitoire ? L.transitoire : L.nonMesurable));
  const texte = unite === "dB" ? `${ecrireNombre(Math.round(x * 100) / 100 + 0)} dB` : unite === "°" || unite === "dB/déc" ? `${ecrireNombre(Math.round(x * 10) / 10 + 0)} ${unite}` : ecrireValeur(Math.abs(x) < 1e-12 ? 0 : Number(x.toPrecision(3)), unite);
  const k = texte.search(/[\s\u00a0\u202f][^\s\u00a0\u202f]*$/);
  return el("div", { classe }, titre, el("span", { classe: "chiffre-valeur" }, k < 0 ? texte : texte.slice(0, k)), k < 0 ? null : el("span", { classe: "chiffre-unite" }, texte.slice(k + 1)));
}

function afficherInstrument() {
  if (!montage || !pret) return;
  const r = resultat[onglet], ok = onglet === "mesures" || Boolean(r?.ok);
  for (const id of ["temporelle", "frequentielle", "repos"]) $(`instrument-${id}`).hidden = onglet !== id || !ok;
  $("instrument-vide").hidden = ok || !r;
  if (!ok) { $("instrument-vide").textContent = r?.erreurs[0]?.code === "VIDE" ? L.consigneVide : onglet === "repos" ? L.pasDeMultimetre : L.pasDeCourbe; return; }
  if (!enGlissiere) afficherGlissieres();
  ({ temporelle: afficherTemps, frequentielle: afficherBode, repos: afficherRepos, mesures: afficherMesures })[onglet]();
}
const redessinerCourbes = () => { if (!$("labo").hidden) afficherInstrument(); };

const voies = (r, cle) => r.series.map((s) => ({ ...s, voie: voieDe(montage, s.sondeId) })).filter((s) => s.voie).slice(0, 3)
  .map((s) => ({ nom: s.nom, voie: s.voie, sondeId: s.sondeId, valeurs: s[cle], serie: s, points: r.axe.map((x, k) => ({ x, y: s[cle][k] })) }));

function mesuresSuperposees(grandeur) {
  const c = pointsMesures();
  return c?.grandeur === grandeur ? c.points.filter((p) => grandeur === "tension" || p.x > 0) : [];
}

const bouton = (texte, action, plus = {}) => el("button", { type: "button", classe: "bouton", onclick: action, ...plus }, texte);
const barreExport = (dessin, suffixe) => [bouton(L.image, () => enregistrerImage(dessin, suffixe)), bouton(L.versTp, () => envoyerVersTp())];

/** Pendant une glissière, les axes restent stables ; au relâcher, le graphique est redessiné. */
const tracer = (dessin, options) => (enGlissiere ? actualiser : dessiner)(dessin, { remplir: true, ...options });

/** Grandeur principale de chaque type, réglable depuis les instruments. */
const PRINCIPAL = { resistance: "R", condensateur: "C", bobine: "L", sourceCourant: "I" };
let glissieresPour = "";

/** Glissières des composants qui ne sont pas déjà ouverts dans le panneau du composant choisi. */
function afficherGlissieres() {
  const zone = $("labo-glissieres"), l = [];
  for (const c of montage.composants) {
    const cles = c.type === "sourceTension" ? (c.params.forme === "continue" ? ["amplitude"] : ["frequence", "amplitude"]) : [PRINCIPAL[c.type]].filter(Boolean);
    if (c.id !== selection) for (const cle of cles) l.push([c, COMPOSANTS[c.type].champs.find(([k]) => k === cle)]);
  }
  zone.hidden = !l.length || (onglet === "mesures" && !montage.mesures);
  const panneau = $(`instrument-${onglet}`), suite = panneau.querySelector(".instrument-commandes");
  if (zone.parentElement !== panneau) panneau.insertBefore(zone, suite);   // juste sous la courbe qu'elles font bouger
  const cle = [montage.id, passe.length, futur.length, ...l.map(([c, [k]]) => `${c.id}${k}${c.params[k]}`)].join();
  if (cle === glissieresPour || zone.contains(document.activeElement) && document.activeElement.matches("input") && glissieresPour.startsWith(montage.id)) return;
  glissieresPour = cle;
  zone.replaceChildren(...l.map(([c, champ]) => reglage(c.id, champ, true)));
}

// Oscilloscope

function afficherTemps() {
  const r = resultat.temporelle, l = voies(r, "valeurs"), c = curseurs.temps;
  const crete = Math.max(...l.map((v) => v.valeurs.reduce((m, x) => Math.max(m, Math.abs(x)), 0)), ...mesuresSuperposees("tension").map((p) => Math.abs(p.y)), 0);
  // Sensibilité automatique : pendant une glissière, elle ne change que si la courbe sort de l'écran.
  if (!calibreY.fixe && (!enGlissiere || crete > 4 * calibreY.valeur)) calibreY.valeur = calibreAuto(2 * crete * 1.02) ?? 1;
  const cy = calibreY.valeur, a = montage.analyse;
  tracer($("svg-temps"), {
    zoneX: [0, a.duree], pasX: a.duree / 10, zoneY: [-4 * cy, 4 * cy], pasY: cy,
    series: l, points: mesuresSuperposees("tension"), titreX: L.temps, uniteX: "s", titreY: L.tension, uniteY: "V", ...zones.temps,
    surZone: (z) => { zones.temps = z ?? {}; afficherTemps(); },
    curseurs: c ? [{ id: "A", nom: "A", x: c.A }, { id: "B", nom: "B", x: c.B }] : [], surCurseur: (id, x) => { c[id] = x; ecrireTemps(l); },
  });
  ecrireTemps(l);
  reglagesTemps();
}

function ecrireTemps(l) {
  const { axe, series } = resultat.temporelle, c = curseurs.temps;
  let cases;
  if (c) {
    const lire = (v, x) => lireCourbe(axe, v.valeurs, x), ecart = (v) => { const a = lire(v, c.A), b = lire(v, c.B); return a === null || b === null ? NaN : b - a; };
    cases = [chiffre("Δt", Math.abs(c.B - c.A), "s"), chiffre("1/Δt", c.A === c.B ? NaN : 1 / Math.abs(c.B - c.A), "Hz"),
      ...l.flatMap((v) => [chiffre(`${v.nom} en A`, lire(v, c.A) ?? NaN, "V", v.voie), chiffre(`${v.nom} en B`, lire(v, c.B) ?? NaN, "V", v.voie), chiffre(`${v.nom}, B − A`, ecart(v), "V", v.voie)])];
  } else {
    const m = l.map((v) => mesurerSignal(axe, v.valeurs));
    cases = [...l.map((v, k) => chiffre(`${v.nom} ${L.cac}`, m[k].cac, "V", v.voie)),
      ...(l.length > 1 ? l.slice(1).map((v, k) => chiffre(L.dephasage(v.nom, l[0].nom), dephasage(axe, l[0].valeurs, v.valeurs).degres, "°", v.voie, m[k + 1].etabli === false)) : []),
      ...l.map((v, k) => chiffre(`${v.nom} ${L.efficace}`, m[k].efficace, "V", v.voie)),
      l.length ? chiffre(L.freq, m[0].frequence, "Hz", null, m[0].etabli === false) : null].filter(Boolean);
  }
  $("mesures-temps").replaceChildren(...cases);
  $("note-temps").textContent = series.length > 3 ? L.sondesEnPlus : "";
}

let reglagesFaits = { temps: "", bode: "" };
function reglagesTemps() {
  const a = montage.analyse, cle = [montage.id, a.duree, a.pas, a.autoTemps, a.regime, calibreY.valeur, calibreY.fixe, Boolean(curseurs.temps)].join();
  if (cle === reglagesFaits.temps) return;
  const zone = $("reglages-temps");
  if (zone.contains(document.activeElement) && document.activeElement.matches("input")) return;   // ne coupe pas une saisie
  reglagesFaits.temps = cle;
  const changer = (n) => { zones.temps = {}; Object.assign(a, n); aSauver(); simuler(); };
  const duree = (sens) => () => { const c = calibreVoisin(a.duree / 10, sens); changer({ ...reglageTemps(montage, 10 * c), regime: a.regime, autoTemps: 0 }); };
  const tension = (sens) => () => { zones.temps = {}; calibreY = { valeur: calibreVoisin(calibreY.valeur, sens), fixe: true }; afficherTemps(); };
  // Bouton par bouton, comme sur un appareil : moins, valeur par division, plus, auto.
  const molette = (nom, valeur, moins, plus, auto, surAuto) => el("div", { classe: "segment", role: "group", "aria-label": nom },
    el("button", { type: "button", "aria-label": `${nom} : diminuer`, onclick: moins }, "−"), el("output", {}, valeur),
    el("button", { type: "button", "aria-label": `${nom} : augmenter`, onclick: plus }, "+"),
    el("button", { type: "button", "aria-pressed": String(auto), "aria-label": `${nom} automatique`, onclick: surAuto }, L.auto));
  const parDivision = (x, unite) => `${ecrireValeur(Number(x.toPrecision(3)), unite)}/div`;
  const ouvert = zone.querySelector("details")?.open;
  zone.replaceChildren(
    molette(L.baseDeTemps, parDivision(a.duree / 10, "s"), duree(-1), duree(1), Boolean(a.autoTemps), () => { a.autoTemps = 1; reglerAuto(); changer({}); }),
    molette(L.sensibilite, parDivision(calibreY.valeur, "V"), tension(-1), tension(1), !calibreY.fixe, () => { calibreY.fixe = false; zones.temps = {}; afficherTemps(); }),
    el("div", { classe: "segment", role: "group", "aria-label": L.regime }, Object.entries(L.regimes).map(([id, nom]) => el("button", {
      type: "button", "aria-pressed": String((a.regime ?? "demarrage") === id), onclick: () => changer({ regime: id, autoTemps: 0 }),
    }, nom))),
    bouton(L.curseurs, () => { curseurs.temps = curseurs.temps ? null : { A: a.duree * 0.3, B: a.duree * 0.6 }; afficherTemps(); }, { "aria-pressed": String(Boolean(curseurs.temps)) }),
    ...barreExport($("svg-temps"), "oscilloscope"),
    el("details", { open: ouvert }, el("summary", {}, L.avance),
      champValeur(L.duree, "s", a.duree, (d) => { if (d > 0) changer({ ...reglageTemps(montage, d), regime: a.regime, autoTemps: 0 }); }),
      champValeur(L.pasDeCalcul, "s", a.pas, (pas) => { if (pas > 0) changer({ pas, autoTemps: 0 }); })));
}

// Bode

function afficherBode() {
  const r = resultat.frequentielle, gains = voies(r, "gainDB"), phases = voies(r, "phase");
  if (!gains.some((v) => v.sondeId === sondeLue)) sondeLue = gains.at(-1)?.sondeId ?? null;
  const c = curseurs.bode === null ? [] : [{ id: "f", nom: "f", x: curseurs.bode }];
  const commun = { titreX: L.frequence, uniteX: "Hz", logX: true, zoneX: zones.bode, surZone: (z) => { zones.bode = z?.zoneX ?? null; afficherBode(); }, curseurs: c, surCurseur: (_, x) => { curseurs.bode = x; ecrireBode(gains); } };
  tracer($("svg-gain"), { ...commun, series: gains, points: mesuresSuperposees("gainDB"), titreY: L.gain, uniteY: "dB" });
  tracer($("svg-phase"), { ...commun, series: phases, points: mesuresSuperposees("phase"), titreY: L.phase, uniteY: "°" });
  ecrireBode(gains);
  reglagesBode();
}

function ecrireBode(gains) {
  const { axe } = resultat.frequentielle, v = gains.find((x) => x.sondeId === sondeLue);
  if (!v) { $("mesures-bode").replaceChildren(); return; }
  const m = mesurerBode(axe, v.valeurs, v.serie.phase), f = curseurs.bode;
  const seule = m.coupures.length === 1;
  const contenu = f !== null ? [chiffre(L.frequence, f, "Hz"), chiffre(L.gain, lireCourbe(axe, v.valeurs, f, { log: true }) ?? NaN, "dB", v.voie), chiffre(L.phase, lireCourbe(axe, v.serie.phase, f, { log: true }) ?? NaN, "°", v.voie)]
    : [...m.coupures.map((c) => chiffre(seule ? L.coupure.seule : L.coupure[c.sens], c.f, "Hz", v.voie)), m.coupures.length ? null : chiffre(L.coupure.seule, NaN, "Hz", v.voie), chiffre(L.gainMax, m.gainMax ?? NaN, "dB", v.voie),
      Math.abs(m.penteBas ?? 0) > 1 ? chiffre(L.penteBas, m.penteBas, "dB/déc", v.voie) : null, Math.abs(m.penteHaut ?? 0) > 1 ? chiffre(L.penteHaut, m.penteHaut, "dB/déc", v.voie) : null,
      m.bande ? chiffre(L.bande, m.bande, "Hz", v.voie) : null, m.qualite ? chiffre(L.qualite, m.qualite, "", v.voie) : null].filter(Boolean);
  $("mesures-bode").replaceChildren(...contenu);
  $("voies-bode").hidden = gains.length < 2;
  $("voies-bode").replaceChildren(...gains.map((g) => el("button", {
    type: "button", classe: `puce voie-${g.voie}`, "aria-pressed": String(g.sondeId === sondeLue), onclick: () => { sondeLue = g.sondeId; ecrireBode(gains); },
  }, g.nom)));
}

function reglagesBode() {
  const a = montage.analyse, cle = [montage.id, a.fMin, a.fMax, a.pointsParDecade, a.autoBode, curseurs.bode === null].join();
  if (cle === reglagesFaits.bode) return;
  const actif = $("reglages-bode").contains(document.activeElement) && document.activeElement.matches("input");
  reglagesFaits.bode = cle;
  if (actif) return;
  const changer = (n) => { Object.assign(a, n); aSauver(); simuler(); };
  const ouvert = $("reglages-bode").querySelector("details")?.open;
  $("reglages-bode").replaceChildren(
    bouton(L.curseurs, () => { curseurs.bode = curseurs.bode === null ? Math.sqrt(a.fMin * a.fMax) : null; afficherBode(); }, { "aria-pressed": String(curseurs.bode !== null) }),
    ...barreExport($("svg-gain"), "bode"),
    el("details", { open: ouvert }, el("summary", {}, L.avance),
      bouton(L.auto, () => { a.autoBode = 1; reglerAuto(); changer({}); }, { "aria-pressed": String(Boolean(a.autoBode)) }),
      champValeur(L.fMin, "Hz", a.fMin, (fMin) => { if (fMin > 0 && fMin < a.fMax) changer({ fMin, autoBode: 0 }); }),
      champValeur(L.fMax, "Hz", a.fMax, (fMax) => { if (fMax > a.fMin) changer({ fMax, autoBode: 0 }); }),
      champValeur(L.ppd, "", a.pointsParDecade, (n) => { if (n >= 5 && n <= 200) changer({ pointsParDecade: Math.round(n), autoBode: 0 }); })));
}

/** Champ qui accepte 4,7k ou 100n. `ecrire` ne reçoit que des valeurs lisibles. */
function champValeur(nom, unite, valeur, ecrire) {
  const erreur = el("span", { classe: "aide", hidden: true }, L.valeurIllisible);
  return el("label", { classe: "champ" }, unite ? `${nom} (${unite})` : nom, el("input", {
    type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: false, value: ecrireValeur(Number(valeur.toPrecision(4))),
    oninput: (ev) => {
      const v = lireValeur(ev.target.value);
      erreur.hidden = v !== null;
      if (v === null) { ev.target.setAttribute("aria-invalid", "true"); return; }
      ev.target.removeAttribute("aria-invalid");
      ecrire(v);
    },
  }), erreur);
}

// Multimètre

function afficherRepos() {
  const r = resultat.repos;
  const cellule = (x, unite) => el("td", {}, Number.isFinite(x) ? ecrireValeur(Math.abs(x) < 1e-12 ? 0 : Number(x.toPrecision(3)), unite) : "–");
  const tableau = (entetes, lignes) => el("div", { classe: "tableau" }, el("table", {}, el("thead", {}, el("tr", {}, entetes.map((t) => el("th", { scope: "col" }, t)))), el("tbody", {}, lignes)));
  const nomme = (n) => montage.sondes.find((s) => s.x === n.x && s.y === n.y)?.nom;
  $("contenu-repos").replaceChildren(...[
    el("label", { classe: "case" }, el("input", { type: "checkbox", checked: surSchema, onchange: (ev) => { surSchema = ev.target.checked; tracerSchema(); } }), L.surSchema),
    tableau([L.composant, L.tensionCourte, L.courant, L.puissance], r.composants.map((c) => el("tr", {}, el("th", { scope: "row" }, c.id), cellule(c.tension, "V"), cellule(c.courant, "A"), cellule(c.puissance, "W")))),
    tableau([L.noeud, L.tensionCourte], r.noeuds.map((n) => el("tr", {}, el("th", { scope: "row" }, n.masse ? L.masse : nomme(n) ?? `N${n.id}`), cellule(n.tension, "V")))),
    montage.composants.some((c) => c.type === "sourceTension" && c.params.forme !== "continue") ? el("p", { classe: "message" }, L.reposAlternatif) : null,
    el("p", { classe: "aide" }, L.reposAide)].filter(Boolean));
}

// Envoi vers un TP : au plus 40 points par courbe, dans des colonnes nommées « simulé ».

async function envoyerVersTp() {
  const frequentiel = analyseActive() === "frequentielle", r = resultat[analyseActive()];
  if (!r?.ok) return;
  const l = voies(r, frequentiel ? "gainDB" : "valeurs"), pas = Math.max(1, Math.ceil(r.axe.length / 40));
  const colonne = (nom, symbole, unite) => ({ id: nouvelId("c"), nom, symbole, unite, formule: null, incertitude: { type: "aucune" } });
  const colonnes = [frequentiel ? colonne("Fréquence", "f", "Hz") : colonne("Temps", "t", "s"),
    ...l.flatMap((v) => (frequentiel ? [colonne(`Gain simulé ${v.nom}`, `G${v.voie}`, "dB"), colonne(`Phase simulée ${v.nom}`, `phi${v.voie}`, "°")] : [colonne(`Tension simulée ${v.nom}`, `U${v.voie}`, "V")]))];
  const lignes = r.axe.map((x, k) => [x, ...l.flatMap((v) => (frequentiel ? [v.valeurs[k], v.serie.phase[k]] : [v.valeurs[k]]))]).filter((_, k) => k % pas === 0)
    .map((ligne) => ligne.map((x) => Number(x.toPrecision(5))));
  const d = new Date();
  const tp = {
    version: 1, genre: "tp", id: nouvelId("tp"), titre: L.titreSimule(montage.titre || L.sansTitre), simule: true,
    date: [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"),
    objectif: "", materiel: "", protocole: "", analyse: "", conclusion: "", colonnes, lignes, exclus: [],
    graphique: { x: colonnes[0].id, y: colonnes.at(frequentiel ? -2 : -1).id, modele: "", logX: frequentiel, logY: false }, theorie: [],
  };
  try { await stockage.enregistrer(tp); } catch { alerter(T.stockageImpossible); return; }
  document.dispatchEvent(new CustomEvent("ouvrir-tp", { detail: { id: tp.id, message: L.versTpFait } }));
}

// ---------- Comparaison aux mesures ----------

const nomColonne = (c) => (c.unite ? `${c.nom} (${c.unite})` : c.nom);

function afficherMesures() {
  const zone = $("labo-mesures"), m = montage.mesures, tp = tps.find((t) => t.id === m?.tpId);
  if (!zone.contains(document.activeElement)) zone.replaceChildren(...choixMesures(m, tp));
  const c = tp ? pointsMesures() : null, r = c && simulationDe(c.grandeur), dessin = $("svg-comparaison");
  $("ecran-comparaison").hidden = !r?.ok;
  if (!r?.ok) { $("labo-ecarts").replaceChildren(...(c && r ? [el("p", { classe: "vide" }, L.pasDeCourbe)] : [])); return; }
  const f = c.grandeur !== "tension", cle = f ? c.grandeur : "valeurs";
  tracer(dessin, { series: voies(r, cle).filter((v) => v.sondeId === c.sondeId), points: c.points.filter((p) => !f || p.x > 0), titreX: f ? L.frequence : L.temps, uniteX: f ? "Hz" : "s", titreY: { tension: L.tension, gainDB: L.gain, phase: L.phase }[c.grandeur], uniteY: c.unite, logX: f });
  afficherEcarts(c);
}

function choixMesures(m, tp) {
  if (!tps.length) return [el("p", { classe: "vide" }, L.sansTp)];
  const appliquer = (nouveau) => {
    montage.mesures = nouveau;
    aSauver();
    document.activeElement?.blur();
    simuler();
    afficherMesures();
  };
  const liste = (nom, options, valeur, changer) => {
    const s = el("select", { onchange: (ev) => changer(ev.target.value) });
    choisirDans(s, options, valeur);
    return el("label", { classe: "champ" }, nom, s);
  };
  const noeuds = [liste(L.tp, [["", L.aucunTp], ...tps.map((t) => [t.id, t.titre || T.sansTitre])], tp?.id ?? "", (id) => {
    const t = tps.find((x) => x.id === id);
    if (!t) { appliquer(null); return; }
    const x = t.graphique?.x ?? t.colonnes[0]?.id, y = t.graphique?.y ?? t.colonnes[1]?.id, unite = t.colonnes.find((c) => c.id === y)?.unite;
    appliquer({ tpId: id, x, y, sonde: montage.sondes.at(-1)?.id ?? null, grandeur: unite === "dB" ? "gainDB" : unite === "°" ? "phase" : "tension" });
  })];
  if (!tp) return noeuds;
  if (!L.grandeurs[m.grandeur]) m.grandeur = "tension";
  if (!sondeDe(m.sonde)) m.sonde = montage.sondes.at(-1)?.id ?? null;
  const colonnes = tp.colonnes.map((c) => [c.id, nomColonne(c)]);
  noeuds.push(
    liste(L.colonneX, colonnes, m.x, (x) => appliquer({ ...m, x })),
    liste(L.colonneY, colonnes, m.y, (y) => appliquer({ ...m, y })),
    liste(L.courbe, montage.sondes.map((s) => [s.id, s.nom]), m.sonde, (sonde) => appliquer({ ...m, sonde })),
    liste(L.grandeur, Object.entries(L.grandeurs), m.grandeur, (grandeur) => appliquer({ ...m, grandeur })));
  const attendueX = m.grandeur === "tension" ? "s" : "Hz", attendueY = { tension: "V", gainDB: "dB", phase: "°" }[m.grandeur];
  const cx = tp.colonnes.find((c) => c.id === m.x), cy = tp.colonnes.find((c) => c.id === m.y);
  if (cx && cx.unite !== attendueX) noeuds.push(el("p", { classe: "message message-attention" }, L.uniteX(attendueX, cx.unite)));
  if (cy && cy.unite !== attendueY) noeuds.push(el("p", { classe: "message message-attention" }, L.uniteY(attendueY, cy.unite)));
  return noeuds;
}

function pointsMesures() {
  const m = montage.mesures;
  const tp = tps.find((t) => t.id === m?.tpId);
  if (!tp || !L.grandeurs[m.grandeur]) return null;
  const jx = tp.colonnes.findIndex((c) => c.id === m.x), jy = tp.colonnes.findIndex((c) => c.id === m.y);
  if (jx < 0 || jy < 0) return null;
  const { valeurs, u } = calculerTableau(tp);
  const exclus = new Set(tp.exclus.map((e) => e.ligne));
  const points = valeurs.map((l, i) => ({ x: l[jx], y: l[jy], ux: u[i][jx], uy: u[i][jy], i }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && !exclus.has(p.i));
  return { points, grandeur: m.grandeur, sondeId: m.sonde, uniteX: m.grandeur === "tension" ? "s" : "Hz", unite: { tension: "V", gainDB: "dB", phase: "°" }[m.grandeur] };
}

function afficherEcarts(c) {
  if (!c) { $("labo-ecarts").replaceChildren(); return; }
  const r = superposer(simulationDe(c.grandeur), c.points, { sondeId: c.sondeId, grandeur: c.grandeur });
  const horsDomaine = r.horsDomaine ? el("p", { classe: "message message-attention" }, L.horsDomaine(r.horsDomaine)) : null;
  if (!r.ecarts.length) { $("labo-ecarts").replaceChildren(...[horsDomaine, el("p", { classe: "vide" }, L.aucunEcart)].filter(Boolean)); return; }
  const max = 100;
  $("labo-ecarts").replaceChildren(...[
    horsDomaine,
    el("p", {}, `${L.rms} : ${mettreEnForme(r.rms, 3, c.unite)}`),
    el("div", { classe: "tableau", tabindex: "0", role: "region", "aria-label": L.entetesEcarts[4] }, el("table", {},
      el("thead", {}, el("tr", {}, L.entetesEcarts.map((t) => el("th", { scope: "col" }, t)))),
      el("tbody", {}, r.ecarts.slice(0, max).map((e) => el("tr", {}, el("th", { scope: "row" }, String(e.i + 1)),
        [[e.x, 4, c.uniteX], [e.mesure, 4, c.unite], [e.simule, 4, c.unite], [e.ecart, 2, c.unite]].map(([v, n, u]) => el("td", {}, mettreEnForme(v, n, u))),
        el("td", {}, e.normalise === null ? T.inconnu : ecrireNombre(e.normalise, 2))))))),
    r.ecarts.length > max ? el("p", { classe: "aide" }, L.resteAfficher(max)) : null,
    el("p", { classe: "aide" }, L.ecartAide),
  ].filter(Boolean));
}
