// Heure de fin des soirées pour l'agenda du téléphone (app et emails).
// Nos rendez-vous réguliers ont une heure de fin fixe ; les autres soirées durent 3 h par défaut.
const DEFAULT_MINUTES = 3 * 60;

const FIXED_ENDS = [
  { title: /aperitivo italiano|karaoke social club/, end: 23 * 60 },
  { title: /dopo lavoro|in vino bla|soiree d\b|burrata/, end: 21 * 60 },
  { title: /reveillon/, end: 26 * 60 } // 2 h du matin, le lendemain
];

function plain(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Minutes écoulées depuis minuit, à l'heure de Paris
function parisMinutes(date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return get("hour") * 60 + get("minute");
}

export function eveningEnd(event) {
  const start = new Date(event.event_date);
  const fixed = FIXED_ENDS.find((f) => f.title.test(plain(event.title)));
  const untilEnd = fixed ? fixed.end - parisMinutes(start) : 0;
  return new Date(start.getTime() + (untilEnd > 0 ? untilEnd : DEFAULT_MINUTES) * 60 * 1000);
}
