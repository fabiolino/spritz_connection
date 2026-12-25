import test from "node:test";
import assert from "node:assert/strict";
import { thanksDue } from "../api/_thanksTime.js";

const due = (title, event_date, now) => thanksDue({ title, event_date }, Date.parse(now));

test("Réveillon : remerciement le 1er janvier à partir de 11 h, jamais pendant la fête", () => {
  const start = "2026-12-31T18:30:00+00:00"; // 19 h 30 à Paris
  assert.equal(due("Réveillon 2026/7", start, "2026-12-31T22:00:00Z"), false); // 23 h
  assert.equal(due("Réveillon 2026/7", start, "2027-01-01T01:30:00Z"), false); // 2 h 30
  assert.equal(due("Réveillon 2026/7", start, "2027-01-01T09:59:00Z"), false); // 10 h 59
  assert.equal(due("Réveillon 2026/7", start, "2027-01-01T10:00:00Z"), true); // 11 h
  assert.equal(due("Réveillon 2026/7", start, "2027-01-02T08:30:00Z"), true); // rattrapage le lendemain
});

test("autres soirées : toujours 3 h 30 après le début", () => {
  for (const title of ["Aperitivo Italiano", "Karaoke Social Club", "In Vino Bla Bla", "Fête Dupont"]) {
    assert.equal(due(title, "2027-01-07T18:00:00+00:00", "2027-01-07T21:29:00Z"), false, title);
    assert.equal(due(title, "2027-01-07T18:00:00+00:00", "2027-01-07T21:30:00Z"), true, title);
  }
  assert.equal(due("Fête Dupont", "2027-01-07T20:30:00+00:00", "2027-01-08T08:00:00Z"), true); // finit à 0 h 30
});
