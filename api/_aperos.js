// Vouchers des apéros réguliers de La Latteria (pas une fonction serverless : le "_" l'exclut).
//   - le client prend un voucher libre (sans date, valable un an) pour 1 à 10 personnes, et paie La Latteria
//   - le voucher part par email au client ET à La Latteria : c'est la preuve qu'il vient de Spritz
//   - un voucher offert se paie toujours d'avance, par le lien ; il est valable une fois le paiement confirmé
//   - La Latteria confirme le paiement et le nombre de personnes venues depuis son lien (venue_key)
// Table et numérotation : supabase-migration-vouchers-aperos.sql

import { parseEmails, sendViaBrevo } from "./_email.js";
import { notifyEmail } from "./_notify.js";
import { readGuest } from "./_registration.js";
import { APERO, PAYS_BY_LINK, SHOWS_AMOUNT, dayLabel, euro, parisDay, persons, voucherHolder, voucherPayment } from "../src/lib/aperoLatteria.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v) => UUID.test(String(v || ""));
const fail = (status, error) => ({ status, error });
const appUrl = () => (process.env.PUBLIC_APP_URL || "https://spritz-connection.vercel.app").replace(/\/$/, "");
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Fermé aussi quand la migration n'est pas passée
export async function aperoSettings(db) {
  const { data } = await db.from("app_settings").select("key, value").in("key", ["apero_latteria_open", "apero_latteria_lien"]);
  const get = (k) => (data || []).find((s) => s.key === k)?.value || "";
  return { open: get("apero_latteria_open") === "oui", payLink: get("apero_latteria_lien") };
}

export async function aperoInfo(db) {
  const { open, payLink } = await aperoSettings(db);
  return open ? { status: 200, open, byLink: !!payLink } : { status: 200, open };
}

// ---------- Réservation ----------
export async function bookApero(db, body, now = new Date()) {
  const { open, payLink } = await aperoSettings(db);
  if (!open) return fail(403, "Les réservations ne sont pas encore ouvertes.");
  const guest = readGuest(body);
  if (guest.error) return fail(400, guest.error);
  const people = Number(body.people);
  if (!Number.isInteger(people) || people < 1 || people > APERO.maxPeople) return fail(400, `Indique entre 1 et ${APERO.maxPeople} personnes.`);
  const gift = body.gift === true;
  const recipient = String(body.recipientName || "").trim().slice(0, 80);
  if (gift && !payLink) return fail(400, "Les cadeaux ne sont pas encore disponibles.");
  if (gift && !recipient) return fail(400, "Indique à qui tu offres ce voucher.");
  // Formulaire envoyé deux fois de suite
  const { data: recent, error: recentError } = await db.from("apero_vouchers").select("id").eq("email", guest.email).is("cancelled_at", null).gt("created_at", new Date(now.getTime() - 2 * 60000).toISOString());
  if (recentError) throw recentError;
  if (recent?.length) return fail(409, "Ton voucher vient d'être créé : il est dans tes emails. Pour en prendre un autre, attends deux minutes.");

  const { data: v, error } = await db
    .from("apero_vouchers")
    .insert({ venue_id: APERO.venueId, people, unit_price: APERO.price, name: guest.name, email: guest.email, phone: guest.phone, pay_method: gift || (body.payMethod === "lien" && payLink) ? "lien" : "place", ...(gift ? { gift, recipient_name: recipient, message: String(body.message || "").trim().slice(0, 300) || null } : {}) })
    .select()
    .single();
  if (error) throw error;
  await sendVoucher(db, v, { payLink });
  return { status: 200, id: v.id };
}

// Envoie ce qui n'est pas encore parti. Renvoie { client, venue }.
export async function sendVoucher(db, v, { payLink = "" } = {}) {
  const [client, venue] = await Promise.all([
    v.client_email_sent_at ? true : sendViaBrevo({ to: v.email, toName: v.name, ...clientEmail(v, payLink), tag: "voucher-apero" }).then((r) => !!r.ok),
    v.venue_email_sent_at ? true : sendToVenue(db, v, "new")
  ]);
  const at = new Date().toISOString();
  const patch = {};
  if (client && !v.client_email_sent_at) patch.client_email_sent_at = at;
  if (venue && !v.venue_email_sent_at) patch.venue_email_sent_at = at;
  if (Object.keys(patch).length) await db.from("apero_vouchers").update(patch).eq("id", v.id);
  if (!client || !venue) console.error("Voucher apéro non envoyé:", v.number, { client, venue });
  return { client, venue };
}

