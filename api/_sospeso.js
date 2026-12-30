// Lo Spritz Sospeso (pas une fonction serverless : le "_" l'exclut).
//
//   - on offre une place à un inconnu, en réservant ou depuis la page /sospeso ;
//   - l'argent va sur le compte SumUp DU LIEU, jamais sur celui de Spritz Connection : une place
//     n'est donc proposée que dans un lieu qui a son propre compte (venues.sumup_account) ;
//   - les places appartiennent au lieu, pas à une date : celles que personne n'a prises
//     restent disponibles pour la soirée suivante, sans rien à reporter ;
//   - la valeur payée est gardée sur chaque place (sospesi.value) : d'autres soirées du lieu,
//     à un autre prix, pourront avoir leurs propres places sans se mélanger à celles-ci ;
//   - la première personne qui demande la place l'obtient, une seule fois par personne ;
//   - un déclencheur en base passe les places à « payées » avec l'inscription qui les contient,
//     et remet une place à disposition si l'inscription de l'invité est annulée avant la soirée.
//
// Tout est fermé tant que l'admin n'a pas ouvert la fonction (app_settings, clé sospeso_open).

import { randomUUID } from "node:crypto";
import { sendViaBrevo, sendRegistrationEmail } from "./_email.js";
import { notifyEmail } from "./_notify.js";
import { notifyWaitlist } from "./_waitlist.js";
import { optInFromRegistration } from "./_newsletter.js";
import {
  addTaken, insertOptions, insertRegistration, isFormulaEvent, loadEventOptions,
  readGuest, readHeardFrom, readPhone, resolveReferrer, seatsError, sumupCredentials
} from "./_registration.js";
import {
  SOSPESO_FIRST_DAY, SOSPESO_MESSAGE_MAX, SOSPESO_NAME, SOSPESO_PRICE, sospesoCount, sospesoOption
} from "../src/lib/sospeso.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOSED = { status: 400, error: "Lo Spritz Sospeso n'est pas encore ouvert." };

const appUrl = () => (process.env.PUBLIC_APP_URL || "https://spritz-connection.vercel.app").replace(/\/$/, "");
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const parisDay = (d) => new Date(d).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const clean = (v, max) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max) || null;
// 06 12…, +33 6 12… et 0033 6 12… désignent le même numéro
export const phoneKey = (v) => String(v || "").replace(/\D/g, "").slice(-9) || null;

export async function sospesoIsOpen(db) {
  const { data, error } = await db.from("app_settings").select("value").eq("key", "sospeso_open").maybeSingle();
  return !error && data?.value === "oui";
}
export async function setSospesoOpen(db, open) {
  const { error } = await db.from("app_settings").upsert({ key: "sospeso_open", value: open ? "oui" : "non" }, { onConflict: "key" });
  if (error) throw error;
}

// Peut-on laisser une place dans cette soirée ? Renvoie { venueId, account, option } ou null.
export async function sospesoVenue(db, event, options) {
  if (!event?.venue_id || event.venue_managed || event.sumup_link || !isFormulaEvent(event, options)) return null;
  const option = sospesoOption(options);
  if (!option) return null;
  const { data: venue } = await db.from("venues").select("sumup_account").eq("id", event.venue_id).maybeSingle();
  return venue?.sumup_account ? { venueId: event.venue_id, account: venue.sumup_account, option } : null;
}

// Prochaine soirée où une place offerte peut être prise (les soirées complètes sont sautées)
export async function nextSospesoEvent(db, now = new Date()) {
  const { data, error } = await db
    .from("events")
    .select("id, title, event_date, address, venue_id, venue_managed, sumup_link, is_free, price_member, price_nonmember, seats, taken, approved, visibility")
    .eq("approved", true)
    .gt("event_date", now.toISOString())
    .order("event_date", { ascending: true })
    .limit(40);
  if (error) throw error;
  for (const event of data || []) {
    if (event.visibility === "private" || parisDay(event.event_date) < SOSPESO_FIRST_DAY || seatsError(event, 1)) continue;
    const place = await sospesoVenue(db, event, await loadEventOptions(db, event.id));
    if (place) return { event, ...place };
  }
  return null;
}

