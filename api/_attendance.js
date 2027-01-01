// Arrivées et no-shows : une seule règle pour l'Admin, l'espace des lieux du site et l'espace lieu de l'app.
import { nameMatches } from "./_claim-external.js";
import { eveningEnd } from "../src/lib/eveningEnd.js";

const RELIABLE = 0.5; // sous la moitié des attendus contrôlés, on n'affirme pas que les autres étaient absents

export const phoneKey = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 9 ? d.slice(-9) : null; };

// Même nom ET même mobile ou email. Deux prénoms identiques sans coordonnées restent deux personnes.
export function samePerson(a, b) {
  if (!nameMatches(a.name, b.name)) return false;
  const phone = phoneKey(a.phone);
  return (!!phone && phone === phoneKey(b.phone)) || (!!a.mail && a.mail === b.mail);
}

// people : [{ name, phone, mail, places, arrived, state: paye | payer | gratuit | attente }]
// statuses, dans le même ordre : venu | partiel | absent | double | attente (paiement jamais confirmé : pas attendu)
export function attendance(people, event, now = new Date()) {
  const statuses = people.map((p, i) => {
    if (p.arrived >= p.places) return "venu";
    if (p.arrived > 0) return "partiel";
    // Réservé, puis payé en ligne : la ligne non payée ne fait pas un absent de plus
    if (p.state !== "paye" && people.some((o, j) => j !== i && samePerson(p, o) && (o.arrived > 0 || o.state === "paye" || (p.state === "attente" && o.state !== "attente") || (j < i && (o.state !== "attente" || p.state === "attente"))))) return "double";
    return p.state === "attente" ? "attente" : "absent";
  });
  const counted = people.filter((p, i) => statuses[i] !== "double" && statuses[i] !== "attente");
  const expected = counted.reduce((n, p) => n + p.places, 0);
  const arrived = counted.reduce((n, p) => n + p.arrived, 0);
  const t = now.getTime();
  return {
    phase: t < new Date(event.event_date).getTime() ? "avant" : t < eveningEnd(event).getTime() ? "pendant" : "finie",
    control: arrived === 0 ? "aucun" : arrived < expected * RELIABLE ? "incomplet" : "ok",
    expected,
    arrived,
    missing: expected - arrived,
    statuses
  };
}

// Pour un lieu : rien avant la fin de la soirée, et un nombre de no-shows seulement si le contrôle est fiable
export function venueAttendance(a) {
  if (a.phase !== "finie" || !a.expected) return null;
  return { reliable: a.control === "ok", arrived: a.arrived, noShows: a.control === "ok" ? a.missing : null };
}

// Places absentes d'une ligne, à montrer au lieu (0 si présent, double inscription ou contrôle pas fiable)
export const venueMissing = (a, i, p) =>
  venueAttendance(a)?.reliable && ["absent", "partiel"].includes(a.statuses[i]) ? p.places - p.arrived : 0;