// À La Latteria, avec l'équipe Spritz en copie
async function sendToVenue(db, v, kind) {
  const { data: venue } = await db.from("venues").select("name, contact_email, notify_cc").eq("id", v.venue_id).maybeSingle();
  const to = String(venue?.contact_email || "").trim().toLowerCase();
  if (!to) return false;
  const team = notifyEmail();
  const cc = [...new Set([...parseEmails(venue.notify_cc, [to]), team])].filter((e) => e !== to);
  const r = await sendViaBrevo({ to, toName: venue.name, cc, ...venueEmail(v, kind), tag: "voucher-apero-lieu" });
  return !!r.ok;
}

// ---------- Le voucher ----------
const TONE = { due: ["#F05A19", "#ffffff"], link: ["#FFC52B", "#062B49"], gift: ["#FFC52B", "#062B49"], paid: ["#1E7A46", "#ffffff"], cancelled: ["#5C6B7A", "#ffffff"], used: ["#5C6B7A", "#ffffff"], expired: ["#5C6B7A", "#ffffff"] };

// Même contenu que la page /voucher/:id
export function voucherHtml(v) {
  const pay = voucherPayment(v);
  const [bg, fg] = TONE[pay.state];
  return `<div style="border:2px solid #F05A19;border-radius:18px;overflow:hidden;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F05A19;color:#ffffff"><tr>
<td width="84" style="padding:12px 0 12px 14px"><img src="${appUrl()}/logo-rond.png" width="72" height="72" alt="Spritz Connection" style="display:block;border:0"></td>
<td style="padding:12px 16px;font-size:14px;line-height:1.35">Voucher Spritz Connection<br><strong style="font-size:22px;white-space:nowrap">${esc(v.number)}</strong></td></tr></table>
<div style="padding:18px 18px 4px;color:#062B49;font-size:15px;line-height:1.5">
<div style="font-size:30px;line-height:1.15;font-weight:800;margin-bottom:8px">Pour ${persons(v.people)}</div>
<div><strong>${esc(voucherHolder(v))}</strong></div>
<div>Apéro à ${APERO.venueName}, ${APERO.when}, ${APERO.hours}</div>
<div><strong>Valable jusqu'au ${dayLabel(v.expires_on)}</strong>, en une seule fois</div>
<div style="color:#5C6B7A;font-size:13.5px;margin-top:4px">${APERO.address}<br>${APERO.content}, par personne</div></div>
<div style="margin:14px 18px 18px;background:${bg};color:${fg};border-radius:12px;padding:14px 16px">
<div style="font-size:19px;font-weight:800;line-height:1.25">${pay.title}</div>
<div style="font-size:14px;line-height:1.45;margin-top:3px">${SHOWS_AMOUNT.includes(pay.state) ? `${pay.detail}. ` : ""}${pay.note}</div></div></div>`;
}

function shell(body) {
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:20px 12px;background:#ffffff;font-family:Helvetica,Arial,sans-serif;color:#062B49"><div style="max-width:520px;margin:0 auto;font-size:15px;line-height:1.5">${body}</div></body></html>`;
}
const button = (href, label) => `<p style="margin:16px 0"><a href="${esc(href)}" style="display:inline-block;background:#062B49;color:#ffffff;border-radius:12px;padding:13px 20px;font-weight:700;text-decoration:none">${esc(label)}</a></p>`;
function voucherText(v) {
  const pay = voucherPayment(v);
  return [`Voucher ${v.number}`, `Pour ${persons(v.people)}, ${v.gift ? "" : "au nom de "}${voucherHolder(v)}`, `Apéro à ${APERO.venueName}, ${APERO.when}, ${APERO.hours}`, `Valable jusqu'au ${dayLabel(v.expires_on)}, en une seule fois`, APERO.address, `${pay.title}${pay.state === "cancelled" ? "" : ` (${pay.detail})`}. ${pay.note}`].join("\n");
}

