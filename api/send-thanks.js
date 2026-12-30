// Emails automatiques liés aux événements — appelé une fois par jour par la tâche planifiée
// Vercel déclarée dans vercel.json ("crons"). Accès réservé : Vercel envoie
// "Authorization: Bearer <CRON_SECRET>" automatiquement.
//
// 1. REMERCIEMENT après l'événement (avis Google, dépôt de photos/vidéos, prochaines soirées)
//    - le soir même : événements commencés il y a plus de 3 h 30 et il y a moins de 4 jours,
//      jamais entre minuit et 9 h (Paris) ; une tâche Supabase appelle ?only=thanks toutes les 30 min
//      (soirée qui finit après minuit, comme le Réveillon : le lendemain à partir de 11 h, voir _thanksTime.js)
//    - une seule fois par personne et par événement (registrations.thanks_sent_at)
// 3. JOUR J (« C'est ce soir ») : événements qui commencent dans 1 h à 15 h, une fois par inscription
//    (registrations.dayof_sent_at), sauf inscriptions faites dans les 3 dernières heures
// 4. LISTE D'ATTENTE : rattrapage quotidien, si des places sont libres sur une soirée à venir
// 2. RAPPEL avant l'événement (J-2, avec invitation à venir avec des amis)
//    - événements qui commencent dans 44 h à 68 h (la tâche tourne une fois par jour :
//      chaque événement tombe dans une seule fenêtre, le matin du surlendemain - 2 jours)
//    - une seule fois par inscription (registrations.reminder_sent_at)
//
// Dans les deux cas : inscriptions payées, réservées via lien externe, ou gratuites ;
// Personnes désinscrites (newsletter_optouts) : pas de remerciement, mais elles gardent le rappel et
// le message du jour J, liés à leur réservation, sans aucune promotion.
//   ?dry=1     : liste ce qui serait envoyé, sans rien envoyer
//   ?event=<id>: limite à un événement
//   ?only=thanks|reminder : un seul des deux envois

import { createClient } from "@supabase/supabase-js";
import { buildThanksEmail, buildReminderEmail, buildDayOfEmail, buildAccountInviteEmail, sendViaBrevo } from "./_email.js";
import { thanksDue } from "./_thanksTime.js";
import { notifyWaitlist } from "./_waitlist.js";
import { addToSpritzList, unsubscribeUrl } from "./_brevo.js";

const supabaseAdmin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const MAX_PER_RUN = 150;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOUR = 3600 * 1000;