async function freePlaces(db, venueId) {
  const { data, error } = await db
    .from("sospesi")
    .select("id")
    .eq("venue_id", venueId)
    .eq("paid", true)
    .eq("value", SOSPESO_PRICE) // une place ne vaut que pour les soirées à ce prix
    .is("taken_at", null)
    .is("refunded_at", null)
    .order("paid_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function sospesoStatus(db) {
  if (!(await sospesoIsOpen(db))) return { status: 200, open: false };
  const next = await nextSospesoEvent(db);
  if (!next) return { status: 200, open: true, available: 0, event: null };
  const { id, title, event_date, address } = next.event;
  return { status: 200, open: true, available: (await freePlaces(db, next.venueId)).length, venueId: next.venueId, event: { id, title, event_date, address }, label: next.option.label };
}

// ---------- Offrir ----------
export async function insertSospesi(db, { count, place, purchaseId, registrationId = null, name, email, message, signature }) {
  const text = clean(message, SOSPESO_MESSAGE_MAX);
  const signed = clean(signature, 40);
  const { error } = await db.from("sospesi").insert(
    Array.from({ length: count }, () => ({
      purchase_id: purchaseId,
      source_registration_id: registrationId,
      venue_id: place.venueId,
      sumup_account: place.account,
      value: SOSPESO_PRICE,
      giver_name: name || null,
      giver_email: email || null,
      signature: signed,
      message: text,
      // Rien de ce qui est écrit par un inconnu n'est montré avant d'avoir été relu
      message_status: text || signed ? "pending" : "ok"
    }))
  );
  if (error) throw error;
}

export async function buySospeso(db, body, user) {
  if (!(await sospesoIsOpen(db))) return CLOSED;
  const count = sospesoCount(body.count);
  if (!count) return { status: 400, error: "Choisis au moins une place à offrir." };
  const name = String(body.giverName || "").trim().slice(0, 80);
  const email = String(user?.email || body.giverEmail || "").trim().toLowerCase().slice(0, 120);
  if (!name) return { status: 400, error: "Indique ton prénom et ton nom." };
  if (!EMAIL.test(email)) return { status: 400, error: "L'adresse email ne semble pas valide." };
  if (body.accepted !== true) return { status: 400, error: "Accepte les conditions pour continuer." };
  const place = await nextSospesoEvent(db);
  if (!place) return { status: 400, error: "Aucune soirée ne permet d'offrir une place pour le moment." };
  const creds = sumupCredentials(place.account);
  if (!creds) return { status: 503, error: "Le paiement en ligne n'est pas encore disponible." };

  const purchaseId = randomUUID();
  await insertSospesi(db, { count, place, purchaseId, name, email, message: body.message, signature: body.signature });
  const undo = () => db.from("sospesi").delete().eq("purchase_id", purchaseId).eq("paid", false);
  let response;
  let data = {};
  try {
    response = await fetch("https://api.sumup.com/v0.1/checkouts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
      body: JSON.stringify({
        checkout_reference: purchaseId,
        amount: count * SOSPESO_PRICE,
        currency: "EUR",
        merchant_code: creds.merchantCode,
        description: `Spritz Connection : ${SOSPESO_NAME}${count > 1 ? ` (${count} places)` : ""}`,
        redirect_url: `${appUrl()}/sospeso?merci=${purchaseId}`,
        return_url: `${appUrl()}/api/sumup-webhook`,
        hosted_checkout: { enabled: true }
      })
    });
    data = await response.json().catch(() => ({}));
  } catch (e) {
    console.error("SumUp injoignable (sospeso):", e?.message);
  }
  if (!response?.ok || !data.hosted_checkout_url) {
    console.error("Erreur SumUp (sospeso):", data);
    await undo();
    return { status: 502, error: "Le paiement n'a pas pu démarrer. Réessaie dans un instant." };
  }
  const { error } = await db.from("sospesi").update({ sumup_checkout_id: data.id }).eq("purchase_id", purchaseId);
  if (error) throw error;
  return { status: 200, url: data.hosted_checkout_url };
}

