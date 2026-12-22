import test from "node:test";
import assert from "node:assert/strict";
import { echelle, habiller, zoomerZone } from "../js/graphique.js";

const proches = (a, b) => a.forEach((x, k) => assert.ok(Math.abs(x - b[k]) <= 1e-9 * Math.max(1, Math.abs(b[k])), `${a} au lieu de ${b}`));

test("zoomerZone : point fixe, déplacement, échelle log, limites", () => {
  const e = echelle([0, 10], false, 6, 0);
  proches(zoomerZone(e, 2, 0.5), [2.5, 7.5]); proches(zoomerZone(e, 2, 0), [0, 5]); proches(zoomerZone(e, 1, 0.5, 0.1), [-1, 9]);
  proches(zoomerZone(echelle([1, 10000], true, 6, 0), 2, 0.5), [10, 1000]);
  proches(zoomerZone(e, 1e30), [0, 10]);
});

test("habiller : préfixe commun, ou par graduation en échelle log", () => {
  const t = habiller(echelle([0, 0.003], false), "Temps", "s");
  assert.deepEqual([t.titre, t.ecrire(0.0005), t.ecrire(0)], ["Temps (ms)", "0,5", "0"]);
  const f = habiller(echelle([10, 1e5], true), "Fréquence", "Hz", true);
  assert.deepEqual([f.titre, f.ecrire(100), f.ecrire(1e4)], ["Fréquence (Hz)", "100", "10 k"]);
  assert.deepEqual([habiller(e0(), "I (mA)").titre, habiller(e0(), "I (mA)").ecrire(0.5)], ["I (mA)", "0,5"]);
  function e0() { return echelle([0, 1], false); }
});
