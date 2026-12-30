import test from "node:test";
import assert from "node:assert/strict";
import { optInFromRegistration } from "../api/_newsletter.js";
import { myContact, memberName } from "../api/_my-contact.js";
import { claimExternalRegistration } from "../api/_claim-external.js";
import { sendRegistrationEmail } from "../api/_email.js";
import { groupPayload, emptyGroup } from "../src/lib/groupPayload.js";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";

const EV = "33333333-3333-3333-3333-333333333333";
const event = { id: EV, title: "Aperitivo", event_date: "2027-01-07T18:00:00Z", visibility: "public", approved: true };
const reg = { id: "r1", event_id: EV, user_id: null, guest_email: "ana@x.fr", guest_name: "Ana Rossi", guest_phone: "0612345678" };

test("oui par email et mobile : accord et numéro enregistrés", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({});
    await optInFromRegistration(db, { invitations: "all" }, reg);
    assert.equal(db.tables.newsletter_consents[0].mobile, "0612345678");
    assert.deepEqual(seen.listed, ["ana@x.fr"]);
  });
});

test("oui par email seulement : pas de numéro, un ancien accord mobile est retiré", async () => {
  await withBrevo(async () => {
    const db = fakeDb({ newsletter_consents: [{ email: "ana@x.fr", mobile: "0612345678" }] });
    await optInFromRegistration(db, { invitations: "email" }, reg);
    assert.equal(db.tables.newsletter_consents[0].mobile, null);
  });
});

test("non merci : refus enregistré, billet envoyé sans promotion ni ajout à la liste", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({ events: [event], registrations: [{ ...reg, paid: true, amount: 0, ticket_code: "ABC234" }] });
    await optInFromRegistration(db, { invitations: "none" }, reg);
    assert.equal(db.tables.newsletter_optouts[0].email, "ana@x.fr");
    assert.equal(await sendRegistrationEmail(db, "r1", { force: true }), true);
    assert.deepEqual(seen.listed, []);
    assert.equal(seen.mails.length, 1);
    assert.doesNotMatch(seen.mails[0].htmlContent, /prochaines soirées|programmation/i);
  });
});

test("ancienne version de l'app, sans réponse : rien ne change", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({});
    assert.equal(await optInFromRegistration(db, {}, reg), false);
    assert.equal(db.tables.newsletter_optouts, undefined);
    assert.deepEqual(seen.listed, []);
  });
});

test("membre connu : nom complet et mobile retrouvés dans ses inscriptions", async () => {
  const db = fakeDb({
    profiles: [{ id: "u1", name: "Ana" }],
    registrations: [{ user_id: "u1", guest_name: null, guest_phone: null }, { user_id: "u1", guest_name: "Ana Rossi", guest_phone: "0612345678" }, { user_id: "u2", guest_name: "Bob Blu", guest_phone: "07" }],
    newsletter_optouts: [{ email: "ana@x.fr" }]
  });
  assert.deepEqual(await myContact(db, { id: "u1", email: "Ana@x.fr" }), { name: "Ana Rossi", phone: "0612345678", invitationsKnown: true });
});

test("nom saisi par un membre : seul le prénom va sur le profil, et seulement s'il était vide", async () => {
  const db = fakeDb({ profiles: [{ id: "u1", name: null }, { id: "u2", name: "Bobby" }] });
  assert.equal(await memberName(db, { id: "u1" }, { guestName: " Ana  Rossi " }), "Ana Rossi");
  await memberName(db, { id: "u2" }, { guestName: "Bob Blu" });
  assert.deepEqual(db.tables.profiles.map((p) => p.name), ["Ana", "Bobby"]);
  assert.equal(await memberName(db, { id: "u1" }, {}), null);
});

test("formulaire : prénom et nom réunis, réponse transmise seulement si donnée", () => {
  const g = { ...emptyGroup(), firstName: " Ana ", lastName: "Rossi", guestEmail: "ana@x.fr" };
  assert.equal(groupPayload(g, null).guestName, "Ana Rossi");
  assert.equal("invitations" in groupPayload(g, null), false);
  assert.equal(groupPayload({ ...g, invitations: "none" }, null).invitations, "none");
  assert.equal(groupPayload(g, { id: "u1" }).guestName, "Ana Rossi");
});

const door = { eventId: EV, name: "Ana Rossi", email: "ana@x.fr", phone: "06 12 34 56 78", invitations: "all" };
const meet5 = { id: "m1", event_id: EV, source: "Autre application", guest_name: "Ana", paid: false, external: true, amount: 20, ticket_code: "ABC234" };

test("inscrite Meet5 : coordonnées rattachées à son inscription", async () => {
  await withBrevo(async () => {
    const db = fakeDb({ events: [event], registrations: [{ ...meet5 }], profiles: [{ id: "u1", email: "ana@x.fr" }] });
    db.from = ((from) => (n) => { const q = from(n); q.ilike = (k, v) => q.eq(k, v); return q; })(db.from);
    const out = await claimExternalRegistration(db, door);
    assert.equal(out.matched, true);
    assert.equal(out.due, 20);
    assert.equal(db.tables.registrations[0].guest_phone, "06 12 34 56 78");
    assert.equal(db.tables.registrations[0].user_id, "u1");
    assert.equal(db.tables.newsletter_consents[0].mobile, "06 12 34 56 78");
  });
});

test("inscription introuvable ou accompagnant : le contact est gardé quand même", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({ events: [event], registrations: [] });
    assert.equal((await claimExternalRegistration(db, { ...door, atDoor: true })).matched, false);
    assert.equal(db.tables.event_contacts[0].source, "arrivee");
    const alerts = seen.mails.length;
    const out = await claimExternalRegistration(db, { ...door, email: "bob@x.fr", name: "Bob Blu", atDoor: true, companion: true, invitations: "none" });
    assert.equal(out.matched, true);
    assert.equal(seen.mails.length, alerts);
    assert.equal(db.tables.newsletter_optouts[0].email, "bob@x.fr");
  });
});

test("mobile manquant : refusé avec un message clair", async () => {
  const out = await claimExternalRegistration(fakeDb({ events: [event] }), { ...door, phone: "" });
  assert.equal(out.status, 400);
  assert.match(out.error, /mobile/);
});
