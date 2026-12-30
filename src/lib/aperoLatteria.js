// Apéros réguliers de La Latteria (jeudis et vendredis), réservés dans l'app avec un voucher.
// Partagé par l'app et le serveur (api/_aperos.js) : aucun import ici.
// Le client paie La Latteria, jamais Spritz Connection. Les deux soirées Spritz du mois restent à part.
export const APERO = {
  venueId: "b9e21281-e884-4271-89cb-fbfbfdc85204",
  venueName: "La Latteria",
  address: "151, rue du Faubourg Poissonnière, 75009 Paris",
  price: 25,
  // À confirmer par Claudio avant l'ouverture : horaires et contenu, repris de nos soirées
  hours: "de 19 h à 23 h",
  content: "Buffet à volonté et un verre au choix (vin, prosecco, bière ou soda)",
  weekdays: [4, 5], // jeudi, vendredi
  weeks: 8,
  lastHour: 18, // le jour même, réservation possible jusqu'à 18 h
  maxPeople: 10,
  closedDays: ["2026-12-31", "2027-01-01"]
};

export function euro(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + "\u00a0€";
}

export function persons(n) {
  return `${n} personne${n > 1 ? "s" : ""}`;
}

// "2027-01-08" → « vendredi 8 janvier 2027 »
export function dayLabel(day) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// Jours proposés. today et hour : à l'heure de Paris. busy : jours où une soirée Spritz a lieu à La Latteria.
export function aperoDays({ today, hour, busy = [] }) {
  const days = [];
  const start = new Date(`${today}T12:00:00Z`).getTime();
  for (let i = 0; i < APERO.weeks * 7; i++) {
    const d = new Date(start + i * 86400000);
    const day = d.toISOString().slice(0, 10);
    if (!APERO.weekdays.includes(d.getUTCDay())) continue;
    if (i === 0 && hour >= APERO.lastHour) continue;
    if (busy.includes(day) || APERO.closedDays.includes(day)) continue;
    days.push(day);
  }
  return days;
}

// Ce que Claudio doit faire, en toutes lettres : la même phrase sur la page et dans les emails.
// L'app ne voit pas les paiements faits chez La Latteria : « déjà payé » n'apparaît
// que lorsque La Latteria l'a confirmé.
export function voucherPayment(v) {
  const total = Math.round(Number(v.unit_price) * v.people * 100) / 100;
  const detail = `${v.people} × ${euro(v.unit_price)}`;
  if (v.cancelled_at) return { state: "cancelled", total, detail, title: "Voucher annulé", note: "Rien à encaisser, la réservation n'est plus valable." };
  if (v.paid_at) return { state: "paid", total, detail, title: `Déjà payé : ${euro(total)}`, note: "Rien à encaisser sur place." };
  if (v.pay_method === "lien") return { state: "link", total, detail, title: `Paiement par lien : ${euro(total)}`, note: `À vérifier par La Latteria. Si le paiement n'est pas arrivé, encaisser ${euro(total)} sur place.` };
  return { state: "due", total, detail, title: `À encaisser sur place : ${euro(total)}`, note: "Le paiement se fait directement à La Latteria." };
}
