import test from "node:test";
import assert from "node:assert/strict";
import { confirmExternalPayment } from "../api/_registration.js";

// Faux client Supabase : une seule inscription en mémoire, un seul compteur de places
function fakeDb(reg, event = { seats: 10, taken: 10 }) {
  const calls = { addTaken: [] };
  const db = {
    calls,
    reg: { ...reg },
    event: { ...event },
    rpc(name, args) {
      if (name === "add_taken") {
        calls.addTaken.push(args.p_delta);
        db.event.taken += args.p_delta;
      }
      return Promise.resolve({ error: null });
    },
    from(table) {
      const filters = [];
      let patch = null;
      const q = {
        select() { return q; },
        update(p) { patch = p; return q; },
        eq(k, v) { filters.push((r) => r[k] === v); return q; },
        is(k, v) { filters.push((r) => (r[k] ?? null) === v); return q; },
        not(k, op, v) { filters.push((r) => (r[k] ?? null) !== v); return q; },
        maybeSingle() {
          const row = table === "events" ? db.event : db.reg;
          return Promise.resolve({ data: { ...row }, error: null });
        },
        then(resolve) {
          const ok = filters.every((f) => f(db.reg));
          if (ok && patch) Object.assign(db.reg, patch);
          resolve({ data: ok ? [{ id: db.reg.id }] : [], error: null });
        }
      };
      return q;
    }
  };
  return db;
}

test("paiement d'une réservation encore active : payée, places non recomptées", async () => {
  const db = fakeDb({ id: "r1", event_id: "e1", quantity: 2, paid: false, external: true, reservation_expired_at: null });
  const out = await confirmExternalPayment(db, "r1");
  assert.equal(out.changed, true);
  assert.equal(out.revived, false);
  assert.equal(db.reg.paid, true);
  assert.deepEqual(db.calls.addTaken, []);
});

test("paiement arrivé après expiration : accepté, réservation rétablie, places recomptées même si complet", async () => {
  const db = fakeDb(
    { id: "r2", event_id: "e1", quantity: 2, paid: false, external: true, reservation_expired_at: "2026-12-19T10:00:00Z" },
    { seats: 10, taken: 9 }
  );
  const out = await confirmExternalPayment(db, "r2");
  assert.equal(out.changed, true);
  assert.equal(out.revived, true);
  assert.equal(out.overbooked, true);
  assert.equal(db.reg.paid, true);
  assert.equal(db.reg.reservation_expired_at, null);
  assert.deepEqual(db.calls.addTaken, [2]);
});

test("paiement déjà confirmé : rien ne change, aucune place comptée deux fois", async () => {
  const db = fakeDb({ id: "r3", event_id: "e1", quantity: 1, paid: true, external: true, reservation_expired_at: null });
  const out = await confirmExternalPayment(db, "r3");
  assert.equal(out.changed, false);
  assert.deepEqual(db.calls.addTaken, []);
});
