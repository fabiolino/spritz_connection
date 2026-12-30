// Appels publics des apéros de La Latteria (api/event-attendees.js → api/_aperos.js)
export async function aperoCall(action, body = {}) {
  const res = await fetch("/api/event-attendees", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Connexion impossible. Réessaie dans un instant.");
  return data;
}
