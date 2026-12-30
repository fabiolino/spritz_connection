// Accord pour recevoir les soirées Spritz Connection — pas une fonction serverless (le "_" l'exclut).
//
// Soirée publique : l'email rejoint la liste de diffusion à l'inscription (inchangé).
// Soirée privée (particulier, entreprise) : les invités ne rejoignent jamais la liste d'office.
// Seule la case « Je veux recevoir les soirées Spritz Connection » les y ajoute ; l'accord est
// gardé dans newsletter_consents (voir supabase-migration-newsletter-consents.sql).

import { addToSpritzList, unsubscribe } from "./_brevo.js";

const DAY = 24 * 3600 * 1000;
const cleanEmail = (e) => String(e || "").trim().toLowerCase();

// Exécute une requête et signale l'erreur : sans réponse sûre, on n'écrit à personne
async function rows(query) {
  const { data, error } = await query;
  if (error) throw new Error(`Accords newsletter illisibles : ${error.message}`);
  return data || [];
}

// Même requête par paquets, pour ne pas dépasser la taille d'adresse acceptée
async function rowsIn(values, build) {
  const out = [];
  for (let i = 0; i < values.length; i += 100) out.push(...(await rows(build(values.slice(i, i + 100)))));
  return out;
}

// Emails connus uniquement par une soirée privée et sans accord : à exclure de tout envoi d'actualités.
// Ne sont pas concernés : qui a coché la case, participé à une soirée publique, ou avait déjà
// son compte plus d'un jour avant l'invitation.
export async function privateOnlyEmails(supabaseAdmin) {
  const privateEvents = await rows(supabaseAdmin.from("events").select("id").eq("visibility", "private"));
  if (!privateEvents.length) return new Set();
  const privateIds = new Set(privateEvents.map((e) => e.id));

  const regs = [];
  const invites = [];
  for (const id of privateIds) {
    regs.push(...(await rows(supabaseAdmin.from("registrations").select("user_id, guest_email, created_at").eq("event_id", id))));
    invites.push(...(await rows(supabaseAdmin.from("event_invites").select("invited_user_id, created_at").eq("event_id", id))));
  }

  // Première trace privée de chaque compte et de chaque email
  const firstSeen = new Map();
  const seen = (key, at) => {
    if (!key) return;
    const t = new Date(at || 0).getTime();
    if (!firstSeen.has(key) || t < firstSeen.get(key)) firstSeen.set(key, t);
  };
  const userIds = new Set();
  const emails = new Set();
  for (const r of [...regs, ...invites.map((i) => ({ user_id: i.invited_user_id, created_at: i.created_at }))]) {
    seen(r.user_id, r.created_at);
    if (r.user_id) userIds.add(r.user_id);
    if (r.guest_email) emails.add(cleanEmail(r.guest_email));
  }

  const profiles = await rowsIn([...userIds], (ids) => supabaseAdmin.from("profiles").select("id, email, created_at").in("id", ids));
  const known = new Set();
  const emailOf = new Map();
  for (const p of profiles) {
    const email = cleanEmail(p.email);
    if (!email) continue;
    emails.add(email);
    emailOf.set(p.id, email);
    if (p.created_at && new Date(p.created_at).getTime() < firstSeen.get(p.id) - DAY) known.add(email);
  }

  const list = [...emails];
  for (const c of await rowsIn(list, (part) => supabaseAdmin.from("newsletter_consents").select("email").in("email", part))) known.add(cleanEmail(c.email));
  for (const c of await rowsIn(list, (part) => supabaseAdmin.from("event_contacts").select("email, event_id").in("email", part))) {
    if (!privateIds.has(c.event_id)) known.add(cleanEmail(c.email));
  }
  for (const r of await rowsIn([...userIds], (ids) => supabaseAdmin.from("registrations").select("user_id, event_id").in("user_id", ids))) {
    if (r.event_id && !privateIds.has(r.event_id)) known.add(emailOf.get(r.user_id));
  }
  for (const r of await rowsIn(list, (part) => supabaseAdmin.from("registrations").select("guest_email, event_id").in("guest_email", part))) {
    if (r.event_id && !privateIds.has(r.event_id)) known.add(cleanEmail(r.guest_email));
  }
  return new Set(list.filter((e) => !known.has(e)));
}

// Accord explicite : on le garde, on lève une ancienne désinscription, puis on ajoute à la liste.
// Jamais bloquant ; sans accord enregistré, pas d'ajout.
export async function optIn(supabaseAdmin, { email, name, source, eventId = null, mobile }) {
  const clean = cleanEmail(email);
  if (!clean) return false;
  try {
    const { error } = await supabaseAdmin
      .from("newsletter_consents")
      .upsert({ email: clean, source, event_id: eventId, consented_at: new Date().toISOString(), ...(mobile === undefined ? {} : { mobile }) }, { onConflict: "email" });
    if (error) throw new Error(error.message);
    await supabaseAdmin.from("newsletter_optouts").delete().eq("email", clean);
    return await addToSpritzList(supabaseAdmin, { email: clean, name });
  } catch (err) {
    console.error("Accord newsletter non enregistré:", err?.message || err);
    return false;
  }
}

// Réponse à « On t'invite aux prochaines soirées ? » : "all" (email + SMS ou WhatsApp), "email" ou "none".
// Sans réponse (ancienne version de l'app encore ouverte), rien ne change.
export async function saveInvitationChoice(supabaseAdmin, { choice, email, name, phone, source, eventId }) {
  if (!cleanEmail(email)) return false;
  if (choice === "all" || choice === "email") {
    return optIn(supabaseAdmin, { email, name, source, eventId, mobile: choice === "all" ? phone || null : null });
  }
  if (choice === "none") {
    try {
      await unsubscribe(supabaseAdmin, email);
    } catch (err) {
      console.error("Refus des invitations non enregistré:", err?.message || err);
    }
  }
  return false;
}

// Choix fait dans le formulaire d'inscription
export async function optInFromRegistration(supabaseAdmin, body, reg) {
  const choice = ["all", "email", "none"].includes(body?.invitations) ? body.invitations : null;
  if ((body?.newsletter !== true && !choice) || !reg) return false;
  try {
    let email = reg.guest_email;
    let name = reg.guest_name;
    if (reg.user_id && (!email || !name)) {
      const { data: profile } = await supabaseAdmin.from("profiles").select("name, email").eq("id", reg.user_id).maybeSingle();
      email = email || profile?.email;
      name = name || profile?.name;
    }
    if (choice) return await saveInvitationChoice(supabaseAdmin, { choice, email, name, phone: reg.guest_phone, source: "inscription", eventId: reg.event_id });
    return await optIn(supabaseAdmin, { email, name, source: "inscription", eventId: reg.event_id });
  } catch (err) {
    console.error("Accord newsletter non enregistré:", err?.message || err);
    return false;
  }
}