export function clientEmail(v, payLink = "") {
  const first = v.name.split(/\s+/)[0];
  const url = `${appUrl()}/voucher/${v.id}`;
  const link = v.pay_method === "lien" && payLink;
  const total = euro(voucherPayment(v).total);
  const how = link ? `Règle ${total} avec le lien de La Latteria, en indiquant le numéro ${v.number}.` : `Tu règles ${total} directement à La Latteria, sur place.`;
  if (v.gift) {
    const intro = `Ciao ${first}, ton cadeau pour ${v.recipient_name} est enregistré. Il se paie d'avance : règle ${total} avec le lien de La Latteria, en indiquant le numéro ${v.number}.`;
    const next = "Dès que La Latteria confirme ton paiement, tu reçois un email avec le cadeau prêt à envoyer.";
    return {
      subject: `Ton cadeau ${v.number} : il reste à régler ${total}`,
      html: shell(`<p style="margin:0">${esc(intro)}</p>${button(payLink, `Payer ${total}`)}<p>${next}</p>${voucherHtml(v)}<p><a href="${url}" style="color:#C7480F;font-weight:700">Voir ou annuler mon cadeau</a></p><p>A presto !<br>Fabio, Spritz Connection</p>`),
      text: `${intro}\nPayer : ${payLink}\n${next}\n\n${voucherText(v)}\n\nVoir ou annuler : ${url}\n\nA presto !\nFabio, Spritz Connection`
    };
  }
  return {
    subject: `Ton voucher ${v.number} : apéro à ${APERO.venueName}, ${persons(v.people)}`,
    html: shell(`<p style="margin:0 0 14px">Ciao ${esc(first)}, voici ton voucher. Viens quand tu veux et montre-le à ton arrivée.</p>${voucherHtml(v)}<p style="margin:16px 0 0">${how}</p>${link ? button(payLink, `Payer ${total}`) : ""}<p><a href="${url}" style="color:#C7480F;font-weight:700">Voir ou annuler mon voucher</a></p><p>A presto !<br>Fabio, Spritz Connection</p>`),
    text: `Ciao ${first}, voici ton voucher. Viens quand tu veux et montre-le à ton arrivée.\n\n${voucherText(v)}\n\n${how}${link ? `\nPayer : ${payLink}` : ""}\nVoir ou annuler : ${url}\n\nA presto !\nFabio, Spritz Connection`
  };
}

// À l'acheteur, quand La Latteria a confirmé le paiement du cadeau
export function giftReadyEmail(v) {
  const url = `${appUrl()}/voucher/${v.id}`;
  const intro = `Ciao ${v.name.split(/\s+/)[0]}, La Latteria a bien reçu ton paiement. Ton cadeau pour ${v.recipient_name} est prêt : ouvre-le, puis envoie-lui le lien.`;
  return {
    subject: `Ton cadeau pour ${v.recipient_name} est prêt (${v.number})`,
    html: shell(`<p style="margin:0">${esc(intro)}</p>${button(url, "Ouvrir et envoyer le cadeau")}${voucherHtml(v)}<p>A presto !<br>Fabio, Spritz Connection</p>`),
    text: `${intro}\n${url}\n\n${voucherText(v)}\n\nA presto !\nFabio, Spritz Connection`
  };
}

// Une seule fois. Renvoie false si l'email n'est pas parti (l'admin propose alors de le renvoyer).
async function sendGiftReady(db, id) {
  const { data, error } = await db.from("apero_vouchers").update({ gift_ready_sent_at: new Date().toISOString() }).eq("id", id).eq("gift", true).is("gift_ready_sent_at", null).select("*");
  if (error) throw error;
  const v = data?.[0];
  if (!v) return true;
  const r = await sendViaBrevo({ to: v.email, toName: v.name, ...giftReadyEmail(v), tag: "voucher-cadeau" });
  if (r.ok) return true;
  console.error("Cadeau prêt non envoyé:", v.number, r.error || r.skipped);
  await db.from("apero_vouchers").update({ gift_ready_sent_at: null }).eq("id", id);
  return false;
}

export function venueEmail(v, kind) {
  const url = `${appUrl()}/voucher/${v.id}?lieu=${v.venue_key}`;
  const situation = "Sans date fixée : le client vient le jeudi ou le vendredi de son choix.";
  const cancelled = kind === "cancelled";
  const intro = cancelled ? `Le client a annulé le voucher ${v.number}.` : v.gift ? "Un client de Spritz Connection offre un voucher pour vos apéros. Il se paie d'avance avec votre lien : confirmez le paiement pour que le cadeau soit valable." : "Un client de Spritz Connection vient de prendre un voucher pour vos apéros.";
  return {
    subject: `${cancelled ? "ANNULÉ : voucher" : "Voucher"} ${v.number} : ${persons(v.people)}`,
    html: shell(`<p style="margin:0 0 14px">Bonjour, ${intro.charAt(0).toLowerCase()}${esc(intro.slice(1))}</p>${voucherHtml(v)}<p style="margin:16px 0 0">Mobile ${v.gift ? "de l'acheteur" : "du client"} : ${esc(v.phone)}<br>${situation}</p>${cancelled ? "" : `${button(url, "Confirmer le paiement ou l'arrivée")}<p style="font-size:13px;color:#5C6B7A">Ce bouton est réservé à La Latteria.</p>`}`),
    text: `Bonjour,\n${intro}\n\n${voucherText(v)}\n\nMobile ${v.gift ? "de l'acheteur" : "du client"} : ${v.phone}\n${situation}${cancelled ? "" : `\nConfirmer le paiement ou l'arrivée (réservé à La Latteria) : ${url}`}`
  };
}

// ---------- Page du voucher ----------
async function load(db, id) {
  if (!isId(id)) return null;
  const { data, error } = await db.from("apero_vouchers").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}
