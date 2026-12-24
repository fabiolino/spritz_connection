import test from "node:test";
import assert from "node:assert/strict";
import { autoMatchEvent } from "../api/_external.js";

const events = [
  { id: "aperitivo", title: "Aperitivo Italiano" },
  { id: "dopo", title: "Dopo Lavoro - l’afterwork à l’italienne !" },
  { id: "karaoke", title: "Karaoke Social Club" },
  { id: "vino", title: "In Vino Bla Bla" }
];

function fakeDb(rows) {
  const q = { from: () => q, select: () => q, eq: () => q, gte: () => q, order: () => q, limit: async () => ({ data: rows }) };
  return q;
}

test("In Vino Bla Bla annonces are linked under the new and the former name", async () => {
  for (const title of ["In Vino Bla Bla chez Capucci", "In Vino Bla-Bla", "Momento Di-Vino Dégustation de vins italiens"]) {
    assert.equal(await autoMatchEvent(fakeDb(events), title), "vino", title);
  }
});

test("a Dopo Lavoro annonce mentioning « apéro » is not linked to the Aperitivo", async () => {
  assert.equal(await autoMatchEvent(fakeDb(events), "Dopo Lavoro - l’apéro après le travail !"), "dopo");
});

test("Aperitivo and karaoké annonces keep their link", async () => {
  assert.equal(await autoMatchEvent(fakeDb(events), "Apéro italien à volonté à Paris 9e"), "aperitivo");
  assert.equal(await autoMatchEvent(fakeDb(events), "Soirée Karaoké"), "karaoke");
  assert.equal(await autoMatchEvent(fakeDb(events), "Balade au Louvre"), null);
});
