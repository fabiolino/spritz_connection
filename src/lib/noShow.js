// Textes de la liste des no-shows (Admin)
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

export const eveningDay = (event) =>
  new Date(event.event_date).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" });

export function paymentLabel(p) {
  if (p.payment === "paye") return "Payé";
  if (p.payment === "gratuit") return "Gratuit";
  if (p.payment === "attente") return "Paiement pas confirmé";
  // Groupe venu en partie : on ne sait pas qui a réglé quoi, donc pas de montant
  return p.arrived || !p.due ? "À régler sur place" : `À régler sur place (${p.due.toLocaleString("fr-FR")} €)`;
}

export function noShowLine(p) {
  const places = p.arrived ? `${p.missing} absent${p.missing > 1 ? "s" : ""} sur ${p.places}` : plural(p.places, "place", "places");
  return [p.name, p.phone || "pas de mobile", p.mail || "pas d'email", places, paymentLabel(p)].join(" ; ");
}

export function whatsappNumber(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.length === 10 && digits.startsWith("0")) digits = `33${digits.slice(1)}`;
  return digits.length >= 10 ? digits : null;
}

// Proposition de message, à relire : jamais envoyée automatiquement
export function noShowMessage(p, event) {
  const first = p.name === "Sans nom" || p.name.includes("@") ? "" : ` ${p.name.split(" ")[0]}`;
  return `Ciao${first} ! On t'attendait ${eveningDay(event)} pour « ${event.title} » et on ne t'a pas vu·e. J'espère que tout va bien ! Tu as eu un empêchement ? À bientôt, Fabio`;
}
