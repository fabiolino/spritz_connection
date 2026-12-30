// Déploiement Vercel : POST /api/create-sumup-checkout
//
// Un seul fichier gère plusieurs actions (pour rester sous la limite de 12 fonctions
// serverless du plan Vercel Hobby) :
//   - (par défaut)  création d'un paiement SumUp pour une inscription ou une adhésion
//   - "ticket"      lecture d'un billet (page /ticket/:id), avec vérification du paiement
//   - "my-tickets"  liste des billets payés de l'utilisateur connecté
//   - "gift-buy" / "gift-get" / "gift-check"  cartes cadeaux (voir api/_giftcards.js)
//   - "sospeso-*"  Lo Spritz Sospeso, places offertes à un inconnu (voir api/_sospeso.js)
//   - "external-reservation"  réservation (avec code) pour un événement réglé par un
//                   lien de paiement externe : sert de justificatif, le paiement est
//                   ensuite validé à la main par l'administrateur
//
// Variables d'environnement nécessaires (Vercel > Settings > Environment Variables) :
//   SUMUP_API_KEY              -> clé API secrète SumUp (me.sumup.com > Developers)
//   SUMUP_MERCHANT_CODE        -> code marchand SumUp
//   PUBLIC_APP_URL             -> URL de l'app déployée
//   VITE_SUPABASE_URL          -> URL du projet Supabase (déjà utilisée côté front)
//   SUPABASE_SERVICE_ROLE_KEY  -> clé secrète Supabase (Project Settings > API Keys >
//                                 onglet "Legacy anon, service_role API keys" > service_role)
//                                 ⚠️ Ne JAMAIS préfixer cette variable par VITE_ — elle doit
//                                 rester strictement côté serveur.
//
// Chaque lieu peut encaisser sur son propre compte SumUp (colonne venues.sumup_account, par
// exemple « latteria ») : les clés de ce compte sont alors dans SUMUP_API_KEY_LATTERIA et
// SUMUP_MERCHANT_CODE_LATTERIA. Sans compte renseigné, c'est le compte de Spritz Connection.
// Le compte utilisé est mémorisé sur l'inscription (registrations.sumup_account) pour que la
// vérification du paiement (page billet, webhook) interroge le bon compte.
//
// Le montant est TOUJOURS recalculé ici, côté serveur, à partir des prix enregistrés
// (tarif membre / non-membre, options, adhésion) : le montant envoyé par le navigateur
// n'est jamais utilisé, pour qu'un billet « payé » corresponde vraiment au bon prix.

import { createClient } from "@supabase/supabase-js";
import { sendRegistrationEmail } from "./_email.js";
import { optInFromRegistration } from "./_newsletter.js";
import { reservationExpiresAt, isReservationExpired } from "./_reservation-expiry.js";
import { claimExternalRegistration } from "./_claim-external.js";
import { deleteAccount } from "./_account.js";
import { randomUUID } from "node:crypto";
import { splitWithGift } from "../src/lib/giftCatalog.js";
import { buyGiftCard, readGiftCard, checkGiftCode, findGiftCard, giftProblem, giftEventProblem, holdGiftCard, CHECKOUT_MINUTES } from "./_giftcards.js";
import { SOSPESO_PRICE, sospesoCount } from "../src/lib/sospeso.js";
import { buySospeso, insertSospesi, returnSospeso, sospesiGiven, sospesoIsOpen, sospesoOfTicket, sospesoStatus, sospesoThanksPage, sospesoVenue, takeSospeso, thankGiver, thankSospeso } from "./_sospeso.js";
import {
  MAX_GROUP,
  parseQuantity,
  readGuest,
  readPhone,
  readAttendeeNames,
  readHeardFrom,
  entryTotal,
  loadChosenOptions,
  optionsTotal,
  seatsError,
  insertRegistration,
  insertOptions,
  addTaken,
  roundCents,
  ADVANCE_PRICE_FOR_ALL,
  availableReferralCredits,
  settleReferralOnPaid,
  resolveReferrer,
  isFormulaEvent,
  loadEventOptions,
  pickOptions,
  sumupCredentials
} from "./_registration.js";