// Paiement confirmé (webhook ou page de remerciement). Répétable sans risque.
export async function settleSospesi(db, purchaseId) {
  const { data: rows, error } = await db.from("sospesi").select("*").eq("purchase_id", purchaseId);
  if (error) return { retry: error.message };
  if (!rows?.length) return { ok: false };
  if (!rows[0].paid) {
    const creds = sumupCredentials(rows[0].sumup_account);
    if (!creds || !rows[0].sumup_checkout_id) return { retry: "compte ou paiement SumUp absent" };
    let checkout;
    try {
      const r = await fetch(`https://api.sumup.com/v0.1/checkouts/${encodeURIComponent(rows[0].sumup_checkout_id)}`, { headers: { Authorization: `Bearer ${creds.apiKey}` } });
      if (!r.ok) return { retry: "vérification SumUp refusée" };
      checkout = await r.json();
    } catch {
      return { retry: "SumUp injoignable" };
    }
    if (checkout.merchant_code && checkout.merchant_code !== creds.merchantCode) return { ok: false };
    if (checkout.status !== "PAID") return { ok: false, status: checkout.status };
    const { error: payError } = await db.from("sospesi").update({ paid: true, paid_at: new Date().toISOString() }).eq("purchase_id", purchaseId).eq("paid", false);
    if (payError) return { retry: payError.message };
  }
  if (!(await thankGiver(db, "purchase_id", purchaseId))) return { retry: "email non envoyé" };
  return { ok: true, count: rows.length };
}

export async function sospesoThanksPage(db, id) {
  if (!UUID.test(String(id || ""))) return { status: 404, error: "Paiement introuvable" };
  const r = await settleSospesi(db, id);
  return { status: 200, paid: !!r.ok || r.retry === "email non envoyé", failed: r.status === "FAILED" || r.status === "EXPIRED" };
}

const mail = (body) => `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:24px 12px;background:#ffffff;font-family:Helvetica,Arial,sans-serif;color:#062B49"><div style="max-width:520px;margin:0 auto;border:1px solid #E3E8ED;border-radius:18px;overflow:hidden"><div style="background:#062B49;color:#ffffff;padding:18px 22px;border-bottom:5px solid #F05A19;font-size:22px;font-weight:700">${SOSPESO_NAME}</div><div style="padding:20px 22px;font-size:15px;line-height:1.55">${body}</div></div></body></html>`;

// Remercie la personne qui offre et prévient l'équipe, une seule fois par paiement
export async function thankGiver(db, column, value) {
  const { data, error } = await db
    .from("sospesi")
    .update({ email_sent_at: new Date().toISOString() })
    .eq(column, value)
    .eq("paid", true)
    .is("email_sent_at", null)
    .select("*");
  if (error) return ["42P01", "PGRST205"].includes(error.code); // table pas encore créée : rien à envoyer
  if (!data?.length) return true;
  const first = data[0];
  const n = data.length;
  const places = n > 1 ? `${n} places` : "une place";
  const total = `${n * SOSPESO_PRICE} €`;
  if (first.giver_email) {
    const lines = [
      `Ciao${first.giver_name ? " " + first.giver_name.split(/\s+/)[0] : ""} !`,
      `Tu viens d'offrir ${places} à ${n > 1 ? "des personnes" : "une personne"} que tu ne connaîtras jamais (${total}). Grazie !`,
      `${n > 1 ? "Chacune donne" : "Elle donne"} droit à un buffet à volonté et un verre. Si personne ne ${n > 1 ? "les" : "la"} prend cette fois-ci, ${n > 1 ? "elles attendent" : "elle attend"} la soirée suivante.`,
      "Tu changes d'avis ? Réponds à ce message : tant que personne n'a pris la place, elle est remboursée."
    ];
    const sent = await sendViaBrevo({
      to: first.giver_email, toName: first.giver_name, subject: `Grazie ! Tu viens d'offrir ${places}`,
      html: mail(lines.map((l) => `<p style="margin:0 0 12px">${esc(l)}</p>`).join("")), text: lines.join("\n"), tag: "sospeso"
    });
    if (!sent.ok) {
      await db.from("sospesi").update({ email_sent_at: null }).eq(column, value);
      return false;
    }
  }
  const info = `${first.giver_name || "Quelqu'un"} <${first.giver_email || "sans email"}> a offert ${places} (${total}).${first.message_status === "pending" ? ` Mot à relire dans l'admin, rubrique Bons cadeaux : « ${first.message || "(sans mot)"} »${first.signature ? `, signé ${first.signature}` : ""}` : ""}`;
  await sendViaBrevo({ to: notifyEmail(), toName: "Spritz Connection", subject: `${SOSPESO_NAME} : ${places} de plus`, html: `<p>${esc(info)}</p>`, text: info, tag: "notif-sospeso" });
  return true;
}

