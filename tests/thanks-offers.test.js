import test from "node:test";
import assert from "node:assert/strict";
import { buildThanksEmail } from "../api/_email.js";
import { giftOffers, upcomingEvenings } from "../api/_thanksContent.js";
import { fakeDb } from "./helpers/fake-db.js";

const NOW = new Date("2027-01-01T10:00:00Z").getTime();
const ev = (id, day, category) => ({ id, title: `Soirée ${id}`, event_date: `${day}T18:00:00Z`, address: "Paris", category });
const reveillon = { id: "rev", title: "Réveillon", event_date: "2026-12-31T18:30:00Z", category: "diner", visibility: "public" };
const january = [ev("a", "2027-01-07", "apero"), ev("b", "2027-01-12", "afterwork"), ev("c", "2027-01-14", "karaoke"), ev("d", "2027-01-26", "autre"), ev("e", "2027-02-11", "apero")];
const ids = (list) => list.map((e) => e.id);
const settings = (rows) => fakeDb({ app_settings: Object.entries(rows).map(([key, value]) => ({ key, value })) });

test("soirées suivantes : toutes celles des 30 jours, la prochaine mise en avant", () => {
  const r = upcomingEvenings(january, reveillon, NOW);
  assert.equal(r.nextSameType.id, "a");
  assert.deepEqual(ids(r.nextEvents), ["b", "c", "d"]);
});

test("soirées suivantes : une soirée du même genre dans les 30 jours passe devant", () => {
  const r = upcomingEvenings(january, { ...reveillon, category: "karaoke" }, NOW);
  assert.equal(r.nextSameType.id, "c");
  assert.deepEqual(ids(r.nextEvents), ["a", "b", "d"]);
});

test("soirées suivantes : la soirée remerciée n'est jamais proposée", () => {
  const r = upcomingEvenings(january, january[0], NOW);
  assert.equal([r.nextSameType, ...r.nextEvents].some((e) => e.id === "a"), false);
});

test("soirées suivantes : rien dans les 30 jours, la toute prochaine est annoncée quand même", () => {
  const r = upcomingEvenings([january[4]], reveillon, NOW);
  assert.equal(r.nextSameType.id, "e");
  assert.deepEqual(r.nextEvents, []);
});

test("à offrir : seulement les bons cadeaux tant que le reste est fermé", async () => {
  assert.deepEqual(ids(await giftOffers(settings({}))), ["regalo"]);
  assert.deepEqual(ids(await giftOffers(settings({ sospeso_open: "non", apero_latteria_open: "non" }))), ["regalo"]);
});

test("à offrir : le Sospeso apparaît une fois ouvert", async () => {
  assert.deepEqual(ids(await giftOffers(settings({ sospeso_open: "oui" }))), ["regalo", "sospeso"]);
});

test("à offrir : l'apéro La Latteria demande l'ouverture et le lien de paiement", async () => {
  assert.deepEqual(ids(await giftOffers(settings({ apero_latteria_open: "oui" }))), ["regalo"]);
  assert.deepEqual(ids(await giftOffers(settings({ apero_latteria_open: "oui", apero_latteria_lien: "https://pay.example/x" }))), ["regalo", "latteria"]);
});

test("à offrir : réglages illisibles, on ne propose que les bons cadeaux", async () => {
  assert.deepEqual(ids(await giftOffers(fakeDb({}, { broken: ["app_settings"] }))), ["regalo"]);
});

test("remerciement : soirées, lien de l'app et cadeaux dans les deux versions de l'email", async () => {
  const m = buildThanksEmail({ event: reveillon, recipientName: "Ana", ...upcomingEvenings(january, reveillon, NOW), offers: await giftOffers(settings({})) });
  for (const part of [m.html, m.text]) {
    for (const id of ["a", "b", "c", "d"]) assert.ok(part.includes(`/event/${id}`), id);
    assert.match(part, /\/cadeau/);
    assert.doesNotMatch(part, /sospeso/i);
  }
  assert.match(m.html, /Voir toutes les soirées dans l'app/);
  assert.match(m.text, /Toutes les soirées et inscriptions dans l'app : https:/);
});

test("remerciement d'une soirée privée : ni soirées ni cadeaux", async () => {
  const m = buildThanksEmail({ event: { ...reveillon, visibility: "private" }, recipientName: "Ana", ...upcomingEvenings(january, reveillon, NOW), offers: await giftOffers(settings({})) });
  for (const part of [m.html, m.text]) assert.doesNotMatch(part, /\/cadeau|\/event\//);
});
