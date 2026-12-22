# Assistant de TP : règles communes à toutes les conversations

Site statique (JS sans framework, modules ES, aucune étape de build) qui aide un étudiant à exploiter ses TP d'électronique et de physique : mesures, incertitudes, graphique et ajustement, points suspects, trame de compte rendu. Deux modules : l'**Assistant** (exploiter ses mesures) et le **Labo** (construire un montage, le simuler, y superposer ses mesures).
- Dépôt : `cyprien64/assistant-tp`. Site : https://cyprien64.github.io/assistant-tp/
- Appareils visés : Safari sur Mac et iPhone.

## Règles absolues

- Réponds en français simple et court. Les textes de l'interface aussi. Virgule décimale à l'affichage, virgule et point acceptés à la saisie.
- **Vie privée** : le dépôt et le site sont publics. Aucune mesure, photo, nom ou compte rendu réel dans le dépôt, les tests, les captures ou les issues. Les exemples sont fictifs et marqués « exemple fictif ». Les données de l'utilisateur restent dans son navigateur : aucun envoi réseau, aucun compte, aucun outil de statistiques, aucun CDN (une bibliothèque se copie dans `lib/`).
- **Ne jamais inventer** : le site n'écrit ni résultat, ni valeur théorique, ni conclusion à la place de l'étudiant. Ce qui manque s'affiche « à compléter ». Une formule ou une règle d'incertitude a une source (GUM / JCGM 100, ou notice de l'appareil saisie par l'utilisateur).
- **Un point suspect n'est jamais supprimé tout seul** : il est signalé avec la raison. L'exclusion est un choix de l'utilisateur, avec un motif, et elle reste visible sur le graphique et dans le compte rendu.
- Jamais de `eval` ni de `new Function`. Tout texte saisi ou importé est affiché avec `textContent` ou échappé.
- Économie : lectures ciblées avec `grep`, petites PR, pas de sous-agents.

**Refonte en cours : lis `docs/REFONTE.md` en entier. En cas de différence avec ce fichier, c'est lui qui compte. Les PR visent la branche `refonte`.**

## Première version (v1)

Ordre de livraison : l'Assistant d'abord (utilisable seul), puis le Labo.

### Assistant
1. Plusieurs TP, enregistrés dans le navigateur, avec export et import d'un fichier JSON de sauvegarde.
2. Mesures : saisie au tableau, fichier CSV, collage depuis Excel, Numbers ou le Texte en direct de l'iPhone. Photo : affichée à côté du tableau pour recopier, elle n'est pas lue automatiquement.
3. Incertitudes par colonne, colonnes calculées par formule avec propagation.
4. Graphique avec barres d'erreur, ajustement, paramètres avec incertitude, résidus, échelles log.
5. Points suspects signalés, exclusion motivée.
6. Comparaison à une valeur théorique saisie : écart relatif et écart normalisé.
7. Trame de compte rendu modifiable, imprimable en PDF, export Word ou Markdown.
8. Un exemple fictif (filtre RC) pour essayer sans rien saisir. Fonctionne hors ligne.

### Labo
1. Schéma sur une grille : on pose, tourne, relie et supprime des composants, au doigt comme à la souris, avec annuler. Composants : masse, résistance, condensateur, bobine, source de tension (continue, sinus, carrée, triangle), source de courant continue, diode, AOP (idéal, avec tensions de saturation), sondes.
2. Analyses : point de repos, temporelle, fréquentielle (Bode : gain en dB et phase, sur deux graphiques séparés).
3. Montages prêts à charger : pont diviseur, filtres RC passe-bas et passe-haut, RLC, AOP suiveur, inverseur, non inverseur, sommateur, intégrateur, comparateur.
4. Superposition des mesures d'un TP de l'Assistant sur la courbe simulée, avec l'écart point par point et les barres d'erreur.
5. Erreurs dites clairement : pas de masse, nœud flottant, boucle de sources, pas de convergence. Jamais de courbe fausse affichée sans avertissement. Les limites du modèle (AOP idéal, etc.) sont écrites à l'écran.

Plus tard : lecture automatique des photos (OCR), transistors, bruit, analyse de vidéo.

## L'équipe

