// Déploiement Vercel : POST /api/manage-guests
// Protégé par ADMIN_SECRET — gère les invitations et exclusions par événement,
// et la traçabilité par lieu (regroupé ici pour rester sous la limite de fonctions
// serverless du plan Hobby).

import { createClient } from "@supabase/supabase-js";
import { sendRegistrationEmail } from "./_email.js";
import { notifyRegistration } from "./_notify.js";
import { addManyToSpritzList, unsubscribe } from "./_brevo.js";
import { privateOnlyEmails } from "./_newsletter.js";
import { geocodeAddress } from "./_geocode.js";
import { EXTERNAL_SOURCE_LABEL, isPendingImport, ingest, listLinks, setLink, processPending } from "./_external.js";
import { notifyWaitlist, waitlistFor } from "./_waitlist.js";
import { ratingsFor } from "./_ratings.js";
import { clientLink } from "./_feedback.js";
import { contactsFor, mediaFor, mediaDelete } from "./_contacts.js";
import { sendListCampaign, buildUpdateHtml } from "./_announce.js";
import { listGiftCards, cancelGiftCard } from "./_giftcards.js";
import { sendBroadcast, listBroadcasts, broadcastAudience } from "./_broadcast.js";
import {
  addTaken,
  confirmExternalPayment,
  parseQuantity,
  readAttendeeNames,
  entryTotal,
  insertRegistration,
  roundCents,
  ADVANCE_PRICE_FOR_ALL
} from "./_registration.js";

