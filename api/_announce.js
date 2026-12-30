// Annonce automatique des nouvelles soirées par email — pas une fonction serverless.
//
// Toutes les heures (tâche planifiée Supabase pg_cron → POST /api/event-attendees {action:"announce"}),
// l'app regarde s'il y a des soirées publiques et validées pas encore annoncées (events.announced_at).
// Elles partent TOUTES dans un seul email vers la liste « Spritz Connection » (id 11) :
//  - entre 11 h et 19 h, heure de Paris ;
//  - quand aucune nouvelle soirée n'a été créée depuis 2 h (on laisse finir la saisie) ;
//  - jamais le jour où une autre campagne part à la même liste : l'email attend le lendemain.
// Les soirées privées et celles qui ont lieu dans moins de 6 h ne sont pas annoncées.
// Le lien de désinscription est géré par Brevo.

const LIST_ID = Number(process.env.BREVO_SPRITZ_LIST_ID || 11);
const SENDER_EMAIL = process.env.BREVO_CAMPAIGN_SENDER || "fabio@fabiocasilli.com"; // expéditeur validé dans Brevo
const REPLY_TO = process.env.BREVO_REPLY_TO || "fabio@spritzconnection.fr";
const QUIET_MS = 2 * 3600 * 1000;
const ORANGE = "#F05A19";
const INK = "#062B49";
const MUTED = "#5C6B7A";
const CREAM = "#FFFAF0";
const CATEGORY_IMAGES = ["concert", "karaoke", "apero", "diner", "theatre", "danse", "afterwork", "autre"];

function appUrl() {
  return (process.env.PUBLIC_APP_URL || "https://spritz-connection.vercel.app").replace(/\/$/, "");
}
const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
function euro(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
}
function parisDate(iso) {
  const s = new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

async function priceLine(supabaseAdmin, ev) {
  if (ev.is_free) return "Gratuit";
  const { data: opts } = await supabaseAdmin.from("event_options").select("price, onsite_price").eq("event_id", ev.id);
  const prices = (opts || []).map((o) => Number(o.price)).filter((p) => p > 0);
  const from = prices.length ? Math.min(...prices) : Number(ev.price_member) || Number(ev.price_nonmember) || 0;
  const onsite = (opts || []).map((o) => Number(o.onsite_price)).filter((p) => p > 0);
  const onsiteFrom = onsite.length ? Math.min(...onsite) : Number(ev.price_nonmember) || 0;
  if (!from) return null;
  return onsiteFrom > from ? `Dès ${euro(from)} en prévente (${euro(onsiteFrom)} sur place)` : `Dès ${euro(from)}`;
}

export function buildAnnounceHtml(ev, price, opts = {}) {
  const kicker = opts.kicker || "Nouvelle soirée";
  const note = opts.note || "Les places partent vite : réserve à l'avance pour payer moins cher.";
  const url = `${appUrl()}/event/${ev.id}`;
  const image = ev.cover_photo_url || `${appUrl()}/og/${CATEGORY_IMAGES.includes(ev.category) ? ev.category : "default"}.jpg`;
  const desc = String(ev.description || "").trim();
  const short = desc.length > 420 ? desc.slice(0, 400).replace(/\s+\S*$/, "") + "…" : desc;
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:0;background:${CREAM};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:${INK};color:#ffffff;padding:16px 22px;border-bottom:5px solid ${ORANGE}">
<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.9">Spritz Connection · ${esc(kicker)}</div></td></tr>
<tr><td><a href="${esc(url)}"><img src="${esc(image)}" alt="" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0"></a></td></tr>
<tr><td style="padding:22px 24px 6px">
<div style="font-size:26px;font-weight:800;line-height:1.2">${esc(ev.title)}</div>
<p style="margin:12px 0 4px;font-size:15px">📅 ${esc(parisDate(ev.event_date))}</p>
${ev.address ? `<p style="margin:0 0 4px;font-size:15px">📍 ${esc(ev.address)}</p>` : ""}
${price ? `<p style="margin:0 0 4px;font-size:15px">🎟️ ${esc(price)}</p>` : ""}
${short ? `<p style="margin:14px 0 0;font-size:14.5px;line-height:1.6;color:${INK}">${esc(short).replace(/\n/g, "<br>")}</p>` : ""}
</td></tr>
<tr><td align="center" style="padding:20px 24px 8px"><a href="${esc(url)}" style="display:inline-block;background:${ORANGE};color:#fff;border-radius:12px;padding:14px 26px;font-weight:700;font-size:16px;text-decoration:none">Réserver ma place</a></td></tr>
<tr><td align="center" style="padding:4px 24px 18px;font-size:13px;color:${MUTED}">${esc(note)}</td></tr>
<tr><td style="padding:16px 24px 22px;font-size:12px;color:${MUTED};line-height:1.5;border-top:1px solid #EADFC4">
Une question ? <a href="https://wa.me/33685563062" style="color:#1DA851;font-weight:700;text-decoration:none">Écris-nous sur WhatsApp</a><br>
A presto ! — Fabio, Spritz Connection<br>
Toutes nos soirées sont dans l'app : <a href="${appUrl()}" style="color:${ORANGE}">spritz-connection.vercel.app</a><br><br>
Tu reçois cet email car tu es inscrit·e à la liste Spritz Connection. <a href="{{ unsubscribe }}" style="color:${MUTED}">Se désinscrire</a>
</td></tr></table></td></tr></table></body></html>`;
}

async function brevo(path, body, method = "POST") {
  const res = await fetch(`https://api.brevo.com/v3${path}`, {
    method,
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

// Heure et jour à Paris
function parisHour(now = Date.now()) {
  return Number(new Date(now).toLocaleString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }));
}
const parisDay = (date) => new Date(date).toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });

