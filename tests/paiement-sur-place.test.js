import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";
import { isPendingImport, processPending } from "../api/_external.js";
import { claimExternalRegistration } from "../api/_claim-external.js";
import { buildTicketEmail } from "../api/_email.js";
import { buildVenueRecap } from "../api/_notify.js";
import { atOnsitePrice, awaitingLinkPayment, hasOnsiteBooking, onsiteEntryTotal, replaceOnsiteBooking } from "../api/_registration.js";

const EV = "e1";
const paying = { id: EV, title: "Aperitivo", event_date: "2027-01-07T18:00:00Z", approved: true, visibility: "public", is_free: false, price_member: 0, price_nonmember: 0, seats: 40, taken: 0 };

function dbWith(tables) {
  const db = fakeDb(tables);
  const calls = [];
  db.rpc = (name, args) => { calls.push([name, args]); return Promise.resolve({ data: [], error: null }); };
  db.calls = calls;
  const from = db.from;
  db.from = (n) => {
    const q = from(n);
    q.ilike = (k, v) => q.eq(k, v);
    q.single = async () => { await q; return { data: db.tables[n].at(-1), error: null }; };
    return q;
  };
  return db;
}
const taken = (db) => db.calls.filter(([n]) => n === "add_taken").reduce((n, [, a]) => n + a.p_delta, 0);
const link = { source: "meet5", external_id: "9", event_id: EV, ignored: false };
const imp = (o) => ({ id: "i1", source: "meet5", external_id: "9", kind: "join", name: "Ana", status: "pending", ...o });

test("Meet5, soirée payante : en attente, place non comptée", async () => {
  const db = dbWith({ events: [paying], external_links: [link], external_imports: [imp()], registrations: [], event_options: [{ event_id: EV, price: 15, onsite_price: 20 }] });
  await processPending(db, "meet5", "9");
  const [r] = db.tables.registrations;
  assert.equal(isPendingImport(r), true);
  assert.equal(r.amount, 20);
  assert.equal(taken(db), 0);
});

test("Meet5, soirée gratuite : validé tout de suite", async () => {
  await withBrevo(async () => {
    const db = dbWith({ events: [{ ...paying, is_free: true }], external_links: [link], external_imports: [imp()], registrations: [] });
    await processPending(db, "meet5", "9");
    assert.equal(db.tables.registrations[0].paid, true);
    assert.equal(taken(db), 1);
  });
});

test("départ Meet5 : efface la ligne importée, jamais une inscription faite dans l'app", async () => {
  const ref = "meet5:9:ana";
  const base = { id: "r1", event_id: EV, external_ref: ref, quantity: 1, paid: false, option: "manuel", source: "Autre application" };
  const run = async (r) => {
    const db = dbWith({ external_links: [link], external_imports: [imp({ kind: "leave" })], registrations: [{ ...base, ...r }] });
    await processPending(db, "meet5", "9");
    return [db.tables.registrations.length, taken(db)];
  };
  assert.deepEqual(await run({ external: false }), [0, 0]);
  assert.deepEqual(await run({ external: true }), [0, -1]);
  assert.deepEqual(await run({ external: true, option: "sur-place", source: null }), [1, 0]);
  assert.deepEqual(await run({ external: false, option: "billet", source: null }), [1, 0]);
});

test("inscription en attente : renvoyée vers l'app avant la soirée, validée à l'accueil", async () => {
  await withBrevo(async () => {
    const row = { id: "m1", event_id: EV, source: "Autre application", guest_name: "Ana", paid: false, external: false, quantity: 1, amount: 20, ticket_code: "ABC234" };
    const body = { eventId: EV, name: "Ana Rossi", email: "ana@x.fr", phone: "06 12 34 56 78", invitations: "none" };
    const db = dbWith({ events: [paying], registrations: [{ ...row }], profiles: [{ id: "u1", email: "ana@x.fr" }] });
    assert.equal((await claimExternalRegistration(db, body)).status, 409);
    assert.equal(db.tables.registrations[0].external, false);
    const out = await claimExternalRegistration(db, { ...body, atDoor: true });
    assert.equal(out.due, 20);
    assert.equal(db.tables.registrations[0].external, true);
    assert.equal(taken(db), 1);
  });
});

test("prix sur place : formules et entrée", () => {
  const all = [{ id: "a", price: 15, onsite_price: 20 }, { id: "b", price: 5, onsite_price: null }];
  assert.deepEqual(atOnsitePrice([{ id: "a", price: 15, quantity: 2 }, { id: "b", price: 5, quantity: 1 }], all).map((o) => o.price), [20, 5]);
  assert.equal(onsiteEntryTotal({ price_member: 15, price_nonmember: 20 }, 2), 40);
});

test("payer en ligne remplace la réservation sur place de la même personne", async () => {
  const onsite = { id: "s1", event_id: EV, user_id: "u1", guest_email: "ana@x.fr", option: "sur-place", paid: false, external: true, quantity: 1 };
  const db = dbWith({ registrations: [{ ...onsite }, { id: "p1", event_id: EV, user_id: "u1", option: "billet", paid: true, quantity: 1 }] });
  assert.equal(await hasOnsiteBooking(db, { eventId: EV, email: "ana@x.fr" }), true);
  assert.equal(await hasOnsiteBooking(db, { eventId: EV, email: "bob@x.fr" }), false);
  await replaceOnsiteBooking(db, { id: "p1", event_id: EV, user_id: "u1", quantity: 1 });
  assert.deepEqual(db.tables.registrations.map((r) => r.id), ["p1"]);
  assert.equal(taken(db), -1);
});

test("email : billet pour le paiement sur place, pas de code tant qu'un lien externe n'est pas payé", () => {
  const reg = { id: "r1", amount: 20, quantity: 1, paid: false, external: true, ticket_code: "ABC234" };
  const onsite = buildTicketEmail({ reg, event: paying, options: [] });
  assert.match(onsite.text, /sur place, à l'accueil/);
  assert.match(onsite.text, /ABC234/);
  const held = { ...reg, reservation_expires_at: "2027-01-01T10:00:00Z" };
  assert.equal(awaitingLinkPayment(held), true);
  const mail = buildTicketEmail({ reg: held, event: { ...paying, sumup_link: "https://pay.example/x" }, options: [] });
  for (const part of [mail.subject, mail.html, mail.text]) assert.doesNotMatch(part, /ABC234/);
  assert.match(mail.text, /pay\.example/);
});

test("récap du lieu : les inscriptions en attente sont annoncées, pas comptées", () => {
  const { text, subject } = buildVenueRecap({ event: paying, venueName: "La Latteria", rows: [], pending: 7 });
  assert.match(text, /7 autres personnes n'ont pas encore validé leur place/);
  assert.match(subject, /0 place/);
});
