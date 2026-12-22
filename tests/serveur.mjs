// Site servi en local pour les essais dans un navigateur (navigateur.mjs, tactile.mjs).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

export const playwright = createRequire(import.meta.url)("playwright");
const racine = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

/** Limite un parcours dans le temps : un blocage donne une erreur qui dit où, au lieu d'attendre la fin du travail GitHub. */
export function limiter(nom, promesse, secondes = 90) {
  let minuteur;
  const trop = new Promise((_, ko) => { minuteur = setTimeout(() => ko(new Error(`${nom} : bloqué, arrêté après ${secondes} s.`)), secondes * 1000); });
  return Promise.race([promesse, trop]).finally(() => clearTimeout(minuteur));
}

export async function servir() {
  const serveur = createServer(async (req, res) => {
    const demande = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)), chemin = demande === "/" ? "/index.html" : demande;
    try {
      const corps = await readFile(join(racine, chemin));
      res.writeHead(200, { "content-type": TYPES[extname(chemin)] ?? "text/plain" }).end(corps);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => serveur.listen(0, ok));
  return { serveur, adresse: `http://localhost:${serveur.address().port}/` };
}
