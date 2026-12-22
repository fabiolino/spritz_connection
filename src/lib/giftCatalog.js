// Nom commercial des cartes cadeaux : à changer ici (et sur les visuels de public/cadeaux)
export const GIFT_NAME = "Il Regalo";

// Catalogue des cartes cadeaux — partagé par l'app et le serveur (api/_giftcards.js).
// Aucun import ici : ce fichier doit rester lisible des deux côtés.
//
// Une carte = une seule soirée. Sa valeur correspond aux prix de prévente de l'Aperitivo Italiano.
export const GIFT_VALIDITY_MONTHS = 12;

export const GIFT_FORMULAS = [
  { id: "aperitivo", label: "Aperitivo", detail: "La valeur d'un buffet à volonté + 1 verre", unit: 15 },
  { id: "spritz", label: "Aperitivo Spritz", detail: "La valeur d'un buffet à volonté + 1 spritz (ou 1 verre et 1 dessert)", unit: 18.5 },
  { id: "completo", label: "Aperitivo Completo", detail: "La valeur d'un buffet à volonté + 1 spritz + 1 dessert", unit: 22 }
];

// Édition Saint-Valentin : la soirée « Amore all'italiana » (dimanche 14 février 2027).
// open: false tant que les trois lieux ne sont pas confirmés — la page se prévisualise avec
// /cadeau?edition=amore, mais ni l'app ni le serveur n'acceptent d'achat.
export const GIFT_AMORE = {
  id: "amore",
  label: "Amore all'italiana",
  detail: "3 verres dans 3 lieux italiens du 9e, à deux pas les uns des autres. Dimanche 14 février, de 17h à 21h, par personne",
  unit: 25,
  day: "2027-02-14",
  validity: "Valable le dimanche 14 février 2027",
  endsAt: "2027-02-14T20:00:00.000Z", // 21 h à Paris
  open: false
};

// Validité affichée partout : un an à partir de l'achat, sauf l'édition Saint-Valentin (jour fixe)
export function giftValidity(design) {
  return design === "amore" ? GIFT_AMORE.validity : "Valable 1 an à partir de la date d'achat";
}

export const GIFT_DESIGNS = [
  { id: "spritz", label: "Spritz", src: "/cadeaux/spritz.jpg" },
  { id: "planche", label: "Gastronomie", src: "/cadeaux/planche.jpg" }
];
const AMORE_DESIGN = { id: "amore", label: "Saint-Valentin", src: "/cadeaux/amore.jpg" };

export function giftProduct(formulaId, people) {
  const formula = [...GIFT_FORMULAS, GIFT_AMORE].find((f) => f.id === formulaId);
  const n = Number(people);
  if (!formula || (n !== 1 && n !== 2)) return null;
  return {
    product: formula.id,
    label: `${formula.label} — ${n === 2 ? "pour deux" : "pour une personne"}`,
    people: n,
    value: Math.round(formula.unit * n * 100) / 100
  };
}

export function giftDesign(id) {
  return [...GIFT_DESIGNS, AMORE_DESIGN].find((d) => d.id === id) || GIFT_DESIGNS[0];
}

// Code tapé par l'invité : on tolère minuscules, espaces et tirets manquants
export function normalizeGiftCode(value) {
  const raw = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^REGALO/, "");
  return /^[A-Z0-9]{8}$/.test(raw) ? `REGALO-${raw.slice(0, 4)}-${raw.slice(4)}` : null;
}

// Répartition d'un total entre la carte et le paiement en ligne (le reste de la carte est perdu)
export function splitWithGift(total, value) {
  const t = Math.round((Number(total) || 0) * 100);
  const v = Math.round((Number(value) || 0) * 100);
  const gift = Math.min(t, v);
  return { gift: gift / 100, toPay: (t - gift) / 100, lost: (v - gift) / 100 };
}
