// Gestes au doigt dans le Labo : node tests/tactile.mjs
// Chromium seulement : les deux doigts passent par son protocole, WebKit n'a pas d'équivalent.
import assert from "node:assert/strict";
import { limiter, playwright, servir } from "./serveur.mjs";

const { adresse, serveur } = await servir();
const navigateur = await playwright.chromium.launch();

async function essai(nom, action) {
  const { defaultBrowserType, ...iphone } = playwright.devices["iPhone 13"];
  const contexte = await navigateur.newContext(iphone);
  const page = await contexte.newPage();
  page.setDefaultTimeout(10000);
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") erreurs.push(m.text()); });
  const cdp = await contexte.newCDPSession(page);
  const toucher = async (type, points) => {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    await page.waitForTimeout(16);
  };
  const outils = {
    page, toucher,
    centrer: async () => { await page.evaluate(() => document.getElementById("svg-schema").scrollIntoView({ block: "center" })); await page.waitForTimeout(100); },
    choisir: async (outil) => { await page.click(`[data-outil="${outil}"]`); await outils.centrer(); },
    /** Coordonnées à l'écran d'un point de la grille. */
    ecran: (x, y) => page.evaluate(([gx, gy]) => { const q = new DOMPoint(gx * 20, gy * 20).matrixTransform(document.getElementById("svg-schema").getScreenCTM()); return [q.x, q.y]; }, [x, y]),
    centre: (id) => page.evaluate((i) => { const r = document.querySelector(`#svg-schema [data-id="${i}"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id),
    etat: () => page.evaluate(() => [...document.querySelectorAll("#svg-schema [data-id]")].map((e) => e.dataset.id + (e.getAttribute("transform") ?? e.getAttribute("d"))).join("|")),
    annulable: () => page.isEnabled('[data-outil="annuler"]'),
    zoom: () => page.evaluate(() => visualViewport.scale),
    /** Le premier doigt se pose et bouge un peu, puis le second arrive et les deux s'écartent. */
    pincer: async ([x, y]) => {
      await toucher("touchStart", [[x, y]]);
      await toucher("touchMove", [[x - 14, y]]);
      await toucher("touchStart", [[x - 14, y], [x + 60, y + 40]]);
      for (let k = 1; k <= 8; k++) await toucher("touchMove", [[x - 14 - 6 * k, y], [x + 60 + 6 * k, y + 40 + 3 * k]]);
      await toucher("touchEnd", []);
      await page.waitForTimeout(250);
    },
  };
  try {
    await page.goto(`${adresse}#labo`);
    await page.waitForSelector("#svg-schema .s-composant");
    await outils.centrer();
    await action(outils);
    assert.deepEqual(erreurs, [], "aucune erreur dans la console");
    console.log(`${nom} : réussi`);
  } catch (e) { e.message = `${nom} : ${e.message}`; throw e; } finally { await contexte.close(); }
}

const essais = [
  essai("pincer sur un composant", async (o) => {
    const avant = await o.etat();
    await o.pincer(await o.centre("R1"));
    assert.equal(await o.etat(), avant, "rien ne bouge");
    assert.equal(await o.annulable(), false, "rien dans l'historique");
    assert.ok(await o.zoom() > 1.05, "la page zoome");
  }),
  ...["poser:resistance", "sonde", "fil"].map((outil) => essai(`pincer avec l'outil ${outil}`, async (o) => {
    await o.choisir(outil);
    const avant = await o.etat();
    await o.pincer(await o.ecran(12, 10));
    assert.equal(await o.etat(), avant, "rien n'est ajouté");
    assert.equal(await o.annulable(), false, "rien dans l'historique");
  })),
  essai("glisser et poser à un doigt", async (o) => {
    const avant = await o.etat(), [x, y] = await o.centre("R1"), pas = (await o.ecran(1, 0))[0] - (await o.ecran(0, 0))[0];
    await o.toucher("touchStart", [[x, y]]);
    for (let k = 1; k <= 6; k++) await o.toucher("touchMove", [[x + k * pas / 2, y]]);
    await o.toucher("touchEnd", []);
    await o.page.waitForTimeout(100);
    assert.notEqual(await o.etat(), avant, "le composant suit le doigt");
    assert.equal(await o.zoom(), 1, "pas de zoom");
    await o.page.click('[data-outil="annuler"]');
    assert.equal(await o.etat(), avant, "annuler rend le départ");
    await o.choisir("poser:resistance");
    await o.page.touchscreen.tap(...await o.ecran(12, 10));
    assert.match(await o.etat(), /R2/, "un toucher pose le composant");
  }),
];
const resultats = await Promise.allSettled(essais.map((e, k) => limiter(`geste n° ${k + 1}`, e)));
for (const r of resultats) if (r.status === "rejected") console.error(r.reason);
await navigateur.close();
serveur.close();
process.exit(resultats.some((r) => r.status === "rejected") ? 1 : 0);
