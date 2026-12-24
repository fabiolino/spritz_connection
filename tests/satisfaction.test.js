import test from "node:test";
import assert from "node:assert/strict";
import { satisfaction, clientSpace, saveClientFeedback, clientLink } from "../api/_feedback.js";
import { rateEvent } from "../api/_ratings.js";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";

const PRIV = "11111111-1111-1111-1111-111111111111";
const REG = "33333333-3333-3333-3333-333333333333";
const TOKEN = "a".repeat(24);
const base = (over = {}) => ({
  events: [{ id: PRIV, title: "Fête Dupont", event_date: "2026-12-01T19:00:00Z", visibility: "private" }],
  event_client_feedback: [{ event_id: PRIV, token: TOKEN, answers: null, answered_at: null }],
  registrations: [{ id: REG, event_id: PRIV, user_id: null, guest_name: "Ana", guest_email: "ana@x.fr", paid: true, created_at: "2026-11-20T10:00:00Z" }],
  ...over
});
const notes = (...list) => list.map((rating, i) => ({ registration_id: `r${i}`, event_id: PRIV, rating, comment: "secret" }));

test("taux de satisfaction : part des notes de 4 ou 5, moyenne et participation", () => {
  assert.deepEqual(satisfaction([5, 4, 4, 2], 8), { count: 4, invited: 8, enough: true, satisfied: 75, average: 3.8, responseRate: 50 });
});

test("moins de 3 notes : pas de résultat, pour garder les avis anonymes", () => {
  assert.deepEqual(satisfaction([5, 1], 8), { count: 2, invited: 8, enough: false });
});

test("retour au commanditaire : chiffres seulement, jamais les commentaires ni les noms", async () => {
  const out = await clientSpace(fakeDb(base({ event_ratings: notes(5, 5, 3) })), TOKEN);
  assert.equal(out.satisfaction.satisfied, 67);
  assert.doesNotMatch(JSON.stringify(out), /secret|Ana|ana@x\.fr/);
});

test("lien du commanditaire inconnu ou mal formé : refusé", async () => {
  assert.equal((await clientSpace(fakeDb(base()), "b".repeat(24))).status, 404);
  assert.equal((await clientSpace(fakeDb(base()), "x")).status, 404);
});

test("questionnaire du commanditaire : réponses enregistrées et transmises à l'équipe", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb(base());
    const out = await saveClientFeedback(db, { token: TOKEN, answers: { global: 5, animation: 4, organisation: 5, ambiance: 5, app: 3, recommend: "oui", again: "peut-etre", liked: "Le karaoké", quote: true, intrus: "x" } });
    assert.equal(out.ok, true);
    const row = db.tables.event_client_feedback[0];
    assert.equal(row.answers.global, 5);
    assert.equal(row.answers.intrus, undefined);
    assert.ok(row.answered_at);
    assert.match(seen.mails[0].htmlContent, /Le karaoké/);
    assert.deepEqual(seen.listed, []);
  });
});

test("questionnaire du commanditaire : note globale obligatoire, soirée passée", async () => {
  assert.match((await saveClientFeedback(fakeDb(base()), { token: TOKEN, answers: {} })).error, /note globale/);
  const future = base({ events: [{ id: PRIV, title: "F", event_date: "2099-01-01T19:00:00Z", visibility: "private" }] });
  assert.match((await saveClientFeedback(fakeDb(future), { token: TOKEN, answers: { global: 5 } })).error, /pas encore eu lieu/);
});

test("commanditaire : inscrit aux soirées seulement avec la case et un email", async () => {
  await withBrevo(async (seen) => {
    await saveClientFeedback(fakeDb(base()), { token: TOKEN, answers: { global: 5 }, email: "boss@x.fr", newsletter: false });
    assert.deepEqual(seen.listed, []);
    await saveClientFeedback(fakeDb(base()), { token: TOKEN, answers: { global: 5 }, email: "boss@x.fr", newsletter: true });
    assert.deepEqual(seen.listed, ["boss@x.fr"]);
  });
});

test("lien du commanditaire : créé une fois, puis réutilisé", async () => {
  const db = fakeDb(base({ event_client_feedback: [] }));
  const first = await clientLink(db, PRIV);
  assert.match(first.token, /^[0-9a-f]{24}$/);
  assert.equal((await clientLink(db, PRIV)).token, first.token);
});

test("participant : question sur les soirées reposée seulement sans accord", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb(base());
    assert.equal((await rateEvent(db, { registrationId: REG, rating: 5 })).askNewsletter, true);
    assert.deepEqual(seen.listed, []);
    assert.equal((await rateEvent(db, { registrationId: REG, newsletter: true })).askNewsletter, false);
    assert.deepEqual(seen.listed, ["ana@x.fr"]);
  });
});

test("participant d'une soirée publique : question non posée", async () => {
  const db = fakeDb(base({ events: [{ id: PRIV, title: "A", event_date: "2026-12-01T19:00:00Z", visibility: "public" }] }));
  assert.equal((await rateEvent(db, { registrationId: REG, rating: 5 })).askNewsletter, false);
});
