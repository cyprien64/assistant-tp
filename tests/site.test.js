import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const racine = new URL("../", import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), "utf8");
const js = readdirSync(new URL("js/", racine)).filter((f) => f.endsWith(".js"));

test("hors ligne : la liste contient tous les scripts, et chaque fichier existe", () => {
  const liste = [...lire("sw.js").match(/const FICHIERS = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  for (const f of liste.filter((x) => x !== "./")) assert.ok(existsSync(new URL(f, racine)), `${f} n'existe pas`);
  for (const f of js) assert.ok(liste.includes(`js/${f}`), `js/${f} manque dans sw.js`);
});

test("aucun code dynamique ni adresse extérieure dans les scripts", () => {
  for (const f of js) {
    const t = lire(`js/${f}`).replaceAll("http://www.w3.org/2000/svg", "").replace(/http:\/\/(?:schemas\.(?:openxmlformats|microsoft))[^"'`\s]*/g, "");
    assert.doesNotMatch(t, /\beval\s*\(|new Function|https?:\/\//, f);
  }
});
