import test from "node:test";
import assert from "node:assert/strict";
import { noShows, setArrival } from "../api/_noshow.js";
import { venueCheckin } from "../api/_checkin.js";
import { noShowLine, whatsappNumber } from "../src/lib/noShow.js";
import { fakeDb } from "./helpers/fake-db.js";

const AT = "2027-01-07T19:00:00Z";
const AFTER = new Date("2027-01-08T09:00:00Z");
const TOKEN = "a".repeat(32);
let n = 0;
const reg = (o) => ({ id: `r${++n}`, event_id: "e1", guest_name: `Personne ${n}`, quantity: 1, amount: 20, paid: false, external: true, option: "sur-place", ticket_code: `CODE${n}`, created_at: "2027-01-02T10:00:00Z", ...o });
const here = (o) => reg({ checked_in_at: AT, ...o });
function base(registrations, extra = {}) {
  const db = fakeDb({
    venues: [{ id: "v1", name: "Trattoria", access_token: TOKEN }],
    events: [{ id: "e1", venue_id: "v1", title: "Aperitivo Italiano", event_date: "2027-01-07T18:00:00Z", price_member: 15, price_nonmember: 20 }],
    registrations,
    event_contacts: [],
    ...extra
  });
  const from = db.from;
  db.from = (t) => { const q = from(t); q.not = (k) => q.gte(k, ""); q.lte = () => q; return q; }; // « not is null » : les dates sont du texte
  return db;
}
const names = (l) => l.map((p) => p.name);

test("absents avec coordonnées, places et paiement ; places expirées ou jamais payées ignorées", async () => {
  const db = base([
    here({ guest_name: "Anna" }), here({ guest_name: "Bea" }),
    reg({ guest_name: "Carlo", guest_phone: "06 11 22 33 44", guest_email: "Carlo@exemple.fr" }),
    reg({ guest_name: "Dina", paid: true, external: false, amount: 30, quantity: 2 }),
    reg({ guest_name: "Abandon", external: false }),
    reg({ guest_name: "Expiré", reservation_expired_at: AT })
  ], {});
  const r = await noShows(db, "e1", AFTER);
  assert.deepEqual([r.control, r.phase, r.expected, r.arrived, r.missing], ["incomplet", "finie", 5, 2, 3]);
  assert.deepEqual(names(r.absent), ["Carlo", "Dina"]);
  assert.deepEqual([r.absent[0].mail, r.absent[0].payment, r.absent[0].due, r.absent[1].payment], ["carlo@exemple.fr", "payer", 20, "paye"]);
  assert.match(noShowLine(r.absent[0]), /^Carlo ; 06 11 22 33 44 ; carlo@exemple\.fr ; 1 place ; À régler sur place \(20 €\)$/);
});

test("personne ou presque n'a été contrôlé : pas de liste d'absents affirmée", async () => {
  assert.equal((await noShows(base([reg(), reg(), reg()]), "e1", AFTER)).control, "aucun");
  assert.equal((await noShows(base([here(), reg(), reg()]), "e1", AFTER)).control, "incomplet");
  assert.equal((await noShows(base([here(), reg()]), "e1", AFTER)).control, "ok");
});

test("groupe venu en partie : seules les places manquantes sont absentes", async () => {
  const db = base([here({ guest_name: "Groupe", quantity: 3, arrived_count: 2 }), here({ quantity: 2 })]);
  const r = await noShows(db, "e1", AFTER);
  assert.deepEqual([r.arrived, r.missing, r.absent.length, r.absent[0].missing, r.present.length], [4, 1, 1, 1, 1]);
});

test("double inscription : la réservation non payée ne fait pas un absent de plus", async () => {
  const same = { guest_name: "Eva Rossi", guest_email: "eva@exemple.fr" };
  const r = await noShows(base([reg(same), here({ ...same, paid: true }), here()]), "e1", AFTER);
  assert.deepEqual([r.expected, r.missing, r.duplicates], [2, 0, 1]);
  // Deux achats payés comptent tous les deux
  const two = await noShows(base([reg({ ...same, paid: true }), here({ ...same, paid: true })]), "e1", AFTER);
  assert.equal(two.missing, 1);
});

test("coordonnées laissées sur place pendant la soirée : signalé, pas avant ni depuis les photos", async () => {
  const run = async (c) => (await noShows(base([reg({ guest_phone: "0611223344" }), here()], { event_contacts: [{ event_id: "e1", phone: "+33 6 11 22 33 44", source: "arrivee", created_at: AT, ...c }] }), "e1", AFTER)).absent[0].seen;
  assert.equal(await run({}), true);
  assert.equal(await run({ created_at: "2027-01-05T10:00:00Z" }), false);
  assert.equal(await run({ source: "photos" }), false);
});

