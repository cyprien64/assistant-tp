// Enregistrement dans le navigateur (IndexedDB). Rien ne sort de l'appareil.

const NOM = "assistant-tp";
let ouverture = null;

function base() {
  ouverture ??= new Promise((ok, ko) => {
    const r = indexedDB.open(NOM, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("documents", { keyPath: "id" });
      r.result.createObjectStore("photos", { keyPath: "id" }).createIndex("tpId", "tpId");
    };
    r.onsuccess = () => {
      const b = r.result;
      b.onversionchange = () => { b.close(); ouverture = null; };
      b.onclose = () => { ouverture = null; };          // Safari ferme parfois la base en arrière-plan
      ok(b);
    };
    r.onerror = () => ko(r.error);
    r.onblocked = () => ko(new Error("Base occupée par un autre onglet."));
  }).catch((e) => { ouverture = null; throw e; });
  return ouverture;
}

/** Exécute une action et attend la fin de la transaction : la promesse ne réussit que si tout est écrit. */
async function transaction(magasins, mode, action) {
  const executer = (b) => new Promise((ok, ko) => {
    const t = b.transaction(magasins, mode);
    const requete = action(t);
    t.oncomplete = () => ok(requete?.result);
    t.onerror = t.onabort = () => ko(t.error ?? new Error("Enregistrement interrompu."));
  });
  try { return await executer(await base()); } catch (e) {
    if (e?.name !== "InvalidStateError") throw e;
    ouverture = null;                                   // connexion fermée entre-temps : un seul nouvel essai
    return executer(await base());
  }
}

export async function lister() {
  const tout = await transaction("documents", "readonly", (t) => t.objectStore("documents").getAll());
  return tout.sort((a, b) => (b.modifieLe ?? 0) - (a.modifieLe ?? 0));
}

/** Dernière version de chaque document vue par cet onglet : évite d'écraser le travail d'un autre onglet. */
const vues = new Map();
const canal = typeof BroadcastChannel === "undefined" || typeof window === "undefined" ? null : new BroadcastChannel(NOM);

/** Prévient quand un autre onglet enregistre ou supprime un document : fonction({ id, supprime }). */
export function surChangementAilleurs(fonction) { canal?.addEventListener("message", (ev) => fonction(ev.data)); }

export async function charger(id) {
  const d = await transaction("documents", "readonly", (t) => t.objectStore("documents").get(id));
  if (!d) throw new Error("Document introuvable.");
  vues.set(id, d.revision ?? null);
  return d;
}

/**
 * Enregistre et rend modifieLe, sauf si un autre onglet a changé ou supprimé le document depuis : l'erreur a alors name = "Conflit" et rien n'est écrit.
 * { forcer: true } remplace quand même la version de l'autre onglet.
 */
export async function enregistrer(document, { forcer = false } = {}) {
  const { id } = document, revision = crypto.randomUUID(), modifieLe = Date.now(), avant = vues.get(id);
  let conflit = false;
  try {
    await transaction("documents", "readwrite", (t) => {
      const magasin = t.objectStore("documents");
      magasin.get(id).onsuccess = (ev) => {
        const actuel = ev.target.result;
        conflit = !forcer && (actuel ? (!vues.has(id) || (actuel.revision ?? null) !== vues.get(id)) && actuel.modifieLe !== document.modifieLe : vues.has(id));
        if (conflit) { t.abort(); return; }
        vues.set(id, revision);
        magasin.put({ genre: "tp", ...document, revision, modifieLe });
      };
    });
  } catch (e) {
    if (conflit) throw Object.assign(new Error("Ce document a été modifié dans un autre onglet."), { name: "Conflit" });
    if (vues.get(id) === revision) { if (avant === undefined) vues.delete(id); else vues.set(id, avant); }
    throw e;
  }
  canal?.postMessage({ id, supprime: false });
  return modifieLe;
}

export async function supprimer(id) {
  await transaction(["documents", "photos"], "readwrite", (t) => {
    t.objectStore("documents").delete(id);
    const photos = t.objectStore("photos");
    photos.index("tpId").getAllKeys(id).onsuccess = (ev) => ev.target.result.forEach((k) => photos.delete(k));
  });
  vues.delete(id);
  canal?.postMessage({ id, supprime: true });
}

// ---------- Photos (gardées en octets : plus sûr que les Blob dans Safari) ----------

export async function enregistrerPhoto(tpId, blob) {
  const photo = { id: crypto.randomUUID(), tpId, type: blob.type, octets: await blob.arrayBuffer(), ajouteeLe: Date.now() };
  await transaction("photos", "readwrite", (t) => t.objectStore("photos").put(photo));
  return photo.id;
}
export async function photos(tpId) {
  const liste = await transaction("photos", "readonly", (t) => t.objectStore("photos").index("tpId").getAll(tpId));
  return liste.sort((a, b) => a.ajouteeLe - b.ajouteeLe).map((p) => ({ id: p.id, blob: new Blob([p.octets], { type: p.type }) }));
}
export async function supprimerPhoto(id) {
  await transaction("photos", "readwrite", (t) => t.objectStore("photos").delete(id));
}

// ---------- Sauvegarde JSON ----------

/** Texte de la sauvegarde. Les photos n'y sont pas. */
export function exporterJSON(document) {
  const { modifieLe, revision, ...reste } = document;
  return JSON.stringify(reste, null, 1);
}

