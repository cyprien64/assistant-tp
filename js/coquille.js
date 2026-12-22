// Structure commune aux écrans de travail : onglets, panneaux repliables et feuille du bas à trois hauteurs.
// Aucun texte ni style ici : les classes sont habillées par css/style.css et placées par css/structure.css.

const LARGE = matchMedia("(min-width: 900px)");
export const grandEcran = () => LARGE.matches;
export const surBascule = (f) => LARGE.addEventListener("change", f);

const lire = (cle) => { try { return localStorage.getItem(`assistant-tp:${cle}`); } catch { return null; } };
const retenir = (cle, v) => { try { localStorage.setItem(`assistant-tp:${cle}`, v); } catch { /* navigation privée */ } };

/** Onglets : chaque button[role=tab] désigne son contenu par aria-controls. Rend la fonction qui ouvre un onglet. */
export function onglets(liste, surChoix = () => {}) {
  const tous = () => [...liste.querySelectorAll('[role="tab"]')].filter((o) => !o.hidden);
  const ouvrir = (id, prevenir = true) => {
    for (const o of liste.querySelectorAll('[role="tab"]')) {
      const actif = o.dataset.onglet === id;
      o.setAttribute("aria-selected", String(actif));
      o.tabIndex = actif ? 0 : -1;
      const contenu = document.getElementById(o.getAttribute("aria-controls"));
      if (contenu) contenu.hidden = !actif;
      if (actif) o.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
    if (prevenir) surChoix(id);
  };
  liste.addEventListener("click", (ev) => { const o = ev.target.closest('[role="tab"]'); if (o) ouvrir(o.dataset.onglet); });
  liste.addEventListener("keydown", (ev) => {
    const l = tous(), k = l.indexOf(document.activeElement);
    const n = { ArrowRight: (k + 1) % l.length, ArrowLeft: (k - 1 + l.length) % l.length, Home: 0, End: l.length - 1 }[ev.key];
    if (k < 0 || n === undefined) return;
    ev.preventDefault();
    ouvrir(l[n].dataset.onglet);
    l[n].focus();
  });
  return ouvrir;
}

/** Panneau repliable : son bouton [data-replier] ouvre ou ferme .panneau-corps, et l'état est retenu. */
export function repliable(panneau, surChange = () => {}) {
  const bouton = panneau.querySelector("[data-replier]"), corps = panneau.querySelector(".panneau-corps");
  const cle = `replie:${panneau.id}`;
  const poser = (ouvert) => {
    bouton.setAttribute("aria-expanded", String(ouvert));
    corps.hidden = !ouvert;
    if (ouvert) delete panneau.dataset.replie; else panneau.dataset.replie = "true";
  };
  bouton.addEventListener("click", () => {
    const ouvert = bouton.getAttribute("aria-expanded") !== "true";
    poser(ouvert);
    retenir(cle, ouvert ? "0" : "1");
    surChange(ouvert);
  });
  poser(lire(cle) !== "1");
  return poser;
}

const HAUTEURS = ["poignee", "mi", "plein"];

/** Hauteur d'arrivée d'un geste : `part` est la part de l'écran couverte, `vitesse` en part d'écran par ms (positive vers le haut). */
export function hauteurApres(part, vitesse) {
  if (vitesse > 0.0008) return part < 0.4 ? "mi" : "plein";
  if (vitesse < -0.0008) return part > 0.6 ? "mi" : "poignee";
  return part < 0.25 ? "poignee" : part < 0.7 ? "mi" : "plein";
}
console.assert(hauteurApres(0.45, 0) === "mi" && hauteurApres(0.1, 0) === "poignee" && hauteurApres(0.9, 0) === "plein", "feuille lâchée sans élan");
console.assert(hauteurApres(0.3, 0.002) === "mi" && hauteurApres(0.5, -0.002) === "poignee", "feuille lancée");

/** Feuille du bas (iPhone). Sur grand écran, le même élément est un panneau et rien ici ne s'applique. */
export function feuille(element, surChange = () => {}) {
  const poignee = element.querySelector(".feuille-poignee");
  const poser = (h, prevenir = true) => {
    element.dataset.hauteur = h;
    element.style.removeProperty("height");
    poignee.setAttribute("aria-expanded", String(h !== "poignee"));
    if (prevenir) surChange(h);
  };
  let geste = null;
  poignee.addEventListener("pointerdown", (ev) => {
    if (grandEcran() || !ev.isPrimary) return;
    poignee.setPointerCapture(ev.pointerId);
    geste = { y: ev.clientY, h: element.getBoundingClientRect().height, avant: ev.clientY, t: ev.timeStamp, vitesse: 0, bouge: false };
  });
  poignee.addEventListener("pointermove", (ev) => {
    if (!geste) return;
    if (Math.abs(ev.clientY - geste.y) > 6) geste.bouge = true;
    if (!geste.bouge) return;
    const dt = ev.timeStamp - geste.t;
    if (dt > 0) geste.vitesse = (geste.avant - ev.clientY) / innerHeight / dt;
    geste.avant = ev.clientY; geste.t = ev.timeStamp;
    element.dataset.glisse = "";
    element.style.height = `${Math.max(48, geste.h + geste.y - ev.clientY)}px`;
  });
  const finir = (ev) => {
    if (!geste) return;
    const g = geste;
    geste = null;
    delete element.dataset.glisse;
    if (!g.bouge) return;
    finir.vient = ev.timeStamp;   // le clic qui suit un glissement ne compte pas
    poser(hauteurApres(element.getBoundingClientRect().height / innerHeight, ev.type === "pointercancel" ? 0 : g.vitesse));
  };
  poignee.addEventListener("pointerup", finir);
  poignee.addEventListener("pointercancel", finir);
  poignee.addEventListener("click", (ev) => {
    if (ev.timeStamp - (finir.vient ?? -1e9) < 50) return;
    poser({ poignee: "mi", mi: "plein", plein: "mi" }[element.dataset.hauteur] ?? "mi");
  });
  poignee.addEventListener("keydown", (ev) => {
    const pas = { ArrowUp: 1, ArrowDown: -1 }[ev.key];
    if (!pas) return;
    ev.preventDefault();
    poser(HAUTEURS[Math.max(0, Math.min(2, HAUTEURS.indexOf(element.dataset.hauteur) + pas))]);
  });
  poser(element.dataset.hauteur ?? "mi", false);
  return poser;
}
