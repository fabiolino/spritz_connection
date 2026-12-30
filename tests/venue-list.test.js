import test from "node:test";
import assert from "node:assert/strict";
import { requestVenueCode, verifyVenueCode, venueList, closeVenueSession, VENUE_LIST_ACTIONS } from "../api/_venue-list.js";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";

process.env.SUPABASE_SERVICE_ROLE_KEY ||= "cle-de-test";
const NOW = new Date("2027-01-13T17:05:00Z");
const plus = (ms) => new Date(NOW.getTime() + ms);
const MIN = 60e3;
const DAY = 24 * 3600e3;

let n = 0;
const reg = (o) => ({ id: `r${++n}`, event_id: "e1", quantity: 1, amount: 20, paid: false, external: true, option: "manuel", created_at: "2027-01-05T10:00:00Z", ...o });
const event = (o) => ({ id: "e1", venue_id: "v1", title: "Aperitivo", event_date: "2027-01-14T18:00:00Z", approved: true, price_member: 15, price_nonmember: 20, ...o });

function base(registrations = [], extra = {}) {
  return fakeDb({
    venues: [
      { id: "v1", name: "Trattoria Uno", contact_email: "uno@exemple.fr", notify_cc: "chef@exemple.fr" },
      { id: "v2", name: "Osteria Due", contact_email: "due@exemple.fr", notify_cc: null }
    ],
    events: [event(), event({ id: "e2", venue_id: "v2", title: "Karaoké" })],
    registrations,
    ...extra,
    app_settings: [{ key: "venue_list_open", value: "v1, v2" }, ...(extra.app_settings || [])]
  });
}

async function mailedCode(db, email, now = NOW) {
  let code;
  await withBrevo(async (seen) => {
    await requestVenueCode(db, { email }, now);
    code = seen.mails[0]?.textContent.match(/\b\d{6}\b/)?.[0];
  });
  return code;
}
async function login(db, email = "uno@exemple.fr") {
  const r = await verifyVenueCode(db, { email, code: await mailedCode(db, email) }, NOW);
  assert.equal(r.status, 200);
  return r.session;
}
const listOf = async (regs, extra) => {
  const db = base(regs, extra);
  return (await venueList(db, { session: await login(db) }, NOW)).events[0];
};

// ---------- Connexion ----------
test("une adresse inconnue reçoit la même réponse, sans email ni trace", async () => {
  const db = base();
  await withBrevo(async (seen) => {
    const known = await requestVenueCode(db, { email: "uno@exemple.fr" }, NOW);
    const unknown = await requestVenueCode(db, { email: "intrus@exemple.fr" }, NOW);
    assert.deepEqual(unknown, known);
    assert.deepEqual(seen.mails.map((m) => m.to[0].email), ["uno@exemple.fr"]);
    assert.equal(db.tables.venue_login_codes.length, 1);
  });
});

test("le code et la session ne sont jamais gardés en clair", async () => {
  const db = base();
  const code = await mailedCode(db, "uno@exemple.fr");
  const { session } = await verifyVenueCode(db, { email: "uno@exemple.fr", code }, NOW);
  assert.match(code, /^\d{6}$/);
  assert.match(session, /^[0-9a-f]{64}$/);
  const stored = JSON.stringify([db.tables.venue_login_codes, db.tables.venue_sessions]);
  assert.ok(!stored.includes(`"${code}"`));
  assert.ok(!stored.includes(session));
});

test("un code ne sert qu'une fois", async () => {
  const db = base();
  const code = await mailedCode(db, "uno@exemple.fr");
  assert.equal((await verifyVenueCode(db, { email: "UNO@exemple.fr ", code: `${code.slice(0, 3)} ${code.slice(3)}` }, NOW)).status, 200);
  assert.equal((await verifyVenueCode(db, { email: "uno@exemple.fr", code }, NOW)).status, 401);
});

test("un code expire après 10 minutes", async () => {
  const db = base();
  const code = await mailedCode(db, "uno@exemple.fr");
  assert.equal((await verifyVenueCode(db, { email: "uno@exemple.fr", code }, plus(11 * MIN))).status, 401);
});

