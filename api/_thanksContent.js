// Contenu variable du mail de remerciement (pas une fonction serverless : le "_" l'exclut) :
//   - les soirées des 30 jours suivants
//   - ce qu'on peut offrir. Lo Spritz Sospeso et l'apéro de La Latteria n'apparaissent
//     qu'une fois ouverts dans l'admin (app_settings), jamais avant.
import { GIFT_FORMULAS, GIFT_NAME } from "../src/lib/giftCatalog.js";

const DAYS = 30;

export function upcomingEvenings(events, event, now = Date.now()) {
  const others = events.filter((e) => e.id !== event.id);
  const soon = others.filter((e) => new Date(e.event_date).getTime() <= now + DAYS * 24 * 3600 * 1000);
  const sameType = (e) => (event.category && e.category === event.category) || e.title === event.title;
  const nextSameType = soon.find(sameType) || soon[0] || others[0] || null; // sinon la toute prochaine soirée (Réveillon)
  return { nextSameType, nextEvents: soon.filter((e) => e.id !== nextSameType?.id) };
}

export async function giftOffers(db) {
  // Réglages illisibles : on ne propose que les bons cadeaux
  const { data } = await db.from("app_settings").select("key, value").in("key", ["sospeso_open", "apero_latteria_open", "apero_latteria_lien"]);
  const get = (key) => (data || []).find((s) => s.key === key)?.value || "";
  const offers = [
    {
      id: "regalo",
      title: `${GIFT_NAME}, le bon cadeau`,
      text: `Une soirée italienne pour une ou deux personnes, à partir de ${GIFT_FORMULAS[0].unit} €. Valable un an, la date se choisit plus tard.`,
      path: "/cadeau",
      label: "Offrir un bon cadeau"
    }
  ];
  if (get("sospeso_open") === "oui") {
    offers.push({
      id: "sospeso",
      title: "Lo Spritz Sospeso",
      text: "Une place offerte à une personne que tu ne connais pas, comme le café suspendu de Naples. 15 €.",
      path: "/sospeso",
      label: "Offrir une place"
    });
  }
  if (get("apero_latteria_open") === "oui" && get("apero_latteria_lien")) {
    offers.push({
      id: "latteria",
      title: "L'apéro de La Latteria",
      text: "Un bon à 25 € par personne, valable un an, le jeudi ou le vendredi au choix.",
      path: "/apero-latteria",
      label: "Offrir un apéro"
    });
  }
  return offers;
}
