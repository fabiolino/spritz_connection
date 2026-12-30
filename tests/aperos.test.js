import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fakeDb, withBrevo } from "./helpers/fake-db.js";
import { APERO, voucherPayment } from "../src/lib/aperoLatteria.js";
import { aperoInfo, bookApero, cancelVoucher, confirmVoucher, listVouchers, readVoucher, saveAperoSettings } from "../api/_aperos.js";

const NOW = new Date("2027-01-04T10:00:00Z");
const guest = { guestName: "Giulia Rossi", guestEmail: "giulia@example.com", guestPhone: "06 12 34 56 78" };

// La base attribue id, lien du lieu et numéro (vérifié sur Postgres) : on l'imite ici
function setup({ open = "oui", link = "" } = {}) {
  const db = fakeDb({
    app_settings: [{ key: "apero_latteria_open", value: open }, { key: "apero_latteria_lien", value: link }],
    venues: [{ id: APERO.venueId, name: "La Latteria", contact_email: "lieu@example.com", notify_cc: null }],
    apero_vouchers: []
  });
  const from = db.from.bind(db);
  db.from = (name) => {
    const q = from(name);
    if (name === "apero_vouchers") {
      const insert = q.insert;
      q.insert = (row) => {
        const seq = db.tables.apero_vouchers.length + 1;
        return insert({ id: randomUUID(), venue_key: randomUUID(), seq, number: `LAT-2027/0${seq}`, expires_on: "2028-01-04", created_at: NOW.toISOString(), ...row });
      };
    }
    return q;
  };
  return db;
}

test("fermé : rien à voir, rien à réserver", async () => {
  const db = setup({ open: "non" });
  assert.deepEqual(await aperoInfo(db), { status: 200, open: false });
  assert.equal((await bookApero(db, { ...guest, people: 1 }, NOW)).status, 403);
  assert.equal(db.tables.apero_vouchers.length, 0);
});

