// Écran et événements du Labo. La simulation est dans circuit.js, le dessin dans schema.js.
import { simuler, superposer, MONTAGES, PARAMS_DEFAUT, bornesDe, surFil, lireValeur, ecrireValeur } from "./circuit.js";
import { PAS, dessinerSchema, composantSous } from "./schema.js";
import { calculerTableau } from "./calcul.js";
import { dessiner } from "./graphique.js";
import * as stockage from "./stockage.js";
import { T, L, COMPOSANTS, FORMES, OUTILS, ANALYSES, LIMITES } from "./textes.js";
import { $, el, ecrireNombre, choisirDans, alerter, confirmer, telecharger, nomFichier, nouvelId, retarder, enFile } from "./outils-ui.js";

const CLE_DERNIER = "assistant-tp:montage";
const ANALYSE_DEFAUT = { type: "temporelle", duree: 0.005, pas: 0.00001, fMin: 10, fMax: 100000, pointsParDecade: 20 };
const svg = $("svg-schema");

let montage = null;
let selection = null;
let outil = "choisir";        // choisir, fil, sonde, ou poser:<type>
let departFil = null;
let geste = null;             // déplacement en cours
let passe = [], futur = [];   // annuler et rétablir
let simulation = null;
let fautifs = [];
let tps = [];
let pret = false;

// ---------- Enregistrement ----------

let aEnregistrer = false;
const programmer = retarder(() => enregistrerMaintenant(), 400);

function aSauver() {
  aEnregistrer = true;
  $("etat-enregistrement").textContent = T.enregistrement;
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
    if (!aEnregistrer) $("etat-enregistrement").textContent = T.enregistre;
    if (![...$("labo-montages").options].some((o) => o.value === montage.id)) await actualiserListes();
  } catch {
    aEnregistrer = true;
    $("etat-enregistrement").textContent = T.echecEnregistrement;
  }
});
addEventListener("pagehide", enregistrerMaintenant);
addEventListener("hashchange", enregistrerMaintenant);
document.addEventListener("visibilitychange", () => { if (document.hidden) enregistrerMaintenant(); });

// ---------- Ouverture ----------

export async function ouvrir(id) {
  if (!pret) { preparer(); pret = true; }
  $("etat-enregistrement").textContent = "";
  if (id || !montage) {
    let dernier = id;
    try { dernier ??= localStorage.getItem(CLE_DERNIER); } catch { /* navigation privée */ }
    const lu = dernier ? await stockage.charger(dernier).catch(() => null) : null;
    installer(lu ?? depuisModele("rc-passe-bas"));
  }
  await actualiserListes();
  afficherMesures();
  if (simulation) afficherResultats();   // les mesures ont pu changer dans l'Assistant
}

function depuisModele(id) {
  const m = MONTAGES.find((x) => x.id === id)?.montage
    ?? { version: 1, genre: "montage", titre: L.copie, composants: [], fils: [], sondes: [], analyse: {}, mesures: null };
  const copie = structuredClone(m);
  return { ...copie, id: nouvelId("montage"), analyse: { ...ANALYSE_DEFAUT, ...copie.analyse } };
}

function installer(m) {
  montage = m;
  montage.analyse = { ...ANALYSE_DEFAUT, ...montage.analyse };
  selection = null; passe = []; futur = []; departFil = null; outil = "choisir";
  $("labo-nom").value = montage.titre ?? "";
  oublierSimulation(false);
  rafraichir();
  afficherAnalyse();
}

async function actualiserListes() {
  const tout = await stockage.lister().catch(() => []);
  tps = tout.filter((x) => x.genre !== "montage");
  const montages = tout.filter((x) => x.genre === "montage");
  choisirDans($("labo-montages"), [["", montages.length ? L.choisirModele : L.aucunMontage], ...montages.map((m) => [m.id, m.titre || L.sansTitre])],
    montages.some((m) => m.id === montage.id) ? montage.id : "");
  $("labo-montages").disabled = !montages.length;
  $("labo-supprimer-montage").hidden = !montages.some((m) => m.id === montage.id);
}

function icone(id) {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
  s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", `icons/composants.svg#${id}`);
  s.append(u);
  return s;
}

