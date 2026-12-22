// Trame de compte rendu : un seul contenu, trois sorties (HTML, Markdown, Word). Rien n'est rédigé à la place de l'étudiant.
import { MODELES, formater } from "./calcul.js";

const A_COMPLETER = "à compléter";
const fini = Number.isFinite;
const nombre = (x, chiffres = 5) => formater(x, null, "", chiffres);
const nomColonne = (c) => (c.unite ? `${c.nom} (${c.unite})` : c.nom);
const texteLibre = (t) => (String(t ?? "").trim() ? { type: "texte", texte: String(t).trim() } : { type: "manque", texte: A_COMPLETER });
const quantite = (v, u, unite) => (fini(u) ? formater(v, u, unite) : `${formater(v, null, unite)} (incertitude inconnue)`);

const numeros = (lignes) => (lignes.length > 8 ? `${lignes.length} lignes` : `${lignes.length > 1 ? "les lignes" : "la ligne"} ${lignes.map((i) => i + 1).join(", ")}`);

function sourceIncertitude(c) {
  const i = c.incertitude ?? {}, u = c.unite ? ` ${c.unite}` : "";
  if (c.formule !== null) return `calculée par ${c.symbole} = ${c.formule}, incertitude propagée au premier ordre`;
  switch (i.type) {
    case "absolue": return `u = ${nombre(i.valeur)}${u}`;
    case "relative": return `u = ${nombre(i.pourcent)} % de la valeur`;
    case "resolution": return `u = pas / √12, avec un pas de ${nombre(i.pas)}${u}`;
    case "notice": return `u = (${nombre(i.pourcent)} % de la valeur + ${nombre(i.digits)} × ${nombre(i.pas)}${u}) / √3, d'après la notice`;
    default: return "incertitude non renseignée";
  }
}

