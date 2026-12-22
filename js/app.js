// Écrans et événements de l'Assistant. Les calculs sont dans les modules de Technique.
import { compiler } from "./formule.js";
import { incertitudeType, unitesParametres, statistiques, calculerTableau, MODELES, ajuster, suspects as chercherSuspects, comparer, formater } from "./calcul.js";
import { lireTexte } from "./import.js";
import * as stockage from "./stockage.js";
import { dessiner, dessinerResidus, versPNG } from "./graphique.js";
import * as rapport from "./rapport.js";
import { EXEMPLE } from "./exemple.js";
import { T, INCERTITUDES, CHAMPS_RAPPORT } from "./textes.js";
import { $, el, lireNombre, ecrireNombre, choisirDans, alerter, confirmer, telecharger, nomFichier, nouvelId, retarder, enFile } from "./outils-ui.js";

const ETAPES = ["mesures", "incertitudes", "graphique", "rapport"];
const CLE_DERNIER = "assistant-tp:dernier";

let tp = null;
let caseActive = null;       // dernière case de mesure touchée
let colonneEditee = null;    // index, ou -1 pour une nouvelle colonne
let ligneAExclure = null;
let importEnAttente = null;
let urlsPhotos = [];
let labo = null;
let montageAOuvrir;            // montage importé, à montrer en arrivant dans le Labo

// ---------- Enregistrement ----------

const programmerEnregistrement = retarder(() => enregistrerMaintenant(), 400);
let aEnregistrer = false;

function modifie() {
  aEnregistrer = true;
  $("etat-enregistrement").textContent = T.enregistrement;
  programmerEnregistrement();
}

const enregistrerMaintenant = enFile(async () => {
  programmerEnregistrement.annuler();
  if (!tp || !aEnregistrer) return;
  aEnregistrer = false;
  const doc = tp;
  try {
    try {
      doc.modifieLe = await stockage.enregistrer(doc);
    } catch (e) {
      if (e?.name !== "Conflit") throw e;
      await enregistrerCopie(doc);
    }
    if (!aEnregistrer) $("etat-enregistrement").textContent = T.enregistre;
  } catch {
    aEnregistrer = true;
    $("etat-enregistrement").textContent = T.echecEnregistrement;
  }
});

/** Le même TP a changé dans un autre onglet : les deux versions sont gardées. */
async function enregistrerCopie(doc) {
  const photos = await stockage.photos(doc.id).catch(() => []);
  doc.id = nouvelId("tp");
  doc.titre = `${doc.titre || T.sansTitre}${T.suffixeCopie}`;
  delete doc.modifieLe;
  doc.modifieLe = await stockage.enregistrer(doc);
  for (const p of photos) await stockage.enregistrerPhoto(doc.id, p.blob).catch(() => alerter(T.photoRefusee));
  retenir(doc.id);
  if (doc !== tp) return;
  $("tp-titre").value = doc.titre;
  $("tp-titre-affiche").textContent = doc.titre;
  await afficherPhotos();
  alerter(T.conflit(doc.titre), "attention");
}

addEventListener("pagehide", enregistrerMaintenant);
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) { enregistrerMaintenant(); return; }
  // De retour sur cet onglet : reprend la version modifiée ailleurs s'il n'y a rien à enregistrer ici.
  if (!tp || aEnregistrer || $("tp").hidden) return;
  const doc = tp;
  const lu = await stockage.charger(doc.id).catch(() => null);
  if (!lu || lu.modifieLe === doc.modifieLe || tp !== doc || aEnregistrer) return;
  tp = lu;
  await montrerTp();
  await naviguer();
});

const retenir = (id) => { try { localStorage.setItem(CLE_DERNIER, id); } catch { /* navigation privée */ } };
const dernier = () => { try { return localStorage.getItem(CLE_DERNIER); } catch { return null; } };

// ---------- Navigation ----------

let messageArrivee = "";   // à montrer sur le prochain écran
let navigation = 0;   // numéro du dernier appel : un appel dépassé pendant une attente s'arrête

async function naviguer() {
  const page = location.hash.slice(1) || "accueil";
  if (page === "contenu") return;
  const appel = ++navigation;
  alerter(messageArrivee, "info");
  messageArrivee = "";
  await enregistrerMaintenant();   // peut afficher une alerte de conflit, à ne pas effacer
  if (appel !== navigation) return;
  const estEtape = ETAPES.includes(page);
  if (estEtape && !tp) {
    const id = dernier();
    const lu = id ? await stockage.charger(id).catch(() => null) : null;
    if (appel !== navigation) return;
    if (!lu) { location.hash = "accueil"; return; }
    tp = lu;
    await montrerTp();
    if (appel !== navigation) return;
  }
  $("accueil").hidden = estEtape || page === "labo";
  $("tp").hidden = !estEtape;
  $("labo").hidden = page !== "labo";
  for (const a of document.querySelectorAll("[data-module]")) {
    marquer(a, (a.dataset.module === "labo") === (page === "labo"), "page");
  }
  if (estEtape) {
    for (const e of ETAPES) $(`etape-${e}`).hidden = e !== page;
    for (const a of document.querySelectorAll("[data-etape]")) marquer(a, a.dataset.etape === page, "step");
    ({ mesures: afficherMesures, incertitudes: afficherIncertitudes, graphique: afficherGraphique, rapport: afficherRapport })[page]();
    scrollTo(0, 0);
    $(`${page}-titre`).focus({ preventScroll: true });
  } else if (page === "labo") {
    await ouvrirLabo();
    scrollTo(0, 0);
  } else {
    await afficherAccueil();
    scrollTo(0, 0);
  }
}

function marquer(a, actif, valeur) {
  if (actif) a.setAttribute("aria-current", valeur);
  else a.removeAttribute("aria-current");
}

async function ouvrirLabo() {
  try {
    labo ??= await import("./labo.js");
    const id = montageAOuvrir;
    montageAOuvrir = undefined;
    await labo.ouvrir(id);
  } catch (e) {
    console.error(e);
    alerter(T.laboIndisponible);
  }
}

// ---------- Accueil ----------