const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const MEMBERSHIP_PRICE = 25; // doit rester aligné avec Join.jsx et Register.jsx

// ADVANCE_PRICE_FOR_ALL (tarif « réservation à l'avance » pour tous) : voir api/_registration.js

// Soirée gérée par un lieu partenaire (formule « l'app seule ») : c'est le lieu qui confirme
// lui-même les paiements reçus sur son SumUp, depuis son espace. Il ne peut pas le faire en
// 30 minutes : la place reste donc réservée 24 h, et jamais au-delà du début de la soirée.
const VENUE_HOLD_HOURS = 24;
function venueHoldExpiresAt(event, now = Date.now()) {
  if (!event?.venue_managed) return null;
  const start = new Date(event.event_date).getTime();
  const hold = now + VENUE_HOLD_HOURS * 3600 * 1000;
  const end = Number.isFinite(start) && start > now ? Math.min(hold, start) : hold;
  return new Date(end).toISOString();
}

async function getUserFromRequest(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

// Passe une inscription à « payée » une seule fois (même si le webhook et la page
// billet vérifient en même temps) et compte la place une seule fois.
async function markPaid(registrationId) {
  const { data: updated } = await supabaseAdmin
    .from("registrations")
    .update({ paid: true, paid_at: new Date().toISOString() })
    .eq("id", registrationId)
    .eq("paid", false)
    .select("id, event_id, quantity, user_id, used_referral_credit");
  const reg = updated && updated[0];
  if (reg && reg.event_id) await addTaken(supabaseAdmin, reg.event_id, reg.quantity || 1);
  if (reg) await settleReferralOnPaid(supabaseAdmin, reg);
  if (reg) await sendRegistrationEmail(supabaseAdmin, reg.id);
  if (reg) await thankGiver(supabaseAdmin, "source_registration_id", reg.id);
}

async function verifyWithSumup(checkoutId, apiKey) {
  if (!apiKey) return null;
  const verifyRes = await fetch(`https://api.sumup.com/v0.1/checkouts/${checkoutId}`, {
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  if (!verifyRes.ok) return null;
  const checkout = await verifyRes.json();
  return checkout.status;
}

// ---------- Billet ----------
async function handleTicket(req, res) {
  const { registrationId } = req.body;
  if (!registrationId) {
    return res.status(400).json({ error: "Billet introuvable" });
  }

  let { data: reg, error } = await supabaseAdmin
    .from("registrations")
    .select("id, event_id, user_id, option, amount, paid, ticket_code, sumup_checkout_id, sumup_account, created_at, paid_at, external, guest_name, quantity, attendee_names, confirmation_sent_at, reservation_expires_at, reservation_expired_at, checked_in_at, gift_amount")
    .eq("id", registrationId)
    .maybeSingle();
  if (error || !reg) {
    return res.status(404).json({ error: "Billet introuvable" });
  }

  const reservationExpired = !!reg.reservation_expired_at || isReservationExpired(reg.reservation_expires_at);

  // Le webhook SumUp peut arriver quelques secondes après le retour sur l'app :
  // on vérifie directement auprès de SumUp si le paiement n'est pas encore confirmé.
  if (!reg.paid && !reg.external && reg.sumup_checkout_id) {
    const creds = sumupCredentials(reg.sumup_account);
    const status = await verifyWithSumup(reg.sumup_checkout_id, creds?.apiKey);
    if (status === "PAID") {
      await markPaid(reg.id);
      reg = { ...reg, paid: true };
    } else if (status === "FAILED") {
      reg = { ...reg, failed: true };
    }
  }

  const { data: options } = await supabaseAdmin
    .from("registration_options")
    .select("label, price, quantity")
    .eq("registration_id", reg.id);

  let event = null;
  if (reg.event_id) {
    const { data: ev } = await supabaseAdmin
      .from("events")
      .select("id, title, event_date, address, sumup_link, venue_id")
      .eq("id", reg.event_id)
      .maybeSingle();
    event = ev;
  }

  // Lieu qui a encaissé (seulement s'il a son propre compte SumUp) : affiché sur le reçu
  let venueName = null;
  if (event?.venue_id) {
    const { data: venue } = await supabaseAdmin.from("venues").select("name, sumup_account").eq("id", event.venue_id).maybeSingle();
    if (venue?.sumup_account) venueName = venue.name;
  }

  const [sospeso, given] = await Promise.all([sospesoOfTicket(supabaseAdmin, reg.id), sospesiGiven(supabaseAdmin, reg.id)]);

  // Nom de la personne : celui saisi à l'inscription, sinon celui de son compte
  let payerName = reg.guest_name || null;
  if (!payerName && reg.user_id) {
    const { data: profile } = await supabaseAdmin.from("profiles").select("name").eq("id", reg.user_id).maybeSingle();
    payerName = profile?.name || null;
  }

  // Si l'envoi initial du billet a échoué, chaque consultation du billet relance une tentative sécurisée.
  if (!reservationExpired && (reg.paid || reg.external) && !reg.confirmation_sent_at) {
    const emailed = await sendRegistrationEmail(supabaseAdmin, reg.id);
    if (emailed) reg = { ...reg, confirmation_sent_at: new Date().toISOString() };
  }

  return res.status(200).json({
    ticket: {
      id: reg.id,
      payerName,
      paid: !!reg.paid,
      failed: !!reg.failed,
      code: !reservationExpired && (reg.paid || reg.external) ? reg.ticket_code : null,
      external: !!reg.external,
      expired: reservationExpired,
      expiresAt: reg.reservation_expires_at || null,
      checkedInAt: reg.checked_in_at || null,
      guestName: reg.guest_name || null,
      emailed: !!reg.confirmation_sent_at,
      quantity: reg.quantity || 1,
      attendeeNames: reg.attendee_names || [],
      createdAt: reg.created_at,
      paidAt: reg.paid_at || null,
      venueName,
      option: reg.option,
      amount: reg.amount,
      giftAmount: Number(reg.gift_amount) || 0,
      sospeso, // place offerte par un inconnu : { message, signature, thanked }
      sospesiGiven: given,
      sospesiAmount: given * SOSPESO_PRICE,
      options: options || [],
      event
    }
  });
}

// ---------- Mes billets ----------
async function handleMyTickets(req, res) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: "Connecte-toi pour voir tes billets" });
  }
  const { data: regs, error } = await supabaseAdmin
    .from("registrations")
    .select("id, event_id, option, amount, ticket_code, created_at, paid, external, quantity")
    .eq("user_id", user.id)
    .or("paid.eq.true,external.eq.true")
    .is("reservation_expired_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const eventIds = [...new Set((regs || []).map((r) => r.event_id).filter(Boolean))];
  let eventsById = {};
  if (eventIds.length > 0) {
    const { data: events } = await supabaseAdmin
      .from("events")
      .select("id, title, event_date")
      .in("id", eventIds);
    (events || []).forEach((e) => (eventsById[e.id] = e));
  }

  return res.status(200).json({
    tickets: (regs || []).map((r) => ({
      id: r.id,
      code: r.ticket_code,
      paid: !!r.paid,
      external: !!r.external,
      option: r.option,
      amount: r.amount,
      quantity: r.quantity || 1,
      event: r.event_id ? eventsById[r.event_id] || null : null
    }))
  });
}

