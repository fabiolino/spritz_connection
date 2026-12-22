// Cartes cadeaux (pas une fonction serverless : le "_" l'exclut).
//
//   - achat : paiement SumUp sur le compte de Spritz Connection (jamais celui d'un lieu,
//     puisqu'on ne sait pas encore quelle soirée sera choisie)
//   - utilisation : une seule soirée, code saisi à l'inscription. Si la soirée coûte plus cher,
//     la différence se paie en ligne ; si elle coûte moins, le reste est perdu.
//   - la carte passe à « utilisée » par un déclencheur en base, dès que l'inscription est payée ;
//     si l'inscription est annulée avant la soirée, la carte redevient utilisable.
//
// Pendant un paiement complémentaire, la carte est bloquée HOLD_MINUTES ; le paiement SumUp
// expire avant (CHECKOUT_MINUTES), pour qu'une carte ne puisse jamais servir deux fois.

import { randomInt } from "node:crypto";
import { sendViaBrevo } from "./_email.js";
import { notifyEmail } from "./_notify.js";
import { sumupCredentials } from "./_registration.js";
import { GIFT_AMORE, GIFT_NAME, GIFT_VALIDITY_MONTHS, giftProduct, giftValidity, giftDesign, normalizeGiftCode } from "../src/lib/giftCatalog.js";

export const HOLD_MINUTES = 35;
export const CHECKOUT_MINUTES = 30;

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function appUrl() {
  return (process.env.PUBLIC_APP_URL || "https://spritz-connection.vercel.app").replace(/\/$/, "");
}
function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function euro(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
}
function day(iso) {
  return new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" });
}

export function newGiftCode() {
  let c = "";
  for (let i = 0; i < 8; i++) c += ALPHABET[randomInt(ALPHABET.length)];
  return `REGALO-${c.slice(0, 4)}-${c.slice(4)}`;
}

export function expiryFrom(date = new Date()) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + GIFT_VALIDITY_MONTHS);
  return d.toISOString();
}

// Le bon Saint-Valentin ne vaut que pour la soirée du 14 février
export function giftEventProblem(card, event) {
  if (card?.product !== GIFT_AMORE.id) return null;
  const eventDay = new Date(event.event_date).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  return eventDay === GIFT_AMORE.day ? null : "Ce bon cadeau est réservé à la soirée de la Saint-Valentin, le dimanche 14 février 2027.";
}

// Pourquoi une carte ne peut pas être utilisée (null si elle est valable)
export function giftProblem(card, now = Date.now()) {
  if (!card || !card.paid) return "Ce code de bon cadeau n'est pas reconnu.";
  if (card.cancelled_at) return "Ce bon cadeau a été annulé.";
  if (card.used_at) return "Ce bon cadeau a déjà été utilisé : il est valable pour une seule soirée.";
  if (card.expires_at && new Date(card.expires_at).getTime() <= now) return "Ce bon cadeau a expiré.";
  return null;
}