async function afficherAccueil() {
  let liste = [];
  try {
    liste = (await stockage.lister()).filter((x) => x.genre !== "montage");
  } catch {
    alerter(T.stockageImpossible);
  }
  $("accueil-vide").hidden = liste.length > 0;
  $("liste-tp").replaceChildren(...liste.map((x) => {
    const titre = x.titre || T.sansTitre;
    const n = (x.lignes ?? []).filter((l) => l.some((v) => v !== null)).length;
    return el("li", { classe: "carte" },
      el("button", { type: "button", classe: "bouton", onclick: () => ouvrirTp(x.id), "aria-label": `${T.ouvrir} ${titre}` }, titre),
      el("span", { classe: "aide" }, [dateLisible(x.date), T.nbMesures(n)].filter(Boolean).join(", ")),
      el("button", { type: "button", classe: "bouton bouton-danger", onclick: () => supprimerTp(x), "aria-label": `${T.supprimer} ${titre}` }, T.supprimer));
  }));
}

function dateLisible(d) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

function dateDuJour() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

function colonneVide(nom, symbole) {
  return { id: nouvelId("c"), nom, symbole, unite: "", formule: null, incertitude: { type: "aucune" } };
}

function tpVide() {
  const colonnes = [colonneVide("Grandeur x", "x"), colonneVide("Grandeur y", "y")];
  return {
    version: 1, genre: "tp", id: nouvelId("tp"), titre: T.nouveauTitre, date: dateDuJour(),
    objectif: "", materiel: "", protocole: "", analyse: "", conclusion: "",
    colonnes, lignes: Array.from({ length: 5 }, () => [null, null]), exclus: [],
    graphique: { x: colonnes[0].id, y: colonnes[1].id, modele: "", logX: false, logY: false }, theorie: [],
  };
}

async function commencer(nouveau) {
  await enregistrerMaintenant();
  tp = nouveau;
  retenir(tp.id);
  modifie();
  await enregistrerMaintenant();
  navigator.storage?.persist?.().catch(() => {});
  await montrerTp();
}

async function ouvrirTp(id, etape = "mesures") {
  await enregistrerMaintenant();
  tp = await stockage.charger(id);
  retenir(id);
  await montrerTp();
  location.hash = etape;
}

async function supprimerTp(x) {
  if (!await confirmer(T.supprimerTp(x.titre || T.sansTitre), T.supprimer)) return;
  await stockage.supprimer(x.id);
  if (tp?.id === x.id) { tp = null; aEnregistrer = false; }
  await afficherAccueil();
  $("nouveau-tp").focus();
}

async function montrerTp() {
  // Une valeur théorique sans modèle vient de l'exemple ou d'une ancienne sauvegarde : elle va avec le graphique enregistré.
  for (const t of tp.theorie) if (!t.modele) Object.assign(t, { modele: tp.graphique.modele, x: tp.graphique.x, y: tp.graphique.y });
  $("tp-titre").value = tp.titre ?? "";
  $("tp-date").value = tp.date ?? "";
  $("tp-titre-affiche").textContent = tp.titre || T.sansTitre;
  $("tp-fictif").hidden = !tp.fictif;
  $("etat-enregistrement").textContent = "";
  caseActive = null;
  fermerImport();
  $("zone-collage").hidden = true;
  await afficherPhotos();
}

$("nouveau-tp").onclick = async () => { await commencer(tpVide()); location.hash = "mesures"; };
$("essayer-exemple").onclick = async () => {
  await commencer({ ...structuredClone(EXEMPLE), id: nouvelId("tp"), genre: "tp", fictif: true });
  location.hash = "graphique";
};
$("importer-json").onchange = async (ev) => {
  const texte = await lireFichier(ev.target);
  if (texte === null) return;
  try {
    const lu = await stockage.importerJSON(texte);
    if (lu.genre === "montage") { montageAOuvrir = lu.id; location.hash = "labo"; return; }
    messageArrivee = T.sauvegardeOuverte;
    await ouvrirTp(lu.id);
  } catch { alerter(T.sauvegardeIllisible); }
};
$("exporter-json").onclick = () => telecharger(stockage.exporterJSON(tp), nomFichier(tp.titre, "json"), "application/json");
$("tp-titre").oninput = (ev) => { tp.titre = ev.target.value; $("tp-titre-affiche").textContent = tp.titre || T.sansTitre; modifie(); rafraichirApercu(); };
$("tp-date").onchange = (ev) => { tp.date = ev.target.value; modifie(); rafraichirApercu(); };

async function lireFichier(champ) {
  const f = champ.files[0];
  champ.value = "";
  if (!f) return null;
  const octets = await f.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(octets); }
  catch { return new TextDecoder("windows-1252").decode(octets); }   // CSV d'Excel
}

// ---------- 1. Mesures ----------

const nomColonne = (c) => (c.unite ? `${c.nom} (${c.unite})` : c.nom);
const indexColonne = (ref) => (typeof ref === "number" ? ref : tp.colonnes.findIndex((c) => c.id === ref));

function afficherMesures() {
  const tete = el("tr", {}, el("th", { scope: "col" }, el("span", { classe: "visuellement-cache" }, "Ligne")),
    tp.colonnes.map((c, j) => el("th", { scope: "col" },
      el("button", { type: "button", classe: "bouton", onclick: () => ouvrirColonne(j), "aria-label": T.modifierColonne(nomColonne(c)) },
        nomColonne(c), c.formule !== null ? el("small", {}, ` ${T.calculee}`) : null))),
    el("td", {}));
  $("tableau-mesures").replaceChildren(el("thead", {}, tete), el("tbody", {}, tp.lignes.map((_, i) => ligneTableau(i))));
  rafraichirCalculs();
}

function ligneTableau(i) {
  const exclu = tp.exclus.some((e) => e.ligne === i);
  return el("tr", { classe: exclu ? "ligne-exclue" : "" },
    el("th", { scope: "row" }, String(i + 1)),
    tp.colonnes.map((c, j) => el("td", {}, c.formule !== null
      ? el("output", { "data-ligne": i, "data-colonne": j })
      : el("input", {
        type: "text", inputMode: "decimal", autocomplete: "off", enterKeyHint: "next",
        value: ecrireNombre(tp.lignes[i][j]), "data-ligne": i, "data-colonne": j,
        "aria-label": `${nomColonne(c)}, ligne ${i + 1}`,
      }))),
    el("td", {}, el("button", { type: "button", classe: "bouton bouton-danger", "aria-label": T.supprimerLigne(i + 1), onclick: () => supprimerLigne(i) }, "×")));
}

