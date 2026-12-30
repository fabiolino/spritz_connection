// « On t'invite aux prochaines soirées ? » : aucune réponse cochée d'avance. Posée une seule fois
// aux membres connectés ; à chaque inscription sinon, car seul le serveur sait si la réponse est enregistrée.
// Mêmes clés côté serveur (api/_newsletter.js : saveInvitationChoice).
export const INVITATION_CHOICES = [
  { key: "all", label: "Oui, par email et SMS ou WhatsApp" },
  { key: "email", label: "Oui, par email seulement" },
  { key: "none", label: "Non merci" }
];
export const isInvitationChoice = (v) => INVITATION_CHOICES.some((c) => c.key === v);

export const phoneOk = (v) => {
  const digits = String(v || "").replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 15 && /^[+\d\s().-]+$/.test(String(v).trim());
};
export const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim());
export const fullName = (first, last) => [first, last].map((s) => String(s || "").trim()).filter(Boolean).join(" ");