// ---------- Retrouver mon billet : renvoi par email ----------
// Renvoie par email les billets liés à cette adresse (pour un événement, ou tous ceux à venir).
// La réponse est toujours la même, qu'il y ait une inscription ou non : on ne révèle pas
// à un inconnu qui est inscrit à quoi.
async function handleResendTickets(req, res) {
  const email = String(req.body.email || "").trim().toLowerCase();
  const { eventId } = req.body;
  const generic = {
    ok: true,
    message: "Si une inscription correspond à cet email, ton billet vient de t'être renvoyé. Pense à vérifier tes spams."
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "L'adresse email ne semble pas valide." });
  }

  const { data: profiles } = await supabaseAdmin.from("profiles").select("id").ilike("email", email);
  const userIds = (profiles || []).map((p) => p.id);

  // Deux recherches simples : inscriptions sans compte (email saisi) et inscriptions des comptes
  const lookups = [supabaseAdmin.from("registrations").select("id, event_id, paid, external, created_at").eq("guest_email", email)];
  if (userIds.length) {
    lookups.push(supabaseAdmin.from("registrations").select("id, event_id, paid, external, created_at").in("user_id", userIds));
  }
  const results = await Promise.all(lookups);
  if (results.some((r) => r.error)) {
    console.error("Erreur recherche billets:", results.find((r) => r.error).error);
    return res.status(200).json(generic);
  }
  const regs = results
    .flatMap((r) => r.data || [])
    .filter((r) => r.event_id && (r.paid || r.external) && (!eventId || r.event_id === eventId))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  // Seulement les événements pas encore passés (ou d'aujourd'hui)
  const eventIds = [...new Set((regs || []).map((r) => r.event_id))];
  let upcoming = new Set();
  if (eventIds.length) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { data: evs } = await supabaseAdmin.from("events").select("id").in("id", eventIds).gte("event_date", since);
    upcoming = new Set((evs || []).map((e) => e.id));
  }
  for (const r of (regs || []).filter((r) => upcoming.has(r.event_id)).slice(0, 5)) {
    await sendRegistrationEmail(supabaseAdmin, r.id, { force: true });
  }
  return res.status(200).json(generic);
}