// Une autre campagne est-elle partie, ou prévue, aujourd'hui vers la même liste ?
// (relance J-5, email programmé à la main dans Brevo, annonce déjà envoyée…)
async function campaignToday(now) {
  const { campaigns = [] } = await brevo("/emailCampaigns?limit=100&sort=desc&excludeHtmlContent=true", null, "GET");
  const idle = ["draft", "suspended", "archive", "cancelled", "cancelling"];
  return campaigns.find((c) => {
    const when = c.sentDate || c.scheduledAt;
    return when && !idle.includes(c.status) && (c.recipients?.lists || []).includes(LIST_ID) && parisDay(when) === parisDay(now);
  });
}

// Email qui regroupe plusieurs nouvelles soirées, de la plus proche à la plus lointaine
export function buildDigestHtml(items) {
  const rows = items
    .map(({ ev, price }) => {
      const url = esc(`${appUrl()}/event/${ev.id}`);
      return `<tr><td style="padding:16px 24px;border-bottom:1px solid #D9DEE3">
<div style="font-size:14px;font-weight:700;color:#C8430B">${esc(parisDate(ev.event_date))}</div>
<div style="font-size:19px;font-weight:800;line-height:1.3;margin:4px 0">${esc(ev.title)}</div>
${ev.address ? `<div style="font-size:14px;line-height:1.5">${esc(ev.address)}</div>` : ""}
${price ? `<div style="font-size:14px;line-height:1.5">${esc(price)}</div>` : ""}
<a href="${url}" style="display:inline-block;margin-top:8px;color:#C8430B;font-weight:700;font-size:15px">Réserver ma place</a>
</td></tr>`;
    })
    .join("\n");
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#ffffff;font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td align="center" style="padding:16px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:${INK};color:#ffffff;padding:20px 24px;border-bottom:5px solid ${ORANGE}">
<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase">Spritz Connection</div>
<div style="font-size:23px;font-weight:800;line-height:1.25;margin-top:6px">${items.length} nouvelles soirées</div></td></tr>
<tr><td style="padding:20px 24px 4px;font-size:16px;line-height:1.6">Ciao ! Voici les nouvelles dates. Choisis la tienne et réserve dans l'app.</td></tr>
${rows}
<tr><td align="center" style="padding:24px"><a href="${appUrl()}" style="display:inline-block;background:${ORANGE};color:#ffffff;border-radius:12px;padding:14px 26px;font-weight:700;font-size:16px;text-decoration:none">Voir toutes les soirées</a></td></tr>
<tr><td style="padding:16px 24px 24px;font-size:12px;color:${MUTED};line-height:1.5;border-top:1px solid #D9DEE3">
Une question ? <a href="https://wa.me/33685563062" style="color:#1DA851;font-weight:700;text-decoration:none">Écris-nous sur WhatsApp</a><br>
A presto ! Fabio, Spritz Connection<br><br>
Tu reçois cet email car tu es inscrit·e à la liste Spritz Connection. <a href="{{ unsubscribe }}" style="color:${MUTED}">Se désinscrire</a>
</td></tr></table></td></tr></table></body></html>`;
}

function announceContent(items) {
  if (items.length > 1) {
    const days = items.map(({ ev }) => new Date(ev.event_date).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long" }));
    return {
      name: `Nouvelles soirées — ${items.length} dates, du ${days[0]} au ${days.at(-1)}`,
      subject: `${items.length} nouvelles soirées à réserver 🍹`,
      previewText: [...new Set(items.map(({ ev }) => ev.title))].slice(0, 3).join(", "),
      htmlContent: buildDigestHtml(items)
    };
  }
  const [{ ev, price }] = items;
  const day = new Date(ev.event_date).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" });
  return {
    name: `Nouvelle soirée — ${ev.title} (${day})`,
    subject: `Nouvelle soirée : ${ev.title}, ${day} 🍹`,
    previewText: price ? `${price} — réserve ta place dans l'app` : "Réserve ta place dans l'app",
    htmlContent: buildAnnounceHtml(ev, price)
  };
}