test("cinq erreurs bloquent le code, même le bon ensuite", async () => {
  const db = base();
  const code = await mailedCode(db, "uno@exemple.fr");
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal((await verifyVenueCode(db, { email: "uno@exemple.fr", code: wrong }, NOW)).status, 401);
  assert.equal((await verifyVenueCode(db, { email: "uno@exemple.fr", code }, NOW)).status, 401);
});

test("le code d'un lieu ne marche pas pour l'adresse d'un autre", async () => {
  const db = base();
  const code = await mailedCode(db, "uno@exemple.fr");
  assert.equal((await verifyVenueCode(db, { email: "due@exemple.fr", code }, NOW)).status, 401);
});

test("pas plus de 3 codes par quart d'heure ni de 10 par jour", async () => {
  const db = base();
  await withBrevo(async (seen) => {
    for (let i = 0; i < 5; i++) await requestVenueCode(db, { email: "uno@exemple.fr" }, NOW);
    assert.equal(seen.mails.length, 3);
    for (let i = 1; i < 12; i++) await requestVenueCode(db, { email: "uno@exemple.fr" }, plus(i * 20 * MIN));
    assert.equal(seen.mails.length, 10);
  });
});

test("la session dure 30 jours et se ferme à la déconnexion", async () => {
  const db = base();
  const session = await login(db);
  assert.equal((await venueList(db, { session }, plus(29 * DAY))).status, 200);
  assert.equal((await venueList(db, { session }, plus(31 * DAY))).status, 401);
  await closeVenueSession(db, { session });
  assert.equal((await venueList(db, { session }, NOW)).status, 401);
});

test("retirer l'adresse du lieu coupe l'accès tout de suite", async () => {
  const db = base();
  const session = await login(db, "chef@exemple.fr");
  assert.equal((await venueList(db, { session }, NOW)).status, 200);
  db.tables.venues[0].notify_cc = null;
  assert.equal((await venueList(db, { session }, NOW)).status, 401);
});

test("une session inventée ou absente est refusée", async () => {
  const db = base();
  for (const session of [undefined, "", "a".repeat(64), { x: 1 }]) assert.equal((await venueList(db, { session }, NOW)).status, 401);
});

// ---------- Séparation des lieux ----------
test("un lieu pas encore ouvert ne peut ni recevoir de code ni garder sa session", async () => {
  const db = base();
  const session = await login(db, "due@exemple.fr");
  db.tables.app_settings[0].value = "v1";
  assert.equal((await venueList(db, { session }, NOW)).status, 401);
  assert.equal(await mailedCode(db, "due@exemple.fr", plus(MIN)), undefined);
  assert.match(await mailedCode(db, "uno@exemple.fr", plus(MIN)), /^\d{6}$/);
  db.tables.app_settings = [];
  assert.equal(await mailedCode(db, "uno@exemple.fr", plus(2 * MIN)), undefined);
});

test("un lieu ne voit que ses soirées, quoi qu'il demande", async () => {
  const db = base([reg({ guest_name: "Rose Uno" }), reg({ event_id: "e2", guest_name: "Yanis Due" })]);
  const r = await venueList(db, { session: await login(db), venueId: "v2", eventId: "e2" }, NOW);
  assert.deepEqual(r.events.map((e) => e.title), ["Aperitivo"]);
  assert.ok(!JSON.stringify(r).includes("Yanis"));
});

test("consulter la liste ne modifie aucune donnée", async () => {
  const db = base([reg({ guest_name: "Rose" })]);
  const session = await login(db);
  const before = JSON.stringify(db.tables);
  await venueList(db, { session }, NOW);
  assert.equal(JSON.stringify(db.tables), before);
});

// ---------- Paiement ----------
test("états de paiement", async () => {
  const e = await listOf([
    reg({ guest_name: "Agathe", paid: true, external: false, option: "billet", sumup_checkout_id: "c", paid_at: "2027-01-04T10:00:00Z", amount: 30, quantity: 2 }),
    reg({ guest_name: "Bruno", paid: true }),
    reg({ guest_name: "Camille", external_ref: "meet5:1:camille", amount: 20 }),
    reg({ guest_name: "Elio", option: "billet", amount: 15, reservation_expires_at: "2027-01-14T18:00:00Z" }),
    reg({ guest_name: "Fanny", amount: 0 })
  ]);
  assert.deepEqual(e.people.map((p) => [p.name, p.state, p.due]), [
    ["Agathe", "paye", 0], ["Bruno", "paye", 0], ["Camille", "payer", 20], ["Elio", "attente", 0], ["Fanny", "gratuit", 0]
  ]);
  assert.equal(e.people[0].detail, "En ligne le 4 janvier");
  assert.equal(e.people[1].detail, "Confirmé par Spritz Connection");
  assert.deepEqual(e.totals, { expected: 5, paid: 3, due: 20, duePeople: 1, pending: 1 });
});