function preparer() {
  $("labo-outils").replaceChildren(...OUTILS.map(([id, nom]) => el("button", { type: "button", classe: "bouton", "data-outil": id, onclick: () => actionner(id) },
    icone(id === "sonde" ? "sonde" : `outil-${id}`), nom)));
  $("labo-composants").replaceChildren(...Object.entries(COMPOSANTS).map(([type, c]) => el("button", { type: "button", classe: "bouton", "data-outil": `poser:${type}`, onclick: () => actionner(`poser:${type}`) }, icone(type), c.nom)));
  $("labo-limites").replaceChildren(...LIMITES.map((t) => el("li", {}, t)));
  choisirDans($("labo-modele"), [["", L.choisirModele], ["vide", L.montageVide], ...MONTAGES.map((m) => [m.id, m.titre])], "");
}

$("labo-modele").onchange = async (ev) => {
  const id = ev.target.value;
  ev.target.value = "";
  if (!id) return;
  await enregistrerMaintenant();
  installer(depuisModele(id));
  await actualiserListes();
  afficherMesures();
};
$("labo-montages").onchange = async (ev) => {
  if (!ev.target.value) return;
  await enregistrerMaintenant();
  installer(await stockage.charger(ev.target.value));
  await actualiserListes();
  afficherMesures();
};
$("labo-nom").oninput = (ev) => { montage.titre = ev.target.value; aSauver(); };
$("labo-nom").onchange = async () => { await enregistrerMaintenant(); await actualiserListes(); };
$("labo-exporter").onclick = () => telecharger(stockage.exporterJSON(montage), nomFichier(montage.titre || "montage", "json"), "application/json");
$("labo-supprimer-montage").onclick = async () => {
  if (!await confirmer(L.supprimerMontage(montage.titre || L.sansTitre), T.supprimer)) return;
  programmer.annuler();
  aEnregistrer = false;
  await stockage.supprimer(montage.id);
  installer(depuisModele("vide"));
  await actualiserListes();
  afficherMesures();
};

// ---------- Modifications ----------

const instantane = () => JSON.stringify({ composants: montage.composants, fils: montage.fils, sondes: montage.sondes });

/** À appeler avant chaque changement du schéma. */
function memoriser(etat = instantane()) {
  if (passe.at(-1) !== etat) passe.push(etat);
  if (passe.length > 100) passe.shift();
  futur = [];
}

function change() {
  oublierSimulation(true);
  rafraichir();
  aSauver();
}

function voyager(depuis, vers) {
  if (!depuis.length) return;
  vers.push(instantane());
  Object.assign(montage, JSON.parse(depuis.pop()));
  selection = null;
  change();
  afficherMesures();
}

function actionner(id) {
  departFil = null;
  if (id === "annuler") return voyager(passe, futur);
  if (id === "retablir") return voyager(futur, passe);
  if (id === "tourner") return tournerChoix();
  if (id === "supprimer") return effacerChoix();
  outil = outil === id ? "choisir" : id;
  if (outil !== "choisir") selection = null;
  rafraichir();
}

const composant = (id) => montage.composants.find((c) => c.id === id);

/** Déplace ou tourne un composant ; les fils et les sondes posés sur ses bornes le suivent. */
function transformer(c, nouveau) {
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
  redresser();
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
  afficherMesures();
}

function idLibre(prefixe) {
  const pris = new Set([...montage.composants, ...montage.sondes].map((c) => c.id));
  let n = 1;
  while (pris.has(prefixe + n)) n++;
  return prefixe + n;
}

function poser(type, x, y) {
  memoriser();
  const id = idLibre(COMPOSANTS[type].prefixe);
  montage.composants.push({ id, type, x, y, rotation: 0, params: { ...PARAMS_DEFAUT[type] } });
  selection = id;
  outil = "choisir";
  change();
}

function poserSonde(p) {
  memoriser();
  const id = idLibre("S");
  montage.sondes.push({ id, nom: id, x: p.x, y: p.y });
  selection = id;
  outil = "choisir";
  change();
  afficherMesures();
}