function rafraichirCalculs() {
  const r = calculerTableau(tp);
  for (const o of $("tableau-mesures").querySelectorAll("output")) {
    o.textContent = ecrireNombre(r.valeurs[o.dataset.ligne]?.[o.dataset.colonne], 5);
  }
  const erreurs = [...new Set(r.erreurs.map((e) => {
    const c = tp.colonnes[indexColonne(e.colonne)];
    return `${c ? `${c.nom}, ` : ""}${Number.isInteger(e.ligne) ? `ligne ${e.ligne + 1} : ` : ""}${e.message}`;
  }))];
  $("erreurs-tableau").hidden = erreurs.length === 0;
  $("erreurs-tableau").replaceChildren(...erreurs.slice(0, 5).map((m) => el("li", {}, m)));
}

function lireCase(champ) {
  const v = lireNombre(champ.value);
  const illisible = Number.isNaN(v);
  champ.toggleAttribute("aria-invalid", false);
  if (illisible) { champ.setAttribute("aria-invalid", "true"); champ.title = T.illisible; } else champ.title = "";
  tp.lignes[champ.dataset.ligne][champ.dataset.colonne] = illisible ? null : v;
  rafraichirCalculs();
  modifie();
}

const tableau = $("tableau-mesures");
tableau.addEventListener("focusin", (ev) => { if (ev.target.matches("input")) caseActive = ev.target; });
tableau.addEventListener("input", (ev) => lireCase(ev.target));
tableau.addEventListener("keydown", (ev) => {
  if (!ev.target.matches("input")) return;
  if (ev.key === "Tab") { tabuler(ev); return; }
  const { ligne, colonne } = ev.target.dataset;
  const pas = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[ev.key];
  if (!pas) return;
  ev.preventDefault();
  if (ev.key === "Enter" && Number(ligne) === tp.lignes.length - 1) ajouterLigne();
  viserCase(Number(ligne) + pas, colonne);
});
tableau.addEventListener("paste", (ev) => {
  const texte = ev.clipboardData?.getData("text/plain") ?? "";
  if (!/[\t\n;]/.test(texte.trim())) return;
  ev.preventDefault();
  collerDansCases(ev.target, texte);
});

/** Tab va de case en case sans passer par « Supprimer la ligne ». Sur une dernière ligne vide, il sort du tableau. */
function tabuler(ev) {
  const cases = [...tableau.querySelectorAll("input")];
  const i = cases.indexOf(ev.target), ligne = Number(ev.target.dataset.ligne);
  let suivante = cases[i + (ev.shiftKey ? -1 : 1)];
  if (!suivante && !ev.shiftKey && tp.lignes[ligne].some((v) => v !== null)) {
    ajouterLigne();
    suivante = tableau.querySelector(`input[data-ligne="${ligne + 1}"]`);
  }
  if (!suivante) return;
  ev.preventDefault();
  suivante.focus();
  suivante.select();
}

/** Des nombres copiés d'un tableur remplissent le tableau à partir de la case choisie. Tout autre texte passe par l'import. */
async function collerDansCases(champ, texte) {
  const bloc = texte.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").map((l) => l.split("\t").map(lireNombre));
  const l0 = Number(champ.dataset?.ligne), c0 = Number(champ.dataset?.colonne), largeur = Math.max(...bloc.map((l) => l.length));
  const cibles = tp.colonnes.slice(c0, c0 + largeur);
  if (!champ.matches("input") || bloc.flat().some(Number.isNaN) || cibles.length < largeur || cibles.some((c) => c.formule !== null)) {
    proposerImport(texte);
    return;
  }
  const remplace = bloc.some((l, i) => l.some((v, j) => { const avant = tp.lignes[l0 + i]?.[c0 + j] ?? null; return avant !== null && avant !== v; }));
  if (remplace && !await confirmer(T.confirmerCollage, T.remplacer)) return;
  while (tp.lignes.length < l0 + bloc.length) tp.lignes.push(tp.colonnes.map(() => null));
  bloc.forEach((l, i) => l.forEach((v, j) => { tp.lignes[l0 + i][c0 + j] = v; }));
  modifie();
  afficherMesures();
  viserCase(l0 + bloc.length - 1, c0);
}

function viserCase(i, j) {
  const c = tableau.querySelector(`input[data-ligne="${i}"][data-colonne="${j}"]`);
  c?.focus();
  c?.select();
}

function ajouterLigne() {
  tp.lignes.push(tp.colonnes.map(() => null));
  tableau.tBodies[0].append(ligneTableau(tp.lignes.length - 1));
  modifie();
}

async function supprimerLigne(i) {
  if (tp.lignes[i].some((v) => v !== null) && !await confirmer(T.confirmerLigne(i + 1), T.supprimer)) return;
  tp.lignes.splice(i, 1);
  tp.exclus = tp.exclus.filter((e) => e.ligne !== i).map((e) => (e.ligne > i ? { ...e, ligne: e.ligne - 1 } : e));
  caseActive = null;
  modifie();
  afficherMesures();
  $("ajouter-ligne").focus();
}

$("ajouter-ligne").onclick = () => {
  ajouterLigne();
  viserCase(tp.lignes.length - 1, tp.colonnes.findIndex((c) => c.formule === null));
};
$("ajouter-colonne").onclick = () => ouvrirColonne(-1);