export async function announceNewEvents(supabaseAdmin, { dry = false, now = Date.now() } = {}) {
  const { data: events, error } = await supabaseAdmin
    .from("events")
    .select("id, title, description, event_date, address, category, cover_photo_url, is_free, price_member, price_nonmember, visibility, created_at")
    .eq("approved", true)
    .is("announced_at", null)
    .gte("event_date", new Date(now + 6 * 3600 * 1000).toISOString())
    .order("event_date", { ascending: true });
  if (error) throw error;

  const out = [];
  const pending = [];
  for (const ev of events || []) {
    if (ev.visibility !== "private") {
      pending.push(ev);
      continue;
    }
    if (!dry) await supabaseAdmin.from("events").update({ announced_at: new Date(now).toISOString() }).eq("id", ev.id);
    out.push({ event: ev.title, skipped: "privée" });
  }
  if (!pending.length) return out;
  if (dry) return [...out, ...pending.map((ev) => ({ event: ev.title, wouldSend: true }))];

  const hour = parisHour(now);
  if (hour < 11 || hour >= 19) return [...out, { waiting: pending.length, reason: "hors horaires d'envoi (11h-19h)" }];
  if (pending.some((ev) => new Date(ev.created_at).getTime() > now - QUIET_MS)) return [...out, { waiting: pending.length, reason: "saisie en cours" }];
  let other;
  try {
    other = await campaignToday(now);
  } catch (err) {
    console.warn("Annonce remise à l'heure suivante, Brevo ne répond pas:", err.message);
    return [...out, { waiting: pending.length, reason: "campagnes Brevo illisibles" }];
  }
  if (other) return [...out, { waiting: pending.length, reason: `campagne ${other.id} déjà prévue aujourd'hui` }];

  // « Réservation » de l'annonce pour ne jamais l'envoyer deux fois
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from("events")
    .update({ announced_at: new Date(now).toISOString() })
    .in("id", pending.map((ev) => ev.id))
    .is("announced_at", null)
    .select("id");
  if (claimError) throw claimError;
  const mine = new Set((claimed || []).map((r) => r.id));
  const batch = pending.filter((ev) => mine.has(ev.id));
  if (!batch.length) return out;
  try {
    const items = [];
    for (const ev of batch) items.push({ ev, price: await priceLine(supabaseAdmin, ev) });
    const campaignId = await sendListCampaign(announceContent(items));
    out.push(...batch.map((ev) => ({ event: ev.title, campaignId })));
  } catch (err) {
    console.error("Annonce non envoyée:", err);
    // On libère pour réessayer à la prochaine heure
    await supabaseAdmin.from("events").update({ announced_at: null }).in("id", [...mine]);
    out.push({ error: String(err.message || err), events: batch.map((ev) => ev.title) });
  }
  return out;
}

