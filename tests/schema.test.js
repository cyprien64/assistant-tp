import test from "node:test";
import assert from "node:assert/strict";
import { composantSous, cadrer } from "../js/schema.js";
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
