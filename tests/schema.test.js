import test from "node:test";
import assert from "node:assert/strict";
import { composantSous, cadrer, ajusterVue, zoomerVue, deplacerVue } from "../js/schema.js";
import { MONTAGES } from "../js/circuit.js";

test("composantSous : sonde, composant tourné, fil, vide", () => {
  const m = MONTAGES.find((x) => x.id === "rc-passe-bas").montage;
  assert.equal(composantSous(m, 14.2, 4.1), "S2");
  assert.equal(composantSous(m, 14.3, 10.4), "C1");
  assert.equal(composantSous(m, 8.9, 4.5), "R1");
  assert.match(composantSous(m, 9, 13.3), /^fil:\d+$/);
  assert.equal(composantSous(m, 9, 9), null);
  assert.equal(composantSous({ composants: [] }, 0, 0), null);
});

test("cadrer : contient tout, même vide", () => {
  const v = cadrer({}); assert.ok(v.largeur >= 20 && v.hauteur >= 12);
  const g = cadrer({ composants: [{ type: "aop", x: 40, y: -3, rotation: 0 }] });
  assert.ok(g.x + g.largeur >= 43 && g.y <= -4);
});

test("vue : cadrage aux bonnes proportions, zoom autour d'un point, déplacement", () => {
  for (const { montage } of MONTAGES) for (const ratio of [0.6, 1.6, 3]) {
    const v = ajusterVue(montage, ratio);
    assert.ok(Math.abs(v.largeur / v.hauteur - ratio) < 1e-9);
    for (const c of montage.composants) assert.ok(c.x > v.x && c.x < v.x + v.largeur && c.y > v.y && c.y < v.y + v.hauteur);
  }
  assert.ok(ajusterVue({}).largeur > 10);
  const v = { x: 0, y: 0, largeur: 40, hauteur: 20 }, z = zoomerVue(v, 2, 10, 5);
  assert.deepEqual(z, { x: 5, y: 2.5, largeur: 20, hauteur: 10 });
  assert.equal(zoomerVue(v, 1000).largeur, 6); assert.equal(zoomerVue(v, 0.001).largeur, 200);
  assert.deepEqual(deplacerVue(v, 3, -2), { x: 3, y: -2, largeur: 40, hauteur: 20 });
});
