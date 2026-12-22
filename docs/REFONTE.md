# Refonte (v2) : cahier commun

Demande de Cyprien (22/12/2026) : les sites « ne sont absolument pas complets ni fonctionnels », il les veut « plus utilisables et plus beaux », en s'inspirant de ses demandes pour Aéro Météo.

## Ce qui ne va pas dans la v1 (vu sur le site publié)

1. **L'accueil est vide** : trois boutons et une page blanche. Rien ne montre ce que le site sait faire.
2. **Tout ressemble à un formulaire administratif** : cartes blanches empilées, longues pages, peu d'icônes, aucun visuel.
3. **Le Labo ne réagit pas** : il faut descendre sous le schéma, régler quatre champs, appuyer sur « Simuler », puis descendre encore. Le schéma et la courbe ne sont jamais visibles ensemble. Changer une valeur ne montre rien.
4. **L'Assistant sépare ce qui va ensemble** : mesures, incertitudes et graphique sont sur trois pages. On saisit sans voir la courbe.
5. **Un nouveau TP part de « Grandeur x, Grandeur y »** : aucune aide pour les TP classiques.
6. **Sur iPhone**, l'essentiel est sous plusieurs écrans de champs, et le tableau est coupé.
7. **Il manque des fonctions attendues** : lecture d'une photo, instruments de mesure, curseurs, transistors, outils rapides, aide.

## Direction : « Plan de travail »

C'est la transposition d'Aéro Météo et de la direction « Carte + ciel » choisie par Cyprien. La piste « instrument de bord », aux angles droits, a été **refusée** : ne pas la reprendre.
- **Le contenu occupe tout l'écran** (le schéma, ou le graphique), les commandes sont dans des **panneaux flottants** repliables. L'écran de travail ne défile pas sur Mac ; seuls les panneaux défilent.
- **Sombre par défaut**, thème clair complet, bouton de thème (sombre, clair, auto) mémorisé.
- **Rail à gauche** sur Mac, **barre en bas** sur iPhone, icône et mot : Accueil, Mes TP, Labo, Outils, Aide.
- **Sur iPhone** : le contenu en haut, une **feuille du bas** à trois hauteurs (poignée, mi-hauteur, plein écran) avec des onglets.
- **Grands chiffres** pour les résultats (fc, pente, gain, tension crête), avec unité et incertitude. Le détail est replié.
- **Une couleur d'action** (ambre, comme Aéro Météo), et une couleur fixe par voie de mesure, la même sur la sonde, la courbe et la valeur.
- **Tout réagit en direct** : aucune action « Calculer » ou « Simuler ».

## Écrans

### Accueil
- Reprendre le dernier TP ou montage, avec vignette de sa courbe ou de son schéma.
- Trois grandes tuiles : « Exploiter mes mesures », « Simuler un montage », « Outils rapides ».
- Galerie visuelle des modèles de TP et des montages, vignettes dessinées par `dessinerSchema` et `dessiner`.

### TP (une seule page de travail)
- Mac : tableau à gauche, graphique en direct au centre, résultats à droite. iPhone : onglets Mesures, Courbe, Résultats, Compte rendu.
- **Les incertitudes se règlent dans l'en-tête de la colonne** (nom, symbole, unité, formule, incertitude dans un même panneau). La colonne affiche « ± » quand elle est renseignée.
- Tableau façon tableur : Entrée descend, Tab va à droite, flèches, ligne ajoutée toute seule, collage direct d'un tableau dans une case (Cmd+V), annuler et rétablir.
- Le choix du modèle montre des vignettes de courbes. « Comparer les modèles » classe les ajustements possibles avec leurs indicateurs, et l'étudiant choisit.
- Points : toucher un point du graphique montre sa ligne, et propose de l'exclure avec un motif.
- Plusieurs graphiques par TP, zoom et curseurs de lecture sur le graphique.
- Compte rendu dans un aperçu de page A4, avec photos et schéma du Labo insérables, liste de ce qui reste à compléter, exports PDF, Word et Markdown.
- Photo : lecture automatique du tableau (OCR local), **chaque valeur reste à confirmer**, photo et cases côte à côte, valeurs douteuses signalées.

