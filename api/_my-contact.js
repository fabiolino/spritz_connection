// Coordonnées déjà connues d'un membre connecté, pour ne pas les lui redemander.
// Pas une fonction serverless (le "_" l'exclut). Le mobile n'est jamais copié dans profiles,
// que tous les membres connectés peuvent lire : il vient de sa dernière inscription.

export async function myContact(db, user) {
  const email = String(user.email || "").trim().toLowerCase();
  const [{ data: profile }, { data: regs }, { data: consent }, { data: optout }] = await Promise.all([
    db.from("profiles").select("name").eq("id", user.id).maybeSingle(),
    db.from("registrations").select("guest_name, guest_phone, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20),
    db.from("newsletter_consents").select("email").eq("email", email).maybeSingle(),
    db.from("newsletter_optouts").select("email").eq("email", email).maybeSingle()
  ]);
  const isFull = (n) => /\S\s+\S/.test(String(n || "").trim());
  const names = [...(regs || []).map((r) => r.guest_name), profile?.name];
  return {
    name: names.find(isFull) || profile?.name || "",
    phone: (regs || []).find((r) => r.guest_phone)?.guest_phone || "",
    invitationsKnown: !!(consent || optout)
  };
}

// Nom saisi par un membre connecté : gardé sur son inscription. Son profil, visible des autres
// membres, ne reçoit que le prénom, et seulement s'il était vide.
export async function memberName(db, user, body) {
  const name = String(body?.guestName || "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return null;
  try {
    await db.from("profiles").update({ name: name.split(" ")[0] }).eq("id", user.id).is("name", null);
  } catch (err) {
    console.error("Prénom du profil non enregistré:", err?.message || err);
  }
  return name;
}
