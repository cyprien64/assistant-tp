// Petites aides d'interface communes à l'Assistant et au Labo. Aucun calcul de physique ici.

export const $ = (id) => document.getElementById(id);

/** Crée un élément. Les enfants texte passent par des nœuds texte, donc rien n'est interprété comme du HTML. */
export function el(nom, props = {}, ...enfants) {
  const e = document.createElement(nom);
  for (const [cle, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (cle.startsWith("on")) e.addEventListener(cle.slice(2), v);
    else if (cle === "classe") e.className = v;
    else if (cle in e && !cle.includes("-") && cle !== "list" && cle !== "form") e[cle] = v;
    else e.setAttribute(cle, v === true ? "" : v);
  }
  e.append(...enfants.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

/** "1,2e-3" -> 0.0012 ; case vide -> null ; texte illisible -> NaN. */
export function lireNombre(texte) {
  const t = String(texte ?? "")
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/[\u2212\u2013]/g, "-")
    .replace(/[×x*]10\^?/i, "e")
    .replace(/,/g, ".");
  if (t === "") return null;
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
}

/** Nombre avec virgule décimale ; `chiffres` limite les chiffres significatifs d'une valeur calculée. */
export function ecrireNombre(x, chiffres) {
  if (x === null || x === undefined || !Number.isFinite(x)) return "";
  const n = chiffres ? Number(x.toPrecision(chiffres)) : x;
  return String(n).replace(".", ",").replace("-", "\u2212");
}

export function choisirDans(select, options, valeur) {
  select.replaceChildren(...options.map(([v, texte]) => el("option", { value: v }, texte)));
  select.value = valeur ?? "";
  if (select.selectedIndex < 0 && options.length) select.selectedIndex = 0;
}

let minuterieAlerte;
export function alerter(texte, genre = "erreur") {
  const a = $("alerte");
  clearTimeout(minuterieAlerte);
  a.className = "message" + (genre === "info" ? "" : ` message-${genre}`);
  a.textContent = texte;
  a.hidden = !texte;
  if (texte) {
    a.scrollIntoView({ block: "nearest" });
    if (genre === "info") minuterieAlerte = setTimeout(() => { a.hidden = true; }, 6000);
  }
}

export function confirmer(question, action) {
  const d = $("dialogue-confirmation");
  $("confirmation-texte").textContent = question;
  $("confirmation-oui").textContent = action;
  d.returnValue = "non";
  d.showModal();
  return new Promise((ok) => d.addEventListener("close", () => ok(d.returnValue === "oui"), { once: true }));
}

export function telecharger(contenu, nom, type) {
  const blob = contenu instanceof Blob ? contenu : new Blob([contenu], { type });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: nom });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function nomFichier(titre, extension) {
  const base = (titre || "tp").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
  return `${base || "tp"}.${extension}`;
}

export function nouvelId(prefixe) {
  const a = crypto.getRandomValues(new Uint32Array(2));
  return `${prefixe}-${a[0].toString(36)}${a[1].toString(36)}`;
}

export function retarder(fonction, ms) {
  let t;
  const f = () => { clearTimeout(t); t = setTimeout(fonction, ms); };
  f.annuler = () => clearTimeout(t);
  return f;
}

/** Exécute les enregistrements l'un après l'autre : deux écritures croisées passeraient pour un conflit entre onglets. */
export function enFile(tache) {
  let file = Promise.resolve();
  return () => { file = file.then(tache, tache); return file; };
}

console.assert(lireNombre("1,2e-3") === 0.0012, "lireNombre virgule");
console.assert(lireNombre("\u22124,5") === -4.5, "lireNombre signe moins typographique");
console.assert(lireNombre("3×10^-2") === 0.03, "lireNombre puissance de dix");
console.assert(lireNombre(" ") === null && Number.isNaN(lireNombre("1,2,3")), "lireNombre vide et illisible");
console.assert(nomFichier("Filtre RC n° 1", "csv") === "filtre-rc-n-1.csv", "nomFichier");
