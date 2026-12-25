import test from "node:test";
import assert from "node:assert/strict";
import { privateOnlyEmails, optIn, optInFromRegistration } from "../api/_newsletter.js";
import { unsubscribe } from "../api/_brevo.js";
import { saveEventContact } from "../api/_contacts.js";
import { sendRegistrationEmail, buildTicketEmail, buildThanksEmail, buildReminderEmail, buildDayOfEmail } from "../api/_email.js";
import { groupPayload, emptyGroup } from "../src/lib/groupPayload.js";
import { isInviteUrl } from "../src/lib/invite.js";

// Petite base en mémoire : filtres, insertions et mises à jour réellement appliqués
function fakeDb(tables = {}, { broken = [] } = {}) {
  const db = {
    tables,
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
    from(name) {
      const rows = (tables[name] ||= []);
      const filters = [];
      let op = "select";
      let patch = null;
      let conflict = "email";
      const run = () => {
        if (broken.includes(name)) return { data: null, error: { message: `table ${name} indisponible` } };
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (op === "insert") rows.push(...[].concat(patch));
        if (op === "upsert") {
          for (const row of [].concat(patch)) {
            const old = rows.find((r) => r[conflict] === row[conflict]);
            old ? Object.assign(old, row) : rows.push({ ...row });
          }
        }
        if (op === "update") hit.forEach((r) => Object.assign(r, patch));
        if (op === "delete") tables[name] = rows.filter((r) => !hit.includes(r));
        return { data: hit, count: hit.length, error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        insert: (p) => ((op = "insert"), (patch = p), q),
        update: (p) => ((op = "update"), (patch = p), q),
        upsert: (p, o) => ((op = "upsert"), (patch = p), (conflict = o?.onConflict || conflict), q),
        delete: () => ((op = "delete"), q),
        eq: (k, v) => (filters.push((r) => r[k] === v), q),
        in: (k, v) => (filters.push((r) => v.includes(r[k])), q),
        is: (k, v) => (filters.push((r) => (r[k] ?? null) === v), q),
        maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] || null }; },
        then: (ok, ko) => Promise.resolve(run()).then(ok, ko)
      };
      return q;
    }
  };
  return db;
}

// Remplace Brevo : retient les contacts ajoutés à la liste et les emails envoyés
async function withBrevo(fn) {
  const saved = { fetch: globalThis.fetch, key: process.env.BREVO_API_KEY, list: process.env.BREVO_LIST_ID };
  process.env.BREVO_API_KEY = "test";
  process.env.BREVO_LIST_ID = "7";
  const seen = { listed: [], mails: [] };
  globalThis.fetch = async (url, o) => {
    const body = JSON.parse(o.body);
    if (String(url).endsWith("/contacts")) seen.listed.push(body.email);
    if (String(url).endsWith("/smtp/email")) seen.mails.push(body);
    return new Response("{}", { status: 200 });
  };
  try {
    await fn(seen);
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [k, v] of [["BREVO_API_KEY", saved.key], ["BREVO_LIST_ID", saved.list]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

const PRIV = "11111111-1111-1111-1111-111111111111";
const PUB = "22222222-2222-2222-2222-222222222222";
const events = () => [
  { id: PRIV, title: "Fête Dupont", event_date: "2027-02-01T19:00:00Z", visibility: "private", approved: true },
  { id: PUB, title: "Aperitivo", event_date: "2027-02-02T19:00:00Z", visibility: "public", approved: true }
];
const guest = (over = {}) => ({ id: "u1", email: "Ana@x.fr", name: "Ana", created_at: "2027-01-10T10:00:00Z", ...over });
const invite = { event_id: PRIV, invited_user_id: "u1", created_at: "2027-01-10T10:02:00Z" };

test("invité seulement à une soirée privée : exclu des envois", async () => {
  const db = fakeDb({ events: events(), profiles: [guest()], event_invites: [invite] });
  assert.deepEqual([...(await privateOnlyEmails(db))], ["ana@x.fr"]);
});

test("inscrit à la main sur une soirée privée, sans compte : exclu des envois", async () => {
  const db = fakeDb({ events: events(), registrations: [{ event_id: PRIV, user_id: null, guest_email: "Bob@x.fr", created_at: "2027-01-10T10:00:00Z" }] });
  assert.deepEqual([...(await privateOnlyEmails(db))], ["bob@x.fr"]);
});

test("invité qui a coché la case : reste destinataire", async () => {
  const db = fakeDb({ events: events(), profiles: [guest()], event_invites: [invite], newsletter_consents: [{ email: "ana@x.fr" }] });
  assert.equal((await privateOnlyEmails(db)).size, 0);
});

test("invité aussi inscrit à une soirée publique : reste destinataire", async () => {
  const db = fakeDb({ events: events(), profiles: [guest()], event_invites: [invite], registrations: [{ event_id: PUB, user_id: "u1", guest_email: null, created_at: "2027-01-12T10:00:00Z" }] });
  assert.equal((await privateOnlyEmails(db)).size, 0);
});

test("email laissé lors d'une soirée publique : reste destinataire", async () => {
  const db = fakeDb({ events: events(), profiles: [guest()], event_invites: [invite], event_contacts: [{ event_id: PUB, email: "ana@x.fr" }] });
  assert.equal((await privateOnlyEmails(db)).size, 0);
});

test("compte créé bien avant l'invitation : reste destinataire", async () => {
  const db = fakeDb({ events: events(), profiles: [guest({ created_at: "2026-11-01T10:00:00Z" })], event_invites: [invite] });
  assert.equal((await privateOnlyEmails(db)).size, 0);
});

test("lecture des accords impossible : erreur, jamais d'envoi par défaut", async () => {
  const db = fakeDb({ events: events(), profiles: [guest()], event_invites: [invite] }, { broken: ["newsletter_consents"] });
  await assert.rejects(privateOnlyEmails(db));
});

test("case cochée : accord enregistré, ancienne désinscription levée, ajout à la liste", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({ newsletter_optouts: [{ email: "ana@x.fr" }] });
    await optIn(db, { email: " Ana@x.fr ", name: "Ana", source: "inscription", eventId: PRIV });
    assert.equal(db.tables.newsletter_consents[0].email, "ana@x.fr");
    assert.equal(db.tables.newsletter_consents[0].event_id, PRIV);
    assert.deepEqual(db.tables.newsletter_optouts, []);
    assert.deepEqual(seen.listed, ["ana@x.fr"]);
  });
});

