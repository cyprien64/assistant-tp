// Zoom, curseurs, mise à jour en direct et vues du schéma : node tests/trace.mjs [chromium webkit]. CAPTURE=dossier garde des images.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { limiter, playwright, servir } from "./serveur.mjs";

const { adresse, serveur } = await servir();
const proche = (a, b, tol, quoi) => assert.ok(Math.abs(a - b) <= tol, `${quoi} : ${a} au lieu de ${b}`);

// Page vide à l'adresse du site, avec ses seules feuilles de style : app.js ne s'exécute pas pendant l'essai.
const styles = (await readFile(new URL("../index.html", import.meta.url), "utf8")).match(/<link rel="stylesheet"[^>]*>/g).join("");
const PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8">${styles}<body><div style="width:900px;height:420px"><svg id="g" style="width:100%;height:100%;display:block"></svg></div><div style="display:flex"><svg id="s" style="width:560px;height:260px"></svg><svg id="v1" style="width:160px"></svg><svg id="v2" style="width:160px"></svg></div></body></html>`;

async function essai(nom) {
  const navigateur = await playwright[nom].launch(), page = await navigateur.newPage({ viewport: { width: 1000, height: 700 } });
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  try {
    await page.route(adresse, (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
    await page.goto(adresse);
    assert.equal(await page.locator("script").count(), 0, "page sans app.js");
    await page.evaluate(async () => {
      const G = await import("./js/graphique.js"), S = await import("./js/schema.js"), C = await import("./js/circuit.js");
      const g = document.querySelector("#g"), montage = structuredClone(C.MONTAGES.find((m) => m.id === "rc-passe-bas").montage);
      const T = (globalThis.T = { zones: [], points: [], x: null, zone: {}, curseurs: [{ id: "A", x: 0.0005 }, { id: "B", x: 0.002 }] });
      const options = () => {
        const r = C.simuler({ ...montage, analyse: { type: "temporelle", ...C.reglageTemps(montage) } });
        return { titreX: "Temps", uniteX: "s", titreY: "Tension", uniteY: "V", remplir: true, ...T.zone, curseurs: T.curseurs, points: [{ x: 0.001, y: 0.2, uy: 0.05, i: 3 }],
          series: r.series.map((s) => ({ nom: s.nom, voie: C.voieDe(montage, s.sondeId), points: r.axe.map((x, k) => ({ x, y: s.valeurs[k] })) })),
          surCurseur: (id, x) => { T.x = [id, x]; T.curseurs.find((k) => k.id === id).x = x; G.actualiser(g, options()); },
          surZone: (z) => { T.zones.push(z); T.zone = z ?? {}; G.dessiner(g, options()); }, surPoint: (i) => T.points.push(i) };
      };
      T.dessiner = () => G.dessiner(g, options());
      T.regler = (id, p) => { Object.assign(montage.composants.find((c) => c.id === id).params, p); const t = performance.now(); G.actualiser(g, options()); return performance.now() - t; };
      T.dessiner();
      T.schema = (vue) => S.dessinerSchema(document.querySelector("#s"), montage, { vue: vue ?? S.ajusterVue(montage, 560 / 260), mesures: C.multimetre(montage) });
      T.valeurs = () => { S.actualiserValeurs(document.querySelector("#s"), montage, { mesures: C.multimetre(montage) }); return [...document.querySelectorAll("#s [data-valeur]")].map((t) => t.textContent); };
      T.schema();
      S.dessinerSchema(document.querySelector("#v1"), montage, { vignette: true });
      G.dessiner(document.querySelector("#v2"), { vignette: true, series: options().series });
    });
    const axes = () => page.evaluate(() => [...document.querySelectorAll("#g .g-texte")].map((t) => t.textContent).join("|"));
    const boite = await page.locator("#g").boundingBox();
    assert.equal(await page.evaluate(() => document.querySelector("#g").getAttribute("viewBox")), "0 0 900 420", "remplit la place");
    assert.match(await axes(), /\|1\|.*Temps \(ms\)\|Tension \(V\)/, "axe en millisecondes");
    if (process.env.CAPTURE) await page.screenshot({ path: `${process.env.CAPTURE}/trace-${nom}.png` });

    // Glissière : les axes ne bougent pas, la courbe si, et vite.
    const avant = await axes(), chemin = () => page.evaluate(() => document.querySelectorAll("#g .g-courbe")[1].getAttribute("d"));
    const d0 = await chemin(), durees = await page.evaluate(() => Array.from({ length: 30 }, (_, k) => T.regler("R1", { R: 1000 + 50 * k })));
    assert.equal(await axes(), avant, "axes stables pendant une glissière"); assert.notEqual(await chemin(), d0);
    const mediane = durees.sort((a, b) => a - b)[15];
    assert.ok(mediane < 50, `simulation et tracé : ${mediane} ms`);
    await page.evaluate(() => T.regler("V1", { amplitude: 5 }));
    assert.notEqual(await axes(), avant, "les axes suivent quand la courbe sort");
    await page.evaluate(() => { T.regler("V1", { amplitude: 1 }); T.dessiner(); });

    // Curseur : souris puis clavier, sans perdre le geste ni la place du clavier à chaque redessin.
    const px = (id) => page.evaluate((i) => { const r = document.querySelector(`#g [data-id="${i}"] rect`).getBoundingClientRect(); return r.x + r.width / 2; }, id);
    const x0 = await px("A"), y = boite.y + 200;
    await page.mouse.move(x0, y); await page.mouse.down(); await page.mouse.move(x0 + 60, y); await page.mouse.move(x0 + 120, y); await page.mouse.up();
    proche(await px("A"), x0 + 120, 1.5, "curseur suivi");
    assert.equal(await page.evaluate(() => T.zones.length), 0, "déplacer un curseur ne déplace pas la courbe");
    await page.focus('#g [data-id="B"]');
    const xb = await px("B");
    for (let k = 0; k < 4; k++) await page.keyboard.press("ArrowRight");
    assert.ok(await px("B") > xb + 10, "curseur au clavier");
    assert.equal(await page.locator('#g [data-id="A"] .g-lecture').count(), 2, "lecture sur chaque courbe");

    // Molette : le point sous la souris reste en place ; glisser ; double-clic pour tout revoir.
    const image = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const xp = await page.evaluate(() => { const r = document.querySelector("#g .g-point").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await page.mouse.move(...xp); await page.mouse.wheel(0, -200); await image();
    const xq = await page.evaluate(() => { const r = document.querySelector("#g .g-point").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    proche(xq[0], xp[0], 1.5, "zoom centré en x"); proche(xq[1], xp[1], 1.5, "zoom centré en y");
    const z1 = await page.evaluate(() => T.zones.at(-1));
    assert.ok(z1.zoneX[1] - z1.zoneX[0] < 0.005, "zoom effectif");
    await page.mouse.move(xp[0] + 250, xp[1] + 60); await page.mouse.down(); await page.mouse.move(xp[0] + 290, xp[1] + 80, { steps: 5 }); await page.mouse.up(); await image();
    const xr = await page.evaluate(() => { const r = document.querySelector("#g .g-point").getBoundingClientRect(); return r.x + r.width / 2; });
    proche(xr, xp[0] + 40, 2, "courbe déplacée avec la souris");
    const dehors = await page.evaluate(() => { const [g, , d, b] = [...document.querySelector("#g .g-axe").getAttribute("d").matchAll(/[\d.]+/g)].map(Number).concat(0), n = [...document.querySelectorAll("#g .g-courbe")].flatMap((c) => [...c.getAttribute("d").matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => Number(m[1]))); return n.filter((x) => x < g - 0.2 || x > 875.2).length; });
    assert.equal(dehors, 0, "rien ne dépasse du cadre");
    await page.mouse.dblclick(xp[0] + 200, xp[1] + 100);
    assert.equal(await page.evaluate(() => T.zones.at(-1)), null);
    await page.mouse.click(...xp);
    assert.deepEqual(await page.evaluate(() => T.points), [3], "point touché");
    assert.equal(await page.locator("#g .g-infobulle").getAttribute("visibility"), "visible");

    // Écran d'oscilloscope : une graduation par division.
    await page.evaluate(() => { T.zone = { zoneX: [0, 0.002], zoneY: [-2, 2], pasX: 0.0002, pasY: 0.5 }; T.dessiner(); });
    assert.match(await axes(), /^0\|0,2\|0,4\|0,6.*\|2\|.*−1,5/, "graduations par division");

    // Schéma : vue imposée, valeurs mises à jour sans redessiner, vignettes sans texte.
    assert.equal(await page.evaluate(() => { T.schema({ x: -3.5, y: 1.2, largeur: 40, hauteur: 18 }); return document.querySelector("#s").getAttribute("viewBox"); }), "-70 24 800 360");
    assert.ok((await page.evaluate(() => { T.regler("R1", { R: 4700 }); return T.valeurs(); })).includes("4,7 kΩ"));
    assert.equal(await page.locator("#v1 text, #v2 text").count(), 0); assert.ok(await page.locator("#v2 .g-courbe").count() === 2);
    assert.deepEqual(erreurs, []);
    console.log(`${nom} : zoom, curseurs, mise à jour (${mediane.toFixed(1)} ms) et schéma réussis`);
  } finally { await navigateur.close(); }
}

let echec = false;
for (const nom of process.argv.slice(2).length ? process.argv.slice(2) : ["chromium"]) await limiter(nom, essai(nom)).catch((e) => { echec = true; console.error(e); });
serveur.close();
process.exit(echec ? 1 : 0);