// ---------- Prendre ----------
export async function takeSospeso(db, body, user) {
  if (!(await sospesoIsOpen(db))) return CLOSED;
  let name = null;
  let email = String(user?.email || "").trim().toLowerCase();
  let phone;
  if (user) {
    const p = readPhone(body.guestPhone);
    if (p.error) return { status: 400, error: p.error };
    phone = p.phone;
  } else {
    const guest = readGuest(body);
    if (guest.error) return { status: 400, error: guest.error };
    ({ name, email, phone } = guest);
  }
  if (body.coming !== true) return { status: 400, error: "Confirme que tu viens vraiment." };
  const next = await nextSospesoEvent(db);
  if (!next) return { status: 409, error: "Aucune soirée n'est ouverte pour le moment." };
  // La page a pu rester ouverte pendant que la soirée se remplissait : jamais de date surprise
  if (body.eventId && body.eventId !== next.event.id) return { status: 409, error: "La soirée proposée vient de changer. Recharge la page." };

  if (user) {
    const { data: blocked } = await db.from("event_blocks").select("id").eq("event_id", next.event.id).eq("blocked_user_id", user.id).maybeSingle();
    if (blocked) return { status: 403, error: "Tu ne peux pas t'inscrire à cet événement." };
  }
  const mine = [db.from("registrations").select("id, paid, external").eq("event_id", next.event.id).eq("guest_email", email)];
  if (user) mine.push(db.from("registrations").select("id, paid, external").eq("event_id", next.event.id).eq("user_id", user.id));
  const found = await Promise.all(mine);
  if (found.some((r) => (r.data || []).some((x) => x.paid || x.external))) return { status: 409, error: "Tu as déjà ta place pour cette soirée." };

  const regId = randomUUID();
  let claimed = false;
  for (const { id } of await freePlaces(db, next.venueId)) {
    // Mise à jour conditionnelle : deux personnes ne peuvent pas prendre la même place.
    // Les index uniques (email, mobile) refusent une deuxième place à la même personne.
    const { data, error } = await db
      .from("sospesi")
      .update({ taken_at: new Date().toISOString(), taken_registration_id: regId, taken_event_id: next.event.id, taken_email: email, taken_phone: phoneKey(phone) })
      .eq("id", id)
      .is("taken_at", null)
      .is("refunded_at", null)
      .select("id");
    if (error?.code === "23505") return { status: 409, error: "Tu as déjà profité d'une place offerte. Laisse celle-ci à quelqu'un d'autre !" };
    if (error) throw error;
    if (data?.length) { claimed = true; break; }
  }
  if (!claimed) return { status: 409, error: "La dernière place vient d'être prise. Reviens bientôt !" };

  let reg;
  try {
    reg = await insertRegistration(db, {
      id: regId,
      event_id: next.event.id,
      user_id: user?.id || null,
      guest_name: name,
      guest_email: user ? null : email,
      guest_phone: phone,
      no_photo: !!body.noPhoto,
      quantity: 1,
      heard_from: readHeardFrom(body),
      referrer_id: await resolveReferrer(db, body.refCode, user?.id),
      option: "billet",
      amount: SOSPESO_PRICE,
      paid: true,
      paid_at: new Date().toISOString(),
      sumup_account: next.account
    });
  } catch (e) {
    await freeByRegistration(db, regId);
    throw e;
  }
  await insertOptions(db, reg.id, [{ label: next.option.label, price: SOSPESO_PRICE, quantity: 1 }]);
  await addTaken(db, next.event.id, 1);
  await optInFromRegistration(db, body, reg);
  await sendRegistrationEmail(db, reg.id);
  return { status: 200, registrationId: reg.id };
}

const freeByRegistration = (db, regId) =>
  db.from("sospesi").update({ taken_at: null, taken_registration_id: null, taken_event_id: null, taken_email: null, taken_phone: null, thanks: null, thanks_status: null }).eq("taken_registration_id", regId);

// Place offerte liée à un billet. Null aussi si la table n'existe pas encore.
export async function sospesoOfTicket(db, regId) {
  const { data, error } = await db.from("sospesi").select("id, message, message_status, signature, thanks").eq("taken_registration_id", regId).maybeSingle();
  if (error || !data) return null;
  const shown = data.message_status === "ok";
  return { message: shown ? data.message : null, signature: shown ? data.signature : null, thanked: !!data.thanks };
}
// Places offertes en même temps que cette réservation
export async function sospesiGiven(db, regId) {
  const { data, error } = await db.from("sospesi").select("id").eq("source_registration_id", regId);
  return error ? 0 : (data || []).length;
}

