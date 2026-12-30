// Liste des no-shows d'une soirée (Admin) — pas une fonction serverless.
//
// Absent = inscription valable (payée ou à régler sur place) jamais contrôlée à l'entrée,
// en entier ou en partie. Rien n'est envoyé aux absents : la liste sert à les recontacter à la main.
// Les règles (contrôle fiable, double inscription) sont dans _attendance.js, communes avec les espaces des lieux.
// Si l'accueil a contrôlé moins de la moitié des personnes attendues, on ne parle pas d'absents :
// les noms sont seulement « pas contrôlés » (control = "aucun" ou "incomplet").

import { arrivedOf } from "./_checkin.js";
import { attendance, phoneKey } from "./_attendance.js";
import { paymentState } from "./_venue-list.js";
import { eveningEnd } from "../src/lib/eveningEnd.js";

const HOUR = 3600 * 1000;

async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

const lower = (e) => String(e || "").trim().toLowerCase() || null;

export async function noShows(db, eventId, now = new Date()) {
  const [event] = await rows(db.from("events").select("id, title, event_date, price_member, price_nonmember").eq("id", eventId));
  if (!event) return { status: 404, error: "Soirée introuvable" };
  const regs = (await rows(db.from("registrations")
    .select("id, user_id, guest_name, guest_phone, guest_email, quantity, attendee_names, amount, paid, paid_at, external, option, sumup_checkout_id, ticket_code, source, created_at, formula_id, reservation_expires_at, checked_in_at, checked_in_method, arrived_count")
    .eq("event_id", eventId)
    .is("reservation_expired_at", null)
    .order("created_at", { ascending: true })))
    .filter((r) => r.paid || r.external);
  const ids = [...new Set(regs.map((r) => r.user_id).filter(Boolean))];
  const profiles = {};
  if (ids.length) for (const p of await rows(db.from("profiles").select("id, name, email").in("id", ids))) profiles[p.id] = p;

  // Coordonnées laissées pendant la soirée (QR de l'entrée ou des tables) : la personne était sans doute là
  const start = new Date(event.event_date).getTime();
  const end = eveningEnd(event).getTime();
  const onSite = (await rows(db.from("event_contacts").select("name, phone, email, source, created_at").eq("event_id", eventId).in("source", ["arrivee", "table"])))
    .filter((c) => { const t = new Date(c.created_at).getTime(); return t >= start - HOUR && t <= end + HOUR; });

  const people = regs.map((r) => {
    const pay = paymentState(r, event);
    const places = r.quantity || 1;
    const person = {
      id: r.id,
      name: r.guest_name || profiles[r.user_id]?.name || profiles[r.user_id]?.email || "Sans nom",
      phone: r.guest_phone || null,
      mail: lower(r.guest_email || profiles[r.user_id]?.email),
      places,
      with: r.attendee_names || [],
      code: r.ticket_code,
      source: r.source && r.source !== "app" ? r.source : null,
      payment: pay.state, // paye | payer | attente | gratuit
      due: pay.due,
      arrived: arrivedOf(r),
      arrivedAt: r.checked_in_at || null,
      byAdmin: r.checked_in_method === "admin"
    };
    person.missing = places - person.arrived;
    person.seen = onSite.some((c) => (person.mail && person.mail === lower(c.email)) || (phoneKey(person.phone) && phoneKey(person.phone) === phoneKey(c.phone)));
    return person;
  });

  const { statuses, ...totals } = attendance(people.map((p) => ({ ...p, state: p.payment })), event, now);
  const only = (...wanted) => people.filter((p, i) => wanted.includes(statuses[i]));
  return {
    status: 200,
    ...totals,
    duplicates: only("double").length,
    unconfirmed: only("attente").map((p) => p.name),
    absent: only("absent", "partiel"),
    present: only("venu")
  };
}

// Correction à la main : nombre de personnes réellement venues (0 = absent)
export async function setArrival(db, { registrationId, arrived }, now = new Date()) {
  const [reg] = registrationId ? await rows(db.from("registrations").select("id, quantity, checked_in_at, checked_in_method").eq("id", registrationId)) : [];
  if (!reg) return { status: 404, error: "Inscription introuvable" };
  const places = reg.quantity || 1;
  if (!Number.isInteger(arrived) || arrived < 0 || arrived > places) return { status: 400, error: "Nombre d'arrivés invalide" };
  const patch = arrived === 0
    ? { checked_in_at: null, checked_in_method: null, arrived_count: null }
    : {
        checked_in_at: reg.checked_in_at || now.toISOString(),
        checked_in_method: reg.checked_in_at ? reg.checked_in_method : "admin",
        arrived_count: arrived === places ? null : arrived
      };
  await rows(db.from("registrations").update(patch).eq("id", reg.id).select("id"));
  return { status: 200, ok: true };
}