test("une réservation par lien reste en attente même rattachée à Meet5", async () => {
  const e = await listOf([reg({ guest_name: "Elio", option: "billet", external_ref: "meet5:1:elio" })]);
  assert.equal(e.people[0].state, "attente");
  assert.deepEqual(e.totals, { expected: 0, paid: 0, due: 0, duePeople: 0, pending: 1 });
});

test("une personne inscrite deux fois est signalée et comptée une seule fois", async () => {
  const e = await listOf([
    reg({ guest_name: "Gaëlle Perrin", guest_phone: "06 00 00 07 20" }),
    reg({ guest_name: "gaelle perrin", guest_phone: "+33600000720", paid: true, option: "billet", sumup_checkout_id: "c", paid_at: "2027-01-08T10:00:00Z" })
  ]);
  assert.deepEqual(e.people.map((p) => [p.state, p.duplicate]), [["verif", true], ["paye", false]]);
  assert.deepEqual(e.totals, { expected: 1, paid: 1, due: 0, duePeople: 0, pending: 0 });
});

test("une personne en attente puis inscrite sur place compte une fois, sur place", async () => {
  const same = { guest_name: "Marie Roy", guest_phone: "0600000001" };
  const e = await listOf([reg({ ...same, option: "billet" }), reg({ ...same, amount: 20 })]);
  assert.deepEqual(e.people.map((p) => [p.state, p.duplicate]), [["verif", true], ["payer", false]]);
  assert.deepEqual(e.totals, { expected: 1, paid: 0, due: 20, duePeople: 1, pending: 0 });
});

test("deux prénoms identiques de Meet5 restent deux personnes", async () => {
  const e = await listOf([reg({ guest_name: "Marie", external_ref: "meet5:1:a" }), reg({ guest_name: "Marie", external_ref: "meet5:1:b" })]);
  assert.equal(e.totals.expected, 2);
});

test("deux amis avec le même mobile restent deux personnes", async () => {
  const e = await listOf([reg({ guest_name: "Marie Roy", guest_phone: "0600000001" }), reg({ guest_name: "Paul Roy", guest_phone: "0600000001" })]);
  assert.equal(e.totals.expected, 2);
});

test("deux achats payés par la même personne comptent tous les deux", async () => {
  const e = await listOf([reg({ guest_name: "Marie Roy", guest_phone: "0600000001", paid: true }), reg({ guest_name: "Marie Roy", guest_phone: "0600000001", paid: true })]);
  assert.equal(e.totals.expected, 2);
});

test("les réservations expirées et les paiements abandonnés n'apparaissent pas", async () => {
  const e = await listOf([
    reg({ guest_name: "Expirée", reservation_expired_at: "2027-01-06T00:00:00Z" }),
    reg({ guest_name: "Abandon", external: false }),
    reg({ guest_name: "Reste" })
  ]);
  assert.deepEqual(e.people.map((p) => p.name), ["Reste"]);
});

// ---------- Coordonnées ----------
test("l'email reste masqué tant que la date d'annonce n'est pas réglée", async () => {
  const e = await listOf([reg({ guest_name: "Rose", guest_email: "rose@exemple.fr", guest_phone: "0600000001" })]);
  assert.equal(e.people[0].email, null);
  assert.equal(e.people[0].phone, "0600000001");
});

const SINCE = { app_settings: [{ key: "venue_email_since", value: "2027-01-05T11:00:00+01:00" }] };

