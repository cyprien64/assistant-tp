import test from "node:test";
import assert from "node:assert/strict";
import { lireTexte } from "../js/import.js";

const lire = (t) => { const r = lireTexte(t); assert.ok(r.ok, r.erreur); return r; };

test("formats courants", () => {
  const attendu = [[100, 4.98], [1000, 3.5]];
  for (const [nom, t] of Object.entries({
    "Excel français": "f (Hz);Us (V)\r\n100;4,98\r\n1000;3,5\r\n",
    "collage de tableur": "f (Hz)\tUs (V)\n100\t4,98\n1000\t3,5",
    "CSV américain": "f (Hz),Us (V)\n100,4.98\n1000,3.5",
    "CSV avec guillemets": '"f (Hz)","Us (V)"\n"100","4,98"\n"1000","3,5"',
    "espaces (texte d'une photo)": "f (Hz) Us (V)\n100 4,98\n1000 3,5",
    "crochets, BOM": "\ufefff [Hz];Us [V]\n100;4.98\n1000;3.5",
    "ligne d'unités": "f;Us\nHz;V\n100;4,98\n1000;3,5",
    "sep=": "sep=;\nf (Hz);Us (V)\n100;4,98\n1000;3,5",
    "titre avant": "Oscilloscope;\nf (Hz);Us (V)\n100;4,98\n1000;3,5",
    "colonnes vides en trop": "f (Hz);Us (V);;\n100;4,98;;\n1000;3,5;;\n;;;",
  })) {
    const r = lire(t);
    assert.deepEqual(r.lignes, attendu, nom);
    assert.deepEqual(r.entetes, [{ nom: "f", unite: "Hz" }, { nom: "Us", unite: "V" }], nom);
    assert.deepEqual(r.avertissements, [], nom);
  }
});

test("nombres particuliers", () => {
  assert.deepEqual(lire("a;b\n1 234,5;\u22122e-3\n1.234,5;3×10^-2").lignes, [[1234.5, -0.002], [1234.5, 0.03]]);
  assert.deepEqual(lire("1,5 2,3\n1,7 2,9").lignes, [[1.5, 2.3], [1.7, 2.9]]);
  assert.deepEqual(lire("4,98\n4,97").lignes, [[4.98], [4.97]]);
  assert.deepEqual(lire("1, 2\n3, 4").lignes, [[1, 2], [3, 4]]);
  assert.deepEqual(lire("x\ty\n1\t\n\t2").lignes, [[1, null], [null, 2]]);
});

test("rien n'est deviné en silence", () => {
  let r = lire("U;I\n4,98 V;2 mA\n4,97 V;0,003 A");
  assert.deepEqual(r.entetes, [{ nom: "U", unite: "V" }, { nom: "I", unite: "mA" }]);
  assert.deepEqual(r.lignes, [[4.98, 2], [4.97, null]]);
  assert.equal(r.avertissements.length, 1);
  r = lire("a;b\n1;OL\n2;3");
  assert.deepEqual(r.lignes, [[1, null], [2, 3]]);
  assert.match(r.avertissements[0], /Ligne 1, colonne 2/);
  assert.match(lire("a;b;c\n1;2;3\n1;2").avertissements[0], /moins de colonnes/);
  assert.equal(lireTexte("f,Us\n100,4,98\n200,4,90").ok, false);
  for (const t of ["", "  \n ", "bonjour", "PK\u0000\u0003"]) assert.equal(lireTexte(t).ok, false, t);
});