/** Trajet en angle droit. Des deux coudes possibles, garde celui qui touche le moins d'autres bornes ou fils. */
export function trajet(a, b, bornes = [], fils = [], sansContact = false) {
  const segments = (coude) => [[a, coude], [coude, b]].filter(([p, q]) => p.x !== q.x || p.y !== q.y).map(([p, q]) => ({ x1: p.x, y1: p.y, x2: q.x, y2: q.y }));
  const extremite = (p) => (p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y);
  const bouts = [...bornes, ...fils.flatMap((f) => [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }])].filter((p) => !extremite(p));
  const contacts = (coude) => bouts.filter((p) => segments(coude).some((s) => surFil(s, p.x, p.y))).length
    + (extremite(coude) ? 0 : fils.filter((f) => surFil(f, coude.x, coude.y)).length);
  const choix = [{ x: b.x, y: a.y }, { x: a.x, y: b.y }];
  const n = choix.map(contacts), k = n[1] < n[0] ? 1 : 0;
  return sansContact && n[k] ? null : segments(choix[k]);
}

/** Après un déplacement, remet les fils obliques à angle droit, sauf si cela créerait un contact non voulu. */
function redresser() {
  const bornes = montage.composants.flatMap(bornesDe);
  montage.fils = montage.fils.flatMap((f, k) => {
    if (f.x1 === f.x2 || f.y1 === f.y2) return [f];
    const autres = montage.fils.filter((_, n) => n !== k);
    return trajet({ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }, bornes, autres, true) ?? [f];
  });
}
console.assert(trajet({ x: 0, y: 0 }, { x: 4, y: 0 }).length === 1, "trajet droit");
console.assert(trajet({ x: 0, y: 0 }, { x: 4, y: 3 }, [{ x: 2, y: 0 }])[0].x2 === 0, "trajet qui évite une borne");

function relier(p) {
  if (!departFil) { departFil = p; rafraichir(); return; }
  if (p.x === departFil.x && p.y === departFil.y) return;
  memoriser();
  montage.fils.push(...trajet(departFil, p, montage.composants.flatMap(bornesDe), montage.fils));
  departFil = null;
  change();
}

// ---------- Doigt, souris et clavier ----------

function versGrille(ev, matrice = svg.getScreenCTM().inverse()) {
  const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrice);
  return { x: p.x / PAS, y: p.y / PAS };
}

/** Borne ou bout de fil le plus proche, sinon point de grille : un doigt n'a pas besoin d'être précis. */
function accrocher(p) {
  const bouts = [...montage.composants.flatMap(bornesDe), ...montage.fils.flatMap((f) => [{ x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }])];
  let mieux = null, dmin = 1.2;
  for (const b of bouts) { const d = Math.hypot(b.x - p.x, b.y - p.y); if (d < dmin) { dmin = d; mieux = b; } }
  return mieux ? { x: mieux.x, y: mieux.y } : { x: Math.round(p.x), y: Math.round(p.y) };
}

// Un doigt sert à dessiner ; deux doigts zooment ou déplacent la page.
svg.style.touchAction = "pinch-zoom";

svg.addEventListener("pointerdown", (ev) => {
  if (!ev.isPrimary) { abandonnerGeste(); return; }   // deuxième doigt : c'est un pincement
  if (geste || ev.button > 0) return;
  const p = versGrille(ev), pointeur = ev.pointerId;
  // Poser, sonder et relier n'agissent qu'au lever du doigt : un pincement n'ajoute donc rien.
  if (outil === "fil") {
    geste = { pointeur, nouveauFil: !departFil };
    if (!departFil) { departFil = accrocher(p); rafraichir(); }
    return;
  }
  if (outil !== "choisir") { geste = { pointeur }; return; }
  const avant = selection, id = composantSous(montage, p.x, p.y);
  if (id !== selection) { selection = id; rafraichir(); }
  const objet = composant(id) ?? montage.sondes.find((s) => s.id === id);
  // La matrice et le cadre du départ sont gardés : la grille ne saute pas sous le doigt.
  geste = { objet, pointeur, avant, matrice: svg.getScreenCTM().inverse(), cadre: svg.getAttribute("viewBox"), p, x: objet?.x, y: objet?.y, etat: instantane(), bouge: false };
  if (objet) svg.setPointerCapture(pointeur);
});

/** Rend l'état d'avant le geste, sans rien enregistrer ni ajouter à l'historique. */
function abandonnerGeste() {
  if (!geste) return;
  const g = geste;
  geste = null;
  if (g.nouveauFil) departFil = null;
  if (g.bouge) Object.assign(montage, JSON.parse(g.etat));
  if ("avant" in g) selection = g.avant;
  rafraichir();
}

