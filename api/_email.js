// Emails de confirmation (billet) envoyés via Brevo — pas une fonction serverless (le "_" l'exclut).
//
// Variables d'environnement Vercel :
//   BREVO_API_KEY       → clé API Brevo (Brevo > SMTP & API > Clés API)
//   BREVO_SENDER_EMAIL  → (facultatif) adresse d'expédition validée dans Brevo,
//                         par défaut fabiocasilli@gmail.com
//   PUBLIC_APP_URL      → déjà utilisée pour SumUp (https://spritz-connection.vercel.app)
//
// Sans BREVO_API_KEY, rien n'est envoyé et l'inscription fonctionne normalement.
// Un email ne bloque jamais une inscription : toute erreur est seulement journalisée.

import { isFreshAutoAccount } from "./_account.js";
import { addToSpritzList, unsubscribeUrl } from "./_brevo.js";
import { notifyRegistration } from "./_notify.js";
import { awaitingLinkPayment } from "./_registration.js";
import { googleCalendarUrl, icsUrl } from "./_calendar.js";

const DEFAULT_SENDER = "fabiocasilli@gmail.com";
const ORANGE = "#F05A19"; // charte 30/09 : navy / orange / jaune sur crème
const INK = "#062B49";
const MUTED = "#5C6B7A";
const CREAM = "#FFFAF0";
const PANEL = "#F4F4F4"; // gris neutre du mail de remerciement (pas de fond crème)

// WhatsApp Business de Spritz Connection (contact direct)
export const WHATSAPP_URL = "https://wa.me/33685563062";
function whatsappLineHtml(label = "Une question ?") {
  return `${label} <a href="${WHATSAPP_URL}" style="color:#1DA851;font-weight:700;text-decoration:none">Écris-nous sur WhatsApp</a>`;
}
const WHATSAPP_TEXT = `Une question ? Écris-nous sur WhatsApp : ${WHATSAPP_URL}`;

