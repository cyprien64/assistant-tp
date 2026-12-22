// Parcours complet dans de vrais navigateurs : node tests/navigateur.mjs chromium webkit
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { limiter, playwright, servir } from "./serveur.mjs";

const { adresse, serveur } = await servir();

async function parcours(nom, ecran) {
  const navigateur = await playwright[nom].launch();
  const contexte = await navigateur.newContext({ viewport: ecran, acceptDownloads: true });
  const page = await contexte.newPage();
  page.setDefaultTimeout(15000);
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") erreurs.push(m.text()); });
  const telecharger = async (id) => { const [d] = await Promise.all([page.waitForEvent("download"), page.click(`#${id}`)]); return readFile(await d.path()); };
  try {
    await page.goto(adresse);
    await page.click("#essayer-exemple");
    await page.waitForSelector("#svg-graphique .g-courbe");
    assert.equal(await page.locator("#svg-graphique .g-suspect").count() > 0, true, "point suspect visible");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "la page ne déborde pas");
    const png = await telecharger("graphique-png");
    assert.equal(png.readUInt32BE(0), 0x89504e47, "image PNG");
    assert.ok(png.length > 8000, "image PNG non vide");

    await page.click("#liste-suspects button");
    await page.fill("#exclusion-raison", "essai");
    await page.click("#form-exclusion button[type=submit]");
    await page.waitForSelector("#svg-graphique .g-exclu");
    await page.click('a[data-etape="rapport"]');
    await page.waitForSelector("#apercu-rapport svg");
    assert.equal((await telecharger("exporter-word")).readUInt32LE(0), 0x04034b50, "fichier Word");
    assert.match((await telecharger("exporter-markdown")).toString(), /Ligne 6 : essai/);
    assert.equal(JSON.parse(await telecharger("exporter-json")).exclus.length, 1);

    await page.click('a[data-rubrique="tp"]:visible');
    await page.waitForSelector("#liste-tp li");
    await page.reload();
    await page.waitForSelector("#liste-tp li");
    assert.equal(await page.locator("#liste-tp li").count(), 1, "TP retrouvé après rechargement");

    // Deux onglets : la seconde écriture est refusée au lieu d'effacer la première.
    const autre = await contexte.newPage();
    await autre.goto(adresse);
    const ouvrir = (p) => p.evaluate(async () => { const s = await import("./js/stockage.js"); const [d] = await s.lister(); globalThis.doc = await s.charger(d.id); });
    const ecrire = (p, titre, options) => p.evaluate(async ([t, o]) => { const s = await import("./js/stockage.js"); try { await s.enregistrer({ ...globalThis.doc, titre: t }, o); return "ok"; } catch (e) { return e.name; } }, [titre, options]);
    await ouvrir(page); await ouvrir(autre);
    assert.deepEqual([await ecrire(page, "A"), await ecrire(page, "A2"), await ecrire(autre, "B"), await ecrire(autre, "B", { forcer: true }), await ecrire(page, "A3")], ["ok", "ok", "Conflit", "ok", "Conflit"], "deux onglets");
    await autre.close();

    // Montages : même résultat que Node, et schéma dessinable.
    const montages = await page.evaluate(async () => {
      const { MONTAGES, simuler } = await import("./js/circuit.js");
      const { dessinerSchema } = await import("./js/schema.js");
      return MONTAGES.map(({ montage }) => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        dessinerSchema(svg, montage);
        return simuler(montage).ok && svg.querySelectorAll(".s-composant").length === montage.composants.length;
      });
    });
    assert.deepEqual([...new Set(montages)], [true], "montages prêts");

    // Simulation en direct dans un vrai Worker : cent changements de suite, seul le dernier compte à la fin.
    const direct = await page.evaluate(async () => {
      const { MONTAGES } = await import("./js/circuit.js"), { creerSimulateur } = await import("./js/simulateur.js");
      const montage = structuredClone(MONTAGES[0].montage);
      return new Promise((ok, ko) => {
        setTimeout(() => ko(new Error("aucun résultat")), 10000);
        let recus = 0, dernier = 0;
        const s = creerSimulateur({ surResultat: (r) => { recus++; if (r.numero === dernier) ok({ recus, tension: r.repos.composants.find((c) => c.id === "R2").tension }); } });
        for (let k = 1; k <= 100; k++) { montage.composants.find((c) => c.id === "R2").params.R = 100 * k; dernier = s.demander(montage, { repos: true }); }
      });
    });
    assert.ok(direct.recus < 10 && Math.abs(direct.tension - 10 * 10000 / 11000) < 1e-6, "simulation en direct");
    assert.deepEqual(erreurs, [], "aucune erreur dans la console");

    if (nom === "chromium") {      // la coupure du réseau n'est pas simulée de façon fiable avec WebKit
      await page.evaluate(async () => {
        await navigator.serviceWorker.register("sw.js");
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
      });
      await contexte.setOffline(true);
      await page.reload();
      await page.waitForSelector("#liste-tp li");
      assert.equal(await page.locator("#liste-tp li").count(), 1, "utilisable hors ligne");
    }
    console.log(`${nom} ${ecran.width} px : parcours complet réussi`);
  } finally { await navigateur.close(); }
}

let echec = false;
const taches = (process.argv.slice(2).length ? process.argv.slice(2) : ["chromium"]).flatMap((n) => [[n, { width: 1440, height: 900 }], [n, { width: 390, height: 844 }]]);
for (const r of await Promise.allSettled(taches.map((t) => limiter(`${t[0]} ${t[1].width} px`, parcours(...t))))) if (r.status === "rejected") { echec = true; console.error(r.reason); }
serveur.close();
process.exit(echec ? 1 : 0);
