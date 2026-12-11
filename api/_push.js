// Envoi des notifications push lors de la publication d'une nouvelle soirée publique.
// Le navigateur stocke les abonnements ; la clé privée VAPID reste exclusivement côté serveur.

import webpush from "web-push";

const APP_URL = (process.env.PUBLIC_APP_URL || "https://spritz-connection.vercel.app").replace(/\/$/, "");
const PUBLIC_KEY = "BDsTEbwC_Q4tzO1eu5Y9-Rosp6wm2Z2tCEOWsFnXNaC3pfkR3YLR0uZZYRlXVXagRE7FMgHsoZixTwJw0iwUlTg";

function configureWebPush() {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!privateKey) {
    console.warn("Notifications push ignorées : VAPID_PRIVATE_KEY absente.");
    return false;
  }
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || `mailto:${process.env.BREVO_SENDER_EMAIL || "fabiocasilli@gmail.com"}`,
    PUBLIC_KEY,
    privateKey
  );
  return true;
}

function eventDate(iso) {
  return new Date(iso).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export async function notifyNewPublicEvent(supabaseAdmin, event) {
  if (!event?.id || event.visibility === "private" || event.approved === false) return 0;
  if (!configureWebPush()) return 0;

  const { data: subscriptions, error } = await supabaseAdmin
    .from("push_subscriptions")
    .select("user_id, endpoint, p256dh, auth");

  if (error) {
    console.error("Lecture des abonnements push impossible :", error);
    return 0;
  }
  if (!subscriptions?.length) return 0;

  const userIds = [...new Set(subscriptions.map((s) => s.user_id).filter(Boolean))];
  if (!userIds.length) return 0;

  const { data: preferences, error: prefsError } = await supabaseAdmin
    .from("notification_prefs")
    .select("user_id, new_events")
    .in("user_id", userIds);

  if (prefsError) {
    console.error("Lecture des préférences push impossible :", prefsError);
    return 0;
  }

  // Une préférence absente conserve le comportement prévu par l'application : activée par défaut.
  const disabled = new Set((preferences || []).filter((p) => p.new_events === false).map((p) => p.user_id));
  const recipients = subscriptions.filter((s) => s.user_id && !disabled.has(s.user_id));

  const payload = JSON.stringify({
    title: "Nouvelle soirée Spritz Connection",
    body: `${event.title} · ${eventDate(event.event_date)}`,
    url: `/event/${event.id}`,
    tag: `new-event-${event.id}`
  });

  const results = await Promise.allSettled(recipients.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth }
      }, payload);
      return true;
    } catch (err) {
      // Un abonnement expiré/révoqué ne doit pas faire échouer les autres envois.
      if (err.statusCode === 404 || err.statusCode === 410) {
        await supabaseAdmin.from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
      } else {
        console.error("Échec d'une notification push :", err.statusCode || err.message);
      }
      return false;
    }
  }));

  return results.filter((r) => r.status === "fulfilled" && r.value).length;
}
