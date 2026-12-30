import test from "node:test";
import assert from "node:assert/strict";
import { announceNewEvents } from "../api/_announce.js";
import { fakeDb } from "./helpers/fake-db.js";

const at = (iso) => new Date(iso).getTime();
const NOON = at("2027-02-03T12:07:00+01:00");

let seq = 0;
const evening = (over = {}) => ({
  id: `ev${++seq}`, title: "Aperitivo Italiano", event_date: "2027-03-11T18:00:00.000Z", created_at: "2027-02-02T23:00:00.000Z",
  approved: true, announced_at: null, visibility: "public", is_free: false, price_member: 15, price_nonmember: 20, address: "La Latteria, Paris", ...over
});

// Faux Brevo : aucun email réel. `planned` = campagnes déjà présentes dans le compte.
async function run(events, { now = NOON, planned = [], fail = null, dry = false } = {}) {
  const saved = globalThis.fetch;
  const seen = { created: [], sent: 0 };
  globalThis.fetch = async (url, o = {}) => {
    const path = String(url).replace("https://api.brevo.com/v3", "");
    const method = o.method || "GET";
    if (fail?.(method, path)) return new Response("panne", { status: 500 });
    if (method === "GET" && path.startsWith("/emailCampaigns")) return Response.json({ campaigns: planned });
    if (path === "/emailCampaigns") return seen.created.push(JSON.parse(o.body)), Response.json({ id: 99 });
    if (path === "/emailCampaigns/99/sendNow") return seen.sent++, new Response(null, { status: 204 });
    throw new Error(`appel inattendu : ${method} ${path}`);
  };
  try {
    seen.result = await announceNewEvents(fakeDb({ events, event_options: [] }), { now, dry });
  } finally {
    globalThis.fetch = saved;
  }
  return seen;
}

test("neuf soirées créées d'un coup partent dans un seul email", async () => {
  const events = Array.from({ length: 9 }, (_, i) => evening({ title: `Soirée n° ${i + 1}` }));
  const seen = await run(events);
  assert.equal(seen.sent, 1);
  assert.equal(seen.created.length, 1);
  assert.match(seen.created[0].subject, /9 nouvelles soirées/);
  for (const ev of events) {
    assert.ok(seen.created[0].htmlContent.includes(ev.title));
    assert.ok(seen.created[0].htmlContent.includes(`/event/${ev.id}"`));
    assert.ok(ev.announced_at);
  }
  assert.ok(seen.created[0].htmlContent.includes("{{ unsubscribe }}"));
  assert.deepEqual(seen.created[0].recipients, { listIds: [11] });
});

test("une soirée seule garde son annonce habituelle", async () => {
  const seen = await run([evening()]);
  assert.equal(seen.sent, 1);
  assert.match(seen.created[0].subject, /^Nouvelle soirée : Aperitivo Italiano/);
});

test("rien ne part la nuit, ni avant 11 h, ni à partir de 19 h (heure de Paris, hiver et été)", async () => {
  for (const iso of ["2027-02-03T00:07:00+01:00", "2027-02-03T10:07:00+01:00", "2027-02-03T19:07:00+01:00", "2027-07-01T10:07:00+02:00", "2027-07-01T19:07:00+02:00"]) {
    const ev = evening({ event_date: "2027-09-01T18:00:00.000Z" });
    const seen = await run([ev], { now: at(iso) });
    assert.equal(seen.created.length, 0, iso);
    assert.equal(ev.announced_at, null, iso);
  }
});

test("l'email attend que la saisie soit finie : 2 h sans nouvelle soirée", async () => {
  const old = evening();
  const fresh = evening({ created_at: "2027-02-03T10:00:00.000Z" }); // 11 h à Paris
  assert.equal((await run([old, fresh])).created.length, 0);
  assert.equal(old.announced_at, null);
  assert.equal((await run([old, fresh], { now: at("2027-02-03T13:07:00+01:00") })).sent, 1);
});

test("pas d'email groupé le jour où une autre campagne part à la même liste", async () => {
  const ev = evening();
  const first = { id: 64, status: "queued", scheduledAt: "2027-02-03T18:00:00.000+01:00", recipients: { lists: [11] } };
  assert.equal((await run([ev], { planned: [first] })).created.length, 0);
  assert.equal(ev.announced_at, null);
  assert.equal((await run([ev], { planned: [first], now: at("2027-02-04T11:07:00+01:00") })).sent, 1);
});

test("un brouillon, une autre liste ou un autre jour ne bloquent pas l'envoi", async () => {
  const day = "2027-02-03T11:00:00.000+01:00";
  const planned = [
    { id: 1, status: "draft", scheduledAt: day, recipients: { lists: [11] } },
    { id: 2, status: "sent", scheduledAt: day, recipients: { lists: [9] } },
    { id: 3, status: "sent", scheduledAt: "2027-02-02T11:00:00.000+01:00", recipients: { lists: [11] } }
  ];
  assert.equal((await run([evening()], { planned })).sent, 1);
});

test("si Brevo ne dit pas ce qui est prévu, on attend l'heure suivante", async () => {
  const ev = evening();
  const seen = await run([ev], { fail: (m) => m === "GET" });
  assert.equal(seen.created.length, 0);
  assert.equal(ev.announced_at, null);
});

test("si l'envoi échoue, toutes les soirées restent à annoncer", async () => {
  const events = [evening(), evening()];
  const saved = console.error;
  console.error = () => {};
  try {
    await run(events, { fail: (m, p) => p.endsWith("/sendNow") });
  } finally {
    console.error = saved;
  }
  assert.deepEqual(events.map((e) => e.announced_at), [null, null]);
});

test("les soirées privées, non validées, trop proches ou déjà annoncées ne sont pas dans l'email", async () => {
  const hidden = [
    evening({ title: "Privée", visibility: "private" }),
    evening({ title: "En attente", approved: false }),
    evening({ title: "Ce soir", event_date: "2027-02-03T16:00:00.000Z" }),
    evening({ title: "Déjà dite", announced_at: "2026-12-24T01:07:00.000Z" })
  ];
  const seen = await run([...hidden, evening({ title: "Bonne" }), evening({ title: "Belle" })]);
  assert.match(seen.created[0].subject, /2 nouvelles soirées/);
  for (const ev of hidden) assert.ok(!seen.created[0].htmlContent.includes(ev.title), ev.title);
});

test("l'essai à blanc n'écrit rien et n'envoie rien", async () => {
  const ev = evening();
  const seen = await run([ev], { dry: true });
  assert.equal(seen.created.length, 0);
  assert.equal(ev.announced_at, null);
  assert.equal(seen.result[0].wouldSend, true);
});
