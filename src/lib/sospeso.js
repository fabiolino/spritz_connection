// Lo Spritz Sospeso : une place déjà payée, laissée à un inconnu (comme le café suspendu de Naples).
// Partagé par l'app et le serveur (api/_sospeso.js) : aucun import ici.
export const SOSPESO_NAME = "Lo Spritz Sospeso";
export const SOSPESO_PRICE = 15; // la formule « buffet à volonté + 1 verre » en prévente
export const SOSPESO_LABEL = "Buffet à volonté + 1 verre";
export const SOSPESO_DRINKS = "Verre au choix : vin, prosecco, bière ou soda."; // pas de spritz à ce prix
export const SOSPESO_FIRST_DAY = "2027-01-22"; // première soirée où une place offerte peut être prise
export const SOSPESO_MAX = 10; // places offertes en un seul paiement
export const SOSPESO_MESSAGE_MAX = 140;

export function sospesoCount(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, SOSPESO_MAX) : 0;
}

const cents = (n) => Math.round((Number(n) || 0) * 100);

// La formule à 15 € de la soirée (celle que reçoit l'invité)
export function sospesoOption(options) {
  return (options || []).find((o) => cents(o.price) === cents(SOSPESO_PRICE)) || null;
}

export function sospesoOffer(count) {
  if (!count) return "Pas de place en attente pour l'instant.";
  return count === 1 ? "1 soirée est déjà payée." : `${count} soirées sont déjà payées.`;
}