function appUrl() {
  return (process.env.PUBLIC_APP_URL || "https://spritz-connection.vercel.app").replace(/\/$/, "");
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function euro(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
}

function parisDate(iso) {
  return new Date(iso).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function button(href, label, primary = true) {
  return `<a href="${esc(href)}" style="display:inline-block;background:${primary ? ORANGE : "#ffffff"};color:${
    primary ? "#ffffff" : ORANGE
  };border:2px solid ${ORANGE};border-radius:12px;padding:12px 20px;font-weight:700;font-size:15px;text-decoration:none">${esc(label)}</a>`;
}

// Liens « Ajouter à mon agenda » (Google Agenda + fichier .ics pour iPhone / Outlook)
function calendarLinksHtml(event, ticketUrl) {
  const link = (href, label) => `<a href="${esc(href)}" style="color:${ORANGE};font-weight:700;text-decoration:none">${label}</a>`;
  return `<p style="margin:10px 0 0;font-size:13px;color:${MUTED}">🗓️ Ajouter à mon agenda : ${link(googleCalendarUrl(event, { ticketUrl }), "Google")} · ${link(icsUrl(event.id), "iPhone / Outlook")}</p>`;
}

// QR code du billet (scanné à l'entrée par le lieu) + code de secours en clair
function qrBlockHtml(reg, label) {
  const qr = `${appUrl()}/api/event-attendees?qr=${encodeURIComponent(reg.id)}`;
  return `<div style="border:2px dashed #EADFC4;border-radius:14px;padding:14px">
      <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${MUTED}">${esc(label)}</div>
      <img src="${esc(qr)}" width="200" height="200" alt="QR code du billet" style="display:block;margin:10px auto 6px;width:200px;height:200px;border:0">
      <div style="font-size:12px;color:${MUTED}">Code de secours : <strong style="font-family:Menlo,Consolas,monospace;font-size:16px;letter-spacing:3px;color:${INK}">${esc(reg.ticket_code)}</strong></div>
      <div style="font-size:12px;color:${MUTED};margin-top:4px">L'image ne s'affiche pas ? Touche « Voir mon billet » ci-dessous.</div>
    </div>`;
}

// Paragraphe d'accueil pour une première soirée
function firstTimeHtml() {
  return `<tr><td style="padding:14px 22px 0"><div style="background:#FFF6D6;border-radius:14px;padding:14px 16px;font-size:14px;line-height:1.55">
    <strong>✨ C'est ta première soirée Spritz Connection ?</strong><br>
    Bienvenue ! À ton arrivée, présente-toi à l'accueil : on te présentera à quelques habitués pour que tu te sentes tout de suite à l'aise.
  </div></td></tr>`;
}

// Soirée privée : l'invité n'a pas demandé nos actualités, ses emails ne parlent que de sa soirée
const isPrivate = (event) => event?.visibility === "private";

// Contenu de l'email pour une inscription
export function buildTicketEmail({ reg, event, options, recipientName, hasAccount, recipientEmail, payerName, venueName, firstTime = false, newAccount = false }) {
  const quantity = reg.quantity || 1;
  const ticketUrl = `${appUrl()}/ticket/${reg.id}`;
  const firstName = String(recipientName || "").trim().split(/\s+/)[0] || "";
  const isFree = Number(reg.amount) === 0;
  const toPay = reg.external && !reg.paid;
  const waiting = awaitingLinkPayment(reg); // lien externe pas encore réglé : ni code ni QR code
  const group = quantity > 1 ? ` pour ${quantity} personnes` : "";

  let status;
  if (isFree) status = `✅ Ton inscription${group} est confirmée.`;
  else if (waiting) status = `📝 Ta place${group} n'est pas encore validée. Règle <strong>${euro(reg.amount)}</strong> avec le bouton ci-dessous : tu recevras ton billet dès que le paiement sera confirmé.`;
  else if (toPay) status = `✅ Ta place${group} est réservée. Tu règles <strong>${euro(reg.amount)}</strong> sur place, à l'accueil.`;
  else if (Number(reg.gift_amount) >= Number(reg.amount)) status = `✅ Ton inscription${group} est confirmée, réglée avec ton bon cadeau.`;
  else status = `✅ Ton paiement de <strong>${euro(reg.amount)}</strong>${group} est confirmé.`;

  const names = (reg.attendee_names || []).filter(Boolean);
  const optionLines = (options || [])
    .map((o) => `${(o.quantity || 1) > 1 ? `${o.quantity} × ` : ""}${esc(o.label)}`)
    .join(", ");

  // Reçu : détail de la commande ligne par ligne, avec les montants
  const lineTotal = (o) => (Number(o.price) || 0) * (o.quantity || 1);
  const optionsSum = (options || []).reduce((sum, o) => sum + lineTotal(o), 0);
  const entryAmount = Math.round((Number(reg.amount) - optionsSum) * 100) / 100; // 0 pour une formule
  const row = (left, right, bold = false) =>
    `<tr><td style="padding:5px 0;font-size:14px;${bold ? "font-weight:700;" : ""}">${left}</td><td align="right" style="padding:5px 0 5px 12px;font-size:14px;white-space:nowrap;${
      bold ? "font-weight:700;" : `color:${MUTED};`
    }">${right}</td></tr>`;
  const receiptRows = [
    entryAmount > 0.004 ? row(quantity > 1 ? `${quantity} entrées` : "Entrée", euro(entryAmount)) : "",
    ...(options || []).map((o) => row(`${(o.quantity || 1) > 1 ? `${o.quantity} × ` : ""}${esc(o.label)}`, euro(lineTotal(o))))
  ].join("");
  const paidOn = reg.paid_at ? parisDate(reg.paid_at) : null;
  const receiptHtml =
    isFree || (!receiptRows && !Number(reg.amount))
      ? ""
      : `<tr><td style="padding:12px 22px 0">
    <div style="border:1px solid #EADFC4;border-radius:14px;padding:14px 16px">
      <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${MUTED};margin-bottom:6px">${toPay ? "Récapitulatif de la réservation" : "Reçu de paiement"}</div>
      ${payerName ? `<div style="font-size:14px;margin-bottom:2px"><strong>Au nom de :</strong> ${esc(payerName)}</div>` : ""}
      ${paidOn && !toPay ? `<div style="font-size:13px;color:${MUTED};margin-bottom:6px">Payé le ${esc(paidOn)}</div>` : ""}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px">
        ${receiptRows}
        <tr><td colspan="2" style="border-top:1px solid #EADFC4;padding-top:2px"></td></tr>
        ${row(toPay ? "Total à régler" : "Total payé", euro(reg.amount), true)}
        ${Number(reg.gift_amount) > 0 ? row("réglé par bon cadeau", euro(reg.gift_amount)) : ""}
      </table>
      ${venueName && !toPay ? `<div style="font-size:12px;color:${MUTED};margin-top:8px">Paiement encaissé par ${esc(venueName)}.</div>` : ""}
    </div>
  </td></tr>`;

  const subject = waiting ? `À régler pour valider ta place — ${event.title}` : `${toPay ? "Ta réservation" : "Ton billet"} — ${event.title} (code ${reg.ticket_code})`;

  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:0;background:${CREAM};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
  <tr><td style="background:${INK};color:#ffffff;padding:18px 22px;border-bottom:5px solid ${ORANGE}">
    <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.9">Spritz Connection</div>
    <div style="font-size:22px;font-weight:700;margin-top:4px">${esc(event.title)}</div>
  </td></tr>
  <tr><td style="padding:20px 22px 6px;font-size:15px;line-height:1.55">
    <p style="margin:0 0 12px">Ciao${firstName ? " " + esc(firstName) : ""} ! 🍹</p>
    <p style="margin:0 0 14px">${status}</p>
    <p style="margin:0 0 4px">📅 ${esc(parisDate(event.event_date))}</p>
    ${event.address ? `<p style="margin:0 0 4px">📍 ${esc(event.address)}</p>` : ""}
    ${quantity > 1 ? `<p style="margin:0 0 4px">👥 Billet pour ${quantity} personnes${names.length ? ` — avec ${esc(names.join(", "))}` : ""}</p>` : ""}
    ${optionLines && !receiptHtml ? `<p style="margin:0 0 4px">➕ ${optionLines}</p>` : ""}
    ${calendarLinksHtml(event, ticketUrl)}
  </td></tr>
  ${firstTime ? firstTimeHtml() : ""}
  <tr><td align="center" style="padding:14px 22px 6px">
    ${waiting ? "" : qrBlockHtml(reg, toPay ? "Ta réservation — QR code à présenter à l'entrée" : "QR code à présenter à l'entrée")}
  </td></tr>
  ${receiptHtml}
  <tr><td align="center" style="padding:16px 22px 4px">
    ${waiting && event.sumup_link ? `<div style="margin-bottom:10px">${button(event.sumup_link, `Payer ${euro(reg.amount)} via SumUp`)}</div>` : ""}
    ${button(ticketUrl, waiting ? "Voir ma réservation" : "Voir mon billet", !(waiting && event.sumup_link))}
  </td></tr>
  <tr><td style="padding:22px 22px 6px">
    <div style="background:${CREAM};border-radius:14px;padding:16px">
      <div style="font-size:16px;font-weight:700;margin-bottom:6px">📲 ${isPrivate(event) ? "Ta soirée dans l'app" : "Ne rate aucune soirée"}</div>
      <div style="font-size:14px;line-height:1.55;color:${INK}">
        ${isPrivate(event) ? "Installe l'app Spritz Connection pour retrouver ton billet, le chat et les photos de la soirée." : "Installe l'app Spritz Connection pour être au courant de tous nos événements, retrouver tes billets et recevoir les infos de dernière minute."}
        ${hasAccount ? "" : " Crée ton compte en 10 secondes (juste ton email) pour recevoir les notifications."}
      </div>
      ${newAccount ? `<div style="font-size:14px;line-height:1.55;color:${INK};margin-top:10px">
        🎟️ <strong>Ton compte Spritz Connection est prêt</strong>, avec cette adresse email : il te permet de ${isPrivate(event) ? "" : "connaître toute la programmation de nos soirées tout au long de l'année et de "}retrouver tes billets. Pour t'y connecter, il suffit de ton email : tu reçois un code à 6 chiffres, sans mot de passe.
      </div>
      <div style="font-size:12.5px;line-height:1.5;color:${MUTED};margin-top:6px">
        ${isPrivate(event) ? "Tu peux supprimer ton compte" : "Tu ne souhaites plus recevoir nos informations ? Tu peux te désinscrire en un clic, et supprimer ton compte"} à tout moment depuis « Mon compte » dans l'app, ou en répondant simplement à ce message.
      </div>` : ""}
      <div style="font-size:13px;line-height:1.5;color:${MUTED};margin-top:8px">
        <strong>iPhone :</strong> ouvre le lien dans Safari, touche « Partager » puis « Sur l'écran d'accueil ».<br>
        <strong>Android :</strong> ouvre le lien dans Chrome, puis « Installer l'application ».
      </div>
      <div style="margin-top:12px">${button(`${appUrl()}/${hasAccount ? "" : "login"}`, hasAccount ? "Ouvrir l'app" : "Installer l'app et créer mon compte", false)}</div>
    </div>
  </td></tr>
  <tr><td style="padding:16px 22px 22px;font-size:12px;color:${MUTED};line-height:1.5">
    ${waiting ? "" : "Garde cet email : il vaut billet. "}Le billet peut être cédé à un tiers ou reporté une seule fois, sous les conditions indiquées sur <a href="${appUrl()}/conditions" style="color:${MUTED}">notre page de conditions de réservation</a>.<br>${whatsappLineHtml()} ou réponds simplement à ce message.<br>A presto ! — Fabio, Spritz Connection
    ${
      recipientEmail && !isPrivate(event)
        ? `<br><br>Tu reçois aussi nos prochaines soirées par email. <a href="${esc(unsubscribeUrl(recipientEmail))}" style="color:${MUTED}">Se désinscrire</a>`
        : ""
    }
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    `Ciao${firstName ? " " + firstName : ""} !`,
    status.replace(/<[^>]+>/g, ""),
    `${event.title} — ${parisDate(event.event_date)}`,
    event.address ? `Lieu : ${event.address}` : "",
    quantity > 1 ? `Billet pour ${quantity} personnes${names.length ? ` (avec ${names.join(", ")})` : ""}` : "",
    ...(receiptHtml
      ? [
          payerName ? `Au nom de : ${payerName}` : "",
          ...(entryAmount > 0.004 ? [`${quantity > 1 ? `${quantity} entrées` : "Entrée"} : ${euro(entryAmount)}`] : []),
          ...(options || []).map((o) => `${(o.quantity || 1) > 1 ? `${o.quantity} × ` : ""}${o.label} : ${euro(lineTotal(o))}`),
          `${toPay ? "Total à régler" : "Total payé"} : ${euro(reg.amount)}`,
          ...(Number(reg.gift_amount) > 0 ? [`réglé par bon cadeau : ${euro(reg.gift_amount)}`] : [])
        ]
      : []),
    waiting ? "" : `Code : ${reg.ticket_code}`,
    `Conditions de réservation : ${appUrl()}/conditions`,
    `Ajouter à mon agenda : ${googleCalendarUrl(event, { ticketUrl })}`,
    firstTime ? "C'est ta première soirée ? Bienvenue ! Présente-toi à l'accueil en arrivant : on te présentera à quelques habitués." : "",
    waiting && event.sumup_link ? `Payer : ${event.sumup_link}` : "",
    `${waiting ? "Ta réservation" : "Ton billet"} : ${ticketUrl}`,
    "",
    `${isPrivate(event) ? "Installe l'app pour retrouver ton billet, le chat et les photos de la soirée" : "Installe l'app pour être au courant de tous nos événements"} : ${appUrl()}`,
    newAccount && isPrivate(event) ? "Ton compte Spritz Connection est prêt, avec cette adresse email, pour retrouver tes billets. Connexion avec ton email (code à 6 chiffres, sans mot de passe). Tu peux le supprimer à tout moment depuis « Mon compte »." : "",
    newAccount && !isPrivate(event) ? "Ton compte Spritz Connection est prêt, avec cette adresse email : il te permet de connaître toute la programmation de nos soirées tout au long de l'année et de retrouver tes billets. Connexion avec ton email (code à 6 chiffres, sans mot de passe). Tu peux te désinscrire ou supprimer ton compte à tout moment depuis « Mon compte », ou en répondant à ce message." : "",
    WHATSAPP_TEXT,
    recipientEmail && !isPrivate(event) ? `\nSe désinscrire de nos actualités : ${unsubscribeUrl(recipientEmail)}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text };
}

// Liste d'adresses séparées par des virgules, points-virgules ou espaces -> adresses valides, sans doublon
export function parseEmails(value, exclude = []) {
  const skip = new Set(exclude.map((e) => String(e || "").trim().toLowerCase()));
  const out = [];
  for (const raw of String(value || "").split(/[\s,;]+/)) {
    const e = raw.trim().toLowerCase();
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !skip.has(e) && !out.includes(e)) out.push(e);
  }
  return out;
}

export async function sendViaBrevo({ to, toName, cc = [], subject, html, text, unsubscribe, tag = "billet" }) {
  const key = process.env.BREVO_API_KEY;
  if (!key) return { skipped: "no-key" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Spritz Connection", email: process.env.BREVO_SENDER_EMAIL || DEFAULT_SENDER },
        replyTo: { email: process.env.BREVO_SENDER_EMAIL || DEFAULT_SENDER, name: "Spritz Connection" },
        to: [{ email: to, ...(toName ? { name: toName } : {}) }],
        ...(cc.length ? { cc: cc.map((email) => ({ email })) } : {}),
        subject,
        htmlContent: html,
        textContent: text,
        tags: [tag],
        ...(unsubscribe ? { headers: { "List-Unsubscribe": `<${unsubscribe}>` } } : {})
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { error: `Brevo ${res.status}: ${body.slice(0, 200)}` };
    }
    return { ok: true };
  } catch (err) {
    return { error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

// Envoie le billet d'une inscription par email, une seule fois (sauf force: true pour un renvoi).
// Renvoie true si un email est parti.
export async function sendRegistrationEmail(supabaseAdmin, registrationId, { force = false } = {}) {
  let claimedRegistrationId = null;
  const releaseClaim = async () => {
    if (!force && claimedRegistrationId) {
      await supabaseAdmin.from("registrations").update({ confirmation_sent_at: null }).eq("id", claimedRegistrationId);
      claimedRegistrationId = null;
    }
  };
  try {
    if (!process.env.BREVO_API_KEY) return false;

    // On "réserve" l'envoi pour ne jamais envoyer deux fois (webhook + page billet en parallèle)
    let reg;
    if (force) {
      const { data } = await supabaseAdmin.from("registrations").select("*").eq("id", registrationId).maybeSingle();
      reg = data;
    } else {
      const { data } = await supabaseAdmin
        .from("registrations")
        .update({ confirmation_sent_at: new Date().toISOString() })
        .eq("id", registrationId)
        .is("confirmation_sent_at", null)
        .select("*");
      reg = data && data[0];
      if (reg) claimedRegistrationId = reg.id;
    }
    if (!reg || !reg.event_id) {
      await releaseClaim();
      return false;
    }
    if (!(reg.paid || reg.external)) {
      await releaseClaim();
      return false; // paiement en ligne pas encore confirmé
    }

    let to = reg.guest_email;
    let name = reg.guest_name;
    if (reg.user_id) {
      const { data: profile } = await supabaseAdmin.from("profiles").select("name, email").eq("id", reg.user_id).maybeSingle();
      to = to || profile?.email;
      name = name || profile?.name;
      if (!to) {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(reg.user_id);
        to = u?.user?.email;
      }
    }
    if (!to) {
      await releaseClaim();
      return false;
    }

    const { data: event } = await supabaseAdmin
      .from("events")
      .select("id, title, event_date, address, sumup_link, venue_id, seats, visibility")
      .eq("id", reg.event_id)
      .maybeSingle();
    if (!event) {
      await releaseClaim();
      return false;
    }
    // Notification à l'équipe (et mail individuel au lieu pour un retardataire) — une seule fois
    if (!force) await notifyRegistration(supabaseAdmin, reg, event);
    const { data: options } = await supabaseAdmin
      .from("registration_options")
      .select("label, price, quantity")
      .eq("registration_id", reg.id);

    // Lieu qui a encaissé (uniquement s'il a son propre compte SumUp)
    let venueName = null;
    if (event.venue_id) {
      const { data: venue } = await supabaseAdmin.from("venues").select("name, sumup_account").eq("id", event.venue_id).maybeSingle();
      if (venue?.sumup_account) venueName = venue.name;
    }

    // Ajout automatique à la liste Brevo « Spritz Connection » (sauf si la personne s'est désinscrite).
    // Soirée privée : jamais d'office, seulement par la case du formulaire (voir _newsletter.js)
    if (!isPrivate(event)) await addToSpritzList(supabaseAdmin, { email: to, name });

    let firstTime = false;
    try {
      const { data: firsts } = await supabaseAdmin.rpc("sc_first_timers", { p_event: event.id });
      firstTime = (firsts || []).some((f) => f.registration_id === reg.id);
    } catch {}
    const newAccount = await isFreshAutoAccount(supabaseAdmin, reg.user_id);
    // A refusé nos invitations : billet sans promotion (même version que pour une soirée privée)
    const { data: optout } = await supabaseAdmin.from("newsletter_optouts").select("email").eq("email", String(to).trim().toLowerCase()).maybeSingle();
    const content = buildTicketEmail({ reg, event: optout ? { ...event, visibility: "private" } : event, options, recipientName: name, hasAccount: !!reg.user_id, recipientEmail: to, payerName: name, venueName, firstTime, newAccount });
    const result = await sendViaBrevo({ to, toName: name, ...content, unsubscribe: unsubscribeUrl(to) });
    if (!result.ok) {
      console.error("Email billet non envoyé:", result.error || result.skipped);
      await releaseClaim();
      return false;
    }
    if (force) {
      await supabaseAdmin.from("registrations").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", reg.id);
    }
    return true;
  } catch (err) {
    console.error("Erreur email billet:", err);
    try { await releaseClaim(); } catch (releaseError) { console.error("Libération réservation email billet:", releaseError); }
    return false;
  }
}

// Bloc « Prochaines soirées » (2 événements publics à venir)
function nextEventsHtml(nextEvents, title = "🍹 Les prochaines soirées") {
  if (!nextEvents || nextEvents.length === 0) return "";
  const items = nextEvents
    .map(
      (e) => `<tr><td style="padding:8px 0;border-top:1px solid #EADFC4">
        <div style="font-size:15px;font-weight:700">${esc(e.title)}</div>
        <div style="font-size:13px;color:${MUTED}">📅 ${esc(parisDate(e.event_date))}${e.address ? `<br>📍 ${esc(e.address)}` : ""}</div>
        <div style="margin-top:6px"><a href="${esc(`${appUrl()}/event/${e.id}`)}" style="color:${ORANGE};font-weight:700;font-size:13px;text-decoration:none">Voir et réserver →</a></div>
      </td></tr>`
    )
    .join("");
  return `<tr><td style="padding:14px 22px 0">
    <div style="font-size:16px;font-weight:700;margin-bottom:6px">${title}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}</table>
  </td></tr>`;
}

function nextEventsText(nextEvents) {
  if (!nextEvents || nextEvents.length === 0) return "";
  return ["Les prochaines soirées :", ...nextEvents.map((e) => `- ${e.title} — ${parisDate(e.event_date)} : ${appUrl()}/event/${e.id}`)].join("\n");
}


// Ce qu'on peut offrir (bons cadeaux, puis Sospeso et apéro une fois ouverts)
function offersHtml(offers) {
  if (!offers || offers.length === 0) return "";
  const items = offers
    .map(
      (o) => `<tr><td style="padding:8px 0;border-top:1px solid #E5E5E5">
        <div style="font-size:15px;font-weight:700">${esc(o.title)}</div>
        <div style="font-size:14px;line-height:1.5">${esc(o.text)}</div>
        <div style="margin-top:6px"><a href="${esc(appUrl() + o.path)}" style="color:${ORANGE};font-weight:700;font-size:13px;text-decoration:none">${esc(o.label)} →</a></div>
      </td></tr>`
    )
    .join("");
  return `<tr><td style="padding:18px 22px 0">
    <div style="font-size:16px;font-weight:700;margin-bottom:6px">🎁 Envie d'offrir une soirée ?</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}</table>
  </td></tr>`;
}

function offersText(offers) {
  if (!offers || offers.length === 0) return "";
  return ["Envie d'offrir une soirée ?", ...offers.map((o) => `- ${o.title} : ${o.text} ${appUrl()}${o.path}`)].join("\n");
}

// Bloc « Invite tes amis » : bouton WhatsApp avec message pré-rempli + lien de l'événement.
// refCode = code Spritz Crew du membre : les inscriptions de ses amis lui sont attribuées.
function eventShareUrl(event, refCode) {
  return `${appUrl()}/event/${event.id}${refCode ? `?ref=${encodeURIComponent(refCode)}` : ""}`;
}

function shareMessage(event, url) {
  return `Ciao ! 🍹 Je vais à « ${event.title} » — ${parisDate(event.event_date)}. Viens avec moi ! Infos et inscription : ${url}`;
}

function inviteFriendsHtml(event, refCode, { title, intro, background = "#FFF6D6" }) {
  const url = eventShareUrl(event, refCode);
  const wa = `https://wa.me/?text=${encodeURIComponent(shareMessage(event, url))}`;
  return `<tr><td style="padding:16px 22px 0">
    <div style="background:${background};border-radius:14px;padding:16px;text-align:center">
      <div style="font-size:16px;font-weight:700;margin-bottom:6px">${title}</div>
      <div style="font-size:14px;line-height:1.55;margin-bottom:12px">${intro}</div>
      ${button(wa, "💬 Inviter mes amis sur WhatsApp")}
      <div style="font-size:13px;color:${MUTED};margin-top:10px">ou partage ce lien : <a href="${esc(url)}" style="color:${ORANGE};font-weight:700;text-decoration:none">${esc(url.replace(/^https?:\/\//, ""))}</a></div>
    </div>
  </td></tr>`;
}

function inviteFriendsText(event, refCode, intro) {
  return `${intro} ${eventShareUrl(event, refCode)}`;
}

// ---------- Rappel avant l'événement (J-2) ----------
export function buildReminderEmail({ reg, event, recipientName, recipientEmail, hasAccount, refCode }) {
  const firstName = String(recipientName || "").trim().split(/\s+/)[0] || "";
  const ticketUrl = `${appUrl()}/ticket/${reg.id}`;
  const quantity = reg.quantity || 1;
  const subject = `Après-demain : ${event.title} 🍹`;
  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:0;background:${CREAM};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
  <tr><td style="background:${INK};color:#ffffff;padding:18px 22px;border-bottom:5px solid ${ORANGE}">
    <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.9">Spritz Connection</div>
    <div style="font-size:22px;font-weight:700;margin-top:4px">${esc(event.title)}</div>
  </td></tr>
  <tr><td style="padding:20px 22px 6px;font-size:15px;line-height:1.55">
    <p style="margin:0 0 12px">Ciao${firstName ? " " + esc(firstName) : ""} ! 🍹</p>
    <p style="margin:0 0 14px">C'est <strong>après-demain</strong>, on a hâte de ${quantity > 1 ? "vous" : "te"} voir.</p>
    <p style="margin:0 0 4px">📅 ${esc(parisDate(event.event_date))}</p>
    ${event.address ? `<p style="margin:0 0 4px">📍 ${esc(event.address)}</p>` : ""}
    ${quantity > 1 ? `<p style="margin:0 0 4px">👥 ${quantity} personnes</p>` : ""}
    ${calendarLinksHtml(event, ticketUrl)}
  </td></tr>
  <tr><td align="center" style="padding:14px 22px 6px">
    ${qrBlockHtml(reg, "QR code à présenter à l'entrée")}
  </td></tr>
  <tr><td align="center" style="padding:16px 22px 4px">${button(ticketUrl, "Voir mon billet")}</td></tr>
  ${isPrivate(event) ? "" : inviteFriendsHtml(event, refCode, {
    title: "👯 Viens avec tes amis !",
    intro: "Une soirée, c'est encore mieux à plusieurs. Il reste des places : envoie-leur le lien, ils s'inscrivent en deux minutes."
  })}
  <tr><td style="padding:12px 22px 0;font-size:13px;line-height:1.5;color:${MUTED}">Un imprévu ? Tu peux reporter ta place depuis la page de ton billet, jusqu'à 24 h avant.</td></tr>
  <tr><td style="padding:16px 22px 22px;font-size:12px;color:${MUTED};line-height:1.5">
    ${whatsappLineHtml()}<br>
    A presto ! — Fabio, Spritz Connection
    ${recipientEmail ? `<br><br>Tu reçois ce rappel car tu es inscrit·e à cet événement. <a href="${esc(unsubscribeUrl(recipientEmail))}" style="color:${MUTED}">Se désinscrire</a>` : ""}
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [
    `Ciao${firstName ? " " + firstName : ""} !`,
    `C'est après-demain : ${event.title}`,
    `${parisDate(event.event_date)}`,
    event.address ? `Lieu : ${event.address}` : "",
    `Code à présenter : ${reg.ticket_code}`,
    `Ton billet : ${ticketUrl}`,
    "",
    isPrivate(event) ? "" : inviteFriendsText(event, refCode, "Viens avec tes amis ! Envoie-leur le lien pour s'inscrire :"),
    WHATSAPP_TEXT,
    recipientEmail ? `\nSe désinscrire : ${unsubscribeUrl(recipientEmail)}` : ""
  ]
    .filter(Boolean)
    .join("\n");
  return { subject, html, text };
}

// ---------- Message de remerciement après l'événement ----------
// Avis Google : même demande pour tous. Google interdit de la réserver aux personnes satisfaites
// ou d'offrir une contrepartie (support.google.com/contributionpolicy/answer/7400114).
export const GOOGLE_REVIEW_URL = process.env.GOOGLE_REVIEW_URL || "https://g.page/r/CQoIqirTJtVGEBM/review";
export const INSTAGRAM_URL = "https://www.instagram.com/spritz_connection/";

// 5 étoiles cliquables : chaque étoile ouvre /note/<inscription>?n=<note>
function ratingStarsHtml(registrationId) {
  const stars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<a href="${esc(`${appUrl()}/note/${registrationId}?n=${n}`)}" style="display:inline-block;margin:0 3px;text-decoration:none;font-size:34px;line-height:1;color:#FFC52B" title="${n}/5">★</a>`
    )
    .join("");
  return `<div style="font-size:15px;font-weight:700;margin-bottom:8px">Comment était la soirée ?</div><div>${stars}</div><div style="font-size:12px;color:${MUTED};margin-top:6px">Touche une étoile : 1 = bof, 5 = génial</div>`;
}

export function buildThanksEmail({ event, recipientName, hasAccount, recipientEmail, nextEvents, nextSameType, offers = [], registrationId, refCode, photoCount = 0, fromContact = false }) {
  if (isPrivate(event)) {
    nextEvents = [];
    nextSameType = null;
    offers = [];
  }
  const photosUrl = `${appUrl()}/photos/${event.id}`;
  const firstName = String(recipientName || "").trim().split(/\s+/)[0] || "";
  const subject = `Merci d'être venu·e — ${event.title}`;
  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:0;background:${PANEL};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PANEL};padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
  <tr><td style="background:${INK};color:#ffffff;padding:18px 22px;border-bottom:5px solid ${ORANGE}">
    <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.9">Spritz Connection</div>
    <div style="font-size:22px;font-weight:700;margin-top:4px">Grazie mille ! 🍹</div>
  </td></tr>
  <tr><td style="padding:20px 22px 6px;font-size:15px;line-height:1.6">
    <p style="margin:0 0 12px">Ciao${firstName ? " " + esc(firstName) : ""} !</p>
    <p style="margin:0 0 12px">Merci d'avoir partagé <strong>${esc(event.title)}</strong> avec nous. On espère que tu as passé un super moment et que tu as fait de belles rencontres.</p>
    <p style="margin:0">Quelques petites choses tant que c'est encore tout chaud 👇</p>
  </td></tr>
  <tr><td style="padding:14px 22px 0">
    <div style="border:2px solid ${ORANGE};border-radius:14px;padding:16px;text-align:center">
      <div style="font-size:16px;font-weight:700;margin-bottom:6px">⭐ Donne ton avis sur Google</div>
      <div style="font-size:14px;line-height:1.55;margin-bottom:12px">Un avis sincère, positif ou non, prend 30 secondes et aide d'autres personnes à découvrir nos soirées. Grazie !</div>
      ${button(GOOGLE_REVIEW_URL, "Laisser un avis Google")}
    </div>
  </td></tr>
  ${nextSameType
    ? inviteFriendsHtml(nextSameType, refCode, {
        background: PANEL,
        title: "🧡 Tu as passé une bonne soirée ? Parles-en à tes amis !",
        intro: `La prochaine, c'est <strong>${esc(nextSameType.title)}</strong> — ${esc(parisDate(nextSameType.event_date))}${nextSameType.address ? `<br>📍 ${esc(nextSameType.address)}` : ""}. Viens avec eux !`
      }) + `<tr><td align="center" style="padding:10px 22px 0">${button(`${appUrl()}/event/${nextSameType.id}`, "Réserver ma place", false)}</td></tr>`
    : isPrivate(event) ? "" : `<tr><td style="padding:16px 22px 0;font-size:15px;line-height:1.6"><strong>🧡 Tu as passé une bonne soirée ?</strong> Parles-en à tes amis et venez ensemble la prochaine fois !</td></tr>`}
  ${nextEventsHtml(nextEvents, "🍹 Et aussi, dans les 30 prochains jours")}
  ${isPrivate(event) ? "" : `<tr><td align="center" style="padding:12px 22px 0">${button(`${appUrl()}/`, "Voir toutes les soirées dans l'app", false)}</td></tr>`}
  ${offersHtml(offers)}
  <tr><td style="padding:14px 22px 0">
    <div style="background:${PANEL};border-radius:14px;padding:16px;text-align:center">
      <div style="font-size:16px;font-weight:700;margin-bottom:6px">📸 Dépose tes photos et vidéos de la soirée</div>
      <div style="font-size:14px;line-height:1.55;margin-bottom:12px">${photoCount > 0 ? `Déjà ${photoCount} souvenir${photoCount > 1 ? "s" : ""} en ligne : retrouve-toi dessus et ajoute les tiens.` : "Tu as pris des photos ou des vidéos ? Partage-les avec tout le groupe, en quelques secondes."}</div>
      ${button(photosUrl, "Voir et déposer mes photos", false)}
    </div>
  </td></tr>
  ${registrationId ? `<tr><td align="center" style="padding:14px 22px 0">${ratingStarsHtml(registrationId)}</td></tr>` : ""}
  <tr><td style="padding:14px 22px 0">
    <div style="border:2px solid ${ORANGE};border-radius:14px;padding:16px;text-align:center">
      <div style="font-size:16px;font-weight:700;margin-bottom:6px">📱 Suis-nous sur Instagram</div>
      <div style="font-size:14px;line-height:1.55;margin-bottom:12px">Abonne-toi à @spritz_connection : photos des soirées${isPrivate(event) ? "" : ", prochaines dates"} et petits concours.</div>
      ${button(INSTAGRAM_URL, "Suivre @spritz_connection", false)}
    </div>
  </td></tr>
  <tr><td style="padding:18px 22px 6px">
    <div style="background:${PANEL};border-radius:14px;padding:16px">
      <div style="font-size:16px;font-weight:700;margin-bottom:6px">📲 ${isPrivate(event) ? "La soirée continue dans l'app" : "Ne rate aucune soirée"}</div>
      <div style="font-size:14px;line-height:1.55">
        ${isPrivate(event) ? "Installe l'app Spritz Connection pour retrouver les photos et le chat de la soirée." : "Installe l'app Spritz Connection pour connaître tous nos prochains événements, retrouver tes billets et gagner des entrées avec le parrainage."}
        ${hasAccount ? "" : " Crée ton compte en 10 secondes (juste ton email)."}
      </div>
      <div style="font-size:13px;line-height:1.5;color:${MUTED};margin-top:8px">
        <strong>iPhone :</strong> ouvre le lien dans Safari, touche « Partager » puis « Sur l'écran d'accueil ».<br>
        <strong>Android :</strong> ouvre le lien dans Chrome, puis « Installer l'application ».
      </div>
      <div style="margin-top:12px">${button(`${appUrl()}/${hasAccount ? "" : "login"}`, hasAccount ? "Ouvrir l'app" : "Installer l'app et créer mon compte", false)}</div>
    </div>
  </td></tr>
  <tr><td style="padding:16px 22px 22px;font-size:12px;color:${MUTED};line-height:1.5">
    ${whatsappLineHtml()}<br>
    A presto ! — Fabio, Spritz Connection
    ${recipientEmail ? `<br><br>Tu reçois ce message car ${fromContact ? "tu nous as laissé ton email lors de cette soirée" : "tu étais inscrit·e à cet événement"}. <a href="${esc(unsubscribeUrl(recipientEmail))}" style="color:${MUTED}">Se désinscrire</a>` : ""}
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [
    `Ciao${firstName ? " " + firstName : ""} !`,
    `Merci d'avoir partagé ${event.title} avec nous.`,
    `Donne ton avis sur Google (un avis sincère, positif ou non, prend 30 secondes) : ${GOOGLE_REVIEW_URL}`,
    `Dépose tes photos et vidéos de la soirée : ${photosUrl}`,
    ...(registrationId ? [`Ta note de la soirée : ${appUrl()}/note/${registrationId}`] : []),
    `${isPrivate(event) ? "Suis-nous sur Instagram" : "Retrouve les photos de la soirée et nos prochaines dates sur Instagram, abonne-toi"} : ${INSTAGRAM_URL}`,
    "",
    nextSameType
      ? `Tu as passé une bonne soirée ? Parles-en à tes amis ! La prochaine : ${nextSameType.title} — ${parisDate(nextSameType.event_date)} : ${eventShareUrl(nextSameType, refCode)}`
      : isPrivate(event) ? "" : "Tu as passé une bonne soirée ? Parles-en à tes amis et venez ensemble la prochaine fois !",
    "",
    nextEventsText(nextEvents),
    isPrivate(event) ? "" : `Toutes les soirées et inscriptions dans l'app : ${appUrl()}/`,
    "",
    offersText(offers),
    "",
    `${isPrivate(event) ? "Installe l'app pour retrouver les photos et le chat de la soirée" : "Installe l'app pour connaître nos prochains événements"} : ${appUrl()}`,
    WHATSAPP_TEXT,
    recipientEmail ? `\nSe désinscrire : ${unsubscribeUrl(recipientEmail)}` : ""
  ]
    .filter(Boolean)
    .join("\n");
  return { subject, html, text };
}