| Conversation (label) | Mission | À elle | Ne fait pas |
|---|---|---|---|
| **Pilotage** (`pilotage`) | Périmètre, dépôt, ordre des PR, fusion après le oui de l'utilisateur, arbitrage | ce fichier, `README.md` | Pas de gros développement |
| **Technique** (`technique`) | Calculs, import, stockage, tracé, exports, hors ligne, tests, publication | `js/calcul.js`, `js/formule.js`, `js/import.js`, `js/stockage.js`, `js/graphique.js`, `js/rapport.js`, `js/circuit.js`, `js/schema.js`, `sw.js`, `tests/`, `.github/`, `lib/` | Pas de couleurs, pas de textes d'interface |
| **Expérience utilisateur** (`ux`) | Parcours, écrans, formulaires, textes, aide, accessibilité | `index.html`, `js/app.js` (écrans et événements de l'Assistant), `js/labo.js` (écran et événements du Labo), `js/textes.js` | Pas de calcul, pas de style |
| **Graphisme** (`graphisme`) | Couleurs, typographie, espacements, thèmes clair et sombre, impression, icônes | `css/style.css`, `icons/`, `app.webmanifest` | Pas de textes, pas de logique |
| **Audit** (`audit`) | Contrôle les calculs, la sécurité, les cas limites, le site en ligne ; ouvre des issues | issues, commentaires de PR | Ne modifie jamais le code |

Besoin dans le fichier d'une autre équipe : une issue avec son label (ou un message direct si ça bloque), jamais une correction à sa place.

## Contrat entre les modules

Changer une signature ci-dessous demande l'accord du Pilotage. Les fonctions de `circuit.js`, `calcul.js`, `formule.js`, `import.js` et `rapport.js` sont pures : pas de DOM, pas de stockage, testables avec Node.

### Un TP
```js
{ version: 1, id, titre, date, objectif, materiel, protocole, analyse, conclusion,   // textes
  colonnes: [{ id, nom, symbole, unite, formule: null | "20*log10(Us/Ue)", incertitude }],
  lignes: [[number | null, ...]],            // même ordre que colonnes ; null pour une case vide ou calculée
  exclus: [{ ligne: 3, raison: "..." }],
  graphique: { x: idCol, y: idCol, modele: "affine", logX: false, logY: false },
  theorie: [{ parametre: "a", valeur, u, unite }] }
```
`symbole` : lettre puis lettres, chiffres ou `_`, unique dans le TP ; c'est le nom utilisé dans les formules.

`incertitude`, toujours convertie en incertitude-type u :
- `{ type: "aucune" }` : u = null, et le site le dit (ce n'est pas zéro)
- `{ type: "absolue", valeur }` : u = valeur
- `{ type: "relative", pourcent }` : u = |x| · pourcent / 100
- `{ type: "resolution", pas }` : u = pas / √12
- `{ type: "notice", pourcent, digits, pas }` : u = (|x| · pourcent / 100 + digits · pas) / √3

### Fonctions
```js
// formule.js
compiler(texte) -> { ok, erreur, variables: [symbole], evaluer(valeurs) -> number }
// calcul.js
incertitudeType(x, incertitude) -> number | null
statistiques(valeurs) -> { n, moyenne, ecartType, uMoyenne }          // n-1 ; uMoyenne = s/√n
calculerTableau(tp) -> { valeurs: [[...]], u: [[...]], erreurs: [{ ligne, colonne, message }] }  // propagation au 1er ordre, grandeurs indépendantes
MODELES -> { id: { nom, equation, parametres: [nom], f(x, p), estimer(points) } }
//   affine, proportionnel, parabole, puissance, exponentielle, chargeRC, dechargeRC, passeBas1, passeHaut1
unitesParametres : unité de chaque paramètre ajusté, déduite de celles de x et de y (voir calcul.js)
ajuster(points, idModele) -> { ok, erreur, parametres: [{ nom, valeur, u }], covariance, r2, chi2Reduit, ddl, pondere, residus: [{ i, residu, normalise }] }
//   points : [{ x, y, ux, uy, i }] sans les exclus ; i = numéro de ligne
suspects(resultatAjustement) -> [{ i, score, raison }]                // signale, ne supprime jamais
comparer(valeur, u, reference, uRef) -> { ecart, ecartRelatif, ecartNormalise }   // |écart| / √(u²+uRef²)
formater(valeur, u, unite) -> "(12,34 ± 0,05) V"                      // u à 2 chiffres significatifs, valeur au même rang
// import.js
lireTexte(texte) -> { ok, erreur, entetes: [{ nom, unite }], lignes, avertissements }  // détecte ; , tabulation et virgule décimale
// stockage.js
lister(), charger(id), enregistrer(tp), supprimer(id), exporterJSON(tp), importerJSON(texte), enregistrerPhoto(tpId, blob), photos(tpId), supprimerPhoto(id)   // promesses, IndexedDB ; enregistrer() rend modifieLe, ou rejette avec « Conflit » si un autre onglet a enregistré entre-temps
// graphique.js
dessiner(elementSVG, { points, exclus, suspects, ajustement, titreX, titreY, logX, logY })   // aucune couleur en dur
dessinerResidus(elementSVG, { residus, suspects, titreX, titreY })
versPNG(elementSVG) -> Promise<Blob>
// rapport.js
// resultats.unites et resultats.masques (points cachés par l'échelle log) sont repris dans le texte
versHTML(tp, resultats) , versMarkdown(tp, resultats) -> string
```

### Labo
```js
// un montage (enregistré par stockage.js comme un TP, avec genre: "montage" ; un TP a genre: "tp")
{ version: 1, genre: "montage", id, titre,
  composants: [{ id: "R1", type, x, y, rotation, params }],   // x, y entiers sur la grille ; rotation 0, 90, 180, 270
  fils: [{ x1, y1, x2, y2 }], sondes: [{ id, nom, x, y }],
  analyse: { type: "repos" | "temporelle" | "frequentielle", duree, pas, fMin, fMax, pointsParDecade },
  mesures: null | { tpId, x: idCol, y: idCol, sonde: id, grandeur: "tension" | "gainDB" | "phase" } }
// type et params (unités SI) : masse {} ; resistance {R} ; condensateur {C} ; bobine {L} ; diode {Is, n}
//   sourceTension {forme: "continue"|"sinus"|"carre"|"triangle", amplitude, frequence, decalage, phase} ; sourceCourant {I} ; aop {vsatPlus, vsatMoins}
// circuit.js (analyse nodale modifiée, pur)
BORNES -> { type: [{ nom, dx, dy }] }                       // positions des bornes avant rotation
netliste(montage) -> { ok, erreurs: [{ code, message, composants }], noeuds, elements }
simuler(montage) -> { ok, erreurs, avertissements, axe: [...], unite, series: [{ sondeId, nom, valeurs | module + phase }] }
superposer(simulation, points, options) -> { ecarts: [{ i, x, mesure, simule, ecart, normalise }], rms }   // interpolation, rien hors du domaine simulé
lireValeur("4,7k") -> 4700 ; ecrireValeur(4700, "Ω") -> "4,7 kΩ"      // p n µ m k M G
// schema.js
dessinerSchema(elementSVG, montage, { selection }) ; composantSous(montage, x, y) -> id | null
```
`dessiner()` accepte aussi `series: [{ nom, points }]` (3 au plus par graphique) pour les courbes simulées ; les mesures y restent des points.

### Classes communes
- Schéma (posées par Technique, stylées par Graphisme) : `.s-grille .s-composant .s-fil .s-noeud .s-sonde .s-valeur .s-selection .s-erreur`. Séries : `.g-serie-1 .g-serie-2 .g-serie-3`.
- Graphique (posées par Technique, stylées par Graphisme) : `.g-axe .g-grille .g-texte .g-point .g-suspect .g-exclu .g-erreur .g-courbe .g-infobulle`. Suspect et exclu ont aussi une forme différente, jamais la couleur seule.
- Écrans (posées par UX, stylées par Graphisme) : `.barre .etapes .etape .carte .champ .bouton .bouton-principal .bouton-danger .tableau .message .message-erreur .message-attention .vide .rapport`.
- Étapes, dans l'ordre : `#etape-mesures #etape-incertitudes #etape-graphique #etape-rapport`. Accueil : `#accueil`. Labo : `#labo`, avec `.palette .reglages`. Navigation entre les deux modules visible partout.

## Travailler ensemble

- Une branche et une PR par sujet, `git merge origin/main` et tests avant l'envoi, `Closes #n` s'il y a une issue, une ligne « Vérifié : … ». Personne ne fusionne sauf le Pilotage, après le oui de l'utilisateur.
- Tests : `npm test` (calculs, import, simulation), puis `node tests/navigateur.mjs` (parcours dans un navigateur). Les ajustements sont comparés à des valeurs de référence indépendantes (jeux certifiés NIST StRD, ou SciPy avec la commande notée dans le test). Les simulations sont comparées aux solutions analytiques (RC, RLC, gains d'AOP).
- Fin de tâche : message court au Pilotage (fait, vérifié, reste à faire).