/** Contenu du compte rendu sous forme de blocs simples. */
function construire(tp, r) {
  const { tableau } = r, graphiques = r.graphiques?.length ? r.graphiques : [r];
  const blocs = [{ type: "titre", niveau: 1, texte: tp.titre?.trim() || "TP sans titre" }];
  const titre = (texte) => blocs.push({ type: "titre", niveau: 2, texte });
  const date = /^(\d{4})-(\d\d)-(\d\d)/.exec(tp.date ?? "");
  if (date) blocs.push({ type: "texte", texte: `Date : ${date[3]}/${date[2]}/${date[1]}` });
  if (tp.simule) blocs.push({ type: "texte", texte: "Valeurs simulées par le Labo : ce ne sont pas des mesures." });
  if (tp.fictif) blocs.push({ type: "texte", texte: "Exemple fictif : ces mesures sont inventées." });
  for (const [cle, nom] of [["objectif", "Objectif"], ["materiel", "Matériel"], ["protocole", "Protocole"]]) { titre(nom); blocs.push(texteLibre(tp[cle])); }
  (r.images ?? []).forEach((image, k) => { blocs.push({ type: "figure", image: k }); if (image.legende) blocs.push({ type: "texte", texte: image.legende }); });

  titre(tp.simule ? "Valeurs simulées" : "Mesures");
  const raisons = new Map((tp.exclus ?? []).map((e) => [e.ligne, e.raison]));
  const lignes = [];
  tableau.valeurs.forEach((l, i) => {
    if (l.every((v) => v === null)) return;
    lignes.push([`${i + 1}${raisons.has(i) ? " (exclue)" : ""}`, ...l.map((v, j) => (v === null ? "" : fini(tableau.u[i][j]) && tableau.u[i][j] > 0 ? formater(v, tableau.u[i][j]) : nombre(v, tp.colonnes[j].formule === null ? 12 : 5)))]);
  });
  if (lignes.length) blocs.push({ type: "table", entetes: ["Ligne", ...tp.colonnes.map(nomColonne)], lignes });
  else blocs.push({ type: "manque", texte: A_COMPLETER });
  if (lignes.length) {
    blocs.push({ type: "texte", texte: "Incertitudes-types (notées u) :" });
    blocs.push({ type: "liste", elements: tp.colonnes.map((c) => `${c.nom} : ${sourceIncertitude(c)}`) });
  }

  graphiques.forEach((g, numero) => {
    const { ajustement, suspects = [], comparaisons = [], unites = [], masques = [] } = g, plusieurs = graphiques.length > 1;
    titre(`Graphique${plusieurs ? ` ${numero + 1}` : ""} et ajustement${g.titre ? ` : ${g.titre}` : ""}`);
    blocs.push(g.svg ? { type: "figure", graphique: numero } : { type: "manque", texte: `graphique ${A_COMPLETER}` });
    if (ajustement?.ok) {
      const m = MODELES[ajustement.modele];
      if (m) blocs.push({ type: "texte", texte: `Modèle ajusté : ${m.nom[0].toLowerCase()}${m.nom.slice(1)}, ${m.equation}` });
      blocs.push({ type: "table", entetes: ["Paramètre", "Valeur"], lignes: ajustement.parametres.map((p, k) => [p.nom, `${quantite(p.valeur, p.u, unites[k] ?? "")}${unites[k] === null ? " (unité à compléter)" : ""}`]) });
      const qualite = [];
      if (fini(ajustement.r2)) qualite.push(`R² = ${nombre(ajustement.r2)}`);
      if (fini(ajustement.chi2Reduit)) qualite.push(`χ² réduit = ${nombre(ajustement.chi2Reduit, 3)}`);
      if (ajustement.pondere) qualite.push("Chaque point est pondéré par son incertitude.");
      else {
        const refus = ajustement.nonPondere;
        if (refus) qualite.push(`Aucun point n'est pondéré : incertitude ${refus.cause === "nulle" ? "nulle" : "non renseignée"} sur ${numeros(refus.lignes)}.`);
        qualite.push("Tous les points ont le même poids ; les incertitudes des paramètres viennent de la dispersion des points.");
      }
      if (ajustement.pondere && ajustement.uxInconnue) qualite.push("L'incertitude en abscisse n'est pas renseignée pour tous les points : elle n'est pas prise en compte.");
      if (masques.length) qualite.push(`Valeur négative ou nulle, invisible sur l'échelle logarithmique mais prise en compte dans l'ajustement : ${numeros(masques)}.`);
      blocs.push({ type: "liste", elements: qualite });
    } else if (ajustement) blocs.push({ type: "texte", texte: `Ajustement impossible : ${ajustement.erreur}` });

    if (suspects.length) {
      blocs.push({ type: "titre", niveau: 3, texte: "Points à vérifier" });
      blocs.push({ type: "liste", elements: [...suspects].sort((a, b) => a.i - b.i).map((s) => `Ligne ${s.i + 1} : ${s.raison} Point conservé dans l'ajustement.`) });
    }
    if (raisons.size && numero === 0) {
      blocs.push({ type: "titre", niveau: 3, texte: "Points exclus de l'ajustement" });
      blocs.push({ type: "liste", elements: [...raisons].sort((a, b) => a[0] - b[0]).map(([i, raison]) => `Ligne ${i + 1} : ${raison}`) });
    }
    if (comparaisons.length) {
      if (plusieurs) blocs.push({ type: "titre", niveau: 3, texte: "Comparaison à la théorie" }); else titre("Comparaison à la théorie");
      blocs.push({
        type: "table", entetes: ["Paramètre", "Mesuré", "Référence", "Écart", "Écart relatif", "Écart normalisé"],
        lignes: comparaisons.map((c) => [c.parametre, quantite(c.valeur, c.u, c.unite), quantite(c.reference, c.uRef, c.unite),
          formater(c.ecart, null, c.unite, 3), fini(c.ecartRelatif) ? `${nombre(c.ecartRelatif * 100, 3)} %` : "non défini", fini(c.ecartNormalise) ? nombre(c.ecartNormalise, 3) : "inconnu"]),
      });
      blocs.push({ type: "texte", texte: "Écart normalisé : |écart| / √(u² + u_réf²)." });
      if (comparaisons.some((c) => fini(c.ecartNormalise) && !fini(c.uRef))) blocs.push({ type: "texte", texte: "Une référence dont l'incertitude est inconnue est supposée exacte dans l'écart normalisé." });
    }
  });
  for (const [cle, nom] of [["analyse", "Analyse"], ["conclusion", "Conclusion"]]) { titre(nom); blocs.push(texteLibre(tp[cle])); }
  return blocs;
}