// ---------- Rappel le jour même (« C'est ce soir ») ----------
export function buildDayOfEmail({ reg, event, recipientName, recipientEmail, firstTime = false, refCode }) {
  const firstName = String(recipientName || "").trim().split(/\s+/)[0] || "";
  const ticketUrl = `${appUrl()}/ticket/${reg.id}`;
  const quantity = reg.quantity || 1;
  const hour = new Date(event.event_date).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  const mapsUrl = event.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.address)}` : null;
  const toPay = reg.external && !reg.paid && Number(reg.amount) > 0;
  const subject = `C'est ce soir à ${hour} : ${event.title}`;
  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:0;background:${CREAM};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
  <tr><td style="background:${INK};color:#ffffff;padding:18px 22px;border-bottom:5px solid ${ORANGE}">
    <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.9">Spritz Connection</div>
    <div style="font-size:22px;font-weight:700;margin-top:4px">C'est ce soir ! 🍹</div>
  </td></tr>
  <tr><td style="padding:20px 22px 6px;font-size:15px;line-height:1.55">
    <p style="margin:0 0 12px">Ciao${firstName ? " " + esc(firstName) : ""} !</p>
    <p style="margin:0 0 12px">On ${quantity > 1 ? "vous" : "t'"}attend ce soir pour <strong>${esc(event.title)}</strong>.</p>
    <p style="margin:0 0 4px">🕖 ${esc(hour)}</p>
    ${event.address ? `<p style="margin:0 0 4px">📍 ${esc(event.address)}${mapsUrl ? ` — <a href="${esc(mapsUrl)}" style="color:${ORANGE};font-weight:700;text-decoration:none">itinéraire</a>` : ""}</p>` : ""}
    ${quantity > 1 ? `<p style="margin:0 0 4px">👥 ${quantity} personnes</p>` : ""}
    ${toPay ? `<p style="margin:8px 0 0">💶 À régler sur place : <strong>${euro(reg.amount)}</strong></p>` : ""}
  </td></tr>
  ${firstTime ? firstTimeHtml() : ""}
  <tr><td align="center" style="padding:14px 22px 6px">
    ${qrBlockHtml(reg, "QR code à présenter à l'entrée")}
  </td></tr>
  <tr><td align="center" style="padding:16px 22px 4px">${button(ticketUrl, "Voir mon billet")}</td></tr>
  <tr><td style="padding:12px 22px 0;font-size:13px;line-height:1.5;color:${MUTED}">Un empêchement de dernière minute ? Réponds simplement à cet email : ta place pourra profiter à quelqu'un de la liste d'attente.</td></tr>
  <tr><td style="padding:16px 22px 22px;font-size:12px;color:${MUTED};line-height:1.5">
    ${whatsappLineHtml()}<br>
    A presto ! — Fabio, Spritz Connection
    ${recipientEmail ? `<br><br>Tu reçois ce rappel car tu es inscrit·e à cet événement. <a href="${esc(unsubscribeUrl(recipientEmail))}" style="color:${MUTED}">Se désinscrire</a>` : ""}
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [
    `Ciao${firstName ? " " + firstName : ""} !`,
    `C'est ce soir à ${hour} : ${event.title}`,
    event.address ? `Lieu : ${event.address}${mapsUrl ? ` (${mapsUrl})` : ""}` : "",
    toPay ? `À régler sur place : ${euro(reg.amount)}` : "",
    firstTime ? "Première soirée ? Présente-toi à l'accueil en arrivant." : "",
    `Code à présenter : ${reg.ticket_code}`,
    `Ton billet : ${ticketUrl}`,
    "",
    isPrivate(event) ? "" : inviteFriendsText(event, refCode, "Viens avec tes amis ! Envoie-leur le lien pour s'inscrire :"),
    WHATSAPP_TEXT,
    recipientEmail ? `\nSe désinscrire : ${unsubscribeUrl(recipientEmail)}` : ""
  ]
    .filter(Boolean)
    .join("\n");
  return { subject, html, text };
}