svg.addEventListener("pointermove", (ev) => {
  if (!geste?.objet || ev.pointerId !== geste.pointeur) return;
  const p = versGrille(ev, geste.matrice);
  const x = geste.x + Math.round(p.x - geste.p.x), y = geste.y + Math.round(p.y - geste.p.y);
  if (x === geste.objet.x && y === geste.objet.y) return;
  geste.bouge = true;
  // Repart de l'état initial : passer sur une autre borne pendant le trajet n'accroche rien.
  Object.assign(montage, JSON.parse(geste.etat));
  geste.objet = composant(selection) ?? montage.sondes.find((s) => s.id === selection);
  if (geste.objet.type) transformer(geste.objet, { x, y }); else Object.assign(geste.objet, { x, y });
  tracerSchema();
  svg.setAttribute("viewBox", geste.cadre);
});

function finirGeste(ev) {
  if (!geste || ev.pointerId !== geste.pointeur) return;
  if (ev.type === "pointercancel") { abandonnerGeste(); return; }
  const g = geste;
  geste = null;
  if (outil === "choisir") {
    if (!g.bouge) return;
    memoriser(g.etat);
    redresser();
    change();
    return;
  }
  const r = svg.getBoundingClientRect(), p = versGrille(ev);
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;   // lâché hors du schéma
  if (outil === "fil") relier(accrocher(p));   // même point qu'au départ : attend la deuxième borne
  else if (outil === "sonde") poserSonde(accrocher(p));
  else poser(outil.slice(6), Math.round(p.x), Math.round(p.y));
}
addEventListener("pointerup", finirGeste);
addEventListener("pointercancel", finirGeste);

svg.addEventListener("keydown", (ev) => {
  const cmd = ev.metaKey || ev.ctrlKey;
  if (cmd && ev.key.toLowerCase() === "z") { ev.preventDefault(); actionner(ev.shiftKey ? "retablir" : "annuler"); return; }
  if (cmd) return;
  const pas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
  const objet = composant(selection) ?? montage.sondes.find((s) => s.id === selection);
  if (pas && objet) {
    ev.preventDefault();
    memoriser();
    const but = { x: objet.x + pas[0], y: objet.y + pas[1] };
    if (objet.type) transformer(objet, but); else Object.assign(objet, but);
    change();
  } else if (ev.key.toLowerCase() === "r") tournerChoix();
  else if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); effacerChoix(); }
  else if (ev.key === "Escape") { outil = "choisir"; departFil = null; selection = null; rafraichir(); }
  else if (ev.key === "Enter" && outil.startsWith("poser:")) {
    ev.preventDefault();
    let x = 11, y = 8;
    while (montage.composants.some((c) => Math.abs(c.x - x) < 5 && Math.abs(c.y - y) < 4)) { x += 6; if (x > 23) { x = 5; y += 5; } }
    poser(outil.slice(6), x, y);
  }
});

// ---------- Affichage du schéma et des réglages ----------

function tracerSchema() {
  dessinerSchema(svg, montage, { selection, erreurs: fautifs });
  if (departFil) {
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    for (const [k, v] of Object.entries({ class: "s-noeud s-selection", cx: departFil.x * PAS, cy: departFil.y * PAS, r: 6 })) c.setAttribute(k, v);
    svg.append(c);
  }
}

function rafraichir() {
  tracerSchema();
  for (const b of document.querySelectorAll("[data-outil]")) {
    const id = b.dataset.outil;
    if (id === "annuler") b.disabled = !passe.length;
    else if (id === "retablir") b.disabled = !futur.length;
    else if (id === "tourner") b.disabled = !composant(selection);
    else if (id === "supprimer") b.disabled = !selection;
    else b.setAttribute("aria-pressed", String(id === outil));
  }
  $("labo-consigne").textContent = outil === "fil" ? (departFil ? L.consigneFil2 : L.consigneFil1)
    : outil === "sonde" ? L.consigneSonde
      : outil.startsWith("poser:") ? L.consignePoser(COMPOSANTS[outil.slice(6)].nom) : L.consigneChoisir;
  afficherReglages();
}

let reglagesPour = null;
function afficherReglages(force = false) {
  // Ne reconstruit pas le panneau pendant une saisie : le clavier de l'iPhone se fermerait.
  const cle = `${montage.id}/${selection}`;
  if (!force && cle === reglagesPour && $("labo-reglages").contains(document.activeElement)) return;
  reglagesPour = cle;
  $("labo-reglages").replaceChildren(...contenuReglages());
}

