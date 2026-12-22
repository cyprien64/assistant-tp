// Fonctionnement hors ligne : réseau d'abord (toujours la dernière version), copie gardée sans réseau.
// VERSION est remplacée à la publication par l'empreinte des fichiers (.github/workflows/pages.yml).
const VERSION = "assistant-tp-dev";
const FICHIERS = [
  "./", "index.html", "css/structure.css", "css/style.css", "app.webmanifest",
  "js/theme.js", "js/coquille.js", "js/app.js", "js/labo.js", "js/outils-ui.js", "js/textes.js",
  "js/calcul.js", "js/formule.js", "js/import.js", "js/stockage.js", "js/graphique.js", "js/rapport.js", "js/exemple.js", "js/circuit.js", "js/schema.js", "js/instruments.js", "js/tp.js", "js/modeles-tp.js", "js/simulateur.js", "js/simulateur-worker.js",
  "icons/icone.svg", "icons/composants.svg", "icons/interface.svg", "icons/icon180.png", "icons/icon192.png", "icons/icon512.png", "icons/icon512-maskable.png",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  // Le domaine github.io est partagé avec d'autres sites : ne supprimer que nos copies.
  ev.waitUntil(caches.keys()
    .then((noms) => Promise.all(noms.filter((n) => n.startsWith("assistant-tp-") && n !== VERSION).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (ev) => {
  const { request } = ev;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  const copie = () => caches.open(VERSION).then((c) => c.match(request, { ignoreSearch: true }));
  const reseau = fetch(request, { cache: "no-cache" }).then(async (r) => {
    if (!r.ok) return (await copie()) ?? r;
    const garde = r.clone();
    caches.open(VERSION).then((c) => c.put(request, garde)).catch(() => {});
    return r;
  });
  const lent = new Promise((ok) => setTimeout(ok, 4000)).then(copie).then((r) => r ?? reseau);
  ev.respondWith(Promise.race([reseau, lent]).catch(async () => (await copie()) ?? Response.error()));
});