// Invitation à activer son compte (inscrit·es sans compte avant le 19/12/2026).
// Le compte n'est créé que si la personne clique et se connecte.
export function buildAccountInviteEmail({ recipientName, recipientEmail }) {
  const firstName = String(recipientName || "").trim().split(/\s+/)[0] || "";
  const prettyFirst = firstName ? firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase() : "";
  const activateUrl = `${appUrl()}/login?email=${encodeURIComponent(recipientEmail)}&next=${encodeURIComponent("/my-tickets")}`;
  const subject = "Ton compte Spritz Connection est prêt 🍹";
  const html = `<!DOCTYPE html>
<html lang="fr"><body style="margin:0;padding:0;background:${CREAM};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
  <tr><td style="padding:24px 22px 6px;font-size:16px;line-height:1.6">
    <p style="margin:0 0 12px">Ciao${prettyFirst ? " " + esc(prettyFirst) : ""} !</p>
    <p style="margin:0 0 12px">Tu es venu·e à nos soirées, merci ! Ton compte Spritz Connection est prêt, avec cette adresse email. Il te permet de connaître toute la programmation de nos soirées tout au long de l'année et de retrouver tous tes billets au même endroit.</p>
    <p style="margin:0 0 12px">Il ne sera activé qu'avec ton accord : un clic suffit, sans mot de passe (tu reçois un code à 6 chiffres).</p>
  </td></tr>
  <tr><td align="center" style="padding:6px 22px 14px">${button(activateUrl, "Activer mon compte")}</td></tr>
  <tr><td style="padding:6px 22px 22px;font-size:13px;line-height:1.55;color:${MUTED}">
    Si tu ne souhaites pas de compte, ne fais rien : il ne sera pas créé. Et si tu ne veux plus recevoir nos informations, tu peux <a href="${esc(unsubscribeUrl(recipientEmail))}" style="color:${MUTED}">te désinscrire en un clic</a>.<br><br>
    A presto ! — Fabio, Spritz Connection
  </td></tr>
</table></td></tr></table>
</body></html>`;
  const text = [
    `Ciao${prettyFirst ? " " + prettyFirst : ""} !`,
    "Tu es venu·e à nos soirées, merci ! Ton compte Spritz Connection est prêt, avec cette adresse email. Il te permet de connaître toute la programmation de nos soirées tout au long de l'année et de retrouver tous tes billets au même endroit.",
    "Il ne sera activé qu'avec ton accord : un clic suffit, sans mot de passe (tu reçois un code à 6 chiffres).",
    `Activer mon compte : ${activateUrl}`,
    "Si tu ne souhaites pas de compte, ne fais rien : il ne sera pas créé.",
    `Se désinscrire de nos informations : ${unsubscribeUrl(recipientEmail)}`,
    "A presto ! — Fabio, Spritz Connection"
  ].join("\n\n");
  return { subject, html, text };
}
