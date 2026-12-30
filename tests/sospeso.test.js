import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";
import { sospesoCount, sospesoOption } from "../src/lib/sospeso.js";
import { buildReminderEmail, buildTicketEmail } from "../api/_email.js";
import {
  buySospeso, insertSospesi, moderateSospeso, nextSospesoEvent, phoneKey, refundSospeso,
  returnSospeso, sospesoOfTicket, sospesoStatus, takeSospeso, thankGiver, thankSospeso
} from "../api/_sospeso.js";

const EV = "11111111-1111-4111-8111-111111111111";
const event = (id, event_date, more = {}) => ({
  id, event_date, title: "Aperitivo Italiano", address: "Paris", venue_id: "v", venue_managed: false, sumup_link: null,
  is_free: false, price_member: 0, price_nonmember: 0, seats: 50, taken: 0, approved: true, visibility: "public", ...more
});
const formula = (event_id, id) => ({ id, event_id, label: "Buffet + 1 verre", price: 15, onsite_price: 20, position: 0 });
const place = (id, more = {}) => ({ id, purchase_id: "p", venue_id: "v", value: 15, paid: true, paid_at: "2027-01-02", message_status: "ok", ...more });
const base = (more = {}) => fakeDb({
  app_settings: [{ key: "sospeso_open", value: "oui" }],
  venues: [{ id: "v", sumup_account: "latteria" }],
  events: [event(EV, "2027-01-22T18:00:00Z")],
  event_options: [formula(EV, "o1")],
  sospesi: [place("s1")],
  ...more
});
const guest = { guestName: "Lea Test", guestEmail: "lea@example.com", guestPhone: "0612345678", coming: true };

test("nombre de places et formule à 15 €", () => {
  assert.equal(sospesoCount("3"), 3);
  assert.equal(sospesoCount(-2), 0);
  assert.equal(sospesoCount(500), 10);
  assert.equal(sospesoOption([{ price: 18.5 }, { price: "15.00", label: "x" }]).label, "x");
  assert.equal(sospesoOption([{ price: 25 }]), null);
  assert.equal(phoneKey("+33 6 12 34 56 78"), phoneKey("06.12.34.56.78"));
});

test("fermé par défaut : rien n'est visible, vendu ni pris", async () => {
  const db = base({ app_settings: [] });
  assert.deepEqual(await sospesoStatus(db), { status: 200, open: false });
  assert.equal((await takeSospeso(db, guest, null)).status, 400);
  assert.equal((await buySospeso(db, { count: 1 }, null)).status, 400);
});

test("prochaine soirée : pas avant le 22 janvier, ni complète, ni sans compte du lieu", async () => {
  const now = new Date("2027-01-01");
  const list = [event("tot", "2027-01-07T18:00:00Z"), event("plein", "2027-01-22T18:00:00Z", { taken: 50 }), event("autre", "2027-01-26T18:00:00Z", { venue_id: "w" }), event("bon", "2027-02-11T18:00:00Z")];
  const db = base({ events: list, event_options: list.map((e) => formula(e.id, "o" + e.id)), venues: [{ id: "v", sumup_account: "latteria" }, { id: "w", sumup_account: null }] });
  assert.equal((await nextSospesoEvent(db, now)).event.id, "bon");
});

test("prendre une place : elle est attribuée une seule fois, puis plus rien", async () => {
  await withBrevo(async () => {
    const db = base();
    const r = await takeSospeso(db, guest, null);
    assert.equal(r.status, 200);
    const reg = db.tables.registrations[0];
    assert.equal(reg.paid, true);
    assert.equal(db.tables.sospesi[0].taken_registration_id, reg.id);
    assert.equal((await takeSospeso(db, { ...guest, guestEmail: "b@example.com", guestPhone: "0611111111" }, null)).status, 409);
    assert.equal(db.tables.registrations.length, 1);
  });
});

test("place non payée, remboursée ou à un autre prix : jamais attribuée", async () => {
  const db = base({ sospesi: [place("a", { paid: false }), place("b", { refunded_at: "x" }), place("c", { value: 25 })] });
  assert.equal((await sospesoStatus(db)).available, 0);
  assert.equal((await takeSospeso(db, guest, null)).status, 409);
});