function contenuReglages() {
  if (!selection) return [el("p", { classe: "aide" }, L.rienChoisi)];
  if (selection.startsWith("fil:")) return [el("h2", {}, L.fil), el("p", { classe: "aide" }, L.filAide)];
  const sonde = montage.sondes.find((s) => s.id === selection);
  if (sonde) {
    return [el("h2", {}, `${L.sonde} ${sonde.id}`), el("label", { classe: "champ" }, L.nomSonde, el("input", {
      type: "text", value: sonde.nom, maxLength: 18, autocomplete: "off",
      oninput: (ev) => { sonde.nom = ev.target.value.trim() || sonde.id; oublierSimulation(true); tracerSchema(); aSauver(); },
      onchange: afficherMesures,
    }))];
  }
  const c = composant(selection);
  if (!c) return [];
  const def = COMPOSANTS[c.type];
  const noeuds = [el("h2", {}, `${def.nom} ${c.id}`)];
  if (c.type === "masse") noeuds.push(el("p", { classe: "aide" }, L.masseAide));
  let champs = def.champs;
  if (c.type === "sourceTension") {
    const choix = el("select", {
      onchange: (ev) => {
        memoriser();
        c.params.forme = ev.target.value;
        if (c.params.forme === "continue") c.params.decalage = 0;
        change();
        afficherReglages(true);
      },
    });
    choisirDans(choix, FORMES, c.params.forme);
    noeuds.push(el("label", { classe: "champ" }, L.forme, choix));
    if (c.params.forme === "continue") champs = champs.filter(([cle]) => cle === "amplitude");
  }
  for (const [cle, nom, unite] of champs) {
    const id = c.id;
    noeuds.push(champValeur(nom, unite, c.params[cle], (v) => { composant(id).params[cle] = v; change(); }, () => memoriser()));
  }
  return noeuds;
}

/** Champ qui accepte 4,7k ou 100n. `ecrire` ne reçoit que des valeurs lisibles. */
function champValeur(nom, unite, valeur, ecrire, avant = () => {}) {
  const erreur = el("span", { classe: "aide", hidden: true }, L.valeurIllisible);
  let commence = false;
  return el("label", { classe: "champ" }, unite ? `${nom} (${unite})` : nom, el("input", {
    type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: false, value: ecrireValeur(valeur),
    onfocus: () => { commence = false; },
    oninput: (ev) => {
      const v = lireValeur(ev.target.value);
      erreur.hidden = v !== null;
      if (v === null) { ev.target.setAttribute("aria-invalid", "true"); return; }
      ev.target.removeAttribute("aria-invalid");
      if (!commence) { avant(); commence = true; }
      ecrire(v);
    },
  }), erreur);
}

// ---------- Simulation ----------

function afficherAnalyse() {
  const a = montage.analyse;
  const choix = el("select", { onchange: (ev) => { a.type = ev.target.value; oublierSimulation(true); aSauver(); afficherAnalyse(); afficherMesures(); } });
  choisirDans(choix, Object.entries(ANALYSES).map(([id, d]) => [id, d.nom]), a.type);
  $("labo-analyse").replaceChildren(el("label", { classe: "champ" }, L.typeAnalyse, choix),
    ...ANALYSES[a.type].champs.map(([cle, nom, unite]) => champValeur(nom, unite, a[cle], (v) => { a[cle] = v; oublierSimulation(true); aSauver(); })));
}

function oublierSimulation(prevenir) {
  const avait = Boolean(simulation) || fautifs.length > 0;
  simulation = null;
  fautifs = [];
  $("labo-resultats").hidden = true;
  if (avait || !prevenir) $("labo-messages").replaceChildren(...(prevenir ? [el("p", { classe: "message message-attention" }, L.aRelancer)] : []));
  $("labo-ecarts").replaceChildren(...(montage.mesures ? [el("p", { classe: "vide" }, L.simulerDabord)] : []));
}

$("labo-simuler").onclick = () => {
  if ($("labo").querySelector("#labo-analyse [aria-invalid], #labo-reglages [aria-invalid]")) {
    $("labo-messages").replaceChildren(el("p", { classe: "message message-erreur", role: "alert" }, L.analyseIllisible));
    return;
  }
  const b = $("labo-simuler");
  b.disabled = true;
  b.textContent = L.calcul;
  // Laisse l'écran afficher « Calcul en cours » avant de bloquer sur le calcul.
  setTimeout(() => {
    try { lancer(); } finally { b.disabled = false; b.textContent = L.simuler; }
  }, 30);
};