// Le clavier décimal de l'iPhone n'a ni signe moins ni exposant : ces boutons agissent sur la case en cours sans la quitter.
for (const id of ["changer-signe", "inserer-exposant"]) $(id).addEventListener("pointerdown", (ev) => ev.preventDefault());
function surCase(transformer) {
  if (!caseActive?.isConnected) { alerter(T.touchezCase, "attention"); return; }
  alerter("");
  caseActive.value = transformer(caseActive.value.trim());
  caseActive.focus();
  lireCase(caseActive);
}
// Le signe porte sur l'exposant tant qu'on est en train de l'écrire.
$("changer-signe").onclick = () => surCase((v) => {
  const [m, e] = v.split(/e/i);
  const inverser = (t) => (/^[-\u2212]/.test(t) ? t.slice(1) : `\u2212${t.replace(/^\+/, "")}`);
  return e === undefined ? inverser(m) : `${m}e${inverser(e)}`;
});
$("inserer-exposant").onclick = () => surCase((v) => (/e/i.test(v) ? v : `${v || "1"}e`));

// Colonnes

function ouvrirColonne(j) {
  colonneEditee = j;
  const c = j < 0 ? colonneVide("", "") : tp.colonnes[j];
  $("colonne-titre").textContent = j < 0 ? "Nouvelle colonne" : T.modifierColonne(c.nom);
  $("colonne-nom").value = c.nom;
  $("colonne-symbole").value = c.symbole;
  $("colonne-unite").value = c.unite;
  $("colonne-calculee").checked = c.formule !== null;
  $("colonne-formule").value = c.formule ?? "";
  $("colonne-bloc-formule").hidden = c.formule === null;
  $("colonne-aide").textContent = T.aideFormule(tp.colonnes.filter((x) => x !== c).map((x) => x.symbole));
  $("colonne-supprimer").hidden = j < 0 || tp.colonnes.length < 2;
  erreurColonne("");
  $("dialogue-colonne").showModal();
}

function erreurColonne(texte) { $("colonne-erreur").textContent = texte; $("colonne-erreur").hidden = !texte; }
$("colonne-calculee").onchange = (ev) => { $("colonne-bloc-formule").hidden = !ev.target.checked; };
$("colonne-annuler").onclick = () => $("dialogue-colonne").close();

function controlerColonne({ nom, symbole, formule }, autres) {
  if (!nom) return T.nomVide;
  if (!/^\p{L}[\p{L}\d_]*$/u.test(symbole)) return T.symboleInvalide;
  if (!compiler(symbole).variables?.includes(symbole)) return T.symboleReserve;
  if (autres.some((c) => c.symbole === symbole)) return T.symbolePris;
  if (formule === null) return "";
  if (!formule) return T.formuleVide;
  const f = compiler(formule);
  if (!f.ok) return f.erreur;
  if (f.variables.includes(symbole)) return T.formuleElleMeme;
  const inconnu = f.variables.find((v) => !autres.some((c) => c.symbole === v));
  return inconnu ? T.formuleInconnue(inconnu) : "";
}

$("form-colonne").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const j = colonneEditee;
  const ancienne = tp.colonnes[j];
  const saisie = {
    nom: $("colonne-nom").value.trim(),
    symbole: $("colonne-symbole").value.trim(),
    unite: $("colonne-unite").value.trim(),
    formule: $("colonne-calculee").checked ? $("colonne-formule").value.trim() : null,
  };
  if (!saisie.symbole && saisie.nom) saisie.symbole = symboleDepuis(saisie.nom, tp.colonnes.filter((c) => c !== ancienne));
  const erreur = controlerColonne(saisie, tp.colonnes.filter((c) => c !== ancienne));
  if (erreur) { erreurColonne(erreur); return; }
  $("dialogue-colonne").close();
  if (j < 0) {
    tp.colonnes.push({ ...colonneVide("", ""), ...saisie });
    for (const l of tp.lignes) l.push(null);
  } else {
    if (ancienne.formule === null && saisie.formule !== null && tp.lignes.some((l) => l[j] !== null)) {
      if (!await confirmer(T.formuleRemplace, T.remplacerParFormule)) return;
    }
    if (saisie.formule !== null) for (const l of tp.lignes) l[j] = null;
    if (saisie.symbole !== ancienne.symbole) {
      for (const c of tp.colonnes) if (c.formule) c.formule = renommer(c.formule, ancienne.symbole, saisie.symbole);
    }
    Object.assign(ancienne, saisie);
  }
  modifie();
  afficherMesures();
});

