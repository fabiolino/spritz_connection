// Espace des lieux sur spritzconnection.fr — pas une fonction serverless.
//
// Lecture seule : chaque lieu voit les inscrits de SES soirées (nom, places, mobile, email, paiement).
//   - Connexion par code à 6 chiffres, envoyé aux seules adresses du lieu (venues.contact_email, notify_cc).
//   - Les lieux sont ouverts un par un : app_settings "venue_list_open" = leurs identifiants, séparés par
//     des virgules. Sans ce réglage, personne n'a accès.
//   - Le site ne garde aucune donnée : il relaie ces appels et range la session dans un cookie.
//   - L'adresse est revérifiée à chaque lecture : la retirer de la fiche du lieu coupe l'accès.
//   - Les noms disparaissent 7 jours après la soirée, il ne reste que les totaux.
//   - L'email, et les coordonnées laissées à l'arrivée, ne sont transmis que s'ils ont été donnés après
//     app_settings "venue_email_since" (mise en ligne du texte qui l'annonce). Sans ce réglage : jamais.

import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { parseEmails, sendViaBrevo } from "./_email.js";
import { doorPayment } from "./_checkin.js";
import { nameMatches } from "./_claim-external.js";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const CODE_TTL = 10 * MIN;
const MAX_ATTEMPTS = 5;
const SESSION_TTL = 30 * DAY;
const LIST_DAYS = 7;
const TOTALS_DAYS = 90;

const iso = (ms) => new Date(ms).toISOString();
const sha = (s) => createHash("sha256").update(s).digest("hex");
const hashCode = (id, code) => createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY).update(`${id}:${code}`).digest("hex");
const cleanEmail = (v) => (typeof v === "string" ? parseEmails(v.slice(0, 254))[0] || null : null);

// Une erreur de base ne doit jamais passer pour « aucun inscrit »
async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

const setting = async (db, key) => (await rows(db.from("app_settings").select("value").eq("key", key)))[0]?.value ?? null;

async function venuesFor(db, email) {
  const open = String((await setting(db, "venue_list_open")) || "").split(/[\s,]+/).filter(Boolean);
  if (!open.length) return [];
  const venues = await rows(db.from("venues").select("id, name, contact_email, notify_cc").in("id", open));
  return venues.filter((v) => parseEmails(`${v.contact_email || ""},${v.notify_cc || ""}`).includes(email));
}

// ---------- Connexion ----------
// Même réponse que l'adresse soit connue ou non, pour ne pas révéler qui est enregistré.
export async function requestVenueCode(db, body, now = new Date()) {
  const email = cleanEmail(body?.email);
  if (!email) return { status: 400, error: "L'adresse email ne semble pas valide." };
  const t = now.getTime();
  const answer = { status: 200, ok: true };
  if (!(await venuesFor(db, email)).length) return answer;

  await rows(db.from("venue_login_codes").delete().lt("created_at", iso(t - DAY)));
  await rows(db.from("venue_sessions").delete().lt("expires_at", iso(t)));
  const recent = await rows(db.from("venue_login_codes").select("created_at").eq("email", email).gte("created_at", iso(t - DAY)));
  const lastQuarter = recent.filter((c) => new Date(c.created_at).getTime() > t - 15 * MIN);
  if (lastQuarter.length >= 3 || recent.length >= 10) return answer;

  const id = randomUUID();
  const code = String(randomInt(1000000)).padStart(6, "0");
  await rows(db.from("venue_login_codes").insert({ id, email, code_hash: hashCode(id, code), attempts: 0, used_at: null, created_at: iso(t), expires_at: iso(t + CODE_TTL) }));
  const sent = await sendViaBrevo({
    to: email,
    subject: "Votre code pour voir vos inscrits",
    tag: "espace-lieu",
    text: `Bonjour,\n\nVotre code : ${code}\n\nIl est valable 10 minutes. Si vous n'avez rien demandé, ignorez cet email.\n\nSpritz Connection`,
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;color:#14243a;background:#ffffff"><p>Bonjour,</p><p>Votre code pour voir vos inscrits :</p><p style="font-size:32px;font-weight:700;letter-spacing:6px;color:#062B49">${code}</p><p>Il est valable 10 minutes. Si vous n'avez rien demandé, ignorez cet email.</p><p>Spritz Connection</p></div>`
  });
  if (!sent.ok) console.error("Code espace lieu non envoyé:", sent.error || sent.skipped);
  return answer;
}

