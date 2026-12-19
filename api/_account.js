// Comptes créés automatiquement (décision de Fabio, 19/12/2026) : toute personne qui s'inscrit
// avec un email reçoit un compte Spritz Connection, pour connaître toute la programmation de nos
// soirées tout au long de l'année et retrouver ses billets. Aucune étape en plus : le compte est
// créé à partir de l'email saisi ; la personne s'y connecte avec le code à 6 chiffres reçu par email.
// Elle peut se désinscrire des informations ou supprimer son compte à tout moment (« Mon compte »).

import { unsubscribe } from "./_brevo.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Retourne l'identifiant du compte de cet email (existant ou créé), ou null en cas d'échec.
export async function ensureAccount(supabaseAdmin, { email, name } = {}) {
  const clean = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) return null;
  try {
    const { data: existing } = await supabaseAdmin.from("profiles").select("id, name").ilike("email", clean).limit(1);
    if (existing && existing[0]) return existing[0].id;

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: clean,
      email_confirm: true,
      user_metadata: { name: String(name || "").trim().slice(0, 80) || undefined, auto_created: true }
    });
    if (error) {
      // Compte créé entre-temps (deux inscriptions simultanées) : on le retrouve
      const { data: again } = await supabaseAdmin.from("profiles").select("id").ilike("email", clean).limit(1);
      if (again && again[0]) return again[0].id;
      console.error("Création automatique du compte:", error.message);
      return null;
    }
    const id = created?.user?.id;
    if (id && name) {
      await supabaseAdmin.from("profiles").update({ name: String(name).trim().slice(0, 80) }).eq("id", id).is("name", null);
    }
    return id || null;
  } catch (e) {
    console.error("Création automatique du compte:", e?.message || e);
    return null;
  }
}

// Compte créé automatiquement et jamais encore utilisé : l'email du billet le présente.
export async function isFreshAutoAccount(supabaseAdmin, userId) {
  if (!userId) return false;
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    const u = data?.user;
    return !!(u && u.user_metadata?.auto_created && !u.last_sign_in_at);
  } catch {
    return false;
  }
}

// Suppression du compte à la demande de la personne. Les inscriptions passées restent
// (ce sont des pièces comptables), mais ne sont plus rattachées au compte.
export async function deleteAccount(supabaseAdmin, user) {
  const userId = user.id;
  const { data: profile } = await supabaseAdmin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const email = (profile?.email || user.email || "").toLowerCase();
  const name = profile?.name || null;

  const steps = [
    supabaseAdmin.from("registrations").update({ guest_email: email || null }).eq("user_id", userId).is("guest_email", null),
    supabaseAdmin.from("registrations").update({ guest_name: name }).eq("user_id", userId).is("guest_name", null)
  ];
  for (const s of steps) {
    const { error } = await s;
    if (error) throw error;
  }
  // Messages effacés, comme l'annonce la politique de confidentialité
  {
    const { error } = await supabaseAdmin.from("messages").delete().eq("user_id", userId);
    if (error) throw error;
  }
  for (const [table, col] of [["registrations", "user_id"], ["events", "organizer_id"], ["co_organizer_requests", "user_id"]]) {
    const { error } = await supabaseAdmin.from(table).update({ [col]: null }).eq(col, userId);
    if (error) throw error;
  }
  if (email) {
    try { await unsubscribe(supabaseAdmin, email); } catch (e) { console.error("Désinscription Brevo:", e); }
  }
  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (error) throw error;
  return { ok: true };
}