function lancer() {
  const r = simuler(montage);
  simulation = r.ok ? r : null;
  fautifs = r.erreurs.flatMap((e) => e.composants ?? []);
  tracerSchema();
  const messages = [
    ...r.erreurs.map((e) => el("p", { classe: "message message-erreur", role: "alert" }, e.message)),
    ...r.avertissements.map((e) => el("p", { classe: "message message-attention" }, e.message)),
  ];
  if (r.ok && r.series.length > 3 && montage.analyse.type !== "repos") messages.push(el("p", { classe: "message message-attention" }, L.troisCourbes));
  $("labo-messages").replaceChildren(...messages);
  $("labo-resultats").hidden = !r.ok;
  $("labo-ecarts").replaceChildren();
  if (r.ok) afficherResultats();
}

function figure(n, legende, options) {
  const f = $(`labo-figure-${n}`);
  f.hidden = !legende;
  if (!legende) return;
  f.querySelector("figcaption").textContent = legende;
  $(`svg-labo-${n}`).setAttribute("aria-label", legende);
  dessiner($(`svg-labo-${n}`), options);
}

function afficherResultats() {
  const { type } = montage.analyse;
  const { axe, series } = simulation;
  const comparaison = pointsMesures();
  const points = (grandeur) => (comparaison?.grandeur === grandeur ? comparaison.points.filter((p) => type !== "frequentielle" || p.x > 0) : []);
  const courbes = (cle) => series.slice(0, 3).map((s) => ({ nom: s.nom, points: axe.map((x, k) => ({ x, y: s[cle][k] })) }));
  $("labo-repos").replaceChildren();
  if (type === "repos") {
    figure(1, ""); figure(2, "");
    $("labo-repos").replaceChildren(el("div", { classe: "tableau" }, el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, L.sonde), el("th", { scope: "col" }, L.tension))),
      el("tbody", {}, series.map((s) => el("tr", {}, el("th", { scope: "row" }, s.nom), el("td", {}, ecrireValeur(s.valeurs[0], "V"))))))));
  } else if (type === "temporelle") {
    figure(1, L.courbeTemps, { series: courbes("valeurs"), points: points("tension"), titreX: L.temps, titreY: L.tension });
    figure(2, "");
  } else {
    figure(1, L.courbeGain, { series: courbes("gainDB"), points: points("gainDB"), titreX: L.frequence, titreY: L.gain, logX: true });
    figure(2, L.courbePhase, { series: courbes("phase"), points: points("phase"), titreX: L.frequence, titreY: L.phase, logX: true });
  }
  afficherEcarts(comparaison);
}

// ---------- Comparaison aux mesures ----------

const nomColonne = (c) => (c.unite ? `${c.nom} (${c.unite})` : c.nom);
const grandeursPossibles = () => ({ temporelle: ["tension"], frequentielle: ["gainDB", "phase"], repos: [] })[montage.analyse.type];