### Labo
- Le schéma remplit l'écran, avec zoom, déplacement et recentrage. Palette flottante à icônes, panneau du composant choisi.
- **Simulation en direct** : la courbe suit chaque modification. Un curseur (glissière) fait varier R, C, L, etc. et la courbe bouge pendant le geste. Valeurs normalisées E12 proposées.
- Panneau d'instruments, toujours visible avec le schéma, à onglets :
  - **Oscilloscope** : voies de couleur, base de temps, sensibilité, curseurs, crête à crête, valeur efficace, fréquence, déphasage ;
  - **Bode** : gain et phase, fréquence à -3 dB, pente, curseur ;
  - **Multimètre** : tensions des nœuds et courants au repos, aussi affichables sur le schéma ;
  - **Mes mesures** : superposition et écarts.
- Nouveaux composants : potentiomètre, interrupteur, diode Zener, DEL, transistors NPN et PNP. Balayage d'un paramètre : plusieurs courbes pour plusieurs valeurs.
- « Envoyer vers un TP » crée un tableau marqué « valeurs simulées », jamais confondu avec des mesures.
- Un montage de départ s'ouvre déjà simulé. Les erreurs montrent le composant en cause sur le schéma et disent quoi faire.

### Outils
Code couleur des résistances, valeurs E12 et E24, diviseur de tension, filtre RC et RL (fc), dB et rapport, associations série et parallèle, incertitude rapide d'une valeur, propagation sur une formule. Chaque résultat montre sa formule.

### Aide
Guide court avec captures, une visite de trois étapes à la première ouverture, un « ? » près des notions difficiles (incertitude-type, χ² réduit, écart normalisé).

### Modèles de TP
Loi d'Ohm, caractéristique de diode, filtre RC et RL, RLC, charge d'un condensateur, montages à AOP, pendule, chute libre, focale d'une lentille, étalonnage. Un modèle prépare colonnes, unités, formules, axes et ajustement. **Il ne contient aucune mesure ni valeur théorique inventée.**

## Exigences tirées de l'essai étudiant (Audit, 22/12)

**TP**
- **Tab ne perd jamais une mesure** : Tab passe d'une case de saisie à la suivante, saute les boutons, et crée une ligne à la fin. Fini quand dix couples tapés avec Tab seul arrivent à leur place.
- **Coller remplit à partir de la case choisie**, comme dans un tableur, en une seule étape annulable. Dans un TP neuf, l'import se fait sans demander de remplacer.
- Tout s'annule : ligne ou colonne supprimée, collage, exclusion.
- À la création, le curseur est déjà dans la première case.
- Le titre de colonne se voit comme un bouton. Le symbole est proposé d'après le nom (Intensité → I), sans écraser un choix de l'utilisateur.
- Incertitude : commencer par « Avec quoi as-tu mesuré ? » (multimètre, règle, chronomètre, mesures répétées, autre). Les nombres viennent de l'étudiant ou de sa notice.
- Pas d'unité absurde comme « 1/A » : écrire « unité de y à renseigner ».
- iPhone : la bulle d'un point reste affichée ; l'aperçu et les exports du compte rendu sont accessibles tout de suite.
- Dupliquer un TP, trier par x, insérer une ligne au milieu, statistiques d'une série répétée utilisables comme incertitude.

**Labo**
- Glisser un composant depuis la palette ; tirer un fil depuis une borne sans choisir d'outil ; R ou double-clic pour tourner ; dupliquer. Un ampli inverseur demande 32 touchers en v1 : viser moins de 15.
- Durée et pas de calcul choisis automatiquement, réglables dans « Avancé ».
- Sondes nommées à la pose, avec une proposition selon leur place (Ue, Us).
- Image du schéma et de la courbe à enregistrer ; dupliquer un montage.