// ---------- Rendre ----------
export async function returnSospeso(db, regId) {
  if (!UUID.test(String(regId || "")) || !(await sospesoOfTicket(db, regId))) return { status: 404, error: "Place offerte introuvable" };
  const { data: reg } = await db.from("registrations").select("id, event_id, quantity, checked_in_at").eq("id", regId).maybeSingle();
  if (!reg) return { status: 404, error: "Billet introuvable" };
  const { data: event } = await db.from("events").select("event_date").eq("id", reg.event_id).maybeSingle();
  if (!event || reg.checked_in_at || new Date(event.event_date) <= new Date()) return { status: 400, error: "La soirée a commencé : la place ne peut plus être rendue." };
  // Le déclencheur en base remet la place à disposition dès que l'inscription disparaît
  const { data: gone, error } = await db.from("registrations").delete().eq("id", reg.id).select("id");
  if (error) throw error;
  if (gone?.length) {
    await addTaken(db, reg.event_id, -(reg.quantity || 1));
    await notifyWaitlist(db, reg.event_id);
  }
  return { status: 200, ok: true };
}

export async function thankSospeso(db, regId, value) {
  const thanks = clean(value, SOSPESO_MESSAGE_MAX);
  if (!thanks) return { status: 400, error: "Écris un petit mot." };
  const { data, error } = await db.from("sospesi").update({ thanks, thanks_status: "pending" }).eq("taken_registration_id", String(regId || "")).is("thanks", null).select("id");
  if (error) throw error;
  if (!data?.length) return { status: 409, error: "Ton merci est déjà parti." };
  await sendViaBrevo({ to: notifyEmail(), toName: "Spritz Connection", subject: `${SOSPESO_NAME} : un merci à relire`, html: `<p>${esc(thanks)}</p><p>À valider dans l'admin, rubrique Bons cadeaux.</p>`, text: `${thanks}\nÀ valider dans l'admin, rubrique Bons cadeaux.`, tag: "notif-sospeso" });
  return { status: 200, ok: true };
}

// ---------- Admin ----------
export async function listSospesi(db) {
  const { data, error } = await db.from("sospesi").select("*").eq("paid", true).order("paid_at", { ascending: false });
  if (error) throw error;
  return { open: await sospesoIsOpen(db), sospesi: data || [] };
}

export async function moderateSospeso(db, { id, field, ok }) {
  if (field === "message") {
    // Un même mot accompagne toutes les places d'un même paiement
    const { data: row } = await db.from("sospesi").select("purchase_id").eq("id", id).maybeSingle();
    if (!row) return false;
    const { error } = await db.from("sospesi").update({ message_status: ok ? "ok" : "refused" }).eq("purchase_id", row.purchase_id);
    if (error) throw error;
    return true;
  }
  const { data, error } = await db.from("sospesi").update({ thanks_status: ok ? "ok" : "refused" }).eq("id", id).eq("thanks_status", "pending").select("*");
  if (error) throw error;
  const row = data?.[0];
  if (!row) return false;
  if (ok && row.giver_email) {
    const text = `La personne à qui tu as offert une soirée te laisse ce mot :\n« ${row.thanks} »`;
    const sent = await sendViaBrevo({ to: row.giver_email, toName: row.giver_name, subject: "Quelqu'un te dit merci", html: mail(`<p style="margin:0 0 12px">La personne à qui tu as offert une soirée te laisse ce mot :</p><p style="font-size:18px;font-weight:700;margin:0">« ${esc(row.thanks)} »</p>`), text, tag: "sospeso" });
    if (!sent.ok) {
      await db.from("sospesi").update({ thanks_status: "pending" }).eq("id", id);
      return false;
    }
  }
  return true;
}

// Le remboursement lui-même se fait dans le SumUp du lieu
export async function refundSospeso(db, id) {
  const { data, error } = await db.from("sospesi").update({ refunded_at: new Date().toISOString() }).eq("id", id).eq("paid", true).is("taken_at", null).is("refunded_at", null).select("id");
  if (error) throw error;
  return !!data?.length;
}