// ---------- Réservation pour un événement à lien de paiement externe ----------
async function handleExternalReservation(req, res) {
  const { eventId } = req.body;
  if (!eventId) return res.status(400).json({ error: "eventId manquant" });

  const user = await getUserFromRequest(req);
  let guest = null;
  let phone = null;
  if (!user) {
    guest = readGuest(req.body);
    if (guest.error) return res.status(400).json({ error: guest.error });
    phone = guest.phone;
  } else {
    const p = readPhone(req.body.guestPhone);
    if (p.error) return res.status(400).json({ error: p.error });
    phone = p.phone;
  }
  const quantity = parseQuantity(req.body.quantity);

  const { data: event } = await supabaseAdmin
    .from("events")
    .select("id, price_member, price_nonmember, sumup_link, approved, is_free, seats, taken, event_date, venue_managed")
    .eq("id", eventId)
    .maybeSingle();
  if (!event || !event.approved || !event.sumup_link) {
    return res.status(404).json({ error: "Événement introuvable" });
  }
  const full = seatsError(event, quantity);
  if (full) return res.status(409).json({ error: full });

  let isMember = false;
  if (user) {
    const { data: blocked } = await supabaseAdmin
      .from("event_blocks")
      .select("id")
      .eq("event_id", eventId)
      .eq("blocked_user_id", user.id)
      .maybeSingle();
    if (blocked) return res.status(403).json({ error: "Tu ne peux pas t'inscrire à cet événement." });
    const { data: profile } = await supabaseAdmin.from("profiles").select("is_member").eq("id", user.id).maybeSingle();
    isMember = !!profile?.is_member;
  }

  const chosenOptions = await loadChosenOptions(supabaseAdmin, eventId, req.body);
  const amount = roundCents(
    entryTotal(event, { isMember, quantity, advancePriceForAll: ADVANCE_PRICE_FOR_ALL }) + optionsTotal(chosenOptions)
  );

  let reg;
  try {
    reg = await insertRegistration(supabaseAdmin, {
      event_id: eventId,
      user_id: user ? user.id : null,
      guest_name: guest?.name || null,
      guest_email: guest?.email || null,
      guest_phone: phone,
      no_photo: !!req.body.noPhoto,
      quantity,
      attendee_names: readAttendeeNames(req.body.attendeeNames, quantity),
      heard_from: readHeardFrom(req.body),
      referrer_id: await resolveReferrer(supabaseAdmin, req.body.refCode, user?.id),
      option: "billet",
      amount,
      paid: false,
      external: true,
      reservation_expires_at: venueHoldExpiresAt(event) || reservationExpiresAt()
    });
  } catch (err) {
    console.error("Erreur réservation externe:", err);
    return res.status(500).json({ error: "Erreur lors de la réservation" });
  }
  await insertOptions(supabaseAdmin, reg.id, chosenOptions);
  await optInFromRegistration(supabaseAdmin, req.body, reg);
  // La place est comptée dès la réservation : l'app ne peut pas savoir quand le lien
  // SumUp externe est payé. En cas de désistement, l'admin annule la réservation.
  await addTaken(supabaseAdmin, eventId, quantity);
  const emailed = await sendRegistrationEmail(supabaseAdmin, reg.id);

  return res.status(200).json({ registrationId: reg.id, amount, emailed });
}

