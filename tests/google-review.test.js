import test from "node:test";
import assert from "node:assert/strict";
import { buildThanksEmail } from "../api/_email.js";
import { rateEvent } from "../api/_ratings.js";
import { fakeDb } from "./helpers/fake-db.js";

const REVIEW_LINK = "https://g.page/r/CQoIqirTJtVGEBM/review";
const reveillon = { id: "22222222-2222-2222-2222-222222222222", title: "Réveillon 2026/7", event_date: "2026-12-31T18:30:00Z", visibility: "public" };
const mail = (over) => buildThanksEmail({ event: reveillon, recipientName: "Ana", recipientEmail: "ana@x.fr", ...over });

test("remerciement : lien d'avis Google pour les inscrits et les contacts laissés sur place", () => {
  for (const m of [mail({ registrationId: "r1" }), mail({ fromContact: true })]) {
    assert.ok(m.html.includes(REVIEW_LINK));
    assert.ok(m.text.includes(REVIEW_LINK));
  }
});

// Règle Google : ne pas réserver la demande d'avis aux personnes satisfaites, ni offrir de contrepartie
test("remerciement : avis demandé à tous, satisfaits ou non", () => {
  const m = mail({ registrationId: "r1" });
  for (const part of [m.html, m.text]) {
    assert.doesNotMatch(part, /t'a plu/i);
    assert.match(part, /avis sincère, positif ou non/);
  }
});

test("page de note : même lien Google renvoyé quelle que soit la note", async () => {
  const regId = "33333333-3333-3333-3333-333333333333";
  for (const rating of [1, 5]) {
    const db = fakeDb({
      events: [{ ...reveillon, event_date: "2026-12-01T18:30:00Z" }],
      registrations: [{ id: regId, event_id: reveillon.id, user_id: null, guest_name: "Ana", guest_email: "ana@x.fr" }]
    });
    assert.equal((await rateEvent(db, { registrationId: regId, rating })).googleUrl, REVIEW_LINK);
  }
});
