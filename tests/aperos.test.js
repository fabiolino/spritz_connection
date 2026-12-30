import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";
import { APERO, aperoDays, voucherPayment } from "../src/lib/aperoLatteria.js";
import { aperoInfo, bookApero, cancelVoucher, confirmVoucher, listVouchers, readVoucher, saveAperoSettings } from "../api/_aperos.js";

const NOW = new Date("2027-01-04T10:00:00Z"); // lundi
const guest = { guestName: "Giulia Rossi", guestEmail: "giulia@example.com", guestPhone: "06 12 34 56 78" };

// La base attribue id, lien du lieu et numéro (vérifié sur Postgres) : on l'imite ici
function setup({ open = "oui", link = "" } = {}) {
  const db = fakeDb({
    app_settings: [{ key: "apero_latteria_open", value: open }, { key: "apero_latteria_lien", value: link }],
    events: [{ venue_id: APERO.venueId, event_date: "2027-01-07T18:00:00+00:00" }],
    venues: [{ id: APERO.venueId, name: "La Latteria", contact_email: "lieu@example.com", notify_cc: null }],
    apero_vouchers: []
  });
  const from = db.from.bind(db);
  db.from = (name) => {
    const q = from(name);
    if (name === "apero_vouchers") {
      const insert = q.insert;
      q.insert = (row) => {
        const seq = db.tables.apero_vouchers.filter((v) => v.apero_date === row.apero_date).length + 1;
        const [y, m, d] = row.apero_date.split("-");
        return insert({ id: randomUUID(), venue_key: randomUUID(), seq, number: `LAT-${d}${m}${y.slice(2)}/0${seq}`, ...row });
      };
    }
    return q;
  };
  return db;
}

test("jours proposés : jeudis et vendredis, sans les soirées Spritz ni les jours fermés", () => {
  const days = aperoDays({ today: "2026-12-30", hour: 12, busy: ["2027-01-07"] });
  assert.deepEqual(days.slice(0, 3), ["2027-01-08", "2027-01-14", "2027-01-15"]);
  assert.equal(aperoDays({ today: "2027-01-08", hour: 17 })[0], "2027-01-08");
  assert.equal(aperoDays({ today: "2027-01-08", hour: 18 })[0], "2027-01-14");
});

test("fermé : rien à voir, rien à réserver", async () => {
  const db = setup({ open: "non" });
  assert.deepEqual(await aperoInfo(db, NOW), { status: 200, open: false });
  assert.equal((await bookApero(db, { ...guest, people: 1, day: "2027-01-08" }, NOW)).status, 403);
  assert.equal(db.tables.apero_vouchers.length, 0);
});

test("voucher pour 3 : 75 € à encaisser, envoyé au client et à La Latteria", () => withBrevo(async (seen) => {
  const db = setup();
  const r = await bookApero(db, { ...guest, people: 3, day: "2027-01-08" }, NOW);
  assert.equal(r.status, 200);
  assert.equal(seen.mails.length, 2);
  const client = seen.mails.find((m) => m.to[0].email === "giulia@example.com");
  const venue = seen.mails.find((m) => m.to[0].email === "lieu@example.com");
  for (const m of [client, venue]) {
    assert.match(m.subject, /LAT-080127\/01.*3 personnes/);
    for (const body of [m.htmlContent, m.textContent]) {
      assert.match(body, /Pour 3 personnes/);
      assert.match(body, /À encaisser sur place : 75\s€/);
      assert.match(body, /3 × 25\s€/);
    }
  }
  const v = db.tables.apero_vouchers[0];
  assert.ok(venue.htmlContent.includes(v.venue_key));
  assert.ok(!JSON.stringify(client).includes(v.venue_key), "le lien de La Latteria ne va jamais au client");
  assert.ok(!JSON.stringify(await readVoucher(db, { id: r.id })).includes(v.venue_key));
  assert.ok(!JSON.stringify(await listVouchers(db)).includes(v.venue_key));
  assert.ok(v.client_email_sent_at && v.venue_email_sent_at);
}));

test("refuse une soirée Spritz, un autre jour, un nombre invalide", async () => {
  const db = setup();
  for (const bad of [{ day: "2027-01-07" }, { day: "2027-01-09" }, { people: 0 }, { people: 11 }, { people: 1.5 }]) {
    assert.equal((await bookApero(db, { ...guest, people: 2, day: "2027-01-08", ...bad }, NOW)).status, 400);
  }
});

test("lien : jamais « déjà payé » avant la confirmation de La Latteria", () => withBrevo(async () => {
  const db = setup({ link: "https://pay.example.com/x" });
  const { id } = await bookApero(db, { ...guest, people: 2, day: "2027-01-08", payMethod: "lien" }, NOW);
  const v = db.tables.apero_vouchers[0];
  assert.equal(voucherPayment(v).state, "link");
  assert.match(voucherPayment(v).note, /encaisser 50\s€ sur place/);
  assert.equal((await confirmVoucher(db, { id, key: randomUUID(), paid: true })).status, 403);
  assert.equal((await confirmVoucher(db, { id, paid: true })).status, 403);
  assert.equal(v.paid_at ?? null, null);
  await confirmVoucher(db, { id, key: v.venue_key, paid: true });
  assert.equal(voucherPayment(v).title, "Déjà payé : 50\u00a0€");
  await confirmVoucher(db, { id, key: v.venue_key, arrived: 1 });
  assert.equal(v.arrived_people, 1);
  assert.ok(v.paid_at, "confirmer l'arrivée ne touche pas au paiement");
  assert.equal((await cancelVoucher(db, { id }, NOW)).status, 409);
}));

test("sans lien enregistré, le paiement est sur place", () => withBrevo(async () => {
  const db = setup();
  await bookApero(db, { ...guest, people: 1, day: "2027-01-08", payMethod: "lien" }, NOW);
  assert.equal(db.tables.apero_vouchers[0].pay_method, "place");
}));

test("annulation : La Latteria est prévenue une fois, et plus le jour même", () => withBrevo(async (seen) => {
  const db = setup();
  const { id } = await bookApero(db, { ...guest, people: 3, day: "2027-01-08" }, NOW);
  assert.equal((await cancelVoucher(db, { id }, new Date("2027-01-08T09:00:00Z"))).status, 409);
  seen.mails.length = 0;
  const r = await cancelVoucher(db, { id }, NOW);
  assert.ok(r.voucher.cancelled_at);
  await cancelVoucher(db, { id }, NOW);
  assert.equal(seen.mails.length, 1);
  assert.match(seen.mails[0].subject, /^ANNULÉ/);
  assert.match(seen.mails[0].htmlContent, /Rien à encaisser/);
}));

test("le nom du client est échappé dans les emails", () => withBrevo(async (seen) => {
  await bookApero(setup(), { ...guest, guestName: "<img src=x>", people: 1, day: "2027-01-08" }, NOW);
  assert.ok(seen.mails.every((m) => !m.htmlContent.includes("<img src=x>")));
}));

test("lien de paiement : https seulement", async () => {
  const db = setup();
  assert.equal((await saveAperoSettings(db, { payLink: "javascript:alert(1)" })).status, 400);
  assert.equal((await saveAperoSettings(db, { payLink: "https://pay.example.com/a", open: false })).status, 200);
});