export default async function handler(req, res) {
  // Deux appelants autorisés : la tâche quotidienne Vercel (CRON_SECRET) et la tâche
  // Supabase toutes les 30 min (pg_cron, même clé que l'annonce des nouvelles soirées).
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || "";
  let allowed = !!secret && auth === `Bearer ${secret}`;
  if (!allowed && auth.startsWith("Bearer ")) {
    const { data: s } = await supabaseAdmin.from("app_settings").select("value").eq("key", "announce_secret").maybeSingle();
    allowed = !!s?.value && auth === `Bearer ${s.value}`;
  }
  if (!allowed) {
    return res.status(401).json({ error: "Non autorisé" });
  }
  const dry = req.query?.dry === "1";
  const onlyEvent = req.query?.event ? String(req.query.event) : null;
  const only = req.query?.only ? String(req.query.only) : null;

  try {
    const { data: optouts } = await supabaseAdmin.from("newsletter_optouts").select("email");
    const blocked = new Set((optouts || []).map((o) => o.email));
    const now = Date.now();
    const out = { dry };

    // Envoi ponctuel (19/12/2026) : inviter les inscrit·es sans compte des 3 derniers mois à
    // activer leur compte. Une seule fois par adresse (table account_invites).
    if (only === "account-invite") {
      out.accountInvite = await sendAccountInvites({ dry, blocked });
      return res.status(200).json(out);
    }

    // Remerciement « à chaud » : le soir même, environ 3 h 30 après le début de la soirée
    // (Aperitivo 19 h → ~22 h 30). Jamais entre minuit et 9 h (heure de Paris) : ce qui
    // tomberait la nuit part le lendemain matin.
    const parisHour = Number(new Date(now).toLocaleString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }));
    const quietHours = parisHour < 9;
    if ((!only || only === "thanks") && quietHours) out.thanks = { skipped: "heures de nuit" };
    if ((!only || only === "thanks") && !quietHours) {
      const nextEvents = await loadNextEvents();
      out.thanks = await runPass({
        kind: "thanks",
        from: new Date(now - 96 * HOUR).toISOString(),
        to: new Date(now - 3.5 * HOUR).toISOString(),
        column: "thanks_sent_at",
        tag: "remerciement",
        build: (event, person) => {
          const others = nextEvents.filter((e) => e.id !== event.id);
          const sameType = others.find((e) => (event.category && e.category === event.category) || e.title === event.title) || null;
          return buildThanksEmail({
            event,
            recipientName: person.name,
            hasAccount: person.hasAccount,
            recipientEmail: person.email,
            registrationId: person.regIds[0],
            refCode: person.refCode,
            photoCount: event.photoCount || 0,
            fromContact: person.regIds.length === 0,
            nextSameType: sameType,
            nextEvents: others.filter((e) => !sameType || e.id !== sameType.id).slice(0, 2)
          });
        },
        dry,
        onlyEvent,
        blocked,
        perPerson: true
      });
    }
    if (!only || only === "dayof") {
      out.dayof = await runPass({
        kind: "dayof",
        from: new Date(now + 1 * HOUR).toISOString(),
        to: new Date(now + 15 * HOUR).toISOString(),
        column: "dayof_sent_at",
        tag: "jour-j",
        createdBefore: new Date(now - 3 * HOUR).toISOString(),
        build: (event, person) => buildDayOfEmail({ reg: person.reg, event, recipientName: person.name, recipientEmail: person.email, firstTime: person.firstTime }),
        dry,
        onlyEvent,
        blocked,
        perPerson: false
      });
    }
    if (!only || only === "waitlist") {
      const { data: upcoming } = await supabaseAdmin.from("event_waitlist").select("event_id").in("status", ["waiting", "notified"]);
      const ids = [...new Set((upcoming || []).map((w) => w.event_id))];
      let notified = 0;
      if (!dry) for (const id of ids) notified += await notifyWaitlist(supabaseAdmin, id);
      out.waitlist = { events: ids.length, notified };
    }
    if (!only || only === "reminder") {
      out.reminders = await runPass({
        kind: "reminder",
        from: new Date(now + 44 * HOUR).toISOString(),
        to: new Date(now + 68 * HOUR).toISOString(),
        column: "reminder_sent_at",
        tag: "rappel",
        build: (event, person) => buildReminderEmail({ reg: person.reg, event, recipientName: person.name, recipientEmail: person.email, hasAccount: person.hasAccount, refCode: person.refCode }),
        dry,
        onlyEvent,
        blocked,
        perPerson: false
      });
    }
    return res.status(200).json(out);
  } catch (err) {
    console.error("Erreur envoi emails événements:", err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
}

// Prochains événements publics et validés (2 au plus), pour le mail de remerciement
async function loadNextEvents() {
  const { data } = await supabaseAdmin
    .from("events")
    .select("id, title, event_date, address, category")
    .eq("approved", true)
    .eq("visibility", "public")
    .gte("event_date", new Date().toISOString())
    .order("event_date", { ascending: true })
    .limit(12);
  return data || [];
}

async function runPass({ kind, from, to, column, tag, build, dry, onlyEvent, blocked, perPerson, createdBefore }) {
  let evQuery = supabaseAdmin.from("events").select("id, title, event_date, address, category, visibility").gte("event_date", from).lte("event_date", to);
  if (onlyEvent) evQuery = evQuery.eq("id", onlyEvent);
  const { data: events, error: evErr } = await evQuery;
  if (evErr) throw evErr;

  const summary = [];
  let sent = 0;
  let budget = MAX_PER_RUN;

  for (const event of events || []) {
    if (budget <= 0) break;
    // Soirée qui finit après minuit (Réveillon) : on attend le lendemain, 11 h
    if (kind === "thanks" && !thanksDue(event)) continue;
    const { data: regs, error } = await supabaseAdmin
      .from("registrations")
      .select("id, user_id, guest_name, guest_email, ticket_code, quantity, amount, paid, external, created_at")
      .eq("event_id", event.id)
      .is(column, null)
      .or("paid.eq.true,external.eq.true,amount.eq.0")
      .lte("created_at", createdBefore || new Date().toISOString());
    if (error) throw error;
    let firstSet = null;
    if (kind === "dayof") {
      const { data: firsts } = await supabaseAdmin.rpc("sc_first_timers", { p_event: event.id });
      firstSet = new Set((firsts || []).map((f) => f.registration_id));
    }

    // Remerciement : une seule personne = un seul message, même avec plusieurs inscriptions.
    // Rappel : un message par inscription (chacune a son propre code de billet).
    const byKey = new Map();
    for (const reg of regs || []) {
      let email = reg.guest_email;
      let name = reg.guest_name;
      let refCode = null;
      if (reg.user_id) {
        const { data: profile } = await supabaseAdmin.from("profiles").select("name, email, referral_code").eq("id", reg.user_id).maybeSingle();
        refCode = profile?.referral_code || null;
        email = email || profile?.email;
        name = name || profile?.name;
        if (!email) {
          const { data: u } = await supabaseAdmin.auth.admin.getUserById(reg.user_id);
          email = u?.user?.email;
        }
      }
      email = String(email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(email)) continue;
      const key = perPerson ? email : reg.id;
      const entry = byKey.get(key) || { email, name, hasAccount: false, regIds: [], reg, firstTime: !!firstSet?.has(reg.id), refCode: null };
      entry.name = entry.name || name;
      entry.refCode = entry.refCode || refCode;
      entry.hasAccount = entry.hasAccount || !!reg.user_id;
      entry.regIds.push(reg.id);
      byKey.set(key, entry);
    }

    // Remerciement : aussi aux personnes qui ont laissé leur email sur place (QR de table)
    // ou sur la page photos — souvent inscrites via Meet5, sans email dans l'app.
    if (kind === "thanks") {
      const { data: contacts } = await supabaseAdmin
        .from("event_contacts")
        .select("id, name, email")
        .eq("event_id", event.id)
        .is("thanks_sent_at", null);
      // Déjà remercié·e au titre d'une inscription à cette soirée : on ne renvoie pas
      const already = new Set();
      if ((contacts || []).length) {
        const { data: doneRegs } = await supabaseAdmin.from("registrations").select("guest_email, user_id").eq("event_id", event.id).not("thanks_sent_at", "is", null);
        for (const r of doneRegs || []) {
          if (r.guest_email) already.add(String(r.guest_email).trim().toLowerCase());
          if (r.user_id) {
            const { data: pr } = await supabaseAdmin.from("profiles").select("email").eq("id", r.user_id).maybeSingle();
            if (pr?.email) already.add(String(pr.email).trim().toLowerCase());
          }
        }
      }
      for (const c of contacts || []) {
        const email = String(c.email || "").trim().toLowerCase();
        if (!EMAIL_RE.test(email)) continue;
        if (already.has(email)) {
          if (!dry) await markDone(column, [], [c.id]);
          continue;
        }
        const entry = byKey.get(email) || { email, name: c.name, hasAccount: false, regIds: [], contactIds: [], reg: null, firstTime: false, refCode: null };
        entry.contactIds = [...(entry.contactIds || []), c.id];
        byKey.set(email, entry);
      }
      const { count } = await supabaseAdmin.from("event_photos").select("id", { count: "exact", head: true }).eq("event_id", event.id);
      event.photoCount = count || 0;
    }

    let eventSent = 0;
    let optedOut = 0;
    const toSend = [];
    for (const person of byKey.values()) {
      if (blocked.has(person.email) && kind === "thanks") {
        if (!dry) await markDone(column, person.regIds, person.contactIds);
        optedOut++;
      } else {
        toSend.push(person);
      }
    }
    const batch = toSend.slice(0, Math.max(0, budget));
    if (dry) {
      eventSent = batch.length;
    } else {
      // 6 envois en parallèle pour rester dans le temps imparti
      for (let i = 0; i < batch.length; i += 6) {
        await Promise.all(
          batch.slice(i, i + 6).map(async (person) => {
            // Version sans promotion (celle des soirées privées) pour qui a refusé nos invitations
            const optedOutPerson = blocked.has(person.email);
            const content = build(optedOutPerson ? { ...event, visibility: "private" } : event, person);
            const result = await sendViaBrevo({
              to: person.email,
              toName: person.name,
              ...content,
              unsubscribe: unsubscribeUrl(person.email),
              tag
            });
            if (result.ok) {
              await markDone(column, person.regIds, person.contactIds);
              if (event.visibility !== "private") await addToSpritzList(supabaseAdmin, { email: person.email, name: person.name });
              eventSent++;
            } else {
              console.error(`Email ${tag} non envoyé:`, result.error || result.skipped);
            }
          })
        );
      }
    }
    budget -= batch.length;
    sent += eventSent;
    summary.push({ event: event.title, recipients: byKey.size, sent: eventSent, optedOut });
  }
  return { events: (events || []).length, sent, summary };
}

async function markDone(column, ids, contactIds = []) {
  const at = new Date().toISOString();
  if (ids.length) await supabaseAdmin.from("registrations").update({ [column]: at }).in("id", ids);
  if (contactIds?.length && column === "thanks_sent_at") await supabaseAdmin.from("event_contacts").update({ thanks_sent_at: at }).in("id", contactIds);
}

async function sendAccountInvites({ dry, blocked }) {
  const since = new Date(Date.now() - 90 * 24 * HOUR).toISOString();
  const { data: regs, error } = await supabaseAdmin
    .from("registrations")
    .select("guest_email, guest_name, created_at")
    .is("user_id", null)
    .not("guest_email", "is", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const people = new Map();
  for (const r of regs || []) {
    const email = String(r.guest_email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || blocked.has(email) || people.has(email)) continue;
    people.set(email, r.guest_name || "");
  }
  const emails = [...people.keys()];
  const { data: profiles } = await supabaseAdmin.from("profiles").select("email").not("email", "is", null);
  const hasAccount = new Set((profiles || []).map((p) => String(p.email).toLowerCase()));
  const { data: done } = await supabaseAdmin.from("account_invites").select("email");
  const already = new Set((done || []).map((d) => d.email));
  const todo = emails.filter((e) => !hasAccount.has(e) && !already.has(e)).slice(0, MAX_PER_RUN);
  if (dry) return { wouldSend: todo.length };
  let sent = 0;
  const failed = [];
  for (const email of todo) {
    const content = buildAccountInviteEmail({ recipientName: people.get(email), recipientEmail: email });
    const result = await sendViaBrevo({ to: email, toName: people.get(email) || undefined, ...content, unsubscribe: unsubscribeUrl(email), tag: "invitation-compte" });
    if (result?.ok) {
      sent++;
      await supabaseAdmin.from("account_invites").insert({ email });
    } else {
      failed.push(email);
    }
  }
  return { sent, failed: failed.length };
}