test("voucher pour 3 : 75 € à encaisser, envoyé au client et à La Latteria", () => withBrevo(async (seen) => {
  const db = setup();
  const r = await bookApero(db, { ...guest, people: 3 }, NOW);
  assert.equal(r.status, 200);
  assert.equal(seen.mails.length, 2);
  const client = seen.mails.find((m) => m.to[0].email === "giulia@example.com");
  const venue = seen.mails.find((m) => m.to[0].email === "lieu@example.com");
  for (const m of [client, venue]) {
    assert.match(m.subject, /LAT-2027\/01.*3 personnes/);
    for (const body of [m.htmlContent, m.textContent]) {
      assert.match(body, /Pour 3 personnes/);
      assert.match(body, /À encaisser sur place : 75\s€/);
      assert.match(body, /3 × 25\s€/);
      assert.match(body, /Valable jusqu'au 4 janvier 2028/);
    }
  }
  const v = db.tables.apero_vouchers[0];
  assert.ok(venue.htmlContent.includes(v.venue_key));
  assert.ok(!JSON.stringify(client).includes(v.venue_key), "le lien de La Latteria ne va jamais au client");
  assert.ok(!JSON.stringify(await readVoucher(db, { id: r.id })).includes(v.venue_key));
  assert.ok(!JSON.stringify(await listVouchers(db)).includes(v.venue_key));
  assert.ok(v.client_email_sent_at && v.venue_email_sent_at);
}));

test("refuse un nombre invalide", async () => {
  const db = setup();
  for (const bad of [{ people: 0 }, { people: 11 }, { people: 1.5 }]) {
    assert.equal((await bookApero(db, { ...guest, people: 2, ...bad }, NOW)).status, 400);
  }
});

test("lien : jamais « déjà payé » avant la confirmation de La Latteria", () => withBrevo(async () => {
  const db = setup({ link: "https://pay.example.com/x" });
  const { id } = await bookApero(db, { ...guest, people: 2, payMethod: "lien" }, NOW);
  const v = db.tables.apero_vouchers[0];
  assert.equal(voucherPayment(v, "2027-01-08").state, "link");
  assert.match(voucherPayment(v, "2027-01-08").note, /encaisser 50\s€ sur place/);
  assert.equal((await confirmVoucher(db, { id, key: randomUUID(), paid: true })).status, 403);
  assert.equal((await confirmVoucher(db, { id, paid: true })).status, 403);
  assert.equal(v.paid_at ?? null, null);
  await confirmVoucher(db, { id, key: v.venue_key, paid: true });
  assert.equal(voucherPayment(v, "2027-01-08").title, "Déjà payé : 50\u00a0€");
  await confirmVoucher(db, { id, key: v.venue_key, arrived: 1 }, NOW);
  assert.equal(v.arrived_people, 1);
  assert.ok(v.paid_at, "confirmer l'arrivée ne touche pas au paiement");
  assert.equal((await cancelVoucher(db, { id }, NOW)).status, 409);
}));

test("sans lien enregistré, le paiement est sur place", () => withBrevo(async () => {
  const db = setup();
  await bookApero(db, { ...guest, people: 1, payMethod: "lien" }, NOW);
  assert.equal(db.tables.apero_vouchers[0].pay_method, "place");
}));

test("annulation : La Latteria est prévenue une seule fois", () => withBrevo(async (seen) => {
  const db = setup();
  const { id } = await bookApero(db, { ...guest, people: 3 }, NOW);
  seen.mails.length = 0;
  const r = await cancelVoucher(db, { id }, NOW);
  assert.ok(r.voucher.cancelled_at);
  await cancelVoucher(db, { id }, NOW);
  assert.equal(seen.mails.length, 1);
  assert.match(seen.mails[0].subject, /^ANNULÉ/);
  assert.match(seen.mails[0].htmlContent, /Rien à encaisser/);
}));

test("le nom du client est échappé dans les emails", () => withBrevo(async (seen) => {
  await bookApero(setup(), { ...guest, guestName: "<img src=x>", people: 1 }, NOW);
  assert.ok(seen.mails.every((m) => !m.htmlContent.includes("<img src=x>")));
}));

test("lien de paiement : https seulement", async () => {
  const db = setup();
  assert.equal((await saveAperoSettings(db, { payLink: "javascript:alert(1)" })).status, 400);
  assert.equal((await saveAperoSettings(db, { payLink: "https://pay.example.com/a", open: false })).status, 200);
});

test("un voucher ne sert qu'une fois, et plus après un an", () => withBrevo(async () => {
  const db = setup();
  const { id } = await bookApero(db, { ...guest, people: 3 }, NOW);
  const v = db.tables.apero_vouchers[0];
  assert.equal(voucherPayment(v, "2028-01-04").state, "due", "valable le dernier jour");
  assert.equal(voucherPayment(v, "2028-01-05").state, "expired");
  assert.equal((await confirmVoucher(db, { id, key: v.venue_key, arrived: 3 }, new Date("2028-01-05T18:00:00Z"))).status, 409);
  await confirmVoucher(db, { id, key: v.venue_key, arrived: 3 }, new Date("2027-01-08T18:00:00Z"));
  assert.equal(voucherPayment(v, "2027-01-15").title, "Déjà utilisé le 8 janvier 2027");
  await confirmVoucher(db, { id, key: v.venue_key, arrived: 2 }, new Date("2027-01-15T18:00:00Z"));
  assert.equal(v.arrived_at, "2027-01-08T18:00:00.000Z", "corriger le nombre garde la date d'arrivée");
  assert.equal((await cancelVoucher(db, { id }, NOW)).status, 409);
}));

test("formulaire envoyé deux fois : un seul voucher, puis un autre possible", () => withBrevo(async () => {
  const db = setup();
  await bookApero(db, { ...guest, people: 1 }, NOW);
  assert.equal((await bookApero(db, { ...guest, people: 1 }, NOW)).status, 409);
  assert.equal((await bookApero(db, { ...guest, people: 1 }, new Date(NOW.getTime() + 180000))).status, 200);
}));

test("cadeau : payé d'avance par le lien, valable et envoyé seulement après confirmation", () => withBrevo(async (seen) => {
  const gift = { ...guest, people: 3, gift: true, recipientName: "Marc", message: "Bon anniversaire", payMethod: "place" };
  assert.equal((await bookApero(setup(), gift, NOW)).status, 400, "impossible sans lien de paiement");
  const db = setup({ link: "https://pay.example.com/x" });
  assert.equal((await bookApero(db, { ...gift, recipientName: " " }, NOW)).status, 400);
  const { id } = await bookApero(db, gift, NOW);
  const v = db.tables.apero_vouchers[0];
  assert.equal(v.pay_method, "lien");
  assert.equal(voucherPayment(v, "2027-01-08").state, "gift");
  assert.equal((await readVoucher(db, { id })).payLink, "https://pay.example.com/x");
  assert.equal(seen.mails.length, 2);
  assert.ok(seen.mails.every((m) => /en attente de paiement : 75\s€/.test(m.htmlContent) && m.htmlContent.includes("Marc, de la part de Giulia Rossi")));
  assert.equal((await confirmVoucher(db, { id, key: v.venue_key, arrived: 3 }, NOW)).status, 409, "pas d'entrée avant paiement");

  seen.mails.length = 0;
  for (const paid of [true, false, true]) await confirmVoucher(db, { id, key: v.venue_key, paid }, NOW);
  assert.equal(seen.mails.length, 1, "« cadeau prêt » envoyé une seule fois");
  assert.equal(seen.mails[0].to[0].email, "giulia@example.com");
  assert.match(seen.mails[0].htmlContent, /Déjà payé : 75\s€/);
  assert.ok(!seen.mails[0].htmlContent.includes(v.venue_key));
  assert.equal((await confirmVoucher(db, { id, key: v.venue_key, arrived: 3 }, NOW)).status, 200);
}));

test("voucher pour soi : confirmer le paiement n'envoie pas d'email cadeau", () => withBrevo(async (seen) => {
  const db = setup();
  const { id } = await bookApero(db, { ...guest, people: 1 }, NOW);
  seen.mails.length = 0;
  await confirmVoucher(db, { id, key: db.tables.apero_vouchers[0].venue_key, paid: true }, NOW);
  assert.equal(seen.mails.length, 0);
}));
