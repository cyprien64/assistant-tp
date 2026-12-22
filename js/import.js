// Lecture d'un tableau collé ou d'un fichier CSV : séparateur, virgule décimale, en-têtes et unités.

const LIGNES_MAX = 20000;
const COLONNES_MAX = 50;
const NOMBRE = String.raw`[+-]?(?:\d+[.,]?\d*|[.,]\d+)(?:[eE][+-]?\d+)?`;
const NOMBRE_SEUL = new RegExp(`^${NOMBRE}$`);
const NOMBRE_UNITE = new RegExp(`^(${NOMBRE})\\s*([^\\d\\s.,;+-][^\\d]{0,7})$`);
const UNITE_CONNUE = /^(?:[pnµμumkMG]?(?:V|A|Ω|ohms?|F|H|Hz|s|W|m|g|N|J|Pa|T|C|K|rad|bar|S)|%|dB|°|°C|min|h|deg|[a-zµμ]+\/[a-z²³0-9]+|m\/s²|SI)$/;

const normaliser = (t) => t.replace(/[\u2212\u2013]/g, "-").replace(/[×x*]\s*10\s*\^?\s*(?=[+-]?\d)/g, "e").trim();

/** Rend { v, unite }, ou null si le texte n'est pas un nombre. */
function lireNombre(brut) {
  let t = normaliser(brut);
  t = t.replace(/(\d)[\s\u00a0\u202f'](?=\d{3}(?!\d))/g, "$1");           // 12 345,6
  if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, "");      // 1.234,5
  else if (/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(t)) t = t.replace(/,/g, "");  // 1,234.5
  if (NOMBRE_SEUL.test(t)) return { v: Number(t.replace(",", ".")), unite: "" };
  const m = NOMBRE_UNITE.exec(t);
  return m ? { v: Number(m[1].replace(",", ".")), unite: m[2].trim() } : null;
}

/** Découpe avec guillemets CSV ("" = guillemet), sauts de ligne compris. */
function decouperCSV(texte, sep) {
  const lignes = [[]];
  let champ = "", dans = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (dans) {
      if (c === '"') { if (texte[i + 1] === '"') { champ += '"'; i++; } else dans = false; } else champ += c;
    } else if (c === '"' && champ.trim() === "") { dans = true; champ = ""; }
    else if (c === sep) { lignes.at(-1).push(champ); champ = ""; }
    else if (c === "\n") { lignes.at(-1).push(champ); champ = ""; lignes.push([]); }
    else champ += c;
  }
  lignes.at(-1).push(champ);
  return lignes.map((l) => l.map((x) => x.trim()));
}

