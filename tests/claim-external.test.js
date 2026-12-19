import test from "node:test";
import assert from "node:assert/strict";
import { nameMatches, pickCandidate } from "../api/_claim-external.js";

test("le prénom Meet5 correspond au nom complet saisi", () => {
  assert.equal(nameMatches("Marie", "Marie Dupont"), true);
  assert.equal(nameMatches("Hélène D.", "helene dupont"), true);
  assert.equal(nameMatches("Marie D.", "Marie Martin"), false);
  assert.equal(nameMatches("Marie", "Mario Rossi"), false);
});

test("une seule inscription possible : rattachée ; plusieurs : vérification manuelle", () => {
  const regs = [{ id: 1, guest_name: "Marie" }, { id: 2, guest_name: "Paolo" }];
  assert.equal(pickCandidate(regs, "Marie Dupont").reg.id, 1);
  const twins = [{ id: 1, guest_name: "Marie" }, { id: 2, guest_name: "Marie" }];
  assert.equal(pickCandidate(twins, "Marie Dupont").reg, undefined);
  assert.equal(pickCandidate(twins, "Marie Dupont").count, 2);
  assert.equal(pickCandidate(regs, "Lucia").count, 0);
});
