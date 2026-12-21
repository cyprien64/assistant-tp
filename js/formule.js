// Formules des colonnes calculées : analyse, évaluation et dérivées exactes. Aucun eval.

const LN10 = Math.LN10;
/** nom -> [fonction, dérivée]. Angles en radians ; « log » est le logarithme décimal. */
const FONCTIONS = {
  sqrt: [Math.sqrt, (x) => 0.5 / Math.sqrt(x)],
  ln: [Math.log, (x) => 1 / x],
  log10: [Math.log10, (x) => 1 / (x * LN10)],
  exp: [Math.exp, Math.exp],
  abs: [Math.abs, Math.sign],
  sin: [Math.sin, Math.cos],
  cos: [Math.cos, (x) => -Math.sin(x)],
  tan: [Math.tan, (x) => 1 / Math.cos(x) ** 2],
  asin: [Math.asin, (x) => 1 / Math.sqrt(1 - x * x)],
  acos: [Math.acos, (x) => -1 / Math.sqrt(1 - x * x)],
  atan: [Math.atan, (x) => 1 / (1 + x * x)],
};
FONCTIONS.racine = FONCTIONS.sqrt;
FONCTIONS.log = FONCTIONS.log10;
const CONSTANTES = { pi: Math.PI, "π": Math.PI };
const LONGUEUR_MAX = 500;
const EXPOSANTS = { "²": 2, "³": 3 };

class ErreurFormule extends Error {}

