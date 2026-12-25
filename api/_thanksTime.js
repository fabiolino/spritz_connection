// Heure d'envoi de l'email de remerciement (send-thanks.js).
// En général : 3 h 30 après le début, le soir même. Pour une soirée qui finit plus tard,
// après minuit (Réveillon) : le jour de la fin, à partir de 11 h (heure de Paris).
import { eveningEnd } from "../src/lib/eveningEnd.js";

const THANKS_DELAY = 3.5 * 3600 * 1000;
const LATE_HOUR = "11";

// « 2027-01-01 11 » : jour et heure à Paris, comparables comme du texte
function parisDayHour(date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type).value;
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: get("hour") };
}

export function thanksDue(event, now = Date.now()) {
  const start = new Date(event.event_date);
  const normal = start.getTime() + THANKS_DELAY;
  if (now < normal) return false;
  const end = eveningEnd(event);
  const endDay = parisDayHour(end).day;
  if (end.getTime() <= normal || endDay === parisDayHour(start).day) return true;
  const current = parisDayHour(new Date(now));
  return `${current.day} ${current.hour}` >= `${endDay} ${LATE_HOUR}`;
}
