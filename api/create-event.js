// Déploiement Vercel : POST /api/create-event
// Endpoint protégé par un mot de passe admin simple (pas d'auth utilisateur pour l'instant).
// Un seul fichier gère plusieurs actions (create / update / duplicate / delete)
// pour rester sous la limite de fonctions serverless du plan Vercel Hobby.

import { notifyWaitlist } from "./_waitlist.js";
import { notifyNewPublicEvent } from "./_push.js";
import { createClient } from "@supabase/supabase-js";
import { geocodeAddress } from "./_geocode.js";
import { sendRegistrationEmail } from "./_email.js";
import { confirmExternalPayment } from "./_registration.js";

const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Les champs "datetime-local" du navigateur envoient une heure sans fuseau
// (ex. "2026-10-02T19:00"). Le serveur Vercel tourne en UTC : sans conversion,
// 19:00 était enregistré comme 19:00 UTC, soit 21:00 à Paris.
// On interprète donc toute heure sans fuseau comme une heure de Paris.
function parisOffsetMs(ts) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(new Date(ts));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ts / 1000) * 1000;
}

function parisToISO(value) {
  if (!value || typeof value !== "string") return value;
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(value)) return value;
  const [datePart, timePart = "00:00"] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [h, mi] = timePart.split(":").map(Number);
  const wallClock = Date.UTC(y, m - 1, d, h || 0, mi || 0);
  let utc = wallClock - parisOffsetMs(wallClock);
  const check = parisOffsetMs(utc);
  if (wallClock - check !== utc) utc = wallClock - check;
  return new Date(utc).toISOString();
}

// Gratuit = aucun prix, aucune formule payante et aucun lien de paiement.
// (Sans ce calcul, une soirée créée ou dupliquée depuis l'admin restait « payante à 0 € ».)
function computeIsFree({ price_member, price_nonmember, sumupLink, options }) {
  const hasPaidOption =
    Array.isArray(options) && options.some((o) => o && o.label && o.price !== "" && Number(o.price) > 0);
  return !(Number(price_member) > 0) && !(Number(price_nonmember) > 0) && !sumupLink && !hasPaidOption;
}

async function replaceOptions(eventId, options) {
  await supabaseAdmin.from("event_options").delete().eq("event_id", eventId);
  if (Array.isArray(options) && options.length > 0) {
    const optionRows = options
      .filter((o) => o.label && o.price !== "")
      .map((o) => {
        const onsite = Number(o.onsite_price);
        return {
          event_id: eventId,
          label: o.label,
          price: Number(o.price) || 0,
          onsite_price: onsite > 0 ? onsite : null,
          payment_link: o.payment_link ? String(o.payment_link).trim() || null : null
        };
      });
    if (optionRows.length > 0) {
      const { error } = await supabaseAdmin.from("event_options").insert(optionRows);
      if (error) console.error("Erreur insertion options:", error);
    }
  }
}

async function deleteEventCascade(eventId) {
  // 1. Options choisies lors des inscriptions à cet événement
  const { data: regs } = await supabaseAdmin
    .from("registrations")
    .select("id")
    .eq("event_id", eventId);
  const regIds = (regs || []).map((r) => r.id);
  if (regIds.length > 0) {
    await supabaseAdmin.from("registration_options").delete().in("registration_id", regIds);
  }

  // 2. Inscriptions
  await supabaseAdmin.from("registrations").delete().eq("event_id", eventId);

  // 3. Options de l'événement
  await supabaseAdmin.from("event_options").delete().eq("event_id", eventId);

  // 4. Invitations et blocages
  await supabaseAdmin.from("event_invites").delete().eq("event_id", eventId);
  await supabaseAdmin.from("event_blocks").delete().eq("event_id", eventId);

  // 5. Photos (Storage + table)
  const { data: files } = await supabaseAdmin.storage.from("event-photos").list(eventId);
  if (files && files.length > 0) {
    const paths = files.map((f) => `${eventId}/${f.name}`);
    await supabaseAdmin.storage.from("event-photos").remove(paths);
  }
  await supabaseAdmin.from("event_photos").delete().eq("event_id", eventId);

  // 6. L'événement lui-même
  const { error } = await supabaseAdmin.from("events").delete().eq("id", eventId);
  return error;
}