## Lots et partage

| Lot | Technique | Expérience utilisateur | Graphisme |
|---|---|---|---|
| **1. Socle et Labo** | simulation en direct (rapide, sans bloquer l'écran), mesures d'oscilloscope et de Bode, multimètre, zoom et cadrage du schéma, curseurs | structure commune (rail, barre, feuille, panneaux), Labo, accueil | jetons, thèmes, icônes, composants, échantillon `docs/specimen.html` |
| **2. TP** | comparaison de modèles, plusieurs graphiques, zoom, annuler et rétablir, modèles de TP | page unique du TP, tableau façon tableur, compte rendu | tableau, graphiques, page A4, impression |
| **3. Compléments** | OCR dans `lib/`, nouveaux composants, balayage, outils | photo, Outils, Aide et visite | vignettes, captures, finitions |

Les calculs vérifiés de la v1 restent. Toute donnée enregistrée avec la v1 doit s'ouvrir dans la v2.

## Classes communes nouvelles
`.rail .rail-item .barre-bas .plan .panneau .panneau-tete .feuille .feuille-poignee .onglets .onglet .tuile .galerie .vignette .chiffre .chiffre-valeur .chiffre-unite .glissiere .segment .puce .bulle-aide .instrument .voie-1 .voie-2 .voie-3 .notification`
Rubrique et onglet ouverts : `aria-current` ou `aria-selected`, jamais une classe à part. Thème : `html[data-theme="sombre"|"clair"]`.

## Contrat ajouté par Technique
```js
// circuit.js
multimetre(montage) -> { ok, erreurs, avertissements, noeuds: [{ id, masse, x, y, tension }], composants: [{ id, type, tension, courant, puissance, convention }] }
//   au repos, sans sonde. convention "recepteur" : courant de la borne 1 vers la 2 ; "generateur" (sources, AOP) : courant fourni
analyser(montage, { repos: true, temporelle: {…}, frequentielle: {…} }) -> { repos, temporelle, frequentielle }
reglageTemps(montage, duree?) -> { duree, pas, regime: "etabli" | "demarrage", calibre } ; reglageBode(montage) -> { fMin, fMax, pointsParDecade }
voieDe(montage, sondeId) -> 1 | 2 | 3 | null      // sonde.voie, facultatif et enregistré ; sinon la première libre
serieE(valeur, "E12" | "E24", sens -1 | 0 | 1) -> valeur normalisée
//   regime, dans une analyse temporelle : "etabli" (oscilloscope) ou "demarrage" (charge d'un condensateur). simuler() rend etabli: true | false
// simulateur.js (Worker, dernière demande gagnante)
creerSimulateur({ surResultat }) -> { demander(montage, analyses) -> numero, arreter() }
//   surResultat({ numero, duree, repos, temporelle, frequentielle })
// instruments.js (pur ; null si ce n'est pas mesurable)
mesurerSignal(axe, valeurs, { debut, fin }) -> { min, max, cac, moyenne, efficace, efficaceAC, frequence, periode, etabli, fenetre }
//   etabli false : écrire « régime transitoire » ; frequence et dephasage valent alors null
dephasage(axe, reference, valeurs) -> { degres, retard, frequence }      // négatif : la voie est en retard
mesurerBode(axe, gainDB, phase) -> { gainMax, fMax, coupures: [{ f, sens: "basse" | "haute", phase }], penteBas, penteHaut, bande, qualite }
pente(axe, gainDB, f1, f2) -> dB par décade ; lireCourbe(axe, valeurs, x, { log }) -> valeur
calibreAuto(etendue, divisions = 8) ; calibreVoisin(calibre, sens) -> calibre 1-2-5
// schema.js ; vue = { x, y, largeur, hauteur } en pas de grille, n'importe quel cadre
dessinerSchema(svg, montage, { selection, erreurs, vue, vignette, mesures }) -> vue      // mesures : résultat de multimetre()
ajusterVue(montage, ratio) ; zoomerVue(vue, facteur, x, y) ; deplacerVue(vue, dx, dy)
actualiserValeurs(svg, montage, { mesures })      // pendant une glissière
// graphique.js
dessiner(svg, { …, uniteX, uniteY, zoneX, zoneY, pasX, pasY, remplir, vignette, curseurs: [{ id, x, nom }], surCurseur(id, x), surZone({ zoneX, zoneY } | null), surPoint(i) })
//   series: [{ nom, points, voie }]. uniteX: "s" écrit « Temps (ms) » avec les bonnes graduations. surZone(null) : double-clic, tout revoir
actualiser(svg, options)      // pendant une glissière : axes stables. Terminer par dessiner()
```
```js
// tp.js (pur : rend un nouveau TP, ne modifie jamais celui reçu)
insererLigne(tp, rang) ; supprimerLigne(tp, rang) ; supprimerColonne(tp, idCol) ; trier(tp, idCol, sens 1 | -1) -> tp      // les exclusions suivent leur ligne
coller(tp, ligne, colonne, texte) -> { ok, code: null | "TROP_LARGE" | "ILLISIBLE", erreur, tp, entetes, ignorees, avertissements }
dupliquer(doc) -> doc ; graphiquesDe(tp) -> [{ id, titre, x, y, modele, logX, logY }] ; proposerSymbole(nom, symbolesPris) -> "I"
creerHistorique(tp) -> { noter(tp, cle), annuler(), retablir(), peutAnnuler, peutRetablir }      // même cle en moins d'une seconde : un seul pas
versTP(simulation, montage, { lignes, date }) -> tp      // simule: true, « valeurs simulées »
// modeles-tp.js
MODELES_TP -> [{ id, titre, domaine, rappel, colonnes, graphiques }] ; creerDepuisModele(id, { date }) -> tp
// calcul.js
comparerModeles(points, { uniteY }) -> [{ modele, ok, erreur, resultat, aicc, ecart, proche }]      // du meilleur au moins bon ; proche : les points ne départagent pas
// rapport.js
resultats = { tableau, graphiques: [{ titre, svg, ajustement, suspects, comparaisons, unites, masques }], images: [{ legende, svg | src }] }      // l'ancienne forme marche toujours
versWord(tp, resultats, { graphiques: [Blob | null], images: [Blob | null] })      // PNG ou JPEG
```
Un TP a maintenant `graphiques: [...]` en plus de `graphique` (v1), et `simule: true` s'il vient du Labo.

Classes ajoutées : `.s-mesure` (tension ou courant écrit sur le schéma), `.g-curseur` (groupe, focalisable) avec `.g-curseur-trait`, `.g-curseur-poignee` et un `text`, `.g-lecture` (rond posé sur chaque courbe, avec sa `.voie-n`).

## Définition de « fini » pour chaque lot
1. **Parcours réels joués à la main**, en partant de zéro et sans l'exemple : par exemple construire un pont diviseur, saisir dix mesures, sortir un compte rendu. Mac 1440 × 900 et iPhone 390 × 844.
2. Dans le Labo et le TP, le schéma ou le tableau et sa courbe sont visibles **en même temps sur Mac sans défiler**, et à un geste sur iPhone.
3. Captures sombre et clair, Mac et iPhone, regardées une par une : aucun texte coupé, aucun grand vide, rien qui déborde.
4. Texte à 12 px au moins, zones tactiles de 44 px, contraste 4,5:1.
5. Tests de calcul et de navigateur verts, avec un test pour chaque nouvelle fonction.
6. La courbe suit une glissière sans saccade visible : moins de 50 ms par calcul pour les montages fournis, sinon calcul hors du fil principal.

## Branches
Les PR visent la branche **`refonte`**. Le Pilotage les y fusionne après relecture et contrôle de l'Audit. Rien ne va sur `main`, donc en ligne, sans l'accord de Cyprien.