// Relance J-5 : chaque soirée publique déjà annoncée part une 2e fois vers toute la liste,
// environ 5 jours avant (entre 5 jours et 24 h avant), si elle n'est pas complète.
// Une seule relance par soirée (events.reminded_at), envoyée en journée (10h-19h, heure de Paris),
// jamais moins de 3 jours après l'annonce pour ne pas envoyer deux emails trop rapprochés.
export async function remindUpcomingEvents(supabaseAdmin, { dry = false } = {}) {
  const h = parisHour();
  if (!dry && (h < 10 || h >= 19)) return [{ skipped: "hors horaires d'envoi (10h-19h)" }];
  const now = Date.now();
  const { data: events, error } = await supabaseAdmin
    .from("events")
    .select("id, title, description, event_date, address, category, cover_photo_url, is_free, price_member, price_nonmember, visibility, seats, taken, announced_at")
    .eq("approved", true)
    .is("reminded_at", null)
    .not("announced_at", "is", null)
    .lte("announced_at", new Date(now - 3 * 86400000).toISOString())
    .gte("event_date", new Date(now + 24 * 3600000).toISOString())
    .lte("event_date", new Date(now + 5 * 86400000).toISOString())
    .order("event_date", { ascending: true })
    .limit(3);
  if (error) throw error;
  const out = [];
  for (const ev of events || []) {
    const left = ev.seats ? Number(ev.seats) - Number(ev.taken || 0) : null;
    if (ev.visibility === "private" || (left !== null && left <= 0)) {
      if (!dry) await supabaseAdmin.from("events").update({ reminded_at: new Date().toISOString() }).eq("id", ev.id);
      out.push({ event: ev.title, skipped: ev.visibility === "private" ? "privée" : "complète" });
      continue;
    }
    if (dry) {
      out.push({ event: ev.title, wouldRemind: true, placesRestantes: left });
      continue;
    }
    const { data: claimed } = await supabaseAdmin.from("events").update({ reminded_at: new Date().toISOString() }).eq("id", ev.id).is("reminded_at", null).select("id");
    if (!claimed || !claimed.length) continue;
    try {
      const price = await priceLine(supabaseAdmin, ev);
      const day = new Date(ev.event_date).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" });
      const few = left !== null && left <= 10;
      const note = few
        ? `Plus que ${left} place${left > 1 ? "s" : ""} ! Déjà inscrit·e ? Rien à faire, on t'attend.`
        : "Réserve à l'avance pour payer moins cher. Déjà inscrit·e ? Rien à faire, on t'attend.";
      const campaign = await brevo("/emailCampaigns", {
        name: `Relance J-5 — ${ev.title} (${day})`,
        subject: few ? `Plus que ${left} place${left > 1 ? "s" : ""} : ${ev.title}, ${day} 🍹` : `C'est bientôt : ${ev.title}, ${day} 🍹`,
        previewText: price ? `${price} — réserve ta place dans l'app` : "Réserve ta place dans l'app",
        sender: { name: "Spritz Connection", email: SENDER_EMAIL },
        replyTo: REPLY_TO,
        htmlContent: buildAnnounceHtml(ev, price, { kicker: "C'est bientôt", note }),
        recipients: { listIds: [LIST_ID] }
      });
      await brevo(`/emailCampaigns/${campaign.id}/sendNow`);
      out.push({ event: ev.title, reminderCampaignId: campaign.id });
    } catch (err) {
      console.error("Relance non envoyée:", err);
      await supabaseAdmin.from("events").update({ reminded_at: null }).eq("id", ev.id);
      out.push({ event: ev.title, error: String(err.message || err) });
    }
  }
  return out;
}

// Campagne générique vers la liste « Spritz Connection » (utilisée pour les nouveautés de l'app)
export async function sendListCampaign({ name, subject, previewText, html, htmlContent = html }) {
  const campaign = await brevo("/emailCampaigns", {
    name,
    subject,
    previewText,
    sender: { name: "Spritz Connection", email: SENDER_EMAIL },
    replyTo: REPLY_TO,
    htmlContent,
    recipients: { listIds: [LIST_ID] }
  });
  await brevo(`/emailCampaigns/${campaign.id}/sendNow`);
  return campaign.id;
}

export function buildUpdateHtml(update) {
  const url = `${appUrl()}/nouveautes`;
  const paras = String(update.body || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:0;background:${CREAM};font-family:Helvetica,Arial,sans-serif;color:${INK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:${INK};color:#ffffff;padding:18px 24px;border-bottom:5px solid ${ORANGE}">
<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.9">Spritz Connection · Nouveau dans l'app</div>
<div style="font-size:22px;font-weight:800;margin-top:6px;line-height:1.25">✨ ${esc(update.title)}</div></td></tr>
<tr><td style="padding:22px 24px 4px">${paras}</td></tr>
<tr><td align="center" style="padding:10px 24px 22px"><a href="${esc(url)}" style="display:inline-block;background:${ORANGE};color:#fff;border-radius:12px;padding:14px 26px;font-weight:700;font-size:16px;text-decoration:none">Ouvrir l'app</a></td></tr>
<tr><td style="padding:16px 24px 22px;font-size:12px;color:${MUTED};line-height:1.5;border-top:1px solid #EADFC4">
Une question ? <a href="https://wa.me/33685563062" style="color:#1DA851;font-weight:700;text-decoration:none">Écris-nous sur WhatsApp</a><br>
A presto ! — Fabio, Spritz Connection<br><br>
Tu reçois cet email car tu es inscrit·e à la liste Spritz Connection. <a href="{{ unsubscribe }}" style="color:${MUTED}">Se désinscrire</a>
</td></tr></table></td></tr></table></body></html>`;
}
