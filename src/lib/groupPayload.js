// Données du formulaire d'inscription (GroupForm) : état de départ et envoi au serveur.
import { getCrewRef } from "./referral.js";
import { fullName, isInvitationChoice } from "./invitationChoices.js";

const PHONE_KEY = "spritz_phone";
const HEARD_KEY = "spritz_heard_from";
const CONTACT_KEY = "spritz_contact"; // { firstName, lastName, email }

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

// Coordonnées déjà saisies sur cet appareil : préremplies la fois suivante
function savedContact() {
  try {
    const c = JSON.parse(localStorage.getItem(CONTACT_KEY) || "{}") || {};
    return { firstName: c.firstName || "", lastName: c.lastName || "", guestEmail: c.email || "" };
  } catch {
    return { firstName: "", lastName: "", guestEmail: "" };
  }
}

export function emptyGroup() {
  return { quantity: 1, names: [], ...savedContact(), invitations: "", invitationsKnown: false, guestPhone: savedPhone(), heardFrom: savedHeardFrom(), heardFromSaved: !!savedHeardFrom(), noPhoto: false, newsletter: false };
}

// Données à envoyer au serveur
export function groupPayload(group, user) {
  try {
    if (group.guestPhone.trim()) localStorage.setItem(PHONE_KEY, group.guestPhone.trim());
    if (group.heardFrom) localStorage.setItem(HEARD_KEY, group.heardFrom);
    if (!user) {
      localStorage.setItem(CONTACT_KEY, JSON.stringify({ firstName: group.firstName, lastName: group.lastName, email: group.guestEmail }));
    }
  } catch {
    /* stockage indisponible : sans importance */
  }
  const guestName = fullName(group.firstName, group.lastName);
  return {
    quantity: group.quantity,
    guestPhone: group.guestPhone.trim(), // mobile obligatoire, avec ou sans compte
    attendeeNames: group.names.slice(0, group.quantity - 1).map((n) => n.trim()).filter(Boolean),
    refCode: getCrewRef(), // lien perso d'un membre Spritz Crew, s'il y en a un
    heardFrom: group.heardFrom || null, // « Comment nous as-tu connus ? »
    noPhoto: !!group.noPhoto, // préfère ne pas apparaître sur les photos de la soirée
    newsletter: !!group.newsletter, // case « Je veux recevoir les soirées » (soirée privée)
    ...(isInvitationChoice(group.invitations) ? { invitations: group.invitations } : {}),
    ...(user
      ? guestName ? { guestName } : {}
      : {
          guestName,
          guestEmail: group.guestEmail.trim()
        })
  };
}