export async function verifyVenueCode(db, body, now = new Date()) {
  const refused = { status: 401, error: "Code incorrect ou expiré. Vérifiez le dernier email reçu, ou demandez un nouveau code." };
  const email = cleanEmail(body?.email);
  const code = String(body?.code ?? "").replace(/\s/g, "");
  if (!email || !/^\d{6}$/.test(code)) return refused;
  const t = now.getTime();

  const live = await rows(db.from("venue_login_codes").select("id, code_hash, attempts, created_at").eq("email", email).is("used_at", null).gte("expires_at", iso(t)).order("created_at", { ascending: false }));
  const last = live[0];
  if (!last || last.attempts >= MAX_ATTEMPTS) return refused;
  // L'essai est compté AVANT la comparaison, et seulement si personne n'en a compté un entre-temps :
  // des essais envoyés en rafale ne contournent pas la limite.
  const counted = await rows(db.from("venue_login_codes").update({ attempts: last.attempts + 1 }).eq("id", last.id).eq("attempts", last.attempts).select("id"));
  if (!counted.length) return refused;
  if (!timingSafeEqual(Buffer.from(hashCode(last.id, code)), Buffer.from(last.code_hash))) return refused;
  const used = await rows(db.from("venue_login_codes").update({ used_at: iso(t) }).eq("id", last.id).is("used_at", null).select("id"));
  if (!used.length || !(await venuesFor(db, email)).length) return refused;

  const session = randomBytes(32).toString("hex");
  await rows(db.from("venue_sessions").insert({ token_hash: sha(session), email, created_at: iso(t), expires_at: iso(t + SESSION_TTL) }));
  return { status: 200, session };
}

const validSession = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

export async function closeVenueSession(db, body) {
  if (validSession(body?.session)) await rows(db.from("venue_sessions").delete().eq("token_hash", sha(body.session)));
  return { status: 200, ok: true };
}

// ---------- Liste ----------
const frDay = (at) => new Date(at).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" });

export function paymentState(reg, event) {
  const pay = doorPayment(reg, event);
  if (pay.paid === 0 && pay.due === 0) return { state: "gratuit", detail: "", due: 0 };
  if (reg.paid) return { state: "paye", detail: reg.sumup_checkout_id && reg.paid_at ? `En ligne le ${frDay(reg.paid_at)}` : "Confirmé par Spritz Connection", due: 0 };
  // Réservation par lien de paiement externe : validée seulement quand le paiement est confirmé.
  if (reg.external && reg.option === "billet") return { state: "attente", detail: "Paiement pas encore confirmé", due: 0 };
  return { state: "payer", detail: "", due: pay.due };
}

const phoneKey = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 9 ? d.slice(-9) : null; };

// Même nom ET même mobile ou email. Deux prénoms identiques sans coordonnées restent deux personnes.
export function samePerson(a, b) {
  if (!nameMatches(a.name, b.name)) return false;
  const phone = phoneKey(a.phone);
  return (!!phone && phone === phoneKey(b.phone)) || (!!a.mail && a.mail === b.mail);
}

// Quand la personne a donné son email : à l'inscription, ou plus tard si l'inscription vient d'une autre
// appli (le billet, donc confirmation_sent_at, part au moment où elle laisse son email).
const givenAt = (r) => (r.external_ref ? (r.confirmation_sent_at ? new Date(r.confirmation_sent_at).getTime() : 0) : new Date(r.created_at).getTime());

// La ligne la plus sûre est gardée : payée, puis sur place, puis en attente.
const RANK = { paye: 2, payer: 1, gratuit: 1, attente: 0 };

function toPeople(regs, event, profiles, emailSince) {
  const all = regs.map((r) => ({
    name: r.guest_name || profiles[r.user_id]?.name || "Sans nom",
    phone: r.guest_phone || null,
    mail: String(r.guest_email || profiles[r.user_id]?.email || "").trim().toLowerCase() || null,
    announced: emailSince !== null && givenAt(r) >= emailSince,
    places: r.quantity || 1,
    with: r.attendee_names || [],
    ...paymentState(r, event)
  }));
  return all.map(({ mail, announced, ...p }, i) => {
    // Seule une ligne NON payée peut être un doublon : deux achats payés comptent tous les deux.
    const duplicate = p.state !== "paye" && all.some((o, j) => j !== i && (RANK[o.state] > RANK[p.state] || (RANK[o.state] === RANK[p.state] && j < i)) && samePerson(all[i], o));
    return {
      ...p,
      email: announced ? mail : null,
      duplicate,
      ...(duplicate ? { state: "verif", detail: "Peut-être inscrit deux fois, non compté", due: 0 } : {})
    };
  });
}

