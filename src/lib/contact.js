// Contact direct Spritz Connection (WhatsApp Business de Fabio).
// Un seul endroit à modifier si le numéro change.
export const WHATSAPP_NUMBER = "33685563062";
export const WHATSAPP_DISPLAY = "06 85 56 30 62";

// Lien qui ouvre une conversation avec nous, avec un message pré-rempli facultatif
export function whatsappContactUrl(text) {
  return `https://wa.me/${WHATSAPP_NUMBER}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
