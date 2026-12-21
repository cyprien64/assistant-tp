# Assistant de TP

Site statique pour les travaux pratiques d'électronique et de physique : https://cyprien64.github.io/assistant-tp/

- **Assistant** : mesures (saisie, CSV, collage), incertitudes et propagation, graphique avec ajustement, points suspects signalés, trame de compte rendu.
- **Labo** : schéma sur une grille, simulation (point de repos, temporelle, fréquentielle) et superposition des mesures.

Les données restent dans le navigateur : rien n'est envoyé sur Internet. Pense à exporter une sauvegarde. Les exemples sont fictifs.

## Développement

Aucune étape de build. Pour essayer : `python3 -m http.server`, puis http://localhost:8000.

- `npm test` : calculs, import, simulation, fichiers du site.
- `node tests/navigateur.mjs` : parcours complet dans un navigateur (Playwright requis).

Chaque envoi sur `main` lance les tests, puis publie avec GitHub Actions (`.github/workflows/pages.yml`). Réglage requis : Settings > Pages > Source > GitHub Actions.

Règles d'équipe et contrat entre les modules : `CLAUDE.md`.