test("sans engagement à venir, ou si la soirée a changé, la place reste libre", async () => {
  const db = base();
  assert.equal((await takeSospeso(db, { ...guest, coming: false }, null)).status, 400);
  assert.equal((await takeSospeso(db, { ...guest, eventId: "autre" }, null)).status, 409);
  assert.equal(db.tables.sospesi[0].taken_at ?? null, null);
});

test("le mot n'apparaît sur le billet qu'après relecture", async () => {
  const db = base({ sospesi: [] });
  await insertSospesi(db, { count: 1, place: { venueId: "v", account: "latteria" }, purchaseId: "p", message: " Buona   serata ", signature: "" });
  const row = db.tables.sospesi[0];
  Object.assign(row, { id: "s", taken_registration_id: "r" });
  assert.equal(row.message_status, "pending");
  assert.equal((await sospesoOfTicket(db, "r")).message, null);
  await moderateSospeso(db, { id: "s", field: "message", ok: true });
  assert.equal((await sospesoOfTicket(db, "r")).message, "Buona serata");
});

test("merci : relu, puis envoyé une seule fois à la personne qui offre", async () => {
  await withBrevo(async (seen) => {
    const db = base({ sospesi: [place("s", { taken_registration_id: "r", giver_email: "g@example.com" })] });
    assert.equal((await thankSospeso(db, "r", "Grazie <b>")).status, 200);
    assert.equal((await thankSospeso(db, "r", "encore")).status, 409);
    assert.ok(!seen.mails.some((m) => m.to[0].email === "g@example.com"));
    assert.equal(await moderateSospeso(db, { id: "s", field: "thanks", ok: true }), true);
    assert.equal(await moderateSospeso(db, { id: "s", field: "thanks", ok: true }), false);
    const mails = seen.mails.filter((m) => m.to[0].email === "g@example.com");
    assert.equal(mails.length, 1);
    assert.ok(!mails[0].htmlContent.includes("<b>"));
  });
});

test("la personne qui offre reçoit un seul email, même si SumUp prévient deux fois", async () => {
  await withBrevo(async (seen) => {
    const db = base({ sospesi: [place("a", { giver_email: "g@example.com" }), place("b", { giver_email: "g@example.com" })] });
    await thankGiver(db, "purchase_id", "p");
    await thankGiver(db, "purchase_id", "p");
    assert.equal(seen.mails.filter((m) => m.to[0].email === "g@example.com").length, 1);
  });
});

test("une place prise ne peut plus être remboursée", async () => {
  const db = base({ sospesi: [place("a", { taken_at: "x" }), place("b")] });
  assert.equal(await refundSospeso(db, "a"), false);
  assert.equal(await refundSospeso(db, "b"), true);
});

test("rendre : seulement une place offerte, et avant la soirée", async () => {
  const reg = "22222222-2222-4222-8222-222222222222";
  const old = base({ events: [event(EV, "2020-01-01T18:00:00Z")], registrations: [{ id: reg, event_id: EV, quantity: 1 }], sospesi: [place("s", { taken_registration_id: reg })] });
  assert.equal((await returnSospeso(old, reg)).status, 400);
  const paid = base({ registrations: [{ id: reg, event_id: EV, quantity: 1, paid: true }] });
  assert.equal((await returnSospeso(paid, reg)).status, 404);
  assert.equal(paid.tables.registrations.length, 1);
});

test("emails de l'invité : pas de reçu, et rendre plutôt que reporter", () => {
  const reg = { id: "r", quantity: 1, amount: 15, paid: true };
  const e = event(EV, "2027-01-22T18:00:00Z");
  const ticket = buildTicketEmail({ reg, event: e, options: [{ label: "Buffet + 1 verre", price: 15, quantity: 1 }], recipientName: "Lea", recipientEmail: "l@example.com", sospeso: true });
  assert.match(ticket.html, /déjà payée/);
  assert.ok(!/15(,00)? ?€/.test(ticket.html), "aucun montant");
  const args = { reg, event: e, recipientName: "Lea", recipientEmail: "l@example.com" };
  assert.match(buildReminderEmail({ ...args, sospeso: true }).html, /Rends ta place/);
  assert.match(buildReminderEmail(args).html, /reporter ta place/);
});