export function renommer(formule, ancien, nouveau) {
  // Les nombres sont reconnus d'abord : le « e » de 2e-3 n'est pas un symbole.
  return formule.replace(/(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?|[\p{L}_][\p{L}\d_]*/gu, (m) => (m === ancien ? nouveau : m));
}
console.assert(renommer("2e-3*e", "e", "d") === "2e-3*d", "renommer sans toucher aux exposants");
console.assert(renommer("20*log10(Us/Ue)+Us2", "Us", "Uc") === "20*log10(Uc/Ue)+Us2", "renommer un symbole entier");

function symboleDepuis(nom, autres) {
  let s = nom.replace(/[^\p{L}\d_]/gu, "").replace(/^[\d_]+/, "").slice(0, 12);
  if (!s || !compiler(s).variables?.includes(s)) s = `v_${s}`;
  const pris = (x) => autres.some((c) => c.symbole === x);
  let essai = s;
  for (let n = 2; pris(essai); n++) essai = `${s}_${n}`;
  return essai;
}

$("colonne-supprimer").onclick = async () => {
  const j = colonneEditee;
  const c = tp.colonnes[j];
  $("dialogue-colonne").close();
  if (tp.lignes.some((l) => l[j] !== null) && !await confirmer(T.confirmerColonne(c.nom), T.supprimer)) return;
  tp.colonnes.splice(j, 1);
  for (const l of tp.lignes) l.splice(j, 1);
  for (const axe of ["x", "y"]) if (tp.graphique[axe] === c.id) tp.graphique[axe] = null;
  modifie();
  afficherMesures();
};

// Import

$("ouvrir-collage").onclick = () => { fermerImport(); $("zone-collage").hidden = false; $("texte-colle").focus(); };
$("fermer-collage").onclick = () => { $("zone-collage").hidden = true; $("ouvrir-collage").focus(); };
$("lire-collage").onclick = () => {
  const texte = $("texte-colle").value;
  if (!texte.trim()) { alerter(T.importVide, "attention"); return; }
  proposerImport(texte);
};
$("importer-csv").onchange = async (ev) => {
  const texte = await lireFichier(ev.target);
  if (texte !== null) proposerImport(texte);
};

function proposerImport(texte) {
  const lu = lireTexte(texte);
  if (!lu.ok) { alerter(lu.erreur); return; }
  alerter("");
  importEnAttente = lu;
  const largeur = Math.max(lu.entetes.length, ...lu.lignes.map((l) => l.length));
  const montrees = lu.lignes.slice(0, 8);
  $("zone-collage").hidden = true;
  $("apercu-import").hidden = false;
  $("apercu-resume").textContent = `${T.importResume(lu.lignes.length, largeur)}${lu.lignes.length > 8 ? ` ${T.importTronque(8)}` : ""}`;
  $("apercu-avertissements").hidden = !lu.avertissements?.length;
  $("apercu-avertissements").replaceChildren(...(lu.avertissements ?? []).map((a) => el("li", {}, a)));
  $("apercu-tableau").replaceChildren(
    el("thead", {}, el("tr", {}, Array.from({ length: largeur }, (_, j) => el("th", { scope: "col" }, enteteImport(lu, j))))),
    el("tbody", {}, montrees.map((l) => el("tr", {}, Array.from({ length: largeur }, (_, j) => el("td", {}, ecrireNombre(l[j])))))));
  $("import-ajouter").hidden = tableauVide();
  $("apercu-import").querySelector("h3").focus();
}

function enteteImport(lu, j) {
  const e = lu.entetes[j];
  return e?.nom ? nomColonne(e) : T.colonne(j + 1);
}
const tableauVide = () => tp.lignes.every((l) => l.every((v) => v === null));
function fermerImport() { importEnAttente = null; $("apercu-import").hidden = true; }

$("import-annuler").onclick = () => { fermerImport(); $("ouvrir-collage").focus(); };
$("import-remplacer").onclick = async () => {
  if (!tableauVide() && !await confirmer(T.confirmerRemplacement, T.remplacer)) return;
  const lu = importEnAttente;
  const largeur = Math.max(lu.entetes.length, ...lu.lignes.map((l) => l.length));
  const colonnes = [];
  for (let j = 0; j < largeur; j++) {
    const nom = lu.entetes[j]?.nom || T.colonne(j + 1);
    colonnes.push({ ...colonneVide(nom, symboleDepuis(nom, colonnes)), unite: lu.entetes[j]?.unite ?? "" });
  }
  tp.colonnes = colonnes;
  tp.lignes = lu.lignes.map((l) => colonnes.map((_, j) => l[j] ?? null));
  tp.exclus = [];
  tp.theorie = [];
  tp.graphique = { ...tp.graphique, x: colonnes[0]?.id ?? null, y: colonnes[1]?.id ?? null };
  finirImport();
};
$("import-ajouter").onclick = () => {
  const lu = importEnAttente;
  const mesurees = tp.colonnes.map((c, j) => (c.formule === null ? j : -1)).filter((j) => j >= 0);
  const largeur = Math.max(...lu.lignes.map((l) => l.length));
  if (largeur > mesurees.length) { alerter(T.importTropDeColonnes(largeur, mesurees.length)); return; }
  while (tp.lignes.length && tp.lignes.at(-1).every((v) => v === null) && !tp.exclus.some((e) => e.ligne === tp.lignes.length - 1)) tp.lignes.pop();
  for (const l of lu.lignes) {
    const ligne = tp.colonnes.map(() => null);
    l.forEach((v, k) => { ligne[mesurees[k]] = v ?? null; });
    tp.lignes.push(ligne);
  }
  finirImport();
};
function finirImport() {
  $("texte-colle").value = "";
  fermerImport();
  modifie();
  afficherMesures();
  $("mesures-titre").focus();
}

// Photos

$("ajouter-photo").onchange = async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = "";
  if (!f) return;
  try { await stockage.enregistrerPhoto(tp.id, f); await afficherPhotos(); }
  catch { alerter(T.photoRefusee); }
};

async function afficherPhotos() {
  urlsPhotos.forEach((u) => URL.revokeObjectURL(u));
  urlsPhotos = [];
  const liste = await stockage.photos(tp.id).catch(() => []);
  $("photos").hidden = liste.length === 0;
  $("photos").replaceChildren(...liste.map((p, n) => {
    const url = URL.createObjectURL(p.blob);
    urlsPhotos.push(url);
    return el("figure", {}, el("img", { src: url, alt: T.photo(n + 1) }),
      el("button", {
        type: "button", classe: "bouton bouton-danger", "aria-label": `${T.supprimer} ${T.photo(n + 1)}`,
        onclick: async () => {
          if (!await confirmer(T.supprimerPhoto, T.supprimer)) return;
          await stockage.supprimerPhoto(p.id);
          await afficherPhotos();
        },
      }, T.supprimer));
  }));
}

// ---------- 2. Incertitudes ----------

$("aide-incertitudes").replaceChildren(...Object.values(INCERTITUDES).flatMap((t) => [el("dt", {}, t.nom), el("dd", {}, t.aide)]));

function afficherIncertitudes() {
  $("liste-incertitudes").replaceChildren(...tp.colonnes.map(carteIncertitude));
}

