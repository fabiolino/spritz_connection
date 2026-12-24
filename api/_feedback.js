// Satisfaction d'une soirée privée — pas une fonction serverless (le "_" l'exclut).
//   - participants : note de 1 à 5 et mot facultatif (voir _ratings.js)
//   - commanditaire : questionnaire complet sur /commanditaire/<token>, où il lit aussi le taux
//     de satisfaction des participants. Jamais leurs noms ni leurs commentaires, écrits à l'équipe.

import { randomBytes } from "node:crypto";
import { sendViaBrevo } from "./_email.js";
import { notifyEmail } from "./_notify.js";
import { optIn } from "./_newsletter.js";
import { CLIENT_RATINGS, CLIENT_CHOICES, CLIENT_TEXTS, choiceLabel } from "../src/lib/clientFeedback.js";

// En dessous, un résultat permettrait de deviner qui a répondu quoi
const MIN_ANSWERS = 3;
const TOKEN_RE = /^[0-9a-f]{24}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function must({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

// Taux de satisfaction = part des notes de 4 ou 5 sur 5
export function satisfaction(ratings, invited) {
  const count = ratings.length;
  if (count < MIN_ANSWERS) return { count, invited, enough: false };
  return {
    count,
    invited,
    enough: true,
    satisfied: Math.round((ratings.filter((n) => n >= 4).length / count) * 100),
    average: Math.round((ratings.reduce((s, n) => s + n, 0) / count) * 10) / 10,
    responseRate: invited ? Math.min(100, Math.round((count / invited) * 100)) : null
  };
}

// Lien privé du commanditaire, créé au premier besoin (Admin)
export async function clientLink(supabaseAdmin, eventId) {
  const read = async () => must(await supabaseAdmin.from("event_client_feedback").select("token, answers, answered_at").eq("event_id", eventId).maybeSingle());
  let row = await read();
  if (!row) {
    const { error } = await supabaseAdmin.from("event_client_feedback").insert({ event_id: eventId, token: randomBytes(12).toString("hex") });
    if (error && error.code !== "23505") throw new Error(error.message); // 23505 : créé entre-temps
    row = await read();
  }
  return { token: row.token, answers: row.answers || null, answeredAt: row.answered_at || null };
}

async function load(supabaseAdmin, token) {
  if (!TOKEN_RE.test(String(token || ""))) return null;
  const row = must(await supabaseAdmin.from("event_client_feedback").select("event_id, answers, answered_at").eq("token", token).maybeSingle());
  if (!row) return null;
  const event = must(await supabaseAdmin.from("events").select("id, title, event_date").eq("id", row.event_id).maybeSingle());
  return event ? { row, event } : null;
}

export async function clientSpace(supabaseAdmin, token) {
  const found = await load(supabaseAdmin, token);
  if (!found) return { error: "Lien invalide", status: 404 };
  const { row, event } = found;
  const ratings = must(await supabaseAdmin.from("event_ratings").select("rating").eq("event_id", event.id));
  const regs = must(await supabaseAdmin.from("registrations").select("id").eq("event_id", event.id).is("reservation_expired_at", null).or("paid.eq.true,external.eq.true"));
  return {
    event: { title: event.title, eventDate: event.event_date, past: new Date(event.event_date).getTime() < Date.now() },
    answers: row.answers || null,
    satisfaction: satisfaction((ratings || []).map((r) => r.rating), (regs || []).length)
  };
}

function cleanAnswers(input) {
  const out = {};
  for (const { key } of CLIENT_RATINGS) {
    const n = Number(input?.[key]);
    if (Number.isInteger(n) && n >= 1 && n <= 5) out[key] = n;
  }
  for (const { key, options } of CLIENT_CHOICES) if (options.some((o) => o.key === input?.[key])) out[key] = input[key];
  for (const { key } of CLIENT_TEXTS) {
    const text = String(input?.[key] || "").trim().slice(0, 2000);
    if (text) out[key] = text;
  }
  out.quote = input?.quote === true;
  return out;
}

export async function saveClientFeedback(supabaseAdmin, { token, answers, email, newsletter }) {
  const found = await load(supabaseAdmin, token);
  if (!found) return { error: "Lien invalide", status: 404 };
  const { event } = found;
  if (new Date(event.event_date).getTime() > Date.now()) return { error: "La soirée n'a pas encore eu lieu." };
  const clean = cleanAnswers(answers);
  if (!clean.global) return { error: "Merci d'indiquer au moins une note globale." };
  const mail = String(email || "").trim().toLowerCase().slice(0, 120);
  if (newsletter === true && !EMAIL_RE.test(mail)) return { error: "Merci d'indiquer une adresse email valide." };

  must(await supabaseAdmin.from("event_client_feedback").update({ answers: clean, answered_at: new Date().toISOString() }).eq("event_id", event.id));
  if (newsletter === true) await optIn(supabaseAdmin, { email: mail, source: "commanditaire", eventId: event.id });

  const lines = [
    ...CLIENT_RATINGS.filter((q) => clean[q.key]).map((q) => [q.label, `${clean[q.key]}/5`]),
    ...CLIENT_CHOICES.filter((q) => clean[q.key]).map((q) => [q.label, choiceLabel(q, clean[q.key])]),
    ...CLIENT_TEXTS.filter((q) => clean[q.key]).map((q) => [q.label, clean[q.key]]),
    ["Peut être cité comme témoignage", clean.quote ? "Oui" : "Non"]
  ];
  const sent = await sendViaBrevo({
    to: notifyEmail(),
    toName: "Spritz Connection",
    subject: `Avis du commanditaire — ${event.title} (${clean.global}/5)`,
    html: `<p>Le commanditaire de <strong>${esc(event.title)}</strong> a répondu au questionnaire.</p>${lines.map(([q, a]) => `<p><strong>${esc(q)}</strong><br>${esc(a).replace(/\n/g, "<br>")}</p>`).join("")}`,
    text: lines.map(([q, a]) => `${q} : ${a}`).join("\n"),
    tag: "avis-commanditaire"
  });
  if (!sent.ok) console.error("Avis du commanditaire non transmis:", sent.error || sent.skipped);
  return { ok: true };
}