async function sumupCheckout(apiKey, id, method = "GET") {
  const r = await fetch(`https://api.sumup.com/v0.1/checkouts/${encodeURIComponent(id)}`, {
    method,
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: body?.status || null, merchant: body?.merchant_code || null };
}

// ---------- Achat ----------
export async function buyGiftCard(db, body) {
  const product = giftProduct(body.formula, body.people);
  if (!product) return { status: 400, error: "Choisis une formule et un nombre de personnes." };
  if (product.product === GIFT_AMORE.id && !GIFT_AMORE.open) {
    return { status: 400, error: "L'édition Saint-Valentin n'est pas encore en vente." };
  }
  const buyerName = String(body.buyerName || "").trim().slice(0, 80);
  const buyerEmail = String(body.buyerEmail || "").trim().toLowerCase().slice(0, 120);
  if (!buyerName) return { status: 400, error: "Indique ton prénom et ton nom." };
  if (!EMAIL.test(buyerEmail)) return { status: 400, error: "L'adresse email ne semble pas valide." };
  if (body.accepted !== true) return { status: 400, error: "Accepte les conditions des bons cadeaux pour continuer." };
  const creds = sumupCredentials(null);
  if (!creds) return { status: 503, error: "La vente de bons cadeaux n'est pas encore disponible." };

  const row = {
    ...product,
    design: product.product === GIFT_AMORE.id ? "amore" : giftDesign(body.design === "amore" ? null : body.design).id,
    buyer_name: buyerName,
    buyer_email: buyerEmail,
    recipient_name: String(body.recipientName || "").trim().slice(0, 80) || null,
    message: String(body.message || "").trim().slice(0, 300) || null
  };
  let card = null;
  for (let i = 0; i < 5 && !card; i++) {
    const { data, error } = await db.from("gift_cards").insert({ ...row, code: newGiftCode() }).select().single();
    if (!error) card = data;
    else if (error.code !== "23505") throw error;
  }
  if (!card) throw new Error("Code de bon cadeau impossible à générer");

  const response = await fetch("https://api.sumup.com/v0.1/checkouts", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
    body: JSON.stringify({
      checkout_reference: card.id,
      amount: Number(card.value),
      currency: "EUR",
      merchant_code: creds.merchantCode,
      description: `Spritz Connection — bon cadeau ${card.label}`,
      redirect_url: `${appUrl()}/cadeau/${card.id}`,
      return_url: `${appUrl()}/api/sumup-webhook`,
      hosted_checkout: { enabled: true }
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.hosted_checkout_url) {
    console.error("Erreur SumUp (bon cadeau):", data);
    await db.from("gift_cards").delete().eq("id", card.id).eq("paid", false);
    return { status: 502, error: "Le paiement n'a pas pu démarrer. Réessaie dans un instant." };
  }
  const { error } = await db.from("gift_cards").update({ sumup_checkout_id: data.id }).eq("id", card.id);
  if (error) throw error;
  return { status: 200, url: data.hosted_checkout_url, id: card.id };
}

// ---------- Paiement confirmé ----------
// Répétable sans risque. Renvoie { ok } ou { retry: raison } (webhook : SumUp relancera).
export async function settleGiftCard(db, card) {
  if (!card.paid) {
    if (!card.sumup_checkout_id) return { ok: false };
    const creds = sumupCredentials(null);
    if (!creds) return { retry: "compte SumUp non configuré" };
    let check;
    try {
      check = await sumupCheckout(creds.apiKey, card.sumup_checkout_id);
    } catch (e) {
      return { retry: "SumUp injoignable" };
    }
    if (!check.ok) return { retry: "vérification SumUp refusée" };
    if (check.merchant && check.merchant !== creds.merchantCode) return { ok: false };
    if (check.status !== "PAID") return { ok: false, status: check.status };
    const now = new Date();
    const { error } = await db
      .from("gift_cards")
      .update({ paid: true, paid_at: now.toISOString(), expires_at: card.product === GIFT_AMORE.id ? GIFT_AMORE.endsAt : expiryFrom(now) })
      .eq("id", card.id)
      .eq("paid", false);
    if (error) return { retry: error.message };
  }
  if (!(await sendGiftEmail(db, card.id))) return { retry: "email bon cadeau non envoyé", paid: true };
  return { ok: true, paid: true };
}

export function buildGiftEmail(card) {
  const url = `${appUrl()}/cadeau/${card.id}`;
  const img = `${appUrl()}${giftDesign(card.design).src}`;
  const first = card.buyer_name.split(/\s+/)[0];
  const share = `https://wa.me/?text=${encodeURIComponent(`Ciao${card.recipient_name ? " " + card.recipient_name : ""} ! 🎁 Je t'offre une soirée Spritz Connection. Ton cadeau est ici : ${url}`)}`;
  const btn = (href, label, primary) =>
    `<a href="${esc(href)}" style="display:inline-block;background:${primary ? "#F05A19" : "#ffffff"};color:${primary ? "#ffffff" : "#F05A19"};border:2px solid #F05A19;border-radius:12px;padding:12px 20px;font-weight:700;font-size:15px;text-decoration:none;margin:0 0 10px">${esc(label)}</a>`;
  const subject = `${GIFT_NAME} : ta soirée Spritz Connection à offrir (${euro(card.value)})`;
  const html = `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:24px 12px;background:#FFFAF0;font-family:Helvetica,Arial,sans-serif;color:#062B49">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden">
<img src="${esc(img)}" width="520" alt="Bon cadeau Spritz Connection" style="display:block;width:100%;height:auto;border:0">
<div style="padding:20px 22px;font-size:15px;line-height:1.55">
<p style="margin:0 0 12px">Ciao ${esc(first)} ! 🎁</p>
<p style="margin:0 0 14px">Ton paiement de <strong>${euro(card.value)}</strong> est confirmé. Voici ${GIFT_NAME}, le bon cadeau${card.recipient_name ? ` pour <strong>${esc(card.recipient_name)}</strong>` : ""} :</p>
<div style="border:2px dashed #EADFC4;border-radius:14px;padding:16px;text-align:center;margin-bottom:16px">
<div style="font-weight:700">${esc(card.label)}</div>
<div style="font-family:Menlo,Consolas,monospace;font-size:21px;font-weight:700;letter-spacing:2px;margin:8px 0">${esc(card.code)}</div>
<div style="font-size:13px;color:#5C6B7A">Valeur ${euro(card.value)} · acheté le ${esc(day(card.paid_at))}<br>${esc(giftValidity(card.design))}</div></div>
<div style="text-align:center">${btn(url, "Voir le cadeau", true)}<br>${btn(share, "L'envoyer par WhatsApp", false)}</div>
<p style="margin:12px 0 6px"><strong>À offrir en main propre ?</strong> La page du cadeau propose une version à imprimer, avec le prénom et ton message.</p>
<p style="margin:12px 0 6px"><strong>Comment l'utiliser ?</strong> Il suffit de choisir une soirée payante dans l'app, puis de saisir le code au moment de l'inscription. Selon les places disponibles.</p>
<p style="margin:0 0 6px;font-size:13px;color:#5C6B7A">Le bon vaut pour une seule soirée. Si la soirée coûte plus cher, la différence se règle en ligne ; si elle coûte moins, le reste n'est ni rendu ni reporté.</p>
<p style="margin:0;font-size:13px;color:#5C6B7A">Tu peux changer d'avis pendant 14 jours tant que le bon n'a pas été utilisé : réponds simplement à ce message. <a href="${appUrl()}/conditions#cadeau" style="color:#5C6B7A">Conditions des bons cadeaux</a></p>
<p style="margin:14px 0 0">A presto ! — Spritz Connection</p>
<p style="margin:10px 0 0;font-size:12px;color:#5C6B7A">Vendu par Fabio Casilli, entrepreneur individuel, SIRET 877 504 050 00015, 41 rue de la Procession, 75015 Paris. Payé le ${esc(day(card.paid_at))}.</p>
</div></div></body></html>`;
  const text = [
    `Ciao ${first} !`,
    `Ton paiement de ${euro(card.value)} est confirmé.`,
    `Bon cadeau : ${card.label}`,
    `Code : ${card.code}`,
    `${giftValidity(card.design)}, pour une seule soirée (acheté le ${day(card.paid_at)}).`,
    `Voir, partager ou imprimer le bon : ${url}`,
    "Pour l'utiliser : choisir une soirée payante dans l'app et saisir le code à l'inscription. Si la soirée coûte plus cher, la différence se règle en ligne ; si elle coûte moins, le reste n'est ni rendu ni reporté.",
    `Rétractation possible pendant 14 jours si le bon n'a pas été utilisé. Conditions : ${appUrl()}/conditions#cadeau`
  ].join("\n");
  return { subject, html, text };
}

// Une seule fois ; renvoie true si l'email est parti (maintenant ou avant)
async function sendGiftEmail(db, id) {
  const { data } = await db
    .from("gift_cards")
    .update({ email_sent_at: new Date().toISOString() })
    .eq("id", id)
    .eq("paid", true)
    .is("email_sent_at", null)
    .select("*");
  const card = data && data[0];
  if (!card) return true;
  const sent = await sendViaBrevo({ to: card.buyer_email, toName: card.buyer_name, ...buildGiftEmail(card), tag: "bon-cadeau" });
  if (!sent.ok) {
    console.error("Email bon cadeau non envoyé:", sent.error || sent.skipped);
    await db.from("gift_cards").update({ email_sent_at: null }).eq("id", id);
    return false;
  }
  const info = `${card.buyer_name} <${card.buyer_email}> a acheté un bon cadeau : ${card.label}, ${euro(card.value)}, code ${card.code}, valable jusqu'au ${day(card.expires_at)}.`;
  await sendViaBrevo({ to: notifyEmail(), toName: "Spritz Connection", subject: `Bon cadeau vendu — ${euro(card.value)}`, html: `<p>${esc(info)}</p>`, text: info, tag: "notif-cadeau" });
  return true;
}

// ---------- Page de la carte ----------
// L'identifiant (UUID) n'est connu que de l'acheteur et des personnes à qui il envoie le lien.
export async function readGiftCard(db, id) {
  if (!UUID.test(String(id || ""))) return { status: 404, error: "Bon cadeau introuvable" };
  const load = () => db.from("gift_cards").select("*").eq("id", id).maybeSingle();
  let { data: card, error } = await load();
  if (error) throw error;
  if (!card) return { status: 404, error: "Bon cadeau introuvable" };
  if (!card.paid || !card.email_sent_at) {
    await settleGiftCard(db, card);
    ({ data: card } = await load());
  }
  return {
    status: 200,
    card: {
      id: card.id,
      paid: card.paid,
      code: card.paid ? card.code : null,
      label: card.label,
      people: card.people,
      value: Number(card.value),
      design: card.design,
      from: card.buyer_name.split(/\s+/)[0],
      recipient: card.recipient_name,
      message: card.message,
      expiresAt: card.expires_at,
      paidAt: card.paid_at,
      problem: card.paid ? giftProblem(card) : null
    }
  };
}

export async function findGiftCard(db, code) {
  const clean = normalizeGiftCode(code);
  if (!clean) return null;
  const { data, error } = await db.from("gift_cards").select("*").eq("code", clean).maybeSingle();
  if (error) throw error;
  return data;
}

export async function checkGiftCode(db, code) {
  const card = await findGiftCard(db, code);
  const problem = giftProblem(card);
  if (problem) return { status: 400, error: problem };
  return { status: 200, code: card.code, value: Number(card.value), label: card.label, people: card.people };
}

// ---------- Utilisation ----------
// Bloque la carte pour cette inscription. confirmPaid : appelé si un ancien paiement
// complémentaire, laissé en attente avec cette carte, se révèle en fait payé.
export async function holdGiftCard(db, card, registrationId, { confirmPaid } = {}) {
  const now = new Date();
  if (card.hold_registration_id && card.hold_until && new Date(card.hold_until) > now) {
    // Paiement complémentaire abandonné : on le désactive chez SumUp avant de reprendre la carte
    const { data: old } = await db
      .from("registrations")
      .select("id, paid, sumup_checkout_id, sumup_account")
      .eq("id", card.hold_registration_id)
      .maybeSingle();
    if (old && !old.paid) {
      const creds = sumupCredentials(old.sumup_account);
      const busy = { error: "Un paiement est déjà en cours avec ce bon. Termine-le, ou réessaie dans 30 minutes." };
      if (!creds || !old.sumup_checkout_id) return busy;
      const state = await sumupCheckout(creds.apiKey, old.sumup_checkout_id).catch(() => null);
      if (state?.status === "PAID") {
        if (confirmPaid) await confirmPaid(old.id);
        return { error: "Ce bon cadeau vient d'être utilisé : ton billet arrive par email." };
      }
      if (state?.status !== "EXPIRED") {
        const off = await sumupCheckout(creds.apiKey, old.sumup_checkout_id, "DELETE").catch(() => null);
        if (!off?.ok) return busy;
      }
    }
    await db
      .from("gift_cards")
      .update({ hold_until: null, hold_registration_id: null })
      .eq("id", card.id)
      .eq("hold_registration_id", card.hold_registration_id);
  }
  // Mise à jour conditionnelle : une seule inscription peut prendre la carte
  const { data, error } = await db
    .from("gift_cards")
    .update({ hold_registration_id: registrationId, hold_until: new Date(now.getTime() + HOLD_MINUTES * 60000).toISOString() })
    .eq("id", card.id)
    .eq("paid", true)
    .is("used_at", null)
    .is("cancelled_at", null)
    .gt("expires_at", now.toISOString())
    .or(`hold_until.is.null,hold_until.lt.${now.toISOString()}`)
    .select("id");
  if (error) throw error;
  if (!data?.length) return { error: "Ce bon cadeau est déjà en cours d'utilisation. Réessaie dans 30 minutes." };
  return { ok: true };
}

// ---------- Admin ----------
export async function listGiftCards(db) {
  const { data: cards, error } = await db
    .from("gift_cards")
    .select("id, code, label, value, buyer_name, buyer_email, recipient_name, paid_at, expires_at, used_at, used_event_id, used_amount, cancelled_at")
    .eq("paid", true)
    .order("paid_at", { ascending: false });
  if (error) throw error;
  const ids = [...new Set((cards || []).map((c) => c.used_event_id).filter(Boolean))];
  const events = {};
  if (ids.length) {
    const { data } = await db.from("events").select("id, title, event_date, venues(name)").in("id", ids);
    (data || []).forEach((e) => (events[e.id] = e));
  }
  return (cards || []).map((c) => ({ ...c, event: events[c.used_event_id] || null }));
}

export async function cancelGiftCard(db, id) {
  const { data, error } = await db
    .from("gift_cards")
    .update({ cancelled_at: new Date().toISOString() })
    .eq("id", id)
    .is("used_at", null)
    .is("cancelled_at", null)
    .or(`hold_until.is.null,hold_until.lt.${new Date().toISOString()}`)
    .select("id");
  if (error) throw error;
  return !!data?.length;
}