const isVenue = (v, key) => isId(key) && key === v.venue_key;

export async function readVoucher(db, { id, key }) {
  const v = await load(db, id);
  if (!v) return fail(404, "Voucher introuvable.");
  const venue = isVenue(v, key);
  const { payLink } = await aperoSettings(db);
  const { number, expires_on, people, unit_price, name, pay_method, paid_at, arrived_people, arrived_at, cancelled_at, gift, recipient_name, message } = v;
  return {
    status: 200,
    venue,
    voucher: { number, expires_on, people, unit_price: Number(unit_price), name, pay_method, paid_at, arrived_people, arrived_at, cancelled_at, gift: !!gift, recipient_name, ...(venue ? { phone: v.phone } : { message }) },
    payLink: !venue && PAYS_BY_LINK.includes(voucherPayment(v).state) ? payLink : ""
  };
}

// La Latteria : paiement reçu (ou non), nombre de personnes venues (le voucher a servi ; null : effacer)
export async function confirmVoucher(db, { id, key, paid, arrived }, now = new Date()) {
  const v = await load(db, id);
  if (!v || !isVenue(v, key)) return fail(403, "Ce lien est réservé à La Latteria.");
  if (v.cancelled_at) return fail(409, "Ce voucher a été annulé.");
  const patch = {};
  if (typeof paid === "boolean") patch.paid_at = paid ? v.paid_at || new Date().toISOString() : null;
  if (arrived !== undefined) {
    if (arrived !== null && (!Number.isInteger(arrived) || arrived < 1 || arrived > 20)) return fail(400, "Nombre de personnes invalide.");
    if (arrived !== null && !v.arrived_at && v.expires_on < parisDay(now)) return fail(409, "Ce voucher a expiré.");
    if (arrived !== null && v.gift && !(patch.paid_at ?? v.paid_at)) return fail(409, "Ce cadeau n'est pas encore payé : confirme d'abord le paiement.");
    patch.arrived_people = arrived;
    patch.arrived_at = arrived === null ? null : v.arrived_at || now.toISOString();
  }
  if (!Object.keys(patch).length) return fail(400, "Rien à enregistrer.");
  const { error } = await db.from("apero_vouchers").update(patch).eq("id", v.id).is("cancelled_at", null);
  if (error) throw error;
  if (patch.paid_at) await sendGiftReady(db, v.id);
  return readVoucher(db, { id, key });
}

// Le client annule tant que le voucher n'est ni payé ni utilisé ; La Latteria est prévenue
export async function cancelVoucher(db, { id }, now = new Date()) {
  const v = await load(db, id);
  if (!v) return fail(404, "Voucher introuvable.");
  if (v.cancelled_at) return readVoucher(db, { id });
  if (v.paid_at) return fail(409, "Ce voucher est déjà payé : contacte La Latteria pour l'annuler.");
  if (v.arrived_at) return fail(409, "Ce voucher a déjà été utilisé.");
  const { data, error } = await db.from("apero_vouchers").update({ cancelled_at: now.toISOString() }).eq("id", id).is("cancelled_at", null).is("paid_at", null).is("arrived_at", null).select("*");
  if (error) throw error;
  if (data?.length && !(await sendToVenue(db, data[0], "cancelled"))) console.error("Annulation non envoyée au lieu:", v.number);
  return readVoucher(db, { id });
}

// ---------- Admin ----------
export async function listVouchers(db) {
  const { data, error } = await db.from("apero_vouchers").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return { ...(await aperoSettings(db)), vouchers: (data || []).map(({ venue_key, ...v }) => v) };
}

export async function saveAperoSettings(db, { open, payLink }) {
  const rows = [];
  if (typeof open === "boolean") rows.push({ key: "apero_latteria_open", value: open ? "oui" : "non" });
  if (typeof payLink === "string") {
    const link = payLink.trim();
    if (link && !/^https:\/\/[^\s"'<>]+$/.test(link)) return fail(400, "Le lien de paiement doit commencer par https://");
    rows.push({ key: "apero_latteria_lien", value: link });
  }
  for (const r of rows) {
    const { error } = await db.from("app_settings").upsert(r, { onConflict: "key" });
    if (error) throw error;
  }
  return { status: 200 };
}

export async function resendVoucher(db, id) {
  const v = await load(db, id);
  if (!v || v.cancelled_at) return fail(404, "Voucher introuvable ou annulé.");
  const { payLink } = await aperoSettings(db);
  const sent = await sendVoucher(db, v, { payLink });
  const ready = !v.gift || !v.paid_at || (await sendGiftReady(db, v.id));
  return sent.client && sent.venue && ready ? { status: 200 } : fail(502, "L'email n'est pas parti. Réessaie dans un instant.");
}