function carteIncertitude(c, j) {
  if (c.formule !== null) {
    return el("section", { classe: "carte" }, el("h3", {}, nomColonne(c)), el("p", { classe: "aide" }, `${c.formule}. ${T.heritee}`), apercuU(c, j));
  }
  const champs = el("div", {});
  const apercu = el("div", {});
  const brouillon = { ...c.incertitude };
  const actualiser = () => {
    const def = INCERTITUDES[brouillon.type];
    const complet = def.champs.every(([cle]) => Number.isFinite(brouillon[cle]) && brouillon[cle] >= 0);
    // Une saisie incomplète compte comme « non renseignée », jamais comme zéro.
    c.incertitude = complet ? { type: brouillon.type, ...Object.fromEntries(def.champs.map(([cle]) => [cle, brouillon[cle]])) } : { type: "aucune" };
    apercu.replaceChildren(complet ? apercuU(c, j) : el("p", { classe: "message message-attention" }, T.incertitudeIncomplete));
  };
  const montrerChamps = () => {
    const def = INCERTITUDES[brouillon.type];
    champs.replaceChildren(el("p", { classe: "aide" }, def.aide), ...def.champs.map(([cle, nom]) => el("label", { classe: "champ" },
      cle === "pas" || cle === "valeur" ? `${nom}${c.unite ? ` (${c.unite})` : ""}` : nom,
      el("input", {
        type: "text", inputMode: "decimal", autocomplete: "off", value: ecrireNombre(brouillon[cle]),
        oninput: (ev) => {
          const v = lireNombre(ev.target.value);
          brouillon[cle] = v;
          if (Number.isNaN(v) || v < 0) ev.target.setAttribute("aria-invalid", "true"); else ev.target.removeAttribute("aria-invalid");
          actualiser();
          modifie();
        },
      }))));
  };
  const choix = el("select", { onchange: (ev) => { brouillon.type = ev.target.value; montrerChamps(); actualiser(); modifie(); } });
  choisirDans(choix, Object.entries(INCERTITUDES).map(([id, t]) => [id, t.nom]), brouillon.type);
  montrerChamps();
  actualiser();
  return el("section", { classe: "carte" }, el("h3", {}, nomColonne(c)), el("label", { classe: "champ" }, T.source, choix), champs, apercu, blocRepetees(c, j));
}

function apercuU(c, j) {
  const r = calculerTableau(tp);
  const i = r.valeurs.findIndex((l) => Number.isFinite(l[j]));
  if (i < 0) return el("p", {});
  const x = r.valeurs[i][j];
  const u = c.formule === null ? incertitudeType(x, c.incertitude) : r.u[i][j];
  return el("p", {}, T.exempleU(valeurAvecU(x, u, c.unite)));
}

function valeurAvecU(x, u, unite) {
  return Number.isFinite(u) ? formater(x, u, unite) : `${ecrireNombre(x, 5)}${unite ? ` ${unite}` : ""} (${T.inconnu})`;
}

function blocRepetees(c, j) {
  const v = tp.lignes.filter((_, i) => !tp.exclus.some((e) => e.ligne === i)).map((l) => l[j]).filter((x) => x !== null);
  if (v.length < 2) return null;
  const s = statistiques(v);
  const unite = c.unite ? ` ${c.unite}` : "";
  return el("details", {}, el("summary", {}, T.repetees), el("p", { classe: "aide" }, T.repeteesAide),
    el("dl", {}, el("dt", {}, `${T.moyenne} (${s.n})`), el("dd", {}, formater(s.moyenne, s.uMoyenne, c.unite)),
      el("dt", {}, T.ecartType), el("dd", {}, `${ecrireNombre(s.ecartType, 3)}${unite}`),
      el("dt", {}, T.uMoyenne), el("dd", {}, `${ecrireNombre(s.uMoyenne, 2)}${unite}`)));
}

// ---------- 3. Graphique ----------

/** Valeur théorique d'un paramètre, pour le modèle et les colonnes du graphique actuel. */
function theorieDe(parametre) {
  const g = tp.graphique;
  return tp.theorie.find((t) => t.parametre === parametre && t.modele === g.modele && t.x === g.x && t.y === g.y);
}

/** Tout ce qui se déduit du TP, sans toucher à l'écran. */
function analyser() {
  const g = tp.graphique;
  const tab = calculerTableau(tp);
  const jx = indexColonne(g.x), jy = indexColonne(g.y);
  const r = { tableau: tab, points: [], exclus: [], ajustement: null, suspects: [], comparaisons: [], unites: [], masques: [], horsLog: 0, cx: tp.colonnes[jx], cy: tp.colonnes[jy] };
  if (jx < 0 || jy < 0 || jx === jy) return r;
  tab.valeurs.forEach((l, i) => {
    const p = { x: l[jx], y: l[jy], ux: tab.u[i][jx], uy: tab.u[i][jy], i };
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const masque = (g.logX && p.x <= 0) || (g.logY && p.y <= 0);
    const e = tp.exclus.find((x) => x.ligne === i);
    if (masque) { r.horsLog++; if (!e) r.masques.push(i); }
    if (e) r.exclus.push({ ...p, raison: e.raison }); else r.points.push(p);
  });
  if (g.modele && MODELES[g.modele] && r.points.length) {
    r.ajustement = { modele: g.modele, ...ajuster(r.points, g.modele) };
    if (r.ajustement.ok) {
      r.suspects = chercherSuspects(r.ajustement);
      r.unites = unitesParametres(g.modele, r.cx.unite, r.cy.unite);
      r.ajustement.parametres.forEach((p, k) => {
        const t = theorieDe(p.nom), unite = r.unites[k] ?? "";
        // Pas d'écart entre deux unités différentes : 1,6 kHz et 1600 Hz ne se soustraient pas.
        if (!t || !Number.isFinite(t.valeur) || (t.unite ?? "") !== unite) return;
        r.comparaisons.push({ parametre: p.nom, valeur: p.valeur, u: p.u, reference: t.valeur, uRef: t.u, unite, ...comparer(p.valeur, p.u, t.valeur, t.u) });
      });
    }
  }
  return r;
}

function tracer(r) {
  const g = tp.graphique;
  dessiner($("svg-graphique"), {
    points: r.points, exclus: r.exclus, suspects: r.suspects, ajustement: r.ajustement?.ok ? r.ajustement : null,
    titreX: nomColonne(r.cx), titreY: nomColonne(r.cy), logX: g.logX, logY: g.logY,
  });
}

function afficherGraphique() {
  const g = tp.graphique;
  const colonnes = tp.colonnes.map((c) => [c.id, nomColonne(c)]);
  g.x = tp.colonnes.some((c) => c.id === g.x) ? g.x : tp.colonnes[0]?.id;
  g.y = tp.colonnes.some((c) => c.id === g.y) ? g.y : tp.colonnes.find((c) => c.id !== g.x)?.id;
  choisirDans($("choix-x"), colonnes, g.x);
  choisirDans($("choix-y"), colonnes, g.y);
  choisirDans($("choix-modele"), [["", T.sansModele], ...Object.entries(MODELES).map(([id, m]) => [id, `${m.nom} : ${m.equation}`])], g.modele);
  $("log-x").checked = g.logX;
  $("log-y").checked = g.logY;
  rafraichirGraphique();
}

