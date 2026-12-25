// Données du formulaire d'inscription (GroupForm) : état de départ et envoi au serveur.
import { getCrewRef } from "./referral.js";

const PHONE_KEY = "spritz_phone";
const HEARD_KEY = "spritz_heard_from";

// « Comment nous as-tu connus ? » — mêmes clés que HEARD_FROM dans api/_registration.js
export const HEARD_FROM_OPTIONS = [
  { key: "meet5", label: "Meet5" },
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "ami", label: "Un·e ami·e" },
  { key: "lieu", label: "Le lieu de la soirée" },
  { key: "whatsapp", label: "Groupe WhatsApp" },
  { key: "google", label: "Google / site web" },
  { key: "meetup", label: "Meetup" },
  { key: "autre", label: "Autre" }
];

// Réponse déjà donnée sur cet appareil : on ne repose pas la question
function savedHeardFrom() {
  try {
    const v = localStorage.getItem(HEARD_KEY) || "";
    return HEARD_FROM_OPTIONS.some((o) => o.key === v) ? v : "";
  } catch {
    return "";
  }
}

// Le mobile saisi une fois est gardé sur l'appareil pour préremplir les inscriptions suivantes
function savedPhone() {
  try {
    return localStorage.getItem(PHONE_KEY) || "";
  } catch {
    return "";
  }
}

export function emptyGroup() {
  return { quantity: 1, names: [], guestName: "", guestEmail: "", guestPhone: savedPhone(), heardFrom: savedHeardFrom(), heardFromSaved: !!savedHeardFrom(), noPhoto: false, newsletter: false };
}

// Données à envoyer au serveur
export function groupPayload(group, user) {
  try {
    if (group.guestPhone.trim()) localStorage.setItem(PHONE_KEY, group.guestPhone.trim());
    if (group.heardFrom) localStorage.setItem(HEARD_KEY, group.heardFrom);
  } catch {
    /* stockage indisponible : sans importance */
  }
  return {
    quantity: group.quantity,
    guestPhone: group.guestPhone.trim(), // mobile obligatoire, avec ou sans compte
    attendeeNames: group.names.slice(0, group.quantity - 1).map((n) => n.trim()).filter(Boolean),
    refCode: getCrewRef(), // lien perso d'un membre Spritz Crew, s'il y en a un
    heardFrom: group.heardFrom || null, // « Comment nous as-tu connus ? »
    noPhoto: !!group.noPhoto, // préfère ne pas apparaître sur les photos de la soirée
    newsletter: !!group.newsletter, // case « Je veux recevoir les soirées » (soirée privée)
    ...(user
      ? {}
      : {
          guestName: group.guestName.trim(),
          guestEmail: group.guestEmail.trim()
        })
  };
}