function afficherMesures() {
  const zone = $("labo-mesures");
  if (!tps.length) { zone.replaceChildren(el("p", { classe: "vide" }, L.sansTp)); return; }
  const grandeurs = grandeursPossibles();
  if (!grandeurs.length) { zone.replaceChildren(el("p", { classe: "vide" }, L.reposSansComparaison)); return; }
  const m = montage.mesures;
  const tp = tps.find((t) => t.id === m?.tpId);
  const appliquer = (nouveau) => {
    montage.mesures = nouveau;
    aSauver();
    afficherMesures();
    if (simulation) afficherResultats(); else oublierSimulation(true);
  };
  const liste = (nom, options, valeur, changer) => {
    const s = el("select", { onchange: (ev) => changer(ev.target.value) });
    choisirDans(s, options, valeur);
    return el("label", { classe: "champ" }, nom, s);
  };
  const noeuds = [liste(L.tp, [["", L.aucunTp], ...tps.map((t) => [t.id, t.titre || T.sansTitre])], tp?.id ?? "", (id) => {
    const t = tps.find((x) => x.id === id);
    appliquer(t ? { tpId: id, x: t.graphique?.x ?? t.colonnes[0]?.id, y: t.graphique?.y ?? t.colonnes[1]?.id, sonde: montage.sondes.at(-1)?.id ?? null, grandeur: grandeurs[0] } : null);
  })];
  if (tp) {
    if (!grandeurs.includes(m.grandeur)) m.grandeur = grandeurs[0];
    if (!montage.sondes.some((s) => s.id === m.sonde)) m.sonde = montage.sondes.at(-1)?.id ?? null;
    const colonnes = tp.colonnes.map((c) => [c.id, nomColonne(c)]);
    noeuds.push(
      liste(L.colonneX, colonnes, m.x, (x) => appliquer({ ...m, x })),
      liste(L.colonneY, colonnes, m.y, (y) => appliquer({ ...m, y })),
      liste(L.courbe, montage.sondes.map((s) => [s.id, s.nom]), m.sonde, (sonde) => appliquer({ ...m, sonde })),
      liste(L.grandeur, grandeurs.map((g) => [g, L.grandeurs[g]]), m.grandeur, (grandeur) => appliquer({ ...m, grandeur })));
    const attendueX = montage.analyse.type === "temporelle" ? "s" : "Hz";
    const attendueY = { tension: "V", gainDB: "dB", phase: "°" }[m.grandeur];
    const cx = tp.colonnes.find((c) => c.id === m.x), cy = tp.colonnes.find((c) => c.id === m.y);
    if (cx && cx.unite !== attendueX) noeuds.push(el("p", { classe: "message message-attention" }, L.uniteX(attendueX, cx.unite)));
    if (cy && cy.unite !== attendueY) noeuds.push(el("p", { classe: "message message-attention" }, L.uniteY(attendueY, cy.unite)));
  }
  zone.replaceChildren(...noeuds);
}

function pointsMesures() {
  const m = montage.mesures;
  const tp = tps.find((t) => t.id === m?.tpId);
  if (!tp || !grandeursPossibles().includes(m.grandeur)) return null;
  const jx = tp.colonnes.findIndex((c) => c.id === m.x), jy = tp.colonnes.findIndex((c) => c.id === m.y);
  if (jx < 0 || jy < 0) return null;
  const { valeurs, u } = calculerTableau(tp);
  const exclus = new Set(tp.exclus.map((e) => e.ligne));
  const points = valeurs.map((l, i) => ({ x: l[jx], y: l[jy], ux: u[i][jx], uy: u[i][jy], i }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && !exclus.has(p.i));
  return { points, grandeur: m.grandeur, sondeId: m.sonde, unite: { tension: "V", gainDB: "dB", phase: "°" }[m.grandeur] };
}

function afficherEcarts(c) {
  if (!c) { $("labo-ecarts").replaceChildren(); return; }
  const r = superposer(simulation, c.points, { sondeId: c.sondeId, grandeur: c.grandeur });
  const horsDomaine = r.horsDomaine ? el("p", { classe: "message message-attention" }, L.horsDomaine(r.horsDomaine)) : null;
  if (!r.ecarts.length) { $("labo-ecarts").replaceChildren(...[horsDomaine, el("p", { classe: "vide" }, L.aucunEcart)].filter(Boolean)); return; }
  const max = 100;
  $("labo-ecarts").replaceChildren(...[
    horsDomaine,
    el("p", {}, `${L.rms} : ${ecrireNombre(r.rms, 3)} ${c.unite}`),
    el("div", { classe: "tableau", tabindex: "0", role: "region", "aria-label": L.entetesEcarts[4] }, el("table", {},
      el("thead", {}, el("tr", {}, L.entetesEcarts.map((t) => el("th", { scope: "col" }, t)))),
      el("tbody", {}, r.ecarts.slice(0, max).map((e) => el("tr", {}, el("th", { scope: "row" }, String(e.i + 1)),
        [[e.x, 4], [e.mesure, 4], [e.simule, 4], [e.ecart, 2]].map(([v, n]) => el("td", {}, ecrireNombre(v, n))),
        el("td", {}, e.normalise === null ? T.inconnu : ecrireNombre(e.normalise, 2))))))),
    r.ecarts.length > max ? el("p", { classe: "aide" }, L.resteAfficher(max)) : null,
    el("p", { classe: "aide" }, L.ecartAide),
  ].filter(Boolean));
}
