import test from "node:test";
import assert from "node:assert/strict";
import { giftProduct, normalizeGiftCode, splitWithGift } from "../src/lib/giftCatalog.js";
import { buyGiftCard, giftEventProblem, giftProblem, newGiftCode, expiryFrom, buildGiftEmail, HOLD_MINUTES, CHECKOUT_MINUTES } from "../api/_giftcards.js";

test("prix calculés par le serveur, choix invalides refusés", () => {
  assert.equal(giftProduct("aperitivo", 2).value, 30);
  assert.equal(giftProduct("spritz", 2).value, 37);
  assert.equal(giftProduct("completo", 1).value, 22);
  assert.equal(giftProduct("aperitivo", 3), null);
  assert.equal(giftProduct("x", 1), null);
});
test("code tolérant à la saisie", () => {
  const c = newGiftCode();
  assert.match(c, /^REGALO-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(normalizeGiftCode(c.toLowerCase().replace(/-/g, " ")), c);
  assert.equal(normalizeGiftCode(c.slice(7)), c);
  assert.equal(normalizeGiftCode("abc"), null);
});
test("complément, montant exact et reste perdu", () => {
  assert.deepEqual(splitWithGift(50, 18.5), { gift: 18.5, toPay: 31.5, lost: 0 });
  assert.deepEqual(splitWithGift(30, 30), { gift: 30, toPay: 0, lost: 0 });
  assert.deepEqual(splitWithGift(15, 22), { gift: 15, toPay: 0, lost: 7 });
});
test("une carte non payée, utilisée, annulée ou expirée est refusée", () => {
  const ok = { paid: true, expires_at: expiryFrom() };
  assert.equal(giftProblem(ok), null);
  assert.ok(giftProblem(null));
  assert.ok(giftProblem({ ...ok, paid: false }));
  assert.ok(giftProblem({ ...ok, used_at: "x" }));
  assert.ok(giftProblem({ ...ok, cancelled_at: "x" }));
  assert.ok(giftProblem({ ...ok, expires_at: "2020-01-01" }));
});
test("le paiement expire avant le blocage de la carte", () => assert.ok(CHECKOUT_MINUTES < HOLD_MINUTES));
test("email : contenu saisi échappé", () => {
  const m = buildGiftEmail({ id: "i", code: "REGALO-AAAA-BBBB", label: "A", value: 30, design: "spritz", buyer_name: "<b>Eve", recipient_name: "<i>", expires_at: expiryFrom(), paid_at: new Date().toISOString() });
  assert.ok(!m.html.includes("<b>Eve") && !m.html.includes("<i>"));
});
test("édition Saint-Valentin : 25 € par personne, refusée tant que la vente est fermée", async () => {
  assert.equal(giftProduct("amore", 2).value, 50);
  const r = await buyGiftCard(null, { formula: "amore", people: 2, buyerName: "a", buyerEmail: "a@b.fr", accepted: true });
  assert.equal(r.status, 400);
});
test("bon Saint-Valentin : seulement le 14 février, heure de Paris", () => {
  const c = { product: "amore" };
  assert.equal(giftEventProblem(c, { event_date: "2027-02-14T16:00:00Z" }), null);
  assert.ok(giftEventProblem(c, { event_date: "2027-02-14T23:30:00Z" }));
  assert.equal(giftEventProblem({ product: "aperitivo" }, { event_date: "2027-03-01T18:00:00Z" }), null);
});
