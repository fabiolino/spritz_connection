import test from "node:test";
import assert from "node:assert/strict";
import { eveningEnd } from "../src/lib/eveningEnd.js";
import { buildIcs, googleCalendarUrl } from "../api/_calendar.js";

const end = (title, event_date) => eveningEnd({ title, event_date }).toISOString();

test("La Latteria et karaoké : fin à 23 h, heure de Paris, hiver comme été", () => {
  assert.equal(end("Aperitivo Italiano", "2027-01-07T18:00:00+00:00"), "2027-01-07T22:00:00.000Z");
  assert.equal(end("Karaoke Social Club", "2027-01-14T18:00:00+00:00"), "2027-01-14T22:00:00.000Z");
  assert.equal(end("Aperitivo Italiano", "2027-06-10T17:00:00+00:00"), "2027-06-10T21:00:00.000Z");
});

test("soirées chez Capucci : fin à 21 h", () => {
  for (const title of ["Dopo Lavoro - l’afterwork à l’italienne !", "In Vino Bla Bla", "La soirée D", "Il était une fois la Burrata"]) {
    assert.equal(end(title, "2027-01-12T18:00:00+00:00"), "2027-01-12T20:00:00.000Z", title);
  }
});

test("Réveillon : fin à 2 h du matin, le lendemain", () => {
  assert.equal(end("Réveillon 2026/7", "2026-12-31T18:30:00+00:00"), "2027-01-01T01:00:00.000Z");
});

test("autres soirées, ou début après l'heure de fin : 3 h par défaut", () => {
  assert.equal(end("Fête Dupont", "2027-01-12T18:00:00+00:00"), "2027-01-12T21:00:00.000Z");
  assert.equal(end("La soirée de Marie", "2027-01-12T18:00:00+00:00"), "2027-01-12T21:00:00.000Z");
  assert.equal(end("La soirée Dupont", "2027-01-12T18:00:00+00:00"), "2027-01-12T21:00:00.000Z");
  assert.equal(end("Aperitivo Italiano", "2027-01-12T22:30:00+00:00"), "2027-01-13T01:30:00.000Z");
});

test("le fichier .ics et le lien Google reprennent cette heure", () => {
  const ev = { id: "e1", title: "Aperitivo Italiano", event_date: "2027-01-07T18:00:00+00:00", address: "Paris" };
  assert.match(buildIcs(ev), /DTEND:20270107T220000Z/);
  assert.match(decodeURIComponent(googleCalendarUrl(ev)), /20270107T180000Z\/20270107T220000Z/);
});