const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Méthode non autorisée" });
  }

  const { adminSecret, action, eventId, userId, value } = req.body || {};

  // Collecte automatique des réservations faites sur d'autres applications :
  // appelé par le script Gmail de l'organisateur avec sa clé d'import (pas le mot de passe admin)
  if (action === "external-ingest") {
    try {
      const { data: setting } = await supabaseAdmin.from("app_settings").select("value").eq("key", "import_secret").maybeSingle();
      if (!setting?.value || req.body.importSecret !== setting.value) {
        return res.status(401).json({ error: "Clé d'import incorrecte" });
      }
      const result = await ingest(supabaseAdmin, req.body.messages);
      // Réapplique les inscriptions en attente d'annonces rattachées après coup
      let reapplied = 0;
      for (const id of (Array.isArray(req.body.reprocess) ? req.body.reprocess : []).slice(0, 20)) {
        reapplied += await processPending(supabaseAdmin, "meet5", String(id));
      }
      return res.status(200).json({ ok: true, ...result, reapplied });
    } catch (err) {
      console.error("external-ingest:", err);
      return res.status(500).json({ error: "Erreur serveur" });
    }
  }

  if (!adminSecret || adminSecret !== process.env.ADMIN_SECRET) {
    return res.status(401).json({ error: "Mot de passe administrateur incorrect" });
  }

  try {
    // --- Message à tous (notification, bandeau dans l'app, e-mail) ---
    if (action === "broadcast-info") {
      const [audience, history] = await Promise.all([broadcastAudience(supabaseAdmin), listBroadcasts(supabaseAdmin)]);
      return res.status(200).json({ audience, history });
    }
    if (action === "broadcast-send") {
      try {
        const result = await sendBroadcast(supabaseAdmin, req.body);
        return res.status(200).json({ ok: true, ...result });
      } catch (err) {
        if (err.status === 400) return res.status(400).json({ error: err.message });
        throw err;
      }
    }
    if (action === "broadcast-hide") {
      const { error } = await supabaseAdmin.from("admin_broadcasts").update({ show_banner: false }).eq("id", req.body.broadcastId);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    // --- Nouveautés de l'app : brouillons, publication (email à la liste + notification) ---
    if (action === "updates-list") {
      const { data } = await supabaseAdmin.from("app_updates").select("*").order("created_at", { ascending: false }).limit(30);
      return res.status(200).json({ updates: data || [] });
    }
    if (action === "update-save") {
      const title = String(req.body.title || "").trim().slice(0, 140);
      const body = String(req.body.body || "").trim().slice(0, 5000);
      if (!title || !body) return res.status(400).json({ error: "Titre et texte obligatoires" });
      if (req.body.updateId) {
        const { error } = await supabaseAdmin.from("app_updates").update({ title, body }).eq("id", req.body.updateId).is("published_at", null);
        if (error) throw error;
        return res.status(200).json({ ok: true, id: req.body.updateId });
      }
      const { data, error } = await supabaseAdmin.from("app_updates").insert({ title, body }).select("id").single();
      if (error) throw error;
      return res.status(200).json({ ok: true, id: data.id });
    }
    if (action === "update-delete") {
      await supabaseAdmin.from("app_updates").delete().eq("id", req.body.updateId).is("published_at", null);
      return res.status(200).json({ ok: true });
    }
    if (action === "update-publish") {
      const { data: claimed } = await supabaseAdmin
        .from("app_updates")
        .update({ published_at: new Date().toISOString() })
        .eq("id", req.body.updateId)
        .is("published_at", null)
        .select("*");
      const upd = claimed && claimed[0];
      if (!upd) return res.status(409).json({ error: "Déjà publiée ou introuvable" });
      let campaignId = null;
      let emailError = null;
      try {
        campaignId = await sendListCampaign({
          name: `Nouveauté — ${upd.title}`,
          subject: `✨ Nouveau dans l'app : ${upd.title}`,
          previewText: upd.body.replace(/\s+/g, " ").slice(0, 110),
          html: buildUpdateHtml(upd),
          tag: "nouveaute-app"
        });
        await supabaseAdmin.from("app_updates").update({ campaign_id: campaignId }).eq("id", upd.id);
      } catch (err) {
        console.error("Campagne nouveauté:", err);
        emailError = String(err.message || err);
      }
      try {
        const { error: pushError } = await supabaseAdmin.rpc("notify_push", { payload: { type: "app_update", update_id: upd.id, title: upd.title } });
        if (pushError) console.error("Notification nouveauté:", pushError.message);
      } catch (err) {
        console.error("Notification nouveauté:", err);
      }
      return res.status(200).json({ ok: true, campaignId, emailError });
    }

    // --- Réservations venues d'autres applications ---
    if (action === "external-links") {
      return res.status(200).json({ links: await listLinks(supabaseAdmin) });
    }
    if (action === "external-link-set") {
      const { source, externalId, ignore } = req.body;
      if (!source || !externalId) return res.status(400).json({ error: "Annonce manquante" });
      const applied = await setLink(supabaseAdmin, { source, externalId, eventId: req.body.linkEventId || null, ignore: !!ignore });
      return res.status(200).json({ ok: true, applied });
    }
    if (action === "external-setup") {
      const { data: setting } = await supabaseAdmin.from("app_settings").select("value").eq("key", "import_secret").maybeSingle();
      return res.status(200).json({ importSecret: setting?.value || null });
    }

    // Liste des rapprochements Meet5 qui nécessitent une validation humaine.
    if (action === "external-review-list") {
      const { data: imports, error: importsError } = await supabaseAdmin
        .from("external_imports")
        .select("id, source, external_id, name, title, received_at")
        .eq("status", "needs_review")
        .eq("kind", "join")
        .order("received_at", { ascending: false })
        .limit(100);
      if (importsError) throw importsError;
      const reviews = [];
      for (const imp of imports || []) {
        const { data: link } = await supabaseAdmin
          .from("external_links")
          .select("event_id, title")
          .eq("source", imp.source)
          .eq("external_id", imp.external_id)
          .maybeSingle();
        if (!link?.event_id) {
          reviews.push({ ...imp, eventId: null, eventTitle: link?.title || imp.title || "Événement non rattaché", candidates: [] });
          continue;
        }
        const { data: event } = await supabaseAdmin.from("events").select("title").eq("id", link.event_id).maybeSingle();
        const { data: regs, error: regsError } = await supabaseAdmin
          .from("registrations")
          .select("id, user_id, guest_name, external_ref, paid, amount, external, sumup_checkout_id")
          .eq("event_id", link.event_id);
        if (regsError) throw regsError;
        const userIds = [...new Set((regs || []).filter((r) => r.user_id && !r.guest_name).map((r) => r.user_id))];
        const names = {};
        if (userIds.length) {
          const { data: profiles } = await supabaseAdmin.from("profiles").select("id, name").in("id", userIds);
          (profiles || []).forEach((p) => (names[p.id] = p.name));
        }
        const cleanName = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const normImportName = String(imp.name || "").replace(/[\u200B-\u200D\uFEFF\u2060]/g, "").replace(/\s+/g, " ").trim().slice(0, 80).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const externalRef = `${imp.source}:${imp.external_id}:${normImportName}`;
        const first = cleanName(imp.name).split(" ")[0];
        const candidates = (regs || [])
          .map((r) => ({ id: r.id, name: r.guest_name || names[r.user_id] || "Participant", paid: !!r.paid, amount: Number(r.amount) || 0, external: !!r.external, externalRef: r.external_ref, alreadyLinked: r.external_ref === externalRef }))
          .filter((r) => cleanName(r.name).split(" ").includes(first));
        reviews.push({
          id: imp.id,
          source: imp.source,
          external_id: imp.external_id,
          name: imp.name,
          received_at: imp.received_at,
          eventId: link.event_id,
          eventTitle: event?.title || link.title || imp.title || "Événement",
          candidates
        });
      }
      return res.status(200).json({ reviews });
    }

    // Relie une annonce Meet5 à une inscription existante, sans jamais écraser un autre lien.
    if (action === "external-review-resolve") {
      const importId = Number(req.body.importId);
      const registrationId = String(req.body.registrationId || "");
      if (!Number.isInteger(importId) || !registrationId) return res.status(400).json({ error: "Rapprochement incomplet" });
      const { data: imp } = await supabaseAdmin
        .from("external_imports")
        .select("id, source, external_id, name, status, kind")
        .eq("id", importId)
        .maybeSingle();
      if (!imp || imp.status !== "needs_review" || imp.kind !== "join") return res.status(404).json({ error: "Import à vérifier introuvable" });
      const { data: link } = await supabaseAdmin
        .from("external_links")
        .select("event_id")
        .eq("source", imp.source)
        .eq("external_id", imp.external_id)
        .maybeSingle();
      if (!link?.event_id) return res.status(409).json({ error: "L'annonce n'est pas rattachée à une soirée" });
      const { data: reg } = await supabaseAdmin
        .from("registrations")
        .select("id, event_id, external_ref")
        .eq("id", registrationId)
        .maybeSingle();
      if (!reg || reg.event_id !== link.event_id) return res.status(400).json({ error: "Cette inscription ne correspond pas à la soirée" });
      const norm = (value) => String(value || "").replace(/[\u200B-\u200D\uFEFF\u2060]/g, "").replace(/\s+/g, " ").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const ref = `${imp.source}:${imp.external_id}:${norm(imp.name)}`;
      if (reg.external_ref && reg.external_ref !== ref) return res.status(409).json({ error: "Cette inscription est déjà rattachée à une autre annonce externe." });
      if (!reg.external_ref) {
        const { error: updateError } = await supabaseAdmin.from("registrations").update({ external_ref: ref }).eq("id", reg.id).is("external_ref", null);
        if (updateError) throw updateError;
      }
      const { error: importError } = await supabaseAdmin
        .from("external_imports")
        .update({ status: "duplicate", registration_id: reg.id })
        .eq("id", imp.id)
        .eq("status", "needs_review");
      if (importError) throw importError;
      return res.status(200).json({ ok: true });
    }

    if (action === "co-requests-list") {
      const { data, error } = await supabaseAdmin
        .from("co_organizer_requests")
        .select("id, name, note, status, created_at")
        .eq("status", "pending")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return res.status(200).json({ requests: data || [] });
    }

    if (action === "co-request-moderate") {
      const { requestId, decision } = req.body;
      if (!requestId || !["approved", "rejected"].includes(decision)) {
        return res.status(400).json({ error: "Paramètres invalides" });
      }
      const { error } = await supabaseAdmin.from("co_organizer_requests").update({ status: decision }).eq("id", requestId);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    if (action === "tickets") {
      if (!eventId) return res.status(400).json({ error: "eventId manquant" });
      const { data: regs, error: regsError } = await supabaseAdmin
        .from("registrations")
        .select("id, user_id, option, amount, ticket_code, paid, paid_at, created_at, external, guest_name, guest_email, guest_phone, quantity, attendee_names, confirmation_sent_at, source, reservation_expired_at, no_photo")
        .eq("event_id", eventId)
        .or("paid.eq.true,external.eq.true")
        .is("reservation_expired_at", null)
        .order("created_at", { ascending: true });
      if (regsError) throw regsError;
      const regIds = (regs || []).map((r) => r.id);
      const userIds = [...new Set((regs || []).map((r) => r.user_id).filter(Boolean))];
      let optionsByReg = {};
      if (regIds.length > 0) {
        const { data: opts } = await supabaseAdmin
          .from("registration_options")
          .select("registration_id, label, quantity")
          .in("registration_id", regIds);
        (opts || []).forEach((o) => {
          (optionsByReg[o.registration_id] = optionsByReg[o.registration_id] || []).push(
            (o.quantity || 1) > 1 ? `${o.quantity} × ${o.label}` : o.label
          );
        });
      }
      let profilesById = {};
      if (userIds.length > 0) {
        const { data: profs } = await supabaseAdmin.from("profiles").select("id, name, email").in("id", userIds);
        (profs || []).forEach((p) => (profilesById[p.id] = p));
      }
      const { data: firsts } = await supabaseAdmin.rpc("sc_first_timers", { p_event: eventId });
      const firstSet = new Set((firsts || []).map((f) => f.registration_id));
      const { data: imported } = await supabaseAdmin
        .from("registrations")
        .select("id, guest_name, quantity, amount, paid, external, source, created_at")
        .eq("event_id", eventId)
        .eq("source", EXTERNAL_SOURCE_LABEL)
        .order("created_at", { ascending: true });
      const waitlist = await waitlistFor(supabaseAdmin, eventId);
      const ratings = await ratingsFor(supabaseAdmin, eventId);
      const contacts = await contactsFor(supabaseAdmin, eventId);
      const media = await mediaFor(supabaseAdmin, eventId);
      return res.status(200).json({
        contacts,
        media,
        pending: (imported || []).filter(isPendingImport).map((r) => ({ id: r.id, name: r.guest_name || "—", quantity: r.quantity || 1, amount: Number(r.amount) || 0 })),
        waitlist: waitlist.map((w) => ({ id: w.id, name: w.name, phone: w.phone, email: w.email, quantity: w.quantity, notified: w.status === "notified", at: w.created_at })),
        ratings,
        tickets: (regs || []).map((r) => ({
          firstTime: firstSet.has(r.id),
          id: r.id,
          code: r.ticket_code,
          amount: r.amount,
          option: r.option,
          paid: !!r.paid,
          external: !!r.external,
          name: profilesById[r.user_id]?.name || profilesById[r.user_id]?.email || r.guest_name || "—",
          quantity: r.quantity || 1,
          attendeeNames: r.attendee_names || [],
          contact: (r.user_id ? [profilesById[r.user_id]?.email, r.guest_phone] : [r.guest_email, r.guest_phone]).filter(Boolean).join(" · ") || null,
          withoutAccount: !r.user_id,
          source: r.source || null,
          hasEmail: !!(r.guest_email || (r.user_id && profilesById[r.user_id]?.email)),
          email: (r.user_id ? profilesById[r.user_id]?.email : r.guest_email) || null,
          phone: r.guest_phone || null,
          emailed: !!r.confirmation_sent_at,
          sentAt: r.confirmation_sent_at || null,
          options: optionsByReg[r.id] || [],
          noPhoto: !!r.no_photo
        }))
      });
    }

    // Suppression d'une photo ou vidéo déposée (Admin)
    if (action === "media-delete") {
      const result = await mediaDelete(supabaseAdmin, req.body.photoId);
      if (result.error) return res.status(400).json({ error: result.error });
      return res.status(200).json({ ok: true });
    }

    // Inscrit·e d'une autre application, en attente : l'équipe confirme que la personne paiera sur place
    if (action === "confirm-onsite") {
      const { registrationId } = req.body;
      if (!registrationId) return res.status(400).json({ error: "registrationId manquant" });
      const { data: ok, error: okError } = await supabaseAdmin
        .from("registrations")
        .update({ external: true })
        .eq("id", registrationId)
        .eq("source", EXTERNAL_SOURCE_LABEL)
        .eq("paid", false)
        .eq("external", false)
        .select("id, event_id, quantity");
      if (okError) throw okError;
      if (ok && ok[0]) await addTaken(supabaseAdmin, ok[0].event_id, ok[0].quantity || 1);
      return res.status(200).json({ ok: true, changed: !!(ok && ok[0]) });
    }

    // Valider (ou annuler) à la main le paiement d'une réservation faite par lien externe
    if (action === "mark-paid") {
      const { registrationId } = req.body;
      if (!registrationId) return res.status(400).json({ error: "registrationId manquant" });
      const paid = !!value;
      if (paid) {
        // Accepté même après l'expiration de la réservation (les places sont alors recomptées)
        const result = await confirmExternalPayment(supabaseAdmin, registrationId);
        if (result.error) return res.status(result.status || 400).json({ error: result.error });
        if (result.changed) {
          try { await sendRegistrationEmail(supabaseAdmin, registrationId, { force: !!result.viaLink }); } catch (e) { console.error("Billet après paiement:", e); }
        }
        return res.status(200).json({ ok: true, ...result });
      }
      const { data: updated, error: updError } = await supabaseAdmin
        .from("registrations")
        .update({ paid: false, paid_at: null })
        .eq("id", registrationId)
        .eq("external", true)
        .eq("paid", true)
        .is("reservation_expired_at", null)
        .select("id");
      if (updError) throw updError;
      // Les places d'une réservation par lien externe sont déjà comptées à la réservation :
      // annuler le paiement ne touche pas au compteur.
      return res.status(200).json({ ok: true, changed: !!(updated && updated[0]) });
    }

    // Inscription ajoutée à la main par l'admin (réservation reçue par WhatsApp, téléphone…)
    if (action === "add-registration") {
      const { eventId: evId, guestName, attendeeNames, alreadyPaid } = req.body;
      const name = String(guestName || "").trim().slice(0, 80);
      const guestEmail = String(req.body.guestEmail || "").trim().toLowerCase().slice(0, 120);
      if (guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
        return res.status(400).json({ error: "L'adresse email ne semble pas valide" });
      }
      if (!evId) return res.status(400).json({ error: "eventId manquant" });
      if (!name) return res.status(400).json({ error: "Indique le nom de la personne" });
      // Email obligatoire pour une inscription saisie à la main ; seule une liste collée
      // (réservations d'une autre application, souvent sans email) peut s'en passer
      if (!guestEmail && !req.body.fromList) {
        return res.status(400).json({ error: "Indique l'email de la personne : on y envoie son billet" });
      }
      const quantity = parseQuantity(req.body.quantity);
      const { data: ev } = await supabaseAdmin
        .from("events")
        .select("id, title, event_date, venue_id, is_free, price_member, price_nonmember, seats, taken")
        .eq("id", evId)
        .maybeSingle();
      if (!ev) return res.status(404).json({ error: "Événement introuvable" });
      const guestPhone = String(req.body.guestPhone || "").trim().slice(0, 30);
      const source = String(req.body.source || "").trim().slice(0, 40);
      const amount = ev.is_free ? 0 : roundCents(entryTotal(ev, { isMember: false, quantity, advancePriceForAll: ADVANCE_PRICE_FOR_ALL }));
      const paid = ev.is_free || !!alreadyPaid;
      const reg = await insertRegistration(supabaseAdmin, {
        event_id: evId,
        user_id: null,
        guest_name: name,
        guest_email: guestEmail || null,
        guest_phone: guestPhone || null,
        source: source || null,
        quantity,
        attendee_names: readAttendeeNames(attendeeNames, quantity),
        option: "manuel",
        amount,
        paid,
        paid_at: paid ? new Date().toISOString() : null,
        external: !paid
      });
      await addTaken(supabaseAdmin, evId, quantity);
      // Le lieu est prévenu si la soirée est aujourd'hui après 14 h (email ou pas) ; pas d'email à l'équipe
      await notifyRegistration(supabaseAdmin, reg, ev, { skipTeam: true });
      const emailed = guestEmail ? await sendRegistrationEmail(supabaseAdmin, reg.id) : false;
      const left = ev.seats ? ev.seats - (ev.taken || 0) - quantity : null;
      return res.status(200).json({ ok: true, registrationId: reg.id, code: reg.ticket_code, emailed, overbooked: left != null && left < 0 });
    }

    // Supprimer un compte membre. Ses inscriptions et messages sont gardés (billets valables,
    // historique des soirées) mais détachés du compte : le nom et l'email restent sur l'inscription.
    if (action === "delete-member") {
      const { profileId, removeFromList } = req.body;
      if (!profileId) return res.status(400).json({ error: "profileId manquant" });

      const { data: cfg } = await supabaseAdmin.from("private_config").select("value").eq("key", "admin_user_ids").maybeSingle();
      const admins = String(cfg?.value || "").split(",").map((x) => x.trim());
      if (admins.includes(profileId)) return res.status(400).json({ error: "Impossible de supprimer un compte administrateur." });

      const { data: prof } = await supabaseAdmin.from("profiles").select("id, name, email").eq("id", profileId).maybeSingle();
      if (!prof) return res.status(404).json({ error: "Membre introuvable" });

      // Inscriptions : on garde le nom et l'email sur l'inscription avant de la détacher
      const { data: regs } = await supabaseAdmin.from("registrations").select("id, guest_name, guest_email").eq("user_id", profileId);
      for (const r of regs || []) {
        await supabaseAdmin
          .from("registrations")
          .update({ user_id: null, guest_name: r.guest_name || prof.name || prof.email, guest_email: r.guest_email || prof.email })
          .eq("id", r.id);
      }
      await supabaseAdmin.from("messages").update({ user_id: null }).eq("user_id", profileId);
      await supabaseAdmin.from("events").update({ organizer_id: null }).eq("organizer_id", profileId);
      await supabaseAdmin.from("co_organizer_requests").delete().eq("user_id", profileId);

      // Supprime le compte (et, en cascade : profil, amis, invitations, notifications, avis, parrainages)
      const { error: delErr } = await supabaseAdmin.auth.admin.deleteUser(profileId);
      if (delErr) {
        console.error("Suppression compte:", delErr);
        return res.status(500).json({ error: "La suppression du compte a échoué." });
      }
      if (removeFromList && prof.email) await unsubscribe(supabaseAdmin, prof.email);
      return res.status(200).json({ ok: true, keptRegistrations: (regs || []).length });
    }

    // Rattrapage : ajoute à la liste Brevo tous les emails déjà présents dans l'app
    if (action === "brevo-sync") {
      const [{ data: profs }, { data: guests }] = await Promise.all([
        supabaseAdmin.from("profiles").select("email, name"),
        supabaseAdmin.from("registrations").select("guest_email, guest_name").not("guest_email", "is", null)
      ]);
      const contacts = [
        ...(profs || []).map((p) => ({ email: p.email, name: p.name })),
        ...(guests || []).map((g) => ({ email: g.guest_email, name: g.guest_name }))
      ];
      try {
        const excluded = await privateOnlyEmails(supabaseAdmin);
        const allowed = contacts.filter((c) => !excluded.has(String(c.email || "").trim().toLowerCase()));
        const result = await addManyToSpritzList(supabaseAdmin, allowed);
        return res.status(200).json({ ok: true, ...result });
      } catch (err) {
        return res.status(502).json({ error: String(err.message || err) });
      }
    }

    // Spritz Crew : utiliser des bons (1 = un Spritz offert, 2 = une soirée offerte)
    if (action === "crew-use-voucher") {
      const { profileId, count } = req.body;
      const n = Number(count) === 2 ? 2 : 1;
      if (!profileId) return res.status(400).json({ error: "profileId manquant" });
      const { data: p } = await supabaseAdmin.from("profiles").select("crew_vouchers_used").eq("id", profileId).maybeSingle();
      if (!p) return res.status(404).json({ error: "Membre introuvable" });
      const { data: counted } = await supabaseAdmin.rpc("crew_people", { p_profile: profileId, p_from: null, p_to: null, p_past_only: true });
      const available = Math.floor((counted || 0) / 5) - (p.crew_vouchers_used || 0);
      if (available < n) return res.status(400).json({ error: `Pas assez de bons (${Math.max(0, available)} disponible${available > 1 ? "s" : ""})` });
      const { error: updErr } = await supabaseAdmin
        .from("profiles")
        .update({ crew_vouchers_used: (p.crew_vouchers_used || 0) + n })
        .eq("id", profileId);
      if (updErr) throw updErr;
      return res.status(200).json({ ok: true, available: available - n });
    }

    // Envoyer (ou renvoyer) le billet par email — en ajoutant l'email s'il manquait
    if (action === "send-ticket") {
      const { registrationId } = req.body;
      const newEmail = String(req.body.email || "").trim().toLowerCase().slice(0, 120);
      if (!registrationId) return res.status(400).json({ error: "registrationId manquant" });
      if (newEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return res.status(400).json({ error: "L'adresse email ne semble pas valide" });
        await supabaseAdmin.from("registrations").update({ guest_email: newEmail }).eq("id", registrationId).is("user_id", null);
      }
      if (!process.env.BREVO_API_KEY) {
        return res.status(503).json({ error: "L'envoi d'emails n'est pas encore activé (clé Brevo manquante dans Vercel)." });
      }
      const sent = await sendRegistrationEmail(supabaseAdmin, registrationId, { force: true });
      if (!sent) return res.status(400).json({ error: "Email non envoyé : aucune adresse pour cette inscription, ou erreur Brevo." });
      return res.status(200).json({ ok: true });
    }

    // Cartes cadeaux vendues, et annulation après remboursement
    if (action === "gift-list") {
      return res.status(200).json({ cards: await listGiftCards(supabaseAdmin) });
    }
    if (action === "gift-cancel") {
      const done = await cancelGiftCard(supabaseAdmin, req.body.giftId);
      if (!done) return res.status(409).json({ error: "Bon déjà utilisé, déjà annulé ou en cours d'utilisation." });
      return res.status(200).json({ ok: true });
    }

    // Annuler une inscription (désistement, doublon…) : libère ses places
    if (action === "cancel-registration") {
      const { registrationId } = req.body;
      if (!registrationId) return res.status(400).json({ error: "registrationId manquant" });
      const { data: reg } = await supabaseAdmin
        .from("registrations")
        .select("id, event_id, quantity, paid, external, reservation_expired_at")
        .eq("id", registrationId)
        .maybeSingle();
      if (!reg) return res.status(404).json({ error: "Inscription introuvable" });
      await supabaseAdmin.from("registration_options").delete().eq("registration_id", reg.id);
      const { error: delError } = await supabaseAdmin.from("registrations").delete().eq("id", reg.id);
      if (delError) throw delError;
      if (reg.event_id && (reg.paid || reg.external) && !reg.reservation_expired_at) await addTaken(supabaseAdmin, reg.event_id, -(reg.quantity || 1));
      if (reg.event_id) await notifyWaitlist(supabaseAdmin, reg.event_id);
      return res.status(200).json({ ok: true });
    }

    // --- Lieux partenaires : liste, ajout / modification, suppression ---
    if (action === "venues-list") {
      const { data, error } = await supabaseAdmin.from("venues").select("*").order("name", { ascending: true });
      if (error) throw error;
      return res.status(200).json({ venues: data || [] });
    }

    if (action === "venue-save") {
      const v = req.body.venue || {};
      const name = String(v.name || "").trim();
      const address = String(v.address || "").trim();
      if (!name || !address) return res.status(400).json({ error: "Le nom et l'adresse sont obligatoires" });
      const clean = (x) => (x == null ? null : String(x).trim() || null);
      const capacity = parseInt(v.capacity, 10);
      const row = {
        name,
        address,
        description: clean(v.description),
        capacity: Number.isFinite(capacity) && capacity > 0 ? capacity : null,
        contact_name: clean(v.contact_name),
        contact_phone: clean(v.contact_phone),
        contact_email: clean(v.contact_email),
        notify_cc: clean(v.notify_cc),
        payment_info: clean(v.payment_info)
      };

      // Géocodage seulement si l'adresse est nouvelle ou a changé
      let previous = null;
      if (v.id) {
        const { data } = await supabaseAdmin.from("venues").select("address, latitude").eq("id", v.id).maybeSingle();
        previous = data;
        if (!previous) return res.status(404).json({ error: "Lieu introuvable" });
      }
      if (!previous || previous.address !== address || previous.latitude == null) {
        Object.assign(row, await geocodeAddress(address));
      }

      const query = v.id
        ? supabaseAdmin.from("venues").update(row).eq("id", v.id)
        : supabaseAdmin.from("venues").insert(row);
      const { data: saved, error } = await query.select("*").single();
      if (error) throw error;
      return res.status(200).json({ venue: saved, geocoded: saved.latitude != null });
    }

    if (action === "venue-delete") {
      const { venueId } = req.body;
      if (!venueId) return res.status(400).json({ error: "venueId manquant" });
      // Les événements liés gardent leur adresse, ils perdent seulement le lien vers ce lieu
      await supabaseAdmin.from("events").update({ venue_id: null }).eq("venue_id", venueId);
      const { error } = await supabaseAdmin.from("venues").delete().eq("id", venueId);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    // --- Lieux partenaires : modération des avis (notes + commentaires) ---
    if (action === "venue-reviews-list") {
      const { data, error } = await supabaseAdmin
        .from("venue_reviews")
        .select("id, venue_id, name, rating, comment, created_at, venues(name)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return res.status(200).json({
        reviews: (data || []).map((r) => ({
          id: r.id,
          venueId: r.venue_id,
          venueName: r.venues?.name || "—",
          name: r.name,
          rating: r.rating,
          comment: r.comment,
          createdAt: r.created_at
        }))
      });
    }

    if (action === "venue-review-delete") {
      const { reviewId } = req.body;
      if (!reviewId) return res.status(400).json({ error: "reviewId manquant" });
      const { error } = await supabaseAdmin.from("venue_reviews").delete().eq("id", reviewId);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    if (action === "venue-stats") {
      const { data: venues, error: venuesError } = await supabaseAdmin.from("venues").select("id, name");
      if (venuesError) throw venuesError;

      const { data: events, error: eventsError } = await supabaseAdmin
        .from("events")
        .select("id, venue_id")
        .not("venue_id", "is", null);
      if (eventsError) throw eventsError;

      const eventIds = events.map((e) => e.id);
      let registrations = [];
      if (eventIds.length > 0) {
        const { data: regs, error: regsError } = await supabaseAdmin
          .from("registrations")
          .select("event_id, quantity")
          .in("event_id", eventIds);
        if (regsError) throw regsError;
        registrations = regs;
      }

      const stats = venues.map((v) => {
        const venueEventIds = events.filter((e) => e.venue_id === v.id).map((e) => e.id);
        // Compte des personnes (une inscription de groupe compte pour chacun de ses membres)
        const registrationsCount = registrations
          .filter((r) => venueEventIds.includes(r.event_id))
          .reduce((sum, r) => sum + (r.quantity || 1), 0);
        return { id: v.id, name: v.name, eventsCount: venueEventIds.length, registrationsCount };
      });

      return res.status(200).json({ stats });
    }

    // « Comment nous as-tu connus ? » : nombre de personnes par canal, sur une période donnée
    if (action === "heard-from-stats") {
      const days = Math.min(3650, Math.max(1, parseInt(req.body.days, 10) || 3650));
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const { data: regs, error: regsError } = await supabaseAdmin
        .from("registrations")
        .select("heard_from, source, quantity, paid, external, event_id, reservation_expired_at")
        .not("event_id", "is", null)
        .gte("created_at", since);
      if (regsError) throw regsError;
      const counts = {};
      let answered = 0;
      let total = 0;
      for (const r of regs || []) {
        // Inscriptions confirmées seulement (payées, gratuites, ou à régler sur place)
        if (!r.paid && (!r.external || r.reservation_expired_at)) continue;
        const n = r.quantity || 1;
        total += n;
        // Les inscriptions importées depuis Meet5 comptent comme « Meet5 »
        const key = r.heard_from || (r.source === "Autre application" ? "meet5" : null);
        if (!key) continue;
        counts[key] = (counts[key] || 0) + n;
        answered += n;
      }
      return res.status(200).json({ counts, answered, total, days });
    }

    if (!eventId) {
      return res.status(400).json({ error: "eventId manquant" });
    }

    // Questionnaire du commanditaire d'une soirée privée : lien et réponses
    if (action === "client-link") return res.status(200).json(await clientLink(supabaseAdmin, eventId));

    // Lien d'invitation à partager (WhatsApp / SMS). Pour un événement privé, le lien
    // contient un jeton secret qui permet à la personne de s'ajouter aux invités.
    if (action === "invite-link") {
      const { data: ev } = await supabaseAdmin.from("events").select("visibility").eq("id", eventId).single();
      if (!ev) return res.status(404).json({ error: "Événement introuvable" });
      if (ev.visibility !== "private") return res.status(200).json({ token: null });
      const { data: existing } = await supabaseAdmin.from("event_invite_tokens").select("token").eq("event_id", eventId).maybeSingle();
      if (existing) return res.status(200).json({ token: existing.token });
      const { data: created, error: tokError } = await supabaseAdmin
        .from("event_invite_tokens")
        .insert({ event_id: eventId })
        .select("token")
        .single();
      if (tokError) throw tokError;
      return res.status(200).json({ token: created.token });
    }

    if (action === "list") {
      const { data: invites } = await supabaseAdmin.from("event_invites").select("invited_user_id").eq("event_id", eventId);
      const { data: blocks } = await supabaseAdmin.from("event_blocks").select("blocked_user_id").eq("event_id", eventId);
      return res.status(200).json({
        invited: (invites || []).map((r) => r.invited_user_id),
        blocked: (blocks || []).map((r) => r.blocked_user_id)
      });
    }

    if (action === "set-invite") {
      if (value) {
        await supabaseAdmin.from("event_invites").upsert({ event_id: eventId, invited_user_id: userId }, { onConflict: "event_id,invited_user_id" });
      } else {
        await supabaseAdmin.from("event_invites").delete().eq("event_id", eventId).eq("invited_user_id", userId);
      }
      return res.status(200).json({ ok: true });
    }

    if (action === "set-block") {
      if (value) {
        await supabaseAdmin.from("event_blocks").upsert({ event_id: eventId, blocked_user_id: userId }, { onConflict: "event_id,blocked_user_id" });
      } else {
        await supabaseAdmin.from("event_blocks").delete().eq("event_id", eventId).eq("blocked_user_id", userId);
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Action inconnue" });
  } catch (err) {
    console.error("Erreur manage-guests:", err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
}