export async function importerJSON(texte) {
  const d = valider(JSON.parse(texte));
  const pris = await transaction("documents", "readonly", (t) => t.objectStore("documents").getKey(d.id));
  if (pris !== undefined) d.id = `${d.genre}-${crypto.randomUUID()}`;
  await enregistrer(d);
  return d;
}

/** Recopie seulement les champs connus d'un fichier importé. Lève une erreur s'il n'a pas la bonne forme. */
export function valider(o) {
  const exiger = (test, message) => { if (!test) throw new Error(`Sauvegarde illisible : ${message}.`); };
  const objet = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const texte = (x, max = 20000) => (typeof x === "string" ? x.slice(0, max) : "");
  const nombre = (x) => (Number.isFinite(x) ? x : null);
  const liste = (x, max, quoi) => { if (x === undefined || x === null) return []; exiger(Array.isArray(x) && x.length <= max && (quoi === "ligne" || x.every(objet)), quoi); return x; };
  const cle = (x) => (typeof x === "string" && x ? x.slice(0, 80) : null);
  const plat = (x, max = 12) => Object.fromEntries(Object.entries(objet(x) ? x : {}).slice(0, max)
    .filter(([k, v]) => k !== "__proto__" && (Number.isFinite(v) || typeof v === "string")).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 80) : v]));

  exiger(objet(o), "format inconnu");
  exiger(o.version === 1, "version inconnue");
  const id = cle(o.id) ?? `doc-${crypto.randomUUID()}`;
  if (o.genre === "montage") {
    return {
      version: 1, genre: "montage", id, titre: texte(o.titre, 300),
      composants: liste(o.composants, 500, "composants").map((c) => {
        exiger(cle(c.id) && Number.isInteger(c.x) && Number.isInteger(c.y), "composant");
        exiger(["masse", "resistance", "condensateur", "bobine", "sourceTension", "sourceCourant", "diode", "aop"].includes(c.type), "type de composant");
        return { id: cle(c.id), type: c.type, x: c.x, y: c.y, rotation: [90, 180, 270].includes(c.rotation) ? c.rotation : 0, params: plat(c.params) };
      }),
      fils: liste(o.fils, 2000, "fils").map(({ x1, y1, x2, y2 }) => { exiger([x1, y1, x2, y2].every(Number.isInteger), "fil"); return { x1, y1, x2, y2 }; }),
      sondes: liste(o.sondes, 50, "sondes").map((s) => { exiger(cle(s.id) && Number.isInteger(s.x) && Number.isInteger(s.y), "sonde"); return { id: cle(s.id), nom: texte(s.nom, 80), x: s.x, y: s.y, ...([1, 2, 3].includes(s.voie) ? { voie: s.voie } : {}) }; }),
      analyse: { type: "repos", ...plat(o.analyse) },
      mesures: objet(o.mesures) ? plat(o.mesures) : null,
    };
  }
  exiger(Array.isArray(o.colonnes) && o.colonnes.length > 0 && Array.isArray(o.lignes), "tableau absent");
  const colonnes = liste(o.colonnes, 100, "colonnes").map((c, j) => ({
    id: cle(c.id) ?? `c-${j}`, nom: texte(c.nom, 200), symbole: texte(c.symbole, 80), unite: texte(c.unite, 40),
    formule: typeof c.formule === "string" ? c.formule.slice(0, 500) : null, incertitude: { type: "aucune", ...plat(c.incertitude) },
  }));
  exiger(new Set(colonnes.map((c) => c.id)).size === colonnes.length, "colonnes en double");
  const lignes = liste(o.lignes, 50000, "ligne").map((l) => { exiger(Array.isArray(l), "ligne"); return colonnes.map((_, j) => nombre(l[j])); });
  const g = objet(o.graphique) ? o.graphique : {};
  const lireGraphique = (q) => ({ x: cle(q.x), y: cle(q.y), modele: texte(q.modele, 40), logX: q.logX === true, logY: q.logY === true });
  const tp = {
    version: 1, genre: "tp", id, titre: texte(o.titre, 300), date: /^\d{4}-\d\d-\d\d$/.test(o.date) ? o.date : "",
    objectif: texte(o.objectif), materiel: texte(o.materiel), protocole: texte(o.protocole), analyse: texte(o.analyse), conclusion: texte(o.conclusion),
    colonnes, lignes,
    exclus: liste(o.exclus, 50000, "exclus").filter((e) => Number.isInteger(e.ligne) && e.ligne >= 0 && e.ligne < lignes.length).map((e) => ({ ligne: e.ligne, raison: texte(e.raison, 500) })),
    graphique: lireGraphique(g),
    ...(Array.isArray(o.graphiques) && o.graphiques.length ? { graphiques: liste(o.graphiques, 20, "graphiques").map((q, k) => ({ id: cle(q?.id) ?? `g${k + 1}`, titre: texte(q?.titre, 200), ...lireGraphique(objet(q) ? q : {}) })) } : {}),
    theorie: liste(o.theorie, 50, "théorie").map((t) => ({ parametre: texte(t.parametre, 40), valeur: nombre(t.valeur), u: nombre(t.u), unite: texte(t.unite, 40),
      ...Object.fromEntries(["modele", "x", "y"].filter((k) => cle(t[k])).map((k) => [k, cle(t[k])])) })),
  };
  if (o.fictif === true) tp.fictif = true;
  if (o.simule === true) tp.simule = true;
  return tp;
}