function rafraichirGraphique() {
  const r = analyser();
  const vide = r.points.length + r.exclus.length === 0;
  $("graphique-corps").hidden = vide;
  $("graphique-vide").hidden = !vide && !r.horsLog;
  $("graphique-vide").textContent = !vide ? [T.pointsHorsLog(r.horsLog), r.ajustement?.ok && r.masques.length ? T.masquesComptes(T.lignes(r.masques)) : ""].join(" ").trim()
    : r.cx && r.cx === r.cy ? T.memeColonne : T.graphiqueVide;
  if (vide) return;
  tracer(r);
  $("graphique-legende").textContent = T.legende(nomColonne(r.cy), nomColonne(r.cx));
  afficherAjustement(r);
  afficherSuspects(r);
  const ok = Boolean(r.ajustement?.ok);
  $("bloc-residus").hidden = !ok;
  if (ok && $("bloc-residus").open) tracerResidus(r);
  afficherTheorie(r);
}

function tracerResidus(r) {
  dessinerResidus($("svg-residus"), { residus: r.ajustement.residus, suspects: r.suspects, titreX: nomColonne(r.cx), titreY: `Résidu${r.cy.unite ? ` (${r.cy.unite})` : ""}` });
}
$("bloc-residus").ontoggle = (ev) => { if (ev.target.open) { const r = analyser(); if (r.ajustement?.ok) tracerResidus(r); } };

function textePoids(a) {
  if (a.pondere) return [T.pondere, a.uxInconnue ? T.uxInconnue : "", T.chi2Aide].filter(Boolean).join(" ");
  const n = a.nonPondere;
  if (!n?.lignes?.length) return T.nonPondere;
  return (n.cause === "nulle" ? T.nonPondereNulle : T.nonPondereInconnue)(T.lignes(n.lignes));
}

function afficherAjustement({ ajustement: a, unites }) {
  const zone = $("resultat-ajustement");
  if (!a) { zone.replaceChildren(el("p", { classe: "vide" }, T.pasDAjustement)); return; }
  if (!a.ok) { zone.replaceChildren(el("p", { classe: "message message-erreur" }, a.erreur)); return; }
  zone.replaceChildren(
    el("p", {}, MODELES[a.modele].equation),
    el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, T.parametre), el("th", { scope: "col" }, T.valeur))),
      el("tbody", {}, a.parametres.map((p, k) => el("tr", {}, el("th", { scope: "row" }, p.nom), el("td", {}, valeurAvecU(p.valeur, p.u, unites[k] ?? ""), unites[k] === null ? `, ${T.uniteACompleter}` : ""))))),
    el("dl", {}, Number.isFinite(a.r2) ? [el("dt", {}, T.r2), el("dd", {}, ecrireNombre(a.r2, 5))] : null,
      a.pondere && Number.isFinite(a.chi2Reduit) ? [el("dt", {}, T.chi2), el("dd", {}, ecrireNombre(a.chi2Reduit, 3))] : null),
    el("p", { classe: "aide" }, textePoids(a)));
}

function afficherSuspects(r) {
  const decrire = (p) => `${T.ligne(p.i + 1)} : ${r.cx.symbole} = ${ecrireNombre(p.x, 5)}, ${r.cy.symbole} = ${ecrireNombre(p.y, 5)}`;
  const parLigne = new Map(r.points.map((p) => [p.i, p]));
  $("liste-suspects").replaceChildren(...(r.suspects.length
    ? r.suspects.map((s) => el("li", {}, el("p", {}, decrire(parLigne.get(s.i))), el("p", { classe: "aide" }, s.raison),
      el("button", { type: "button", classe: "bouton", onclick: () => demanderExclusion(s.i) , "aria-label": `Exclure la ligne ${s.i + 1}` }, T.exclure)))
    : [el("li", { classe: "vide" }, r.ajustement?.ok ? T.aucunSuspect : T.suspectsSansModele)]));
  choisirDans($("choix-exclusion"), [["", T.choisirPoint], ...r.points.map((p) => [String(p.i), decrire(p)])], "");
  $("liste-exclus").replaceChildren(...(r.exclus.length
    ? r.exclus.map((p) => el("li", {}, el("p", {}, decrire(p)), el("p", { classe: "aide" }, p.raison),
      el("button", {
        type: "button", classe: "bouton", "aria-label": `Réintégrer la ligne ${p.i + 1}`,
        onclick: () => { tp.exclus = tp.exclus.filter((e) => e.ligne !== p.i); modifie(); rafraichirGraphique(); },
      }, T.reintegrer)))
    : [el("li", { classe: "vide" }, T.aucunExclu)]));
}

function demanderExclusion(i) {
  ligneAExclure = i;
  $("exclusion-titre").textContent = `Exclure la ligne ${i + 1}`;
  $("exclusion-raison").value = "";
  $("exclusion-erreur").hidden = true;
  $("dialogue-exclusion").showModal();
}
$("choix-exclusion").onchange = (ev) => { if (ev.target.value !== "") demanderExclusion(Number(ev.target.value)); };
$("exclusion-annuler").onclick = () => $("dialogue-exclusion").close();
$("dialogue-exclusion").addEventListener("close", () => { $("choix-exclusion").value = ""; });
$("form-exclusion").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const raison = $("exclusion-raison").value.trim();
  if (!raison) { $("exclusion-erreur").textContent = T.raisonVide; $("exclusion-erreur").hidden = false; return; }
  tp.exclus.push({ ligne: ligneAExclure, raison });
  $("dialogue-exclusion").close();
  modifie();
  rafraichirGraphique();
});

