import { ensureAccount } from "./_account.js";
// Utilitaires partagés pour les inscriptions (pas une fonction serverless : le "_" l'exclut).
// Utilisés par create-sumup-checkout.js (paiement intégré + lien externe) et register-free.js.
//
// Une inscription peut couvrir un groupe (quantity = nombre de personnes) :
//   - un seul billet / un seul code pour tout le groupe, un seul paiement cumulé
//   - le compteur de places avance du nombre de personnes
//   - on peut s'inscrire sans compte : prénom + nom obligatoires (et email pour payer en ligne)

export const MAX_GROUP = 10;

// Programme de parrainage : nombre de filleuls (première participation payée) nécessaires
// pour que le parrain gagne une entrée gratuite. Ajuste juste ce chiffre si besoin.
export const REFERRAL_THRESHOLD = 3;

// Tant que l'association n'est pas créée : quiconque réserve à l'avance paie le « tarif membre » ;
// le « tarif non-membre » correspond au prix sur place le jour J.
// À passer à false (ici ET dans src/lib/pricing.js) une fois l'association créée.
export const ADVANCE_PRICE_FOR_ALL = true;

// Alphabet sans caractères ambigus (pas de 0/O, 1/I/L)
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function randomCode(length = 6) {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function roundCents(n) {
  return Math.round(Number(n) * 100) / 100;
}

export function parseQuantity(value) {
  const q = parseInt(value, 10);
  if (!Number.isFinite(q) || q < 1) return 1;
  return Math.min(q, MAX_GROUP);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Mobile : obligatoire pour toute inscription (pour pouvoir recontacter la personne en cas de problème).
// On accepte les formats français et internationaux ; on exige au moins 9 chiffres.
export function readPhone(value) {
  const phone = String(value || "").trim().slice(0, 30);
  if (!phone) return { error: "Indique ton numéro de mobile : on ne t'appelle qu'en cas de problème le jour de la soirée." };
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15 || !/^[+\d\s().-]+$/.test(phone)) {
    return { error: "Le numéro de mobile ne semble pas valide." };
  }
  return { phone };
}

// Coordonnées de la personne qui inscrit (quand elle n'a pas de compte).
// Renvoie { error } si un champ obligatoire manque.
// L'email est obligatoire : c'est par là que la personne reçoit son billet.
// Le mobile est obligatoire aussi (requirePhone, vrai par défaut).
export function readGuest(body, { requireEmail = true, requirePhone = true } = {}) {
  const name = String(body.guestName || "").trim().slice(0, 80);
  const email = String(body.guestEmail || "").trim().toLowerCase().slice(0, 120);
  if (!name) return { error: "Indique ton prénom et ton nom pour l'inscription." };
  if (email && !EMAIL_RE.test(email)) return { error: "L'adresse email ne semble pas valide." };
  if (requireEmail && !email) return { error: "Indique ton email : on t'y envoie ton billet." };
  let phone = String(body.guestPhone || "").trim().slice(0, 30) || null;
  if (requirePhone || phone) {
    const p = readPhone(body.guestPhone);
    if (p.error) return { error: p.error };
    phone = p.phone;
  }
  return { name, email: email || null, phone };
}

// « Comment nous as-tu connus ? » — mêmes clés que HEARD_FROM_OPTIONS dans src/components/GroupForm.jsx
export const HEARD_FROM = ["meet5", "instagram", "facebook", "ami", "lieu", "whatsapp", "google", "meetup", "autre"];
export function readHeardFrom(body) {
  const v = String(body?.heardFrom || "").trim().toLowerCase();
  return HEARD_FROM.includes(v) ? v : null;
}

// Prénoms des autres personnes du groupe (facultatifs) — au plus quantity - 1 noms
export function readAttendeeNames(value, quantity) {
  if (!Array.isArray(value) || quantity < 2) return null;
  const names = value
    .map((n) => String(n || "").trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, quantity - 1);
  return names.length > 0 ? names : null;
}

// Prix des entrées pour un groupe.
// Tant que ADVANCE_PRICE_FOR_ALL est vrai, tout le monde paie le tarif « réservation à l'avance ».
// Ensuite : un membre paie le tarif membre pour lui-même, ses accompagnants le tarif non-membre.
export function entryTotal(event, { isMember, quantity, advancePriceForAll }) {
  const member = Number(event.price_member) || 0;
  const nonMember = Number(event.price_nonmember) || 0;
  if (advancePriceForAll) return member * quantity;
  if (isMember) return member + nonMember * (quantity - 1);
  return nonMember * quantity;
}

// Quantités demandées par option. Accepte le nouveau format { optionQuantities: {id: n} }
// et l'ancien { selectedOptionIds: [id, …] } (quantité 1), pour les versions de l'app en cache.
function readWantedOptions(body) {
  const wanted = {};
  if (body.optionQuantities && typeof body.optionQuantities === "object") {
    for (const [id, n] of Object.entries(body.optionQuantities)) {
      const q = parseInt(n, 10);
      if (Number.isFinite(q) && q > 0) wanted[id] = Math.min(q, 100);
    }
  } else if (Array.isArray(body.selectedOptionIds)) {
    body.selectedOptionIds.forEach((id) => (wanted[id] = 1));
  }
  return wanted;
}

// --- Événements « à formules » (voir isFormulaEvent dans src/lib/pricing.js) ---
// Pas de billet d'entrée séparé : chaque ligne de event_options est une formule complète
// (price = prix de prévente, onsite_price = prix sur place). Le nombre de personnes est le
// total des quantités choisies.
export function isFormulaEvent(event, allOptions) {
  if (!event || event.is_free) return false;
  const noEntry = (Number(event.price_member) || 0) === 0 && (Number(event.price_nonmember) || 0) === 0;
  return noEntry && Array.isArray(allOptions) && allOptions.length > 0;
}

// Toutes les lignes d'un événement
export async function loadEventOptions(supabaseAdmin, eventId) {
  const { data } = await supabaseAdmin
    .from("event_options")
    .select("id, label, price, onsite_price")
    .eq("event_id", eventId);
  return data || [];
}

// Lignes choisies (avec quantité), prises dans la liste complète de l'événement
export function pickOptions(allOptions, body) {
  const wanted = readWantedOptions(body);
  return allOptions
    .filter((o) => wanted[o.id])
    .map((o) => ({ id: o.id, label: o.label, price: o.price, quantity: wanted[o.id] }));
}

// ---------- Règle du 30/12/2026 : validé si payé, ou si la personne a choisi de payer sur place ----------
//   - payé                       : paid = true
//   - paie sur place (validé)    : external = true, option = "sur-place" (choisi dans l'app) ou "manuel" (équipe)
//   - lien de paiement externe   : external = true, reservation_expires_at rempli → place tenue, PAS de billet
//   - pas validé                 : ni paid ni external → pas de billet, place non comptée
export const ONSITE_OPTION = "sur-place";

export function awaitingLinkPayment(reg) {
  return !reg.paid && !!reg.external && !!reg.reservation_expires_at;
}

// Choix au prix du jour J (sans prix sur place renseigné : prix de prévente)
export function atOnsitePrice(chosen, allOptions) {
  return chosen.map((o) => {
    const full = allOptions.find((x) => x.id === o.id);
    return { ...o, price: Number(full?.onsite_price) || Number(o.price) || 0 };
  });
}

export function onsiteEntryTotal(event, quantity) {
  return (Number(event.price_nonmember) || Number(event.price_member) || 0) * quantity;
}

// Réservations « sur place » non réglées d'une même personne pour une soirée
async function onsiteBookings(supabaseAdmin, { eventId, userId, email }) {
  const { data, error } = await supabaseAdmin
    .from("registrations")
    .select("id, user_id, guest_email, quantity")
    .eq("event_id", eventId)
    .eq("option", ONSITE_OPTION)
    .eq("paid", false);
  if (error) throw error;
  return (data || []).filter((r) => (userId && r.user_id === userId) || (email && String(r.guest_email || "").toLowerCase() === email));
}

export async function hasOnsiteBooking(supabaseAdmin, who) {
  return (await onsiteBookings(supabaseAdmin, who)).length > 0;
}

// La personne avait choisi « sur place » et vient de payer en ligne : le paiement remplace la réservation.
// Seulement pour le même nombre de places : sinon ce sont peut-être des places en plus.
export async function replaceOnsiteBooking(supabaseAdmin, reg) {
  if (!reg?.event_id || !reg.user_id) return;
  try {
    const old = (await onsiteBookings(supabaseAdmin, { eventId: reg.event_id, userId: reg.user_id }))
      .find((r) => r.id !== reg.id && (r.quantity || 1) === (reg.quantity || 1));
    if (!old) return;
    await supabaseAdmin.from("registration_options").delete().eq("registration_id", old.id);
    const { data: gone, error } = await supabaseAdmin.from("registrations").delete().eq("id", old.id).eq("paid", false).select("id");
    if (error) throw error;
    if (gone && gone[0]) await addTaken(supabaseAdmin, reg.event_id, -(old.quantity || 1));
  } catch (e) {
    console.error("Réservation sur place non remplacée:", e?.message);
  }
}

// Comptes SumUp : chaque lieu peut encaisser sur son propre compte.
//   - sans compte (account vide) : compte de Spritz Connection (SUMUP_API_KEY / SUMUP_MERCHANT_CODE)
//   - compte « latteria » : variables SUMUP_API_KEY_LATTERIA et SUMUP_MERCHANT_CODE_LATTERIA
// Si le compte d'un lieu est demandé mais pas configuré, on renvoie null : jamais de repli
// sur le compte de Spritz Connection, pour que l'argent n'arrive pas sur le mauvais compte.
export function sumupCredentials(account) {
  const name = String(account || "").trim();
  if (!name) {
    const apiKey = process.env.SUMUP_API_KEY;
    const merchantCode = process.env.SUMUP_MERCHANT_CODE;
    return apiKey && merchantCode ? { apiKey, merchantCode, account: null } : null;
  }
  const suffix = name.toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const apiKey = process.env["SUMUP_API_KEY_" + suffix];
  const merchantCode = process.env["SUMUP_MERCHANT_CODE_" + suffix];
  return apiKey && merchantCode ? { apiKey, merchantCode, account: name } : null;
}

// Options choisies, avec leur quantité (lecture directe en base)
export async function loadChosenOptions(supabaseAdmin, eventId, body) {
  const wanted = readWantedOptions(body);
  const ids = Object.keys(wanted);
  if (ids.length === 0) return [];
  const { data } = await supabaseAdmin
    .from("event_options")
    .select("id, label, price")
    .eq("event_id", eventId)
    .in("id", ids);
  return (data || []).map((o) => ({ ...o, quantity: wanted[o.id] }));
}

export function optionsTotal(options) {
  return options.reduce((sum, o) => sum + (Number(o.price) || 0) * o.quantity, 0);
}

// Places restantes : renvoie un message d'erreur si le groupe ne rentre pas
export function seatsError(event, quantity) {
  if (!event.seats) return null;
  const left = Math.max(0, event.seats - (event.taken || 0));
  if (left <= 0) return "Désolé, l'événement est complet.";
  if (quantity > left) return `Il ne reste que ${left} place${left > 1 ? "s" : ""} pour cet événement.`;
  return null;
}

// Crée l'inscription avec un code de billet unique (réessaie en cas de doublon de code)
export async function insertRegistration(supabaseAdmin, row) {
  // Toute personne qui s'inscrit avec un email a un compte (créé automatiquement si besoin)
  if (!row.user_id && row.guest_email) {
    const userId = await ensureAccount(supabaseAdmin, { email: row.guest_email, name: row.guest_name });
    if (userId) row = { ...row, user_id: userId };
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabaseAdmin
      .from("registrations")
      .insert({ ...row, ticket_code: randomCode() })
      .select()
      .single();
    if (!error) return data;
    if (error.code !== "23505") throw error;
  }
  throw new Error("Impossible de générer un code de billet unique");
}

export async function insertOptions(supabaseAdmin, registrationId, options) {
  if (options.length === 0) return;
  const { error } = await supabaseAdmin.from("registration_options").insert(
    options.map((o) => ({
      registration_id: registrationId,
      label: o.label,
      price: Number(o.price) || 0,
      quantity: o.quantity
    }))
  );
  if (error) console.error("Erreur insertion registration_options:", error);
}

// Ajoute (ou retire) des places au compteur, de façon atomique
export async function addTaken(supabaseAdmin, eventId, delta) {
  if (!eventId || !delta) return;
  const { error } = await supabaseAdmin.rpc("add_taken", { p_event_id: eventId, p_delta: delta });
  if (error) console.error("Erreur compteur de places:", error);
}

// --- Programme de parrainage ---

// Nombre d'entrées gratuites déjà gagnées mais pas encore utilisées par cet utilisateur
export async function availableReferralCredits(supabaseAdmin, userId) {
  if (!userId) return 0;
  const { count } = await supabaseAdmin
    .from("referrals")
    .select("id", { count: "exact", head: true })
    .eq("referrer_id", userId)
    .eq("status", "rewarded");
  const { data: profile } = await supabaseAdmin.from("profiles").select("referral_credits_used").eq("id", userId).maybeSingle();
  const rewardedCount = count || 0;
  const used = profile?.referral_credits_used || 0;
  return Math.max(0, Math.floor(rewardedCount / REFERRAL_THRESHOLD) - used);
}

// À appeler une fois qu'une inscription vient de passer à "payée" (jamais avant, jamais deux
// fois pour la même inscription) : marque le parrainage du filleul comme récompensé s'il
// s'agit bien de sa première participation payée, et consomme le crédit s'il en a utilisé un.
export async function settleReferralOnPaid(supabaseAdmin, reg) {
  if (!reg || !reg.user_id) return;
  await supabaseAdmin
    .from("referrals")
    .update({ status: "rewarded", rewarded_at: new Date().toISOString() })
    .eq("referred_id", reg.user_id)
    .eq("status", "pending");
  if (reg.used_referral_credit) {
    const { error } = await supabaseAdmin.rpc("increment_referral_credits_used", { p_user_id: reg.user_id });
    if (error) console.error("Erreur consommation crédit parrainage:", error);
  }
}

// --- Spritz Crew : qui a ramené cette inscription ---
// Le code ?ref= du lien personnel d'un membre est renvoyé par l'app avec chaque inscription.
// On l'attribue à ce membre (avec ou sans compte côté inscrit), sauf s'il s'inscrit lui-même.
export async function resolveReferrer(supabaseAdmin, refCode, userId) {
  const code = String(refCode || "").trim().slice(0, 12);
  if (!code) return null;
  const { data } = await supabaseAdmin.from("profiles").select("id").eq("referral_code", code).maybeSingle();
  if (!data || (userId && data.id === userId)) return null;
  return data.id;
}

// Paiement d'une réservation par lien externe confirmé à la main (admin ou lieu).
// Règle du 19/12/2026 : un paiement arrivé après l'expiration est toujours accepté, même si la
// soirée est complète (remboursement seulement si on ne peut vraiment pas accueillir la personne).
// Si la réservation avait expiré, ses places avaient été libérées : on les compte de nouveau.
export async function confirmExternalPayment(supabaseAdmin, registrationId) {
  const { data: reg, error: readError } = await supabaseAdmin
    .from("registrations")
    .select("id, event_id, quantity, paid, external, reservation_expired_at, reservation_expires_at")
    .eq("id", registrationId)
    .maybeSingle();
  if (readError) throw readError;
  if (!reg || !reg.external) return { error: "Réservation introuvable", status: 404 };
  if (reg.paid) return { changed: false };
  const wasExpired = !!reg.reservation_expired_at;
  let query = supabaseAdmin
    .from("registrations")
    .update({ paid: true, paid_at: new Date().toISOString(), reservation_expired_at: null })
    .eq("id", reg.id)
    .eq("paid", false);
  query = wasExpired ? query.not("reservation_expired_at", "is", null) : query.is("reservation_expired_at", null);
  const { data: updated, error } = await query.select("id");
  if (error) throw error;
  if (!updated || !updated[0]) return { changed: false };
  let full = false;
  if (wasExpired && reg.event_id) {
    await addTaken(supabaseAdmin, reg.event_id, reg.quantity || 1);
    const { data: ev } = await supabaseAdmin.from("events").select("seats, taken").eq("id", reg.event_id).maybeSingle();
    full = !!(ev && ev.seats > 0 && (ev.taken || 0) > ev.seats);
  }
  return { changed: true, revived: wasExpired, overbooked: full, viaLink: !!reg.reservation_expires_at };
}