test("correction à la main : venu, en partie, puis absent", async () => {
  const db = base([reg({ id: "x", quantity: 2 })]);
  const [r] = db.tables.registrations;
  await setArrival(db, { registrationId: "x", arrived: 1 }, AFTER);
  assert.deepEqual([r.arrived_count, r.checked_in_method, !!r.checked_in_at], [1, "admin", true]);
  await setArrival(db, { registrationId: "x", arrived: 2 }, AFTER);
  assert.equal(r.arrived_count, null);
  await setArrival(db, { registrationId: "x", arrived: 0 }, AFTER);
  assert.equal(r.checked_in_at, null);
  assert.equal((await setArrival(db, { registrationId: "x", arrived: 3 })).status, 400);
  assert.equal((await setArrival(db, { registrationId: "x", arrived: "1" })).status, 400);
  assert.equal((await setArrival(db, {})).status, 404);
});

test("accueil : un groupe incomplet se précise après l'entrée, l'annulation remet à zéro", async () => {
  const db = base([reg({ ticket_code: "GROUPE", quantity: 3 })]);
  const [r] = db.tables.registrations;
  const send = (o) => venueCheckin(db, { token: TOKEN, eventId: "e1", code: "GROUPE", ...o });
  db.tables.events[0].id = r.event_id = "11111111-1111-4111-8111-111111111111";
  const eventId = r.event_id;
  assert.equal((await send({ eventId, arrived: 2 })).result, "error");
  assert.equal((await send({ eventId })).result, "ok");
  assert.equal((await send({ eventId, arrived: 2 })).result, "counted");
  assert.equal(r.arrived_count, 2);
  assert.equal((await send({ eventId })).arrived, 2);
  assert.equal((await send({ eventId, arrived: 4 })).status, 400);
  await send({ eventId, undo: true });
  assert.deepEqual([r.arrived_count, r.checked_in_at], [null, null]);
});

test("numéro WhatsApp", () => {
  assert.deepEqual(["06 11 22 33 44", "+39 333 1234567", "0033611223344", "", null].map(whatsappNumber), ["33611223344", "393331234567", "33611223344", null, null]);
});

test("paiement jamais confirmé : pas attendu, donc pas absent, sauf s'il est venu", async () => {
  const link = { option: "billet", external: true, paid: false };
  const r = await noShows(base([here(), reg({ ...link, guest_name: "Lia" })]), "e1", AFTER);
  assert.deepEqual([r.expected, r.missing, r.unconfirmed], [1, 0, ["Lia"]]);
  assert.equal((await noShows(base([here({ ...link })]), "e1", AFTER)).arrived, 1);
});

test("une réservation en attente ne masque pas l'inscription valable de la même personne", async () => {
  const same = { guest_name: "Eva", guest_email: "eva@exemple.fr" };
  const r = await noShows(base([reg({ ...same, option: "billet" }), reg(same), here(), here()]), "e1", AFTER);
  assert.deepEqual([r.expected, r.missing, r.duplicates], [3, 1, 1]);
});

test("espace des lieux : no-shows après la soirée seulement, et si le contrôle est fiable", async () => {
  const { venueList } = await import("../api/_venue-list.js");
  const { createHash } = await import("node:crypto");
  const session = "b".repeat(64);
  const list = async (regs, now) => {
    const db = base(regs, {
      app_settings: [{ key: "venue_list_open", value: "v1" }],
      venue_sessions: [{ token_hash: createHash("sha256").update(session).digest("hex"), email: "uno@exemple.fr", expires_at: "2027-02-01T00:00:00Z" }]
    });
    db.tables.venues[0].contact_email = "uno@exemple.fr";
    db.tables.events[0].approved = true;
    return (await venueList(db, { session }, now)).events[0];
  };
  const regs = () => [here(), here({ quantity: 3, arrived_count: 2 }), reg({ guest_name: "Absent" })];
  const after = await list(regs(), AFTER);
  assert.deepEqual(after.attendance, { reliable: true, arrived: 3, noShows: 2 });
  assert.deepEqual(after.people.map((p) => p.noShow), [0, 1, 1]);
  const during = await list(regs(), new Date("2027-01-07T20:00:00Z"));
  assert.deepEqual([during.attendance, during.people.map((p) => p.noShow)], [null, [0, 0, 0]]);
  const unsure = await list([here(), reg(), reg()], AFTER);
  assert.deepEqual([unsure.attendance, unsure.people.map((p) => p.noShow)], [{ reliable: false, arrived: 1, noShows: null }, [0, 0, 0]]);
  // Après 7 jours, il ne reste que le nombre
  const old = await list(regs(), new Date("2027-01-20T09:00:00Z"));
  assert.deepEqual([old.people, old.attendance.noShows], [null, 2]);
});
