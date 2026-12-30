// Vouchers libres pour les apéros réguliers de La Latteria (tous les jeudis et vendredis).
// Sans date : valables un an, à utiliser en une seule fois. Le client paie La Latteria, jamais
// Spritz Connection. Nos soirées à 15 € (communauté Spritz, deux soirs par mois) restent à part.
// Partagé par l'app et le serveur (api/_aperos.js) : aucun import ici.
export const APERO = {
  venueId: "b9e21281-e884-4271-89cb-fbfbfdc85204",
  venueName: "La Latteria",
  address: "151, rue du Faubourg Poissonnière, 75009 Paris",
  price: 25,
  hours: "à partir de 19 h 30",
  content: "Buffet à volonté et un verre au choix (vin, prosecco, bière ou soda)",
  when: "le jeudi ou le vendredi de ton choix",
  maxPeople: 10
};

export function euro(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + "\u00a0€";
}

export function persons(n) {
  return `${n} personne${n > 1 ? "s" : ""}`;
}

// "2027-12-30" → « 30 décembre 2027 »
export function dayLabel(day) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
}

// Jour à Paris, au format "2027-01-08"
export function parisDay(date = new Date()) {
  return new Date(date).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
}

// États où l'on affiche le détail du montant, et où l'on peut encore payer ou annuler
export const SHOWS_AMOUNT = ["due", "link", "gift", "paid"];
export const PAYS_BY_LINK = ["link", "gift"];
export const CAN_CANCEL = ["due", "link", "gift"];

// Nom écrit sur le voucher : la personne qui vient
export function voucherHolder(v) {
  return v.gift ? `${v.recipient_name}, de la part de ${v.name}` : v.name;
}

// Ce que Claudio doit faire, en toutes lettres : la même phrase sur la page et dans les emails.
// L'app ne voit pas les paiements faits chez La Latteria : « déjà payé » n'apparaît
// que lorsque La Latteria l'a confirmé.
export function voucherPayment(v, today = parisDay()) {
  const total = Math.round(Number(v.unit_price) * v.people * 100) / 100;
  const detail = `${v.people} × ${euro(v.unit_price)}`;
  if (v.cancelled_at) return { state: "cancelled", total, detail, title: "Voucher annulé", note: "Rien à encaisser, la réservation n'est plus valable." };
  if (v.arrived_at) return { state: "used", total, detail, title: `Déjà utilisé le ${dayLabel(parisDay(v.arrived_at))}`, note: "Ce voucher ne peut plus servir." };
  if (v.expires_on < today) return { state: "expired", total, detail, title: "Voucher expiré", note: `Il était valable jusqu'au ${dayLabel(v.expires_on)}.` };
  if (v.paid_at) return { state: "paid", total, detail, title: `Déjà payé : ${euro(total)}`, note: "Rien à encaisser sur place." };
  if (v.gift) return { state: "gift", total, detail, title: `Cadeau en attente de paiement : ${euro(total)}`, note: "Valable dès que La Latteria a confirmé le paiement." };
  if (v.pay_method === "lien") return { state: "link", total, detail, title: `Paiement par lien : ${euro(total)}`, note: `À vérifier par La Latteria. Si le paiement n'est pas arrivé, encaisser ${euro(total)} sur place.` };
  return { state: "due", total, detail, title: `À encaisser sur place : ${euro(total)}`, note: "Le paiement se fait directement à La Latteria." };
}
