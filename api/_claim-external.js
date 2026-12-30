// Règle du 19/12/2026 : une personne inscrite depuis une autre application (Meet5…) arrive
// chez nous avec son seul prénom, sans email. Pour recevoir son billet, elle laisse son email
// (et son mobile) sur la fiche de la soirée. On rattache alors ces coordonnées à son inscription
// — uniquement si une seule inscription correspond sans ambiguïté ; sinon l'équipe vérifie à la main.

import { EXTERNAL_SOURCE_LABEL, isPendingImport } from "./_external.js";
import { sendRegistrationEmail, sendViaBrevo } from "./_email.js";
import { notifyEmail } from "./_notify.js";
import { ensureAccount } from "./_account.js";
import { saveInvitationChoice } from "./_newsletter.js";
import { addTaken, readPhone } from "./_registration.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tokens(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/[\s'-]+/)
    .filter(Boolean);
}

// « Marie » ou « Marie D. » (nom affiché sur Meet5) correspond-il à « Marie Dupont » (saisi chez nous) ?
export function nameMatches(importedName, typedName) {
  const a = tokens(importedName);
  const b = tokens(typedName);
  if (!a.length || !b.length) return false;
  if (a[0] !== b[0]) return false;
  // Nom ou initiale présents des deux côtés : ils doivent concorder
  if (a[1] && b[1] && !b[1].startsWith(a[1]) && !a[1].startsWith(b[1])) return false;
  return true;
}

export function pickCandidate(regs, typedName) {
  const matches = (regs || []).filter((r) => nameMatches(r.guest_name, typedName));
  return matches.length === 1 ? { reg: matches[0] } : { count: matches.length };
}

export async function claimExternalRegistration(supabaseAdmin, body) {
  const eventId = String(body.eventId || "").trim();
  const name = String(body.name || "").trim().slice(0, 80);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 120);
  if (!eventId) return { status: 400, error: "Soirée introuvable." };
  if (!name) return { status: 400, error: "Indique ton prénom et ton nom, comme sur l'application où tu t'es inscrit·e." };
  if (!EMAIL_RE.test(email)) return { status: 400, error: "L'adresse email ne semble pas valide." };
  const { phone, error: phoneError } = readPhone(body.phone);
  if (phoneError) return { status: 400, error: phoneError };

  const { data: event } = await supabaseAdmin.from("events").select("id, title, event_date, approved, visibility").eq("id", eventId).maybeSingle();
  if (!event || !event.approved) return { status: 404, error: "Soirée introuvable." };

  const saveChoice = () =>
    event.visibility === "private"
      ? null
      : saveInvitationChoice(supabaseAdmin, { choice: body.invitations, email, name, phone, source: body.atDoor ? "arrivee" : "billet", eventId });

  // Accompagnant·e à l'entrée : déjà compté·e dans l'inscription de l'autre, on garde juste son contact
  if (body.atDoor && body.companion) {
    await keepDoorContact(supabaseAdmin, { eventId, name, email, phone });
    await saveChoice();
    return { status: 200, matched: true, message: "C'est noté, bienvenue !" };
  }

  const { data: regs, error } = await supabaseAdmin
    .from("registrations")
    .select("id, guest_name, guest_email, guest_phone, paid, external, source, quantity, amount")
    .eq("event_id", eventId)
    .eq("source", EXTERNAL_SOURCE_LABEL)
    .is("reservation_expired_at", null);
  if (error) throw error;
  const waiting = (regs || []).filter((r) => !r.guest_email);
  const { reg, count } = pickCandidate(waiting, name);

  // Soirée payante, avant le jour J : la place n'est validée qu'après l'inscription dans l'app
  const pending = !!reg && isPendingImport(reg);
  if (pending && !body.atDoor) {
    return { status: 409, error: "Pour valider ta place, inscris-toi sur la page de la soirée : tu y choisis de payer en ligne ou sur place." };
  }

  if (reg) {
    const patch = { guest_email: email };
    if (pending) patch.external = true; // à l'accueil : la personne est là et règle sur place
    if (phone && !reg.guest_phone) patch.guest_phone = phone;
    const userId = await ensureAccount(supabaseAdmin, { email, name });
    if (userId) patch.user_id = userId;
    const { data: updated, error: updError } = await supabaseAdmin
      .from("registrations")
      .update(patch)
      .eq("id", reg.id)
      .or("guest_email.is.null,guest_email.eq.")
      .select("id");
    if (updError) throw updError;
    if (updated && updated[0]) {
      if (pending) await addTaken(supabaseAdmin, eventId, reg.quantity || 1);
      await saveChoice(); // avant le billet : son contenu dépend de ce choix
      const sent = await sendRegistrationEmail(supabaseAdmin, reg.id);
      return {
        status: 200,
        matched: true,
        due: reg.paid ? 0 : Number(reg.amount) || 0, // encore à régler sur place
        message: sent
          ? "C'est fait ! Ton billet vient de partir à cette adresse. Pense à regarder dans tes spams."
          : "C'est noté ! Ton billet va t'être envoyé à cette adresse."
      };
    }
  }

  await keepDoorContact(supabaseAdmin, { eventId, name, email, phone });
  await saveChoice();

  // Aucune inscription trouvée, ou plusieurs possibles : l'équipe vérifie à la main
  try {
    await sendViaBrevo({
      to: notifyEmail(),
      subject: `À vérifier : billet demandé pour « ${event.title} »`,
      text: [
        "Une personne inscrite via une autre application demande son billet, mais son inscription n'a pas pu être retrouvée automatiquement.",
        "",
        `Soirée : ${event.title}`,
        `Nom saisi : ${name}`,
        `Email : ${email}`,
        `Mobile : ${phone || "—"}`,
        `Inscriptions possibles : ${count || 0}`,
        "",
        "À faire : retrouver la personne dans l'admin, puis « Corriger l'email » sur son inscription pour lui envoyer son billet."
      ].join("\n"),
      html: `<p>Une personne inscrite via une autre application demande son billet, mais son inscription n'a pas pu être retrouvée automatiquement (${count || 0} inscription(s) possible(s)).</p>
<ul><li>Soirée : ${escapeHtml(event.title)}</li><li>Nom saisi : ${escapeHtml(name)}</li><li>Email : ${escapeHtml(email)}</li><li>Mobile : ${escapeHtml(phone || "—")}</li></ul>
<p>À faire : retrouver la personne dans l'admin, puis « Corriger l'email » sur son inscription pour lui envoyer son billet.</p>`,
      tag: "verification-inscription"
    });
  } catch (e) {
    console.error("Alerte équipe (billet à vérifier):", e);
  }
  return {
    status: 200,
    matched: false,
    message: "Merci ! On n'a pas retrouvé ton inscription automatiquement : l'équipe vérifie et t'envoie ton billet à cette adresse."
  };
}

// Contact sans inscription retrouvée : gardé avec la soirée (Admin, « Photos et contacts »)
async function keepDoorContact(supabaseAdmin, { eventId, name, email, phone }) {
  const { error } = await supabaseAdmin
    .from("event_contacts")
    .upsert({ event_id: eventId, name, email, phone, source: "arrivee", consent_at: new Date().toISOString() }, { onConflict: "event_id,email" });
  if (error) console.error("Contact à l'arrivée non enregistré:", error.message);
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