// ---------- Création du paiement ----------
async function handleCheckout(req, res) {
  const { eventId, option } = req.body;

  if (!eventId || !option) {
    return res.status(400).json({ error: "Paramètres manquants (eventId, option)" });
  }

  const isMembership = eventId === "membership";
  const user = await getUserFromRequest(req);

  // Sans compte : possible pour un événement (pas pour l'adhésion), avec nom + email
  let guest = null;
  let phone = null;
  if (!user) {
    if (isMembership) return res.status(401).json({ error: "Connecte-toi pour adhérer en ligne" });
    guest = readGuest(req.body, { requireEmail: true });
    if (guest.error) return res.status(400).json({ error: guest.error });
    phone = guest.phone;
  } else if (!isMembership) {
    const p = readPhone(req.body.guestPhone);
    if (p.error) return res.status(400).json({ error: p.error });
    phone = p.phone;
  }

  let isMember = false;
  if (user) {
    const { data: profile } = await supabaseAdmin.from("profiles").select("is_member").eq("id", user.id).maybeSingle();
    isMember = !!profile?.is_member;
  }

  let quantity = isMembership ? 1 : parseQuantity(req.body.quantity);
  let amount = 0;
  let chosenOptions = [];
  let description = "Spritz Connection — adhésion";
  let usedReferralCredit = false;
  let giftAllowed = false;
  let giftEvent = null;
  let sospesoPlace = null;
  const sospesi = isMembership ? 0 : sospesoCount(req.body.sospesi);
  let sumupAccount = null; // compte SumUp du lieu (null = compte de Spritz Connection)

  if (isMembership) {
    amount = MEMBERSHIP_PRICE;
  } else {
    const { data: event, error: eventError } = await supabaseAdmin
      .from("events")
      .select("id, title, price_member, price_nonmember, is_free, sumup_link, seats, taken, approved, venue_id, venue_managed, event_date")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError || !event || !event.approved) {
      return res.status(404).json({ error: "Événement introuvable" });
    }
    if (event.sumup_link) {
      return res.status(400).json({ error: "Cet événement se règle via son propre lien de paiement." });
    }

    // Soirée organisée et vendue par le lieu lui-même : nos cartes cadeaux n'y sont pas acceptées
    giftAllowed = !event.venue_managed;
    giftEvent = event;

    // Compte SumUp du lieu, s'il en a un
    if (event.venue_id) {
      const { data: venue } = await supabaseAdmin.from("venues").select("sumup_account").eq("id", event.venue_id).maybeSingle();
      sumupAccount = venue?.sumup_account || null;
    }

    // Événement « à formules » : pas de billet d'entrée, le nombre de personnes est le total
    // des quantités de formules choisies.
    const allOptions = await loadEventOptions(supabaseAdmin, eventId);
    const formulaMode = isFormulaEvent(event, allOptions);
    chosenOptions = pickOptions(allOptions, req.body);
    if (formulaMode) {
      quantity = chosenOptions.reduce((sum, o) => sum + o.quantity, 0);
      if (quantity < 1) return res.status(400).json({ error: "Choisis au moins une formule." });
      if (quantity > MAX_GROUP) {
        return res.status(400).json({ error: `Une réservation est limitée à ${MAX_GROUP} personnes.` });
      }
    }

    const full = seatsError(event, quantity);
    if (full) return res.status(409).json({ error: full });

    // Places offertes à un inconnu, payées avec la réservation
    if (sospesi) {
      sospesoPlace = (await sospesoIsOpen(supabaseAdmin)) ? await sospesoVenue(supabaseAdmin, event, allOptions) : null;
      if (!sospesoPlace) return res.status(400).json({ error: "On ne peut pas laisser de Spritz Sospeso sur cette soirée." });
    }

    if (user) {
      const { data: blocked } = await supabaseAdmin
        .from("event_blocks")
        .select("id")
        .eq("event_id", eventId)
        .eq("blocked_user_id", user.id)
        .maybeSingle();
      if (blocked) {
        return res.status(403).json({ error: "Tu ne peux pas t'inscrire à cet événement." });
      }
    }

    amount =
      (formulaMode ? 0 : entryTotal(event, { isMember, quantity, advancePriceForAll: ADVANCE_PRICE_FOR_ALL })) +
      optionsTotal(chosenOptions);

    if (option === "both" && user && !isMember && !ADVANCE_PRICE_FOR_ALL) {
      amount += MEMBERSHIP_PRICE;
    }

    // Programme de parrainage : une entrée gratuite réduit le total du prix d'une place
    // (jamais l'adhésion), à condition d'en avoir vraiment gagné une.
    // Événement à formules : une place = la formule la moins chère parmi celles choisies.
    if (user && req.body.useReferralCredit) {
      const available = await availableReferralCredits(supabaseAdmin, user.id);
      const unitEntryPrice = formulaMode
        ? Math.min(...chosenOptions.map((o) => Number(o.price) || 0))
        : entryTotal(event, { isMember, quantity: 1, advancePriceForAll: ADVANCE_PRICE_FOR_ALL });
      if (available > 0 && unitEntryPrice > 0) {
        amount = Math.max(0, amount - unitEntryPrice);
        usedReferralCredit = true;
      }
    }

    description = `Spritz Connection — ${event.title}${quantity > 1 ? ` (${quantity} pers.)` : ""}`;
  }

  amount = roundCents(amount);
  if (amount < 0) {
    return res.status(400).json({ error: "Montant invalide" });
  }
  if (amount === 0 && !usedReferralCredit) {
    return res.status(400).json({ error: "Montant invalide" });
  }

  // Entrée gratuite de parrainage qui couvre tout le montant : pas de paiement à faire,
  // on inscrit directement la personne comme "payée" (comme pour un événement gratuit).
  if (amount === 0 && usedReferralCredit && !sospesi) {
    let freeReg;
    try {
      freeReg = await insertRegistration(supabaseAdmin, {
        event_id: eventId,
        user_id: user.id,
        guest_phone: phone,
        no_photo: !!req.body.noPhoto,
        quantity,
        attendee_names: readAttendeeNames(req.body.attendeeNames, quantity),
        heard_from: readHeardFrom(req.body),
        referrer_id: await resolveReferrer(supabaseAdmin, req.body.refCode, user?.id),
        option,
        amount: 0,
        paid: true,
        paid_at: new Date().toISOString(),
        used_referral_credit: true
      });
    } catch (err) {
      console.error("Erreur insertion registration (parrainage):", err);
      return res.status(500).json({ error: "Erreur lors de l'inscription" });
    }
    await insertOptions(supabaseAdmin, freeReg.id, chosenOptions);
    await optInFromRegistration(supabaseAdmin, req.body, freeReg);
    await addTaken(supabaseAdmin, eventId, quantity);
    await settleReferralOnPaid(supabaseAdmin, { user_id: user.id, used_referral_credit: true });
    await sendRegistrationEmail(supabaseAdmin, freeReg.id);
    return res.status(200).json({ free: true, registrationId: freeReg.id });
  }

  // Carte cadeau : couvre tout ou partie du total (amount reste le prix complet ;
  // gift_amount est la part de la carte, le reste se paie en ligne)
  let giftCard = null;
  let toPay = amount;
  let regId = randomUUID();
  let giftFields = {};
  if (req.body.giftCode) {
    if (!giftAllowed) return res.status(400).json({ error: "Les bons cadeaux ne sont pas acceptés ici." });
    giftCard = await findGiftCard(supabaseAdmin, req.body.giftCode);
    const problem = giftProblem(giftCard) || giftEventProblem(giftCard, giftEvent);
    if (problem) return res.status(400).json({ error: problem });
    const split = splitWithGift(amount, giftCard.value);
    toPay = split.toPay;
    giftFields = { gift_card_id: giftCard.id, gift_amount: split.gift };
  }
  const releaseGift = async () => {
    if (giftCard) {
      await supabaseAdmin.from("gift_cards").update({ hold_until: null, hold_registration_id: null })
        .eq("id", giftCard.id).eq("hold_registration_id", regId);
    }
  };

  // Le bon cadeau et le parrainage ne paient jamais les places offertes
  toPay = roundCents(toPay + sospesi * SOSPESO_PRICE);

  // Clés SumUp du bon compte (celui du lieu, ou celui de Spritz Connection)
  const creds = sumupCredentials(sumupAccount);
  if (!creds && toPay > 0) {
    console.error("Compte SumUp non configuré :", sumupAccount || "(compte par défaut)");
    return res.status(503).json({ error: "Le paiement en ligne n'est pas encore disponible pour cet événement." });
  }

  if (giftCard) {
    const hold = await holdGiftCard(supabaseAdmin, giftCard, regId, { confirmPaid: markPaid });
    if (hold.error) return res.status(409).json({ error: hold.error });
  }

  // 1. On crée l'inscription d'abord (non payée), pour connaître son identifiant
  //    et y renvoyer le participant après le paiement.
  let reg;
  try {
    reg = await insertRegistration(supabaseAdmin, {
      id: regId,
      ...giftFields,
      event_id: isMembership ? null : eventId,
      user_id: user ? user.id : null,
      guest_name: guest?.name || null,
      guest_email: guest?.email || null,
      guest_phone: phone,
      no_photo: !!req.body.noPhoto,
      quantity,
      attendee_names: readAttendeeNames(req.body.attendeeNames, quantity),
      heard_from: readHeardFrom(req.body),
      referrer_id: isMembership ? null : await resolveReferrer(supabaseAdmin, req.body.refCode, user?.id),
      option,
      amount,
      paid: false,
      used_referral_credit: usedReferralCredit,
      ...(creds?.account ? { sumup_account: creds.account } : {})
    });
  } catch (err) {
    console.error("Erreur insertion registration:", err);
    await releaseGift();
    return res.status(500).json({ error: "Erreur lors de l'inscription" });
  }
  await insertOptions(supabaseAdmin, reg.id, chosenOptions);
  await optInFromRegistration(supabaseAdmin, req.body, reg);

  if (sospesi) {
    try {
      let giver = guest;
      if (!giver) {
        const { data: profile } = await supabaseAdmin.from("profiles").select("name").eq("id", user.id).maybeSingle();
        giver = { name: profile?.name, email: user.email };
      }
      await insertSospesi(supabaseAdmin, {
        count: sospesi, place: sospesoPlace, purchaseId: reg.id, registrationId: reg.id,
        name: giver.name, email: giver.email, message: req.body.sospesoMessage, signature: req.body.sospesoSignature
      });
    } catch (err) {
      console.error("Erreur places offertes:", err);
      await supabaseAdmin.from("registrations").delete().eq("id", reg.id);
      return res.status(500).json({ error: "Erreur lors de l'inscription" });
    }
  }

  // Carte cadeau qui couvre tout : rien à payer, l'inscription est confirmée tout de suite
  if (giftCard && toPay === 0) {
    await markPaid(reg.id);
    return res.status(200).json({ free: true, registrationId: reg.id });
  }

  // 2. Création du paiement SumUp
  // Pas de customer_id : SumUp attend l'identifiant d'un client SumUp, pas un e-mail
  // (l'envoyer renvoyait « Validation error / customer_id » et bloquait tous les paiements).
  const response = await fetch("https://api.sumup.com/v0.1/checkouts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${creds.apiKey}`
    },
    body: JSON.stringify({
      checkout_reference: `${reg.id}`,
      amount: toPay,
      ...(giftCard ? { valid_until: new Date(Date.now() + CHECKOUT_MINUTES * 60000).toISOString() } : {}),
      currency: "EUR",
      merchant_code: creds.merchantCode,
      description,
      redirect_url: `${process.env.PUBLIC_APP_URL}/ticket/${reg.id}`,
      return_url: `${process.env.PUBLIC_APP_URL}/api/sumup-webhook`,
      hosted_checkout: { enabled: true }
    })
  });

  const data = await response.json();

  if (!response.ok || !data.hosted_checkout_url) {
    console.error("Erreur SumUp:", data);
    await supabaseAdmin.from("registration_options").delete().eq("registration_id", reg.id);
    await supabaseAdmin.from("registrations").delete().eq("id", reg.id);
    return res.status(502).json({ error: data.message || "Échec de création du paiement SumUp" });
  }

  await supabaseAdmin.from("registrations").update({ sumup_checkout_id: data.id }).eq("id", reg.id);

  return res.status(200).json({
    url: data.hosted_checkout_url,
    checkoutId: data.id,
    registrationId: reg.id,
    amount
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Méthode non autorisée" });
  }

  try {
    const action = req.body?.action;
    if (action === "ticket") return await handleTicket(req, res);
    if (action === "my-tickets") return await handleMyTickets(req, res);
    if (action === "external-reservation") return await handleExternalReservation(req, res);
    if (action === "resend-tickets") return await handleResendTickets(req, res);
    if (action === "delete-account") {
      const user = await getUserFromRequest(req);
      if (!user) return res.status(401).json({ error: "Connecte-toi pour supprimer ton compte." });
      try {
        await deleteAccount(supabaseAdmin, user);
        return res.status(200).json({ ok: true });
      } catch (e) {
        console.error("Suppression de compte:", e);
        return res.status(500).json({ error: "Suppression impossible pour le moment. Écris-nous et on s'en occupe." });
      }
    }
    if (action === "gift-buy" || action === "gift-get" || action === "gift-check") {
      const { status, ...result } =
        action === "gift-buy" ? await buyGiftCard(supabaseAdmin, req.body)
        : action === "gift-get" ? await readGiftCard(supabaseAdmin, req.body.id)
        : await checkGiftCode(supabaseAdmin, req.body.code);
      return res.status(status).json(result);
    }
    if (typeof action === "string" && action.startsWith("sospeso-")) {
      const db = supabaseAdmin;
      const user = action === "sospeso-buy" || action === "sospeso-take" ? await getUserFromRequest(req) : null;
      const { status, ...result } =
        action === "sospeso-status" ? await sospesoStatus(db)
        : action === "sospeso-buy" ? await buySospeso(db, req.body, user)
        : action === "sospeso-paid" ? await sospesoThanksPage(db, req.body.id)
        : action === "sospeso-take" ? await takeSospeso(db, req.body, user)
        : action === "sospeso-return" ? await returnSospeso(db, req.body.registrationId)
        : action === "sospeso-thank" ? await thankSospeso(db, req.body.registrationId, req.body.thanks)
        : { status: 400, error: "Action inconnue" };
      return res.status(status).json(result);
    }
    if (action === "claim-external") {
      const result = await claimExternalRegistration(supabaseAdmin, req.body || {});
      if (result.error) return res.status(result.status || 400).json({ error: result.error });
      return res.status(200).json({ ok: true, matched: result.matched, message: result.message });
    }
    return await handleCheckout(req, res);
  } catch (err) {
    console.error("Erreur serveur:", err);
    return res.status(500).json({ error: "Erreur serveur lors du paiement" });
  }
}