const decouperEspaces = (texte) => texte.split("\n").map((l) => {
  const t = l.trim();
  // « f (Hz) » reste un seul en-tête, « 3 x 10^-2 » un seul nombre
  return t ? t.replace(/\s+(?=[([])/g, "\u0001").replace(/\s*[×x*]\s*10\s*\^?\s*(?=[+\-\u2212]?\d)/g, "e").split(/\s+/).map((x) => x.replace(/\u0001/g, " ")) : [""];
});

function choisirSeparateur(lignes) {
  const part = (motif) => lignes.filter((l) => motif.test(l)).length / lignes.length;
  if (part(/\t/) >= 0.5) return "\t";
  if (part(/;/) >= 0.5) return ";";
  if (part(/,/) < 0.5) return " ";
  // Virgule partout : séparateur ou décimale ?
  const donnees = lignes.filter((l) => /^["\s]*[+\-\u2212.\d]/.test(l));
  if (!donnees.length) return ",";
  const tous = (motif) => donnees.every((l) => motif.test(l));
  if (donnees.some((l) => /"/.test(l)) || tous(/,\s+\S|,\s*$/) || donnees.some((l) => /\d\.\d/.test(l))) return ",";
  if (tous(/^\s*\S+(\s+\S+)+\s*$/)) return " ";                          // « 1,5 2,3 »
  const tete = lignes[0];
  if (!donnees.includes(tete) && /,/.test(tete)) return ",";
  return donnees.some((l) => (l.match(/,/g) ?? []).length >= 2) ? "," : " ";
}

function lireEntete(texte) {
  const t = texte.replace(/\s+/g, " ").trim();
  const m = /^(.*?)\s*[([]([^)\]]{0,15})[)\]]$/.exec(t) ?? /^(.+?)\s+(?:en|\/)\s+(\S{1,8})$/.exec(t);
  if (m && m[1]) return { nom: m[1].slice(0, 60), unite: m[2].trim() };
  return { nom: t.slice(0, 60), unite: "" };
}

/** garderVides : une ligne vide au milieu du tableau reste une ligne vide (collage dans une case), au lieu d'être retirée. */
export function lireTexte(texte, { garderVides = false } = {}) {
  const refus = (erreur) => ({ ok: false, erreur, entetes: [], lignes: [], avertissements: [] });
  let t = String(texte ?? "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  if (/\u0000/.test(t)) return refus("Ce fichier n'est pas un tableau en texte. Exporte-le en CSV.");
  const impose = /^sep=(.)\n/i.exec(t);
  if (impose) t = t.slice(impose[0].length);
  const nonVides = t.split("\n").filter((l) => l.trim());
  if (!nonVides.length) return refus("Le texte est vide.");
  if (nonVides.length > LIGNES_MAX) return refus(`Le tableau dépasse ${LIGNES_MAX} lignes.`);
  const sep = impose ? impose[1] : choisirSeparateur(nonVides.slice(0, 200));
  const brutes = (sep === " " ? decouperEspaces(t) : decouperCSV(t, sep)).filter((l, i, tout) => l.some((c) => c !== "") || (garderVides && tout.slice(0, i).some((x) => x.some((c) => c !== "")) && tout.slice(i).some((x) => x.some((c) => c !== ""))));

  const estDonnee = (l) => { const pleins = l.filter((c) => c !== ""); return pleins.filter((c) => lireNombre(c)).length >= Math.max(1, pleins.length / 2); };
  const debut = brutes.findIndex(estDonnee);
  if (debut < 0) return refus("Aucun nombre trouvé dans ce tableau.");
  const avertissements = [];
  const corps = brutes.slice(debut);
  // colonnes vides en fin de ligne : fréquentes dans les exports de tableur
  let largeur = Math.max(...corps.map((l) => l.findLastIndex((c) => c !== "") + 1));
  if (largeur > COLONNES_MAX) return refus(`Le tableau dépasse ${COLONNES_MAX} colonnes.`);

  let tete = debut > 0 ? brutes[debut - 1] : null;
  let unites = null;
  const nus = (l) => l.map((c) => c.replace(/^[([](.*)[)\]]$/, "$1"));
  if (debut > 1 && tete.some((c) => c) && nus(tete).every((c) => c === "" || UNITE_CONNUE.test(c)) && brutes[debut - 2].length >= largeur) {
    unites = nus(tete);
    tete = brutes[debut - 2];
  }
  if (tete && sep === "," && tete.filter((c) => c).length * 2 - 1 === largeur && tete.filter((c) => c).length > 1) {
    return refus("La virgule sert à la fois de séparateur et de décimale : ce fichier est ambigu. Exporte-le avec des points-virgules.");
  }
  if (sep === "," && tete && tete.filter((c) => c).length > 1 && largeur > tete.length) {
    return refus("Il y a plus de valeurs que de titres : la virgule sert peut-être à la fois de séparateur et de décimale. Exporte le tableau avec des points-virgules.");
  }
  if (sep === " " && corps.some((l) => l.some((c, j) => j > 0 && /^0\d\d$/.test(c) && /^[+-]?\d{1,3}$/.test(l[j - 1])))) {
    return refus("Des nombres sont écrits avec des espaces (1 000) et les colonnes aussi sont séparées par des espaces : c'est ambigu. Retire les espaces dans les nombres, ou copie depuis un tableur.");
  }
  const largeurTete = tete ? tete.findLastIndex((c) => c !== "") + 1 : 0;
  let entetes = [];
  if (tete && (sep !== " " || largeurTete === largeur)) {
    largeur = Math.max(largeur, Math.min(largeurTete, COLONNES_MAX));
    entetes = Array.from({ length: largeur }, (_, j) => {
      const e = lireEntete(tete[j] ?? "");
      return unites?.[j] ? { nom: e.nom, unite: unites[j] } : e;
    });
  } else if (tete) avertissements.push("La ligne de titres n'a pas le même nombre de colonnes que les mesures : nomme les colonnes toi-même.");
  if (!entetes.length) entetes = Array.from({ length: largeur }, () => ({ nom: "", unite: "" }));

  const sansTitre = entetes.every((e) => !e.nom);
  if (sansTitre && sep === " " && corps.some((l) => l.some((c, j) => j > 0 && /^\d{3}$/.test(c) && /^[+-]?\d{1,3}$/.test(l[j - 1])))) {
    avertissements.push("Les espaces ont été lus comme des séparateurs : si un nombre est écrit « 1 500 », il est coupé en deux.");
  }
  if (sansTitre && sep === "," && !impose && !/["]|\d\.\d|,\s/.test(corps.map((l) => l.join(",")).join("\n").replace(/\n/g, "|"))) {
    avertissements.push("La virgule a été lue comme un séparateur de colonnes, pas comme une décimale.");
  }

  const problemes = [];
  const lignes = corps.map((l, i) => Array.from({ length: largeur }, (_, j) => {
    const c = l[j] ?? "";
    if (c === "") return null;
    const lu = lireNombre(c);
    if (!lu || !Number.isFinite(lu.v)) { problemes.push(`Ligne ${i + 1}, colonne ${j + 1} : « ${c.slice(0, 20)} » n'est pas un nombre, case laissée vide.`); return null; }
    if (lu.unite) {
      // une unité différente (mV au lieu de V) fausserait la valeur : la case reste vide
      if (!entetes[j].unite) entetes[j].unite = lu.unite;
      if (lu.unite !== entetes[j].unite) { problemes.push(`Ligne ${i + 1}, colonne ${j + 1} : l'unité « ${lu.unite} » n'est pas celle de la colonne (${entetes[j].unite}), case laissée vide.`); return null; }
    }
    return lu.v;
  }));
  if (largeur === 1 && sep === " " && corps.some((l) => /,/.test(l[0]))) avertissements.push("Une seule colonne trouvée : la virgule a été lue comme une décimale.");
  const courtes = corps.filter((l) => l.length < largeur && l.some((c) => c !== "")).length;
  if (courtes) avertissements.push(`${courtes} ligne${courtes > 1 ? "s" : ""} avec moins de colonnes que les autres : vérifie l'alignement.`);
  avertissements.push(...problemes.slice(0, 8));
  if (problemes.length > 8) avertissements.push(`Et ${problemes.length - 8} autres cases laissées vides.`);
  return { ok: true, erreur: null, entetes, lignes, avertissements };
}