// ---------- HTML ----------

const echapper = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Fragment HTML ; tous les textes saisis sont échappés.
 * resultats : { tableau, ajustement, suspects, comparaisons, unites, masques, svg }, ou { tableau, graphiques: [{ titre, ajustement, … , svg }] } pour plusieurs graphiques.
 * images : [{ legende, svg | src }] après le protocole (schéma du Labo, photos). Les svg doivent venir de dessiner() ou dessinerSchema(), src d'une adresse blob: ou data:image/.
 */
export function versHTML(tp, resultats) {
  return construire(tp, resultats).map((b) => {
    switch (b.type) {
      case "titre": return `<h${b.niveau}>${echapper(b.texte)}</h${b.niveau}>`;
      case "texte": return b.texte.split(/\n{2,}/).map((p) => `<p>${echapper(p).replace(/\n/g, "<br>")}</p>`).join("");
      case "manque": return `<p class="vide">${echapper(b.texte)}</p>`;
      case "liste": return `<ul>${b.elements.map((e) => `<li>${echapper(e)}</li>`).join("")}</ul>`;
      case "table": return `<div class="tableau"><table><thead><tr>${b.entetes.map((e) => `<th scope="col">${echapper(e)}</th>`).join("")}</tr></thead><tbody>${b.lignes.map((l) => `<tr>${l.map((c, j) => (j ? `<td>${echapper(c)}</td>` : `<th scope="row">${echapper(c)}</th>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
      case "figure": {
        const f = b.image === undefined ? (resultats.graphiques?.length ? resultats.graphiques[b.graphique] : resultats) : resultats.images[b.image];
        if (f.svg) return `<figure>${f.svg}</figure>`;
        return /^(blob:|data:image\/(png|jpeg|webp);)/.test(f.src ?? "") ? `<figure><img src="${echapper(f.src)}" alt="${echapper(f.legende || "Image du compte rendu")}"></figure>` : "";
      }
      default: return "";
    }
  }).join("\n");
}

// ---------- Markdown ----------

const md = (t) => String(t).replace(/[\\`*_[\]<>|#~]/g, "\\$&");

export function versMarkdown(tp, resultats) {
  return `${construire(tp, resultats).map((b) => {
    switch (b.type) {
      case "titre": return `${"#".repeat(b.niveau)} ${md(b.texte)}`;
      case "texte": return b.texte.split("\n").map((l) => md(l).replace(/^(\s*)([-+]|\d+\.)(\s)/, "$1\\$2$3")).join("  \n");
      case "manque": return `*${md(b.texte)}*`;
      case "liste": return b.elements.map((e) => `- ${md(e).replace(/\n/g, " ")}`).join("\n");
      case "table": {
        const ligne = (l) => `| ${l.map((c) => md(c).replace(/\n/g, " ")).join(" | ")} |`;
        return [ligne(b.entetes), `|${b.entetes.map(() => " --- |").join("")}`, ...b.lignes.map(ligne)].join("\n");
      }
      case "figure": return b.image === undefined ? "*Graphique : joindre l'image enregistrée.*" : "*Image à joindre.*";
      default: return "";
    }
  }).join("\n\n")}\n`;
}

// ---------- Word (.docx) ----------

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const ENTETE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Largeur et hauteur d'une image PNG ou JPEG ; null pour un autre format. */
function dimensions(o) {
  const vue = new DataView(o.buffer, o.byteOffset, o.byteLength);
  if (o.length > 24 && vue.getUint32(0) === 0x89504e47) return { type: "png", l: vue.getUint32(16), h: vue.getUint32(20) };
  if (o.length < 4 || vue.getUint16(0) !== 0xffd8) return null;
  for (let k = 2; k + 9 < o.length;) {                    // segments JPEG jusqu'à celui qui porte les dimensions (SOF)
    if (o[k] !== 0xff) return null;
    const m = o[k + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: "jpeg", h: vue.getUint16(k + 5), l: vue.getUint16(k + 7) };
    k += 2 + vue.getUint16(k + 2);
  }
  return null;
}

/** Document Word avec titres, tableaux modifiables et images. png : Blob du graphique ; ou { graphiques: [Blob | null], images: [Blob | null] }, PNG ou JPEG. */
export async function versWord(tp, resultats, png = null) {
  const fournis = png instanceof Blob ? { graphiques: [png] } : png ?? {}, medias = [];
  const preparer = (l = []) => Promise.all(l.map(async (b) => {
    const octets = b ? new Uint8Array(await b.arrayBuffer()) : null, d = octets && dimensions(octets);
    return d ? { octets, ...d } : null;
  }));
  const [graphes, photos] = [await preparer(fournis.graphiques), await preparer(fournis.images)];
  const run = (t, plus = "") => t.split("\n").map((l, k) => `<w:r>${plus ? `<w:rPr>${plus}</w:rPr>` : ""}${k ? "<w:br/>" : ""}<w:t xml:space="preserve">${echapper(l)}</w:t></w:r>`).join("");
  const para = (contenu, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${contenu}</w:p>`;
  const corps = construire(tp, resultats).map((b) => {
    switch (b.type) {
      case "titre": return para(run(b.texte), `Heading${b.niveau}`);
      case "texte": return b.texte.split(/\n{2,}/).map((p) => para(run(p))).join("");
      case "manque": return para(run(b.texte, "<w:i/><w:color w:val=\"767676\"/>"));
      case "liste": return b.elements.map((e) => para(run(`•  ${e}`), "Puce")).join("");
      case "table": {
        const l = Math.floor(9000 / b.entetes.length);
        const cellule = (t, gras) => `<w:tc><w:tcPr><w:tcW w:w="${l}" w:type="dxa"/></w:tcPr>${para(run(t, gras ? "<w:b/>" : ""), "Cellule")}</w:tc>`;
        return `<w:tbl><w:tblPr><w:tblStyle w:val="Grille"/><w:tblW w:w="${l * b.entetes.length}" w:type="dxa"/></w:tblPr><w:tblGrid>${b.entetes.map(() => `<w:gridCol w:w="${l}"/>`).join("")}</w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr>${b.entetes.map((e) => cellule(e, true)).join("")}</w:tr>${b.lignes.map((x) => `<w:tr>${x.map((c) => cellule(c, false)).join("")}</w:tr>`).join("")}</w:tbl>${para("")}`;
      }
      case "figure": {
        const m = b.image === undefined ? graphes[b.graphique] : photos[b.image];
        if (!m) return para(run(`${b.image === undefined ? "graphique" : "image"} ${A_COMPLETER}`, "<w:i/>"));
        medias.push(m);
        const numero = medias.length, k = Math.min(5700000 / m.l, 7600000 / m.h), largeur = Math.round(k * m.l), hauteur = Math.round(k * m.h);      // au plus 15,8 × 21 cm, en EMU
        return para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${largeur}" cy="${hauteur}"/><wp:docPr id="${numero}" name="Image ${numero}" descr="${b.image === undefined ? "Graphique des mesures" : "Image du compte rendu"}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${numero}" name="image${numero}.${m.type}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${numero + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${largeur}" cy="${hauteur}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
      }
      default: return "";
    }
  }).join("");
  const style = (id, nom, taille, avant, plus = "", base = "Normal") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nom}"/><w:basedOn w:val="${base}"/><w:pPr>${/^Heading/.test(id) ? "<w:keepNext/>" : ""}<w:spacing w:before="${avant}" w:after="80"/>${/^Heading/.test(id) ? `<w:outlineLvl w:val="${Number(id.at(-1)) - 1}"/>` : ""}</w:pPr><w:rPr>${plus}<w:sz w:val="${taille}"/></w:rPr></w:style>`;
  const bord = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PAQ = "http://schemas.openxmlformats.org/package/2006";
  const fichiers = {
    "[Content_Types].xml": `${ENTETE}<Types xmlns="${PAQ}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    "_rels/.rels": `${ENTETE}<Relationships xmlns="${PAQ}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `${ENTETE}<Relationships xmlns="${PAQ}/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/>${medias.map((m, k) => `<Relationship Id="rId${k + 2}" Type="${REL}/image" Target="media/image${k + 1}.${m.type}"/>`).join("")}</Relationships>`,
    "word/styles.xml": `${ENTETE}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr></w:style>${style("Heading1", "heading 1", 36, 0, "<w:b/>")}${style("Heading2", "heading 2", 28, 280, "<w:b/>")}${style("Heading3", "heading 3", 24, 200, "<w:b/>")}${style("Puce", "Puce", 22, 0)}${style("Cellule", "Cellule", 20, 40)}<w:style w:type="table" w:styleId="Grille"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(bord).join("")}</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`,
    "word/document.xml": `${ENTETE}<w:document ${W}><w:body>${corps}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };
  medias.forEach((m, k) => { fichiers[`word/media/image${k + 1}.${m.type}`] = m.octets; });
  return new Blob([archiver(fichiers)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

/** Archive ZIP sans compression, suffisante pour un .docx. */
function archiver(fichiers) {
  const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = (o) => { let c = ~0; for (const x of o) c = table[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const morceaux = [], repertoire = [];
  let position = 0;
  const ajouter = (liste, valeurs, ...suite) => {
    const o = new Uint8Array(valeurs.reduce((s, [t]) => s + t, 0)), v = new DataView(o.buffer);
    let k = 0;
    for (const [t, x] of valeurs) { if (t === 4) v.setUint32(k, x, true); else v.setUint16(k, x, true); k += t; }
    liste.push(o, ...suite);
    return o.length + suite.reduce((s, x) => s + x.length, 0);
  };
  const entrees = Object.entries(fichiers);
  for (const [nom, contenu] of entrees) {
    const n = new TextEncoder().encode(nom), o = typeof contenu === "string" ? new TextEncoder().encode(contenu) : contenu;
    // version, drapeaux (UTF-8), sans compression, heure, date (1er janvier 1980), CRC, tailles, longueur du nom, extra
    const commun = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, crc(o)], [4, o.length], [4, o.length], [2, n.length], [2, 0]];
    ajouter(repertoire, [[4, 0x02014b50], [2, 20], ...commun, [2, 0], [2, 0], [2, 0], [4, 0], [4, position]], n);
    position += ajouter(morceaux, [[4, 0x04034b50], ...commun], n, o);
  }
  const taille = repertoire.reduce((s, x) => s + x.length, 0);
  const fin = [];
  ajouter(fin, [[4, 0x06054b50], [2, 0], [2, 0], [2, entrees.length], [2, entrees.length], [4, taille], [4, position], [2, 0]]);
  const total = new Uint8Array(position + taille + fin[0].length);
  let k = 0;
  for (const x of [...morceaux, ...repertoire, ...fin]) { total.set(x, k); k += x.length; }
  return total;
}