function decouper(texte) {
  const jetons = [];
  const motif = /\s+|(\d+(?:[.,]\d*)?(?:[eE][+-]?\d+)?|[.,]\d+(?:[eE][+-]?\d+)?)|(\p{L}[\p{L}\d_]*)|([-+*/^()²³])/uy;
  const t = texte.replace(/[\u2212\u2013]/g, "-").replace(/[×·⋅]/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^");
  while (motif.lastIndex < t.length) {
    const debut = motif.lastIndex;
    const m = motif.exec(t);
    if (!m) throw new ErreurFormule(`Caractère non reconnu : « ${String.fromCodePoint(t.codePointAt(debut))} ».`);
    if (m[1] !== undefined) jetons.push({ genre: "nombre", valeur: Number(m[1].replace(",", ".")), texte: m[1] });
    else if (m[2] !== undefined) jetons.push({ genre: "nom", texte: m[2] });
    else if (m[3] !== undefined) jetons.push({ genre: m[3], texte: m[3] });
  }
  return jetons;
}

/** Un nœud est une fonction (contexte) -> { v, d } où d est la liste des dérivées par rapport aux variables. */
function analyser(jetons, variables) {
  let k = 0;
  const voir = () => jetons[k]?.genre;
  const attendre = (genre, message) => { if (voir() !== genre) throw new ErreurFormule(message); k++; };
  const combiner = (a, b, f) => (ctx) => f(a(ctx), b(ctx));

  function somme() {
    let g = produit();
    while (voir() === "+" || voir() === "-") {
      const s = jetons[k++].genre === "+" ? 1 : -1;
      g = combiner(g, produit(), (a, b) => ({ v: a.v + s * b.v, d: a.d.map((x, i) => x + s * b.d[i]) }));
    }
    return g;
  }
  function produit() {
    let g = signe();
    while (voir() === "*" || voir() === "/") {
      g = jetons[k++].genre === "*"
        ? combiner(g, signe(), (a, b) => ({ v: a.v * b.v, d: a.d.map((x, i) => x * b.v + a.v * b.d[i]) }))
        : combiner(g, signe(), (a, b) => ({ v: a.v / b.v, d: a.d.map((x, i) => (x - (a.v / b.v) * b.d[i]) / b.v) }));
    }
    return g;
  }
  function signe() {
    if (voir() === "-") { k++; const g = signe(); return (ctx) => { const a = g(ctx); return { v: -a.v, d: a.d.map((x) => -x) }; }; }
    if (voir() === "+") { k++; return signe(); }
    return puissance();
  }
  function puissance() {
    let base = atome();
    while (voir() in EXPOSANTS) { const n = EXPOSANTS[jetons[k++].genre]; base = elever(base, () => ({ v: n, d: variables.map(() => 0) })); }
    if (voir() !== "^") return base;
    k++;
    return elever(base, signe());   // associatif à droite : 2^3^2 = 2^9
  }
  const elever = (g, h) => combiner(g, h, (a, b) => {
    const v = a.v ** b.v;
    return { v, d: a.d.map((x, i) => (x === 0 ? 0 : b.v * a.v ** (b.v - 1) * x) + (b.d[i] === 0 ? 0 : v * Math.log(a.v) * b.d[i])) };
  });
  function atome() {
    const j = jetons[k++];
    if (!j) throw new ErreurFormule("La formule est incomplète.");
    if (j.genre === "nombre") return () => ({ v: j.valeur, d: variables.map(() => 0) });
    if (j.genre === "(") {
      const g = somme();
      attendre(")", "Il manque une parenthèse fermante.");
      return g;
    }
    if (j.genre === "nom") {
      const nom = j.texte;
      if (Object.hasOwn(FONCTIONS, nom)) {
        attendre("(", `Écris ${nom} avec des parenthèses, par exemple ${nom}(x).`);
        const g = somme();
        attendre(")", "Il manque une parenthèse fermante.");
        const [f, df] = FONCTIONS[nom];
        return (ctx) => { const a = g(ctx); const p = df(a.v); return { v: f(a.v), d: a.d.map((x) => (x === 0 ? 0 : p * x)) }; };
      }
      if (voir() === "(") throw new ErreurFormule(`Fonction inconnue : « ${nom} ». Pour multiplier, écris *.`);
      if (Object.hasOwn(CONSTANTES, nom)) return () => ({ v: CONSTANTES[nom], d: variables.map(() => 0) });
      if (!variables.includes(nom)) variables.push(nom);
      const rang = variables.indexOf(nom);
      return (ctx) => ({ v: ctx[rang], d: variables.map((_, i) => (i === rang ? 1 : 0)) });
    }
    throw new ErreurFormule(`« ${j.texte} » n'est pas à sa place.`);
  }

  const g = somme();
  if (k < jetons.length) {
    const j = jetons[k];
    throw new ErreurFormule(j.genre === ")" ? "Il y a une parenthèse fermante en trop."
      : `Il manque un signe avant « ${j.texte} ». Pour multiplier, écris *.`);
  }
  return g;
}

/**
 * compiler("20*log10(Us/Ue)") -> { ok, erreur, variables, evaluer(valeurs), deriver(valeurs) }
 * deriver rend { valeur, derivees: { symbole: dérivée partielle } }.
 */
export function compiler(texte) {
  const variables = [];
  const refus = (erreur) => ({ ok: false, erreur, variables: [], evaluer: () => NaN, deriver: () => ({ valeur: NaN, derivees: {} }) });
  const t = String(texte ?? "");
  if (!t.trim()) return refus("La formule est vide.");
  if (t.length > LONGUEUR_MAX) return refus(`La formule dépasse ${LONGUEUR_MAX} caractères.`);
  let arbre;
  try { arbre = analyser(decouper(t), variables); } catch (e) {
    if (e instanceof ErreurFormule) return refus(e.message);
    throw e;
  }
  const contexte = (valeurs) => variables.map((s) => {
    const v = valeurs && Object.hasOwn(valeurs, s) ? valeurs[s] : NaN;
    return typeof v === "number" ? v : NaN;
  });
  return {
    ok: true, erreur: null, variables,
    evaluer: (valeurs) => arbre(contexte(valeurs)).v,
    deriver: (valeurs) => {
      const r = arbre(contexte(valeurs));
      return { valeur: r.v, derivees: Object.fromEntries(variables.map((s, i) => [s, r.d[i]])) };
    },
  };
}
