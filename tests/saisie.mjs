// Saisie au clavier et collage dans le tableau de mesures : node tests/saisie.mjs chromium webkit
import assert from "node:assert/strict";
import { playwright, servir } from "./serveur.mjs";

const { adresse, serveur } = await servir();
const noms = process.argv.slice(2);

async function essai(nom) {
  const navigateur = await playwright[nom].launch();
  const page = await (await navigateur.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.setDefaultTimeout(10000);
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  const cases = () => page.evaluate(() => [...document.querySelectorAll("#tableau-mesures tbody tr")].map((l) => [...l.querySelectorAll("input")].map((c) => c.value)));
  const viser = (l, c) => page.focus(`#tableau-mesures input[data-ligne="${l}"][data-colonne="${c}"]`);
  const coller = (texte) => page.evaluate((t) => {
    const d = new DataTransfer();
    d.setData("text/plain", t);
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
  }, texte);
  try {
    await page.goto(adresse);
    await page.click("#nouveau-tp");
    await page.waitForSelector("#tableau-mesures input");

    // Dix couples avec Tab seul : chacun à sa place, et les lignes manquantes se créent.
    await viser(0, 0);
    const couples = Array.from({ length: 10 }, (_, i) => [String(i + 1), `${2 * i + 2},1`]);
    for (const v of couples.flat()) { await page.keyboard.type(v); await page.keyboard.press("Tab"); }
    const lignes = await cases();
    assert.deepEqual(lignes.slice(0, 10), couples, "les dix couples sont à leur place");
    assert.deepEqual(lignes.slice(10), [["", ""]], "une seule ligne vide à la fin");
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement.value), "20,1", "Maj+Tab revient à la case précédente");
    await viser(10, 1);
    await page.keyboard.press("Tab");
    assert.equal((await cases()).length, 11, "Tab ne reste pas bloqué sur une ligne vide");

    // Collage dans une case : à partir de cette case, sans toucher à l'autre colonne.
    await viser(9, 1);
    await coller("30,5\n31,5\n");
    await page.click("#confirmation-oui");
    await page.waitForFunction(() => document.querySelector('#tableau-mesures input[data-ligne="10"][data-colonne="1"]').value === "31,5");
    assert.deepEqual((await cases()).slice(9), [["10", "30,5"], ["", "31,5"]], "collage à partir de la case");
    await viser(10, 0);
    await coller("11\t31,5\n12\t33");
    await page.waitForFunction(() => document.querySelectorAll("#tableau-mesures tbody tr").length === 12);
    assert.deepEqual((await cases()).slice(10), [["11", "31,5"], ["12", "33"]], "bloc de deux colonnes, ligne ajoutée");

    // Un tableau avec des titres passe toujours par l'import.
    await coller("U (V)\tI (A)\n1\t2");
    await page.waitForSelector("#import-ajouter");
    assert.equal((await cases()).length, 12, "rien n'est écrit avant l'import");
    assert.deepEqual(erreurs, [], "aucune erreur");
    console.log(`${nom} : saisie et collage réussis`);
  } finally { await navigateur.close(); }
}

const resultats = await Promise.allSettled((noms.length ? noms : ["chromium"]).map(essai));
for (const r of resultats) if (r.status === "rejected") console.error(r.reason);
serveur.close();
process.exit(resultats.some((r) => r.status === "rejected") ? 1 : 0);