function totalsOf(people) {
  const places = (list) => list.reduce((n, p) => n + p.places, 0);
  const kept = people.filter((p) => !p.duplicate);
  // Une inscription en attente de paiement n'est pas confirmée : elle ne compte pas parmi les attendus.
  const counted = kept.filter((p) => p.state !== "attente");
  const toPay = counted.filter((p) => p.state === "payer");
  return {
    expected: places(counted),
    paid: places(counted.filter((p) => p.state === "paye")),
    due: Math.round(toPay.reduce((n, p) => n + p.due, 0) * 100) / 100,
    duePeople: places(toPay),
    pending: places(kept.filter((p) => p.state === "attente"))
  };
}

export async function venueList(db, body, now = new Date()) {
  const expired = { status: 401, error: "Votre connexion a expiré. Demandez un nouveau code." };
  if (!validSession(body?.session)) return expired;
  const t = now.getTime();
  const [session] = await rows(db.from("venue_sessions").select("email").eq("token_hash", sha(body.session)).gte("expires_at", iso(t)));
  if (!session) return expired;
  const venues = await venuesFor(db, session.email);
  if (!venues.length) return expired;

  // Seuls les lieux de l'adresse connectée comptent : rien dans la demande ne permet d'en choisir un autre.
  const events = await rows(db.from("events")
    .select("id, venue_id, title, event_date, price_member, price_nonmember")
    .in("venue_id", venues.map((v) => v.id))
    .eq("approved", true)
    .gte("event_date", iso(t - TOTALS_DAYS * DAY))
    .order("event_date", { ascending: true }));
  const since = new Date((await setting(db, "venue_email_since")) ?? NaN).getTime();
  const emailSince = Number.isNaN(since) ? null : since;

  const out = await Promise.all(events.map(async (ev) => {
    const regs = (await rows(db.from("registrations")
      .select("user_id, guest_name, guest_phone, guest_email, quantity, attendee_names, amount, paid, paid_at, external, external_ref, option, sumup_checkout_id, created_at, confirmation_sent_at, formula_id, reservation_expires_at")
      .eq("event_id", ev.id)
      .is("reservation_expired_at", null)
      .order("created_at", { ascending: true })))
      .filter((r) => r.paid || r.external); // un paiement en ligne abandonné n'est pas une inscription
    const ids = [...new Set(regs.map((r) => r.user_id).filter(Boolean))];
    const profiles = {};
    if (ids.length) for (const p of await rows(db.from("profiles").select("id, name, email").in("id", ids))) profiles[p.id] = p;
    const people = toPeople(regs, ev, profiles, emailSince);
    const date = new Date(ev.event_date).getTime();
    const open = date + LIST_DAYS * DAY >= t;
    // Coordonnées laissées à l'accueil par une personne sans inscription à son nom (accompagnant, par exemple)
    let arrivals = [];
    if (open && emailSince !== null) {
      const known = new Set(regs.map((r) => String(r.guest_email || profiles[r.user_id]?.email || "").trim().toLowerCase()));
      arrivals = (await rows(db.from("event_contacts").select("name, phone, email").eq("event_id", ev.id).eq("source", "arrivee").gte("consent_at", iso(emailSince))))
        .filter((c) => !known.has(String(c.email || "").trim().toLowerCase()))
        .map((c) => ({ name: c.name || "Sans nom", phone: c.phone || null, email: c.email || null }));
    }
    return {
      title: ev.title,
      date: ev.event_date,
      venue: venues.find((v) => v.id === ev.venue_id).name,
      past: date + DAY / 2 < t,
      totals: totalsOf(people),
      people: open ? people : null,
      arrivals
    };
  }));
  return { status: 200, venues: venues.map((v) => v.name), events: out, at: iso(t) };
}

export const VENUE_LIST_ACTIONS = { "venue-code": requestVenueCode, "venue-verify": verifyVenueCode, "venue-list": venueList, "venue-logout": closeVenueSession };