// ---------- Soirées créées par un lieu partenaire (formule « l'app seule ») ----------
// Le lieu s'identifie avec le code de son lien privé /lieu/<code> (venues.access_token).
// Il ne peut créer, modifier ou supprimer que les soirées de son propre lieu.
// Une soirée payante se règle par le lien de paiement SumUp du lieu (events.sumup_link) :
// l'argent arrive directement sur son compte SumUp, la réservation sert de justificatif.
// Ses soirées sont publiques : tous les inscrits de l'app les voient, comme les autres.
const VENUE_FIELDS = "id, title, description, event_date, address, phone, price_member, price_nonmember, seats, taken, category, sumup_link, cover_photo_url, venue_id, venue_managed";

function cleanText(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function readVenueEvent(body, venue) {
  const title = cleanText(body.title, 120);
  const description = cleanText(body.description, 4000);
  const address = cleanText(body.address, 300) || venue.address || "";
  const phone = cleanText(body.phone, 40) || venue.contact_phone || "";
  const price = Math.max(0, Math.round((Number(String(body.price ?? "").replace(",", ".")) || 0) * 100) / 100);
  const seats = Math.max(0, parseInt(body.seats, 10) || 0);
  const sumupLink = cleanText(body.sumupLink, 500);
  const coverPhotoUrl = cleanText(body.coverPhotoUrl, 500);
  const category = cleanText(body.category, 40) || "autre";

  if (!title) return { error: "Donnez un titre à la soirée." };
  if (!body.event_date) return { error: "Indiquez la date et l'heure de la soirée." };
  if (!address) return { error: "Indiquez l'adresse de la soirée." };
  if (!phone) return { error: "Indiquez un numéro de téléphone de contact." };
  if (price > 0 && !/^https:\/\/\S+$/i.test(sumupLink)) {
    return { error: "Pour une soirée payante, collez votre lien de paiement SumUp (il commence par https://)." };
  }
  if (sumupLink && !/^https:\/\/\S+$/i.test(sumupLink)) {
    return { error: "Le lien de paiement doit commencer par https://" };
  }
  if (coverPhotoUrl && !/^https:\/\/\S+$/i.test(coverPhotoUrl)) {
    return { error: "Le lien de la photo doit commencer par https://" };
  }

  const eventDate = parisToISO(String(body.event_date));
  if (Number.isNaN(new Date(eventDate).getTime())) return { error: "Date de la soirée invalide." };

  return {
    row: {
      title,
      organizer: venue.name,
      description,
      event_date: eventDate,
      address,
      phone,
      // Un seul prix pour tous (le tarif membre est réservé aux soirées Spritz Connection).
      price_member: price,
      price_nonmember: price,
      seats,
      category,
      visibility: "public",
      venue_id: venue.id,
      sumup_link: price > 0 ? sumupLink : null,
      is_free: price <= 0,
      cover_photo_url: coverPhotoUrl || null
    }
  };
}

async function handleVenue(req, res) {
  const { venueToken, action, eventId } = req.body;
  const tok = String(venueToken || "").trim();
  if (!/^[0-9a-f]{16,64}$/.test(tok)) return res.status(401).json({ error: "Lien d'accès invalide" });
  const { data: venue } = await supabaseAdmin
    .from("venues")
    .select("id, name, address, contact_phone")
    .eq("access_token", tok)
    .maybeSingle();
  if (!venue) return res.status(401).json({ error: "Lien d'accès invalide ou désactivé" });

  // Toute action sur une soirée existante vérifie qu'elle appartient bien à ce lieu.
  async function ownEvent() {
    if (!eventId) return null;
    const { data } = await supabaseAdmin.from("events").select(VENUE_FIELDS).eq("id", eventId).maybeSingle();
    // Seules les soirées créées par le lieu lui-même : jamais celles organisées par Spritz Connection.
    return data && data.venue_id === venue.id && data.venue_managed ? data : null;
  }

  if (action === "venue-list") {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { data } = await supabaseAdmin
      .from("events")
      .select(VENUE_FIELDS)
      .eq("venue_id", venue.id)
      .eq("venue_managed", true)
      .gte("event_date", since)
      .order("event_date", { ascending: true });
    return res.status(200).json({ events: data || [] });
  }

  if (action === "venue-delete") {
    const ev = await ownEvent();
    if (!ev) return res.status(404).json({ error: "Soirée introuvable" });
    const { count } = await supabaseAdmin
      .from("registrations")
      .select("id", { count: "exact", head: true })
      .eq("event_id", ev.id);
    if (count > 0) {
      return res.status(409).json({
        error: "Cette soirée a déjà des réservations : elle ne peut plus être supprimée ici. Contactez Spritz Connection pour l'annuler et prévenir les inscrits."
      });
    }
    const error = await deleteEventCascade(ev.id);
    if (error) throw error;
    return res.status(200).json({ success: true });
  }

  // Le lieu confirme (ou annule) un paiement reçu sur son lien SumUp, par le code de réservation.
  if (action === "venue-mark-paid") {
    const ev = await ownEvent();
    if (!ev) return res.status(404).json({ error: "Soirée introuvable" });
    const code = cleanText(req.body.code, 40);
    if (!code) return res.status(400).json({ error: "Code de réservation manquant" });
    const paid = req.body.paid !== false;
    const { data: reg } = await supabaseAdmin
      .from("registrations")
      .select("id, paid, external, reservation_expired_at, reservation_expires_at")
      .eq("event_id", ev.id)
      .eq("ticket_code", code)
      .maybeSingle();
    if (!reg || !reg.external) return res.status(404).json({ error: "Réservation introuvable" });
    if (reg.paid === paid) return res.status(200).json({ ok: true, changed: false });
    if (paid) {
      // Accepté même après l'expiration de la réservation (les places sont alors recomptées)
      const result = await confirmExternalPayment(supabaseAdmin, reg.id);
      if (result.error) return res.status(result.status || 400).json({ error: result.error });
      if (result.viaLink) await sendRegistrationEmail(supabaseAdmin, reg.id, { force: true }); // le billet part seulement maintenant
      return res.status(200).json({ ok: true, ...result });
    }
    const { error } = await supabaseAdmin
      .from("registrations")
      .update({ paid: false, paid_at: null })
      .eq("id", reg.id)
      .eq("paid", true)
      .is("reservation_expired_at", null);
    if (error) throw error;
    return res.status(200).json({ ok: true, changed: true });
  }

  const parsed = readVenueEvent(req.body, venue);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const row = parsed.row;
  const { latitude, longitude } = await geocodeAddress(row.address);

  if (action === "venue-update") {
    const ev = await ownEvent();
    if (!ev) return res.status(404).json({ error: "Soirée introuvable" });
    if (row.seats > 0 && row.seats < (ev.taken || 0)) {
      return res.status(400).json({ error: `Il y a déjà ${ev.taken} places réservées : le nombre de places ne peut pas être plus bas.` });
    }
    const { data, error } = await supabaseAdmin
      .from("events")
      .update({ ...row, latitude, longitude })
      .eq("id", ev.id)
      .select(VENUE_FIELDS)
      .single();
    if (error) throw error;
    await notifyWaitlist(supabaseAdmin, data.id);
    return res.status(200).json({ event: data });
  }

  if (action === "venue-create") {
    if (new Date(row.event_date).getTime() < Date.now()) {
      return res.status(400).json({ error: "La date de la soirée est déjà passée." });
    }
    const { data, error } = await supabaseAdmin
      .from("events")
      .insert({ ...row, taken: 0, approved: true, venue_managed: true, latitude, longitude })
      .select("*")
      .single();
    if (error) throw error;
    await notifyNewPublicEvent(supabaseAdmin, data).catch((err) => {
      console.error("Notifications du nouvel événement non envoyées :", err);
    });
    const { id, title, event_date } = data;
    return res.status(200).json({ event: { id, title, event_date } });
  }

  return res.status(400).json({ error: "Action inconnue" });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Méthode non autorisée" });
  }

  const {
    adminSecret,
    action,
    eventId,
    newDate,
    title,
    organizer,
    description,
    event_date,
    address,
    phone,
    price_member,
    price_nonmember,
    seats,
    category,
    visibility,
    invitedUserIds,
    venueId,
    sumupLink,
    coverPhotoUrl,
    options
  } = req.body;

  // Un lieu partenaire (formule « l'app seule ») gère ses propres soirées depuis son
  // espace /lieu/<code>, sans mot de passe administrateur : voir handleVenue plus bas.
  if (req.body.venueToken && !adminSecret) {
    try {
      return await handleVenue(req, res);
    } catch (err) {
      console.error("Erreur soirée lieu:", err);
      return res.status(500).json({ error: "Erreur serveur" });
    }
  }

  if (!adminSecret || adminSecret !== process.env.ADMIN_SECRET) {
    return res.status(401).json({ error: "Mot de passe administrateur incorrect" });
  }

  try {
    // --- SUPPRESSION ---
    if (action === "delete") {
      if (!eventId) {
        return res.status(400).json({ error: "eventId manquant" });
      }
      const error = await deleteEventCascade(eventId);
      if (error) {
        console.error("Erreur suppression événement:", error);
        return res.status(500).json({ error: "Erreur lors de la suppression de l'événement" });
      }
      return res.status(200).json({ success: true });
    }

    // --- DUPLICATION ---
    if (action === "duplicate") {
      if (!eventId || !newDate) {
        return res.status(400).json({ error: "eventId ou newDate manquant" });
      }
      const { data: source, error: sourceError } = await supabaseAdmin
        .from("events")
        .select("*")
        .eq("id", eventId)
        .single();
      if (sourceError || !source) {
        return res.status(404).json({ error: "Événement source introuvable" });
      }

      const { data: created, error: insertError } = await supabaseAdmin
        .from("events")
        .insert({
          title: source.title,
          organizer: source.organizer,
          description: source.description,
          event_date: parisToISO(newDate),
          address: source.address,
          phone: source.phone,
          price_member: source.price_member,
          price_nonmember: source.price_nonmember,
          seats: source.seats,
          taken: 0,
          category: source.category,
          visibility: source.visibility,
          venue_id: source.venue_id,
          sumup_link: source.sumup_link,
          is_free: source.is_free,
          cover_photo_url: source.cover_photo_url,
          latitude: source.latitude,
          longitude: source.longitude,
          approved: true
        })
        .select()
        .single();

      if (insertError) {
        console.error("Erreur duplication événement:", insertError);
        return res.status(500).json({ error: "Erreur lors de la duplication de l'événement" });
      }

      const { data: sourceOptions } = await supabaseAdmin
        .from("event_options")
        .select("label, price, onsite_price, payment_link")
        .eq("event_id", eventId);
      if (sourceOptions && sourceOptions.length > 0) {
        await replaceOptions(created.id, sourceOptions);
      }

      // Une duplication publique constitue une nouvelle publication.
      await notifyNewPublicEvent(supabaseAdmin, created).catch((err) => {
        console.error("Notifications du nouvel événement non envoyées :", err);
      });

      return res.status(200).json({ event: created });
    }

    // --- MODIFICATION ---
    if (action === "update") {
      if (!eventId) {
        return res.status(400).json({ error: "eventId manquant" });
      }
      if (!title || !organizer || !event_date || !address || !phone) {
        return res.status(400).json({ error: "Champs obligatoires manquants" });
      }

      const { latitude, longitude } = await geocodeAddress(address);

      const { data, error } = await supabaseAdmin
        .from("events")
        .update({
          title,
          organizer,
          description: description || "",
          event_date: parisToISO(event_date),
          address,
          phone,
          price_member: Number(price_member) || 0,
          price_nonmember: Number(price_nonmember) || 0,
          seats: Number(seats) || 0,
          category: category || "autre",
          visibility: visibility === "private" ? "private" : "public",
          venue_id: venueId || null,
          sumup_link: sumupLink || null,
          is_free: computeIsFree({ price_member, price_nonmember, sumupLink, options }),
          cover_photo_url: coverPhotoUrl ? String(coverPhotoUrl).trim() || null : null,
          latitude,
          longitude
        })
        .eq("id", eventId)
        .select()
        .single();

      if (error) {
        console.error("Erreur mise à jour événement:", error);
        return res.status(500).json({ error: "Erreur lors de la mise à jour de l'événement" });
      }

      if (visibility === "private" && Array.isArray(invitedUserIds)) {
        await supabaseAdmin.from("event_invites").delete().eq("event_id", eventId);
        if (invitedUserIds.length > 0) {
          const rows = invitedUserIds.map((userId) => ({ event_id: eventId, invited_user_id: userId }));
          const { error: inviteError } = await supabaseAdmin.from("event_invites").insert(rows);
          if (inviteError) console.error("Erreur insertion invitations:", inviteError);
        }
      }

      await replaceOptions(eventId, options);

      await notifyWaitlist(supabaseAdmin, data.id);
      return res.status(200).json({ event: data });
    }

    // --- CRÉATION (comportement par défaut) ---
    if (!title || !organizer || !event_date || !address || !phone) {
      return res.status(400).json({ error: "Champs obligatoires manquants" });
    }

    const { latitude, longitude } = await geocodeAddress(address);

    const { data, error } = await supabaseAdmin
      .from("events")
      .insert({
        title,
        organizer,
        description: description || "",
        event_date: parisToISO(event_date),
        address,
        phone,
        price_member: Number(price_member) || 0,
        price_nonmember: Number(price_nonmember) || 0,
        seats: Number(seats) || 0,
        taken: 0,
        category: category || "autre",
        visibility: visibility === "private" ? "private" : "public",
        venue_id: venueId || null,
        sumup_link: sumupLink || null,
        is_free: computeIsFree({ price_member, price_nonmember, sumupLink, options }),
        cover_photo_url: coverPhotoUrl ? String(coverPhotoUrl).trim() || null : null,
        latitude,
        longitude
      })
      .select()
      .single();

    if (error) {
      console.error("Erreur insertion événement:", error);
      return res.status(500).json({ error: "Erreur lors de la création de l'événement" });
    }

    if (visibility === "private" && Array.isArray(invitedUserIds) && invitedUserIds.length > 0) {
      const rows = invitedUserIds.map((userId) => ({ event_id: data.id, invited_user_id: userId }));
      const { error: inviteError } = await supabaseAdmin.from("event_invites").insert(rows);
      if (inviteError) console.error("Erreur insertion invitations:", inviteError);
    }

    if (Array.isArray(options) && options.length > 0) {
      await replaceOptions(data.id, options);
    }

    // Un incident push ne doit jamais annuler la création de l'événement.
    await notifyNewPublicEvent(supabaseAdmin, data).catch((err) => {
      console.error("Notifications du nouvel événement non envoyées :", err);
    });

    return res.status(200).json({ event: data });
  } catch (err) {
    console.error("Erreur serveur:", err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
}