test("désinscription : l'accord est retiré", async () => {
  const db = fakeDb({ newsletter_consents: [{ email: "ana@x.fr" }] });
  await unsubscribe(db, "Ana@x.fr");
  assert.deepEqual(db.tables.newsletter_consents, []);
  assert.equal(db.tables.newsletter_optouts[0].email, "ana@x.fr");
});

test("accord impossible à enregistrer : pas d'ajout à la liste, pas d'erreur pour l'inscription", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({}, { broken: ["newsletter_consents"] });
    assert.equal(await optIn(db, { email: "ana@x.fr", source: "inscription" }), false);
    assert.deepEqual(seen.listed, []);
  });
});

test("inscription : seule une case réellement cochée vaut accord", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({ profiles: [guest()] });
    const reg = { id: "r1", event_id: PRIV, user_id: "u1", guest_email: null };
    await optInFromRegistration(db, {}, reg);
    await optInFromRegistration(db, { newsletter: "non" }, reg);
    assert.deepEqual(seen.listed, []);
    await optInFromRegistration(db, { newsletter: true }, reg);
    assert.deepEqual(seen.listed, ["ana@x.fr"]);
  });
});

const ticketDb = (eventId) =>
  fakeDb({ events: events(), profiles: [guest()], registrations: [{ id: "r1", event_id: eventId, user_id: "u1", paid: true, amount: 0, ticket_code: "ABC234", confirmation_sent_at: null }] });

test("billet d'une soirée privée : envoyé, sans ajout à la liste", async () => {
  await withBrevo(async (seen) => {
    assert.equal(await sendRegistrationEmail(ticketDb(PRIV), "r1", { force: true }), true);
    assert.equal(seen.mails.length, 1);
    assert.deepEqual(seen.listed, []);
  });
});

test("billet d'une soirée publique : ajout à la liste inchangé", async () => {
  await withBrevo(async (seen) => {
    await sendRegistrationEmail(ticketDb(PUB), "r1", { force: true });
    assert.deepEqual(seen.listed, ["ana@x.fr"]);
  });
});

test("photos d'une soirée privée : accès sans accepter les invitations", async () => {
  await withBrevo(async (seen) => {
    const db = fakeDb({ events: events() });
    const body = { eventId: PRIV, name: "Ana", email: "ana@x.fr", consent: false };
    assert.equal((await saveEventContact(db, body)).ok, true);
    assert.deepEqual(seen.listed, []);
    assert.equal((await saveEventContact(db, { ...body, consent: true })).ok, true);
    assert.deepEqual(seen.listed, ["ana@x.fr"]);
    assert.equal(db.tables.newsletter_consents.length, 1);
  });
});

test("photos d'une soirée publique : l'accord reste demandé", async () => {
  const out = await saveEventContact(fakeDb({ events: events() }), { eventId: PUB, name: "Ana", email: "ana@x.fr", consent: false });
  assert.match(out.error, /case/);
});

test("emails d'une soirée privée : aucune promotion ni invitation à partager", () => {
  const [event, next] = events();
  const reg = { id: "r1", ticket_code: "ABC234", amount: 0, paid: true };
  const base = { reg, event, recipientName: "Ana", recipientEmail: "ana@x.fr" };
  const mails = [
    buildTicketEmail({ ...base, newAccount: true }),
    buildReminderEmail(base),
    buildDayOfEmail(base),
    buildThanksEmail({ ...base, nextEvents: [next], nextSameType: next, registrationId: "r1" })
  ];
  for (const m of mails) {
    for (const part of [m.html, m.text]) {
      assert.doesNotMatch(part, /prochaines soirées|prochains événements|tous nos événements|programmation|tes amis|Aperitivo|wa\.me\/\?text/i);
    }
  }
});

test("emails d'une soirée publique : promotion conservée", () => {
  const [, event] = events();
  const m = buildTicketEmail({ reg: { id: "r1", ticket_code: "ABC234", amount: 0, paid: true }, event, recipientEmail: "ana@x.fr" });
  assert.match(m.html, /prochaines soirées/);
});

test("formulaire : case décochée au départ, choix transmis", () => {
  assert.equal(groupPayload(emptyGroup(), { id: "u1" }).newsletter, false);
  assert.equal(groupPayload({ ...emptyGroup(), newsletter: true }, { id: "u1" }).newsletter, true);
});

test("arrivée par un lien d'invitation, directe ou pendant la connexion", () => {
  assert.equal(isInviteUrl(`https://a.fr/event/${PRIV}?invite=abc`), true);
  assert.equal(isInviteUrl(`https://a.fr/login?next=${encodeURIComponent(`/event/${PRIV}?invite=abc`)}`), true);
  assert.equal(isInviteUrl(`https://a.fr/event/${PUB}?ref=abc`), false);
});