function afficherTheorie(r) {
  const zone = $("liste-theorie");
  if (!r.ajustement?.ok) { zone.replaceChildren(el("p", { classe: "vide" }, T.theorieSansModele)); return; }
  zone.replaceChildren(...r.ajustement.parametres.map((p, k) => {
    const unite = r.unites[k] ?? "";
    const avecUnite = (nom) => (r.unites[k] === null ? `${nom} (${T.memeUnite})` : unite ? `${nom} (${unite})` : nom);
    const resultat = el("div", { "aria-live": "polite" });
    const actuelle = () => { const t = theorieDe(p.nom); return t && (t.unite ?? "") === unite ? t : null; };
    const perimee = () => { const t = theorieDe(p.nom); return t && !actuelle() && Number.isFinite(t.valeur) ? t : null; };
    const lire = () => actuelle() ?? {};
    const montrer = () => {
      const t = perimee();
      resultat.replaceChildren(...(t ? [el("p", { classe: "message message-attention" }, T.theorieAutreUnite(ecrireNombre(t.valeur), t.unite, unite))]
        : resultatTheorie(analyser().comparaisons.find((c) => c.parametre === p.nom))));
    };
    const changer = (cle, v) => {
      let t = actuelle();
      if (!t) {
        const { modele, x, y } = tp.graphique, ancienne = theorieDe(p.nom);
        t = { parametre: p.nom, valeur: null, u: null, unite, modele, x, y };
        tp.theorie = [...tp.theorie.filter((a) => a !== ancienne), t];
      }
      t[cle] = v;
      if (t.valeur === null && t.u === null) tp.theorie = tp.theorie.filter((x) => x !== t);
      modifie();
      montrer();
    };
    const nombre = (cle, nom) => el("label", { classe: "champ" }, nom, el("input", {
      type: "text", inputMode: "decimal", autocomplete: "off", value: ecrireNombre(lire()[cle]),
      oninput: (ev) => {
        const v = lireNombre(ev.target.value);
        const faux = Number.isNaN(v) || (cle === "u" && v < 0);
        if (faux) ev.target.setAttribute("aria-invalid", "true"); else ev.target.removeAttribute("aria-invalid");
        changer(cle, faux ? null : v);
      },
    }));
    montrer();
    return el("fieldset", {}, el("legend", {}, `${T.parametre} ${p.nom}`), nombre("valeur", avecUnite(T.reference)), nombre("u", avecUnite(T.uReference)),
      resultat);
  }));
}

function resultatTheorie(c) {
  if (!c) return [];
  const unite = c.unite ? ` ${c.unite}` : "";
  return [el("dl", {},
    el("dt", {}, T.ecart), el("dd", {}, `${ecrireNombre(c.ecart, 3)}${unite}`),
    Number.isFinite(c.ecartRelatif) ? [el("dt", {}, T.ecartRelatif), el("dd", {}, `${ecrireNombre(c.ecartRelatif * 100, 3)} %`)] : null,
    el("dt", {}, T.ecartNormalise), el("dd", {}, Number.isFinite(c.ecartNormalise) ? ecrireNombre(c.ecartNormalise, 3) : T.inconnu)),
  el("p", { classe: "aide" }, Number.isFinite(c.uRef) ? T.ecartNormaliseAide : `${T.theorieExacte} ${T.ecartNormaliseAide}`)];
}

for (const [id, cle, prop] of [["choix-x", "x", "value"], ["choix-y", "y", "value"], ["choix-modele", "modele", "value"], ["log-x", "logX", "checked"], ["log-y", "logY", "checked"]]) {
  $(id).onchange = (ev) => { tp.graphique[cle] = ev.target[prop]; modifie(); rafraichirGraphique(); };
}
$("graphique-png").onclick = async () => {
  try { telecharger(await versPNG($("svg-graphique")), nomFichier(tp.titre, "png")); }
  catch { alerter(T.exportRate); }
};

// ---------- 4. Compte rendu ----------

const rafraichirApercuTard = retarder(() => dessinerApercu(), 300);
function rafraichirApercu() { if (!$("etape-rapport").hidden) rafraichirApercuTard(); }

function afficherRapport() {
  $("champs-rapport").replaceChildren(...CHAMPS_RAPPORT.map(([cle, nom, invite]) => el("label", { classe: "champ" }, nom,
    el("textarea", { rows: 4, value: tp[cle] ?? "", placeholder: invite, oninput: (ev) => { tp[cle] = ev.target.value; modifie(); rafraichirApercu(); } }))));
  $("exporter-word").hidden = !rapport.versWord;
  dessinerApercu();
}

function resultatsRapport() {
  const r = analyser();
  let svg = null;
  if (r.points.length + r.exclus.length) {
    tracer(r);
    const copie = $("svg-graphique").cloneNode(true);
    copie.removeAttribute("id");
    copie.removeAttribute("aria-labelledby");
    copie.setAttribute("aria-label", T.legende(nomColonne(r.cy), nomColonne(r.cx)));
    svg = new XMLSerializer().serializeToString(copie);
  }
  return { tableau: r.tableau, ajustement: r.ajustement, suspects: r.suspects, comparaisons: r.comparaisons, unites: r.unites, masques: r.ajustement?.ok ? r.masques : [], svg };
}

function dessinerApercu() {
  // versHTML échappe tous les textes saisis (contrat avec Technique, couvert par ses tests).
  $("apercu-rapport").innerHTML = rapport.versHTML(tp, resultatsRapport());
}

$("imprimer").onclick = () => {
  dessinerApercu();
  const titre = document.title;
  document.title = tp.titre || T.sansTitre;   // nom proposé pour le PDF
  addEventListener("afterprint", () => { document.title = titre; }, { once: true });
  print();
};
$("exporter-markdown").onclick = () => telecharger(rapport.versMarkdown(tp, resultatsRapport()), nomFichier(tp.titre, "md"), "text/markdown;charset=utf-8");
$("exporter-word").onclick = async () => {
  try {
    const r = resultatsRapport();
    const png = r.svg ? await versPNG($("svg-graphique")) : null;
    telecharger(await rapport.versWord(tp, r, png), nomFichier(tp.titre, "docx"));
  } catch (e) { console.error(e); alerter(T.exportRate); }
};

// ---------- Démarrage ----------

addEventListener("unhandledrejection", (ev) => { console.error(ev.reason); alerter(T.erreurInattendue); });
addEventListener("hashchange", naviguer);
naviguer();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