test("l'email n'apparaît que pour les inscrits d'après l'annonce", async () => {
  const e = await listOf([
    reg({ guest_name: "Avant", guest_email: "avant@exemple.fr", created_at: "2027-01-05T09:00:00+00:00" }),
    reg({ guest_name: "Après", guest_email: "apres@exemple.fr", created_at: "2027-01-05T12:00:00+00:00" }),
    reg({ guest_name: "Compte", user_id: "u1", created_at: "2027-01-06T12:00:00+00:00" })
  ], { ...SINCE, profiles: [{ id: "u1", name: "Compte", email: "compte@exemple.fr" }] });
  assert.deepEqual(e.people.map((p) => p.email), [null, "apres@exemple.fr", "compte@exemple.fr"]);
});

test("inscrit d'une autre appli : l'email apparaît s'il l'a laissé après l'annonce, quelle que soit la date d'import", async () => {
  const e = await listOf([
    reg({ guest_name: "Laissé avant", guest_email: "a@exemple.fr", external_ref: "meet5:1:a", created_at: "2027-01-02T10:00:00Z", confirmation_sent_at: "2027-01-03T10:00:00Z" }),
    reg({ guest_name: "Laissé après", guest_email: "b@exemple.fr", external_ref: "meet5:1:b", created_at: "2027-01-02T10:00:00Z", confirmation_sent_at: "2027-01-14T18:30:00Z" })
  ], SINCE);
  assert.deepEqual(e.people.map((p) => p.email), [null, "b@exemple.fr"]);
});

test("les coordonnées laissées à l'arrivée apparaissent après l'annonce, sans changer le nombre de personnes", async () => {
  const contact = (o) => ({ event_id: "e1", source: "arrivee", phone: "0600000009", consent_at: "2027-01-14T18:30:00Z", ...o });
  const extra = {
    ...SINCE,
    event_contacts: [
      contact({ name: "Louis", email: "louis@exemple.fr" }),
      contact({ name: "Trop tôt", email: "tot@exemple.fr", consent_at: "2027-01-04T10:00:00Z" }),
      contact({ name: "Photos seulement", email: "photos@exemple.fr", source: "photos" }),
      contact({ name: "Rose", email: "ROSE@exemple.fr" }),
      contact({ name: "Voisin", email: "voisin@exemple.fr", event_id: "e2" })
    ]
  };
  const regs = [reg({ guest_name: "Rose", guest_email: "rose@exemple.fr", created_at: "2027-01-06T10:00:00Z", quantity: 2 })];
  const e = await listOf(regs, extra);
  assert.deepEqual(e.arrivals, [{ name: "Louis", phone: "0600000009", email: "louis@exemple.fr" }]);
  assert.equal(e.totals.expected, 2);
  assert.deepEqual((await listOf(regs, { ...extra, app_settings: [] })).arrivals, []);
});

test("la réponse ne contient ni identifiant, ni code de billet, ni provenance", async () => {
  const e = await listOf([reg({ id: "identifiant-secret", guest_name: "Rose", ticket_code: "ABC123", user_id: "utilisateur", external_ref: "meet5:1:r" })]);
  assert.ok(!/identifiant-secret|ABC123|utilisateur|meet5/i.test(JSON.stringify(e)));
});

// ---------- Durée ----------
test("7 jours après la soirée, il ne reste que les totaux", async () => {
  const db = base([reg({ guest_name: "Rose", guest_phone: "0600000001" })]);
  db.tables.events[0].event_date = plus(-6 * DAY).toISOString();
  const session = await login(db);
  assert.equal((await venueList(db, { session }, NOW)).events[0].people.length, 1);
  db.tables.events[0].event_date = plus(-8 * DAY).toISOString();
  const [e] = (await venueList(db, { session }, NOW)).events;
  assert.equal(e.people, null);
  assert.deepEqual(e.arrivals, []);
  assert.equal(e.totals.expected, 1);
  assert.ok(!/Rose|0600000001/.test(JSON.stringify(e)));
});

test("une erreur de lecture ne se présente pas comme une liste vide", async () => {
  const db = base();
  const session = await login(db);
  const from = db.from;
  db.from = (t) => (t === "registrations" ? fakeDb({}, { broken: ["registrations"] }).from(t) : from(t));
  await assert.rejects(venueList(db, { session }, NOW));
});

test("les seules actions ouvertes sont la connexion, la lecture et la déconnexion", () => {
  assert.deepEqual(Object.keys(VENUE_LIST_ACTIONS), ["venue-code", "venue-verify", "venue-list", "venue-logout"]);
});
