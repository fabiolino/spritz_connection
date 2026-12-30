import React, { useState } from "react";
import { Sparkles, Hourglass, Star, Copy, MessageCircle, Camera, QrCode } from "lucide-react";
import { colors } from "../lib/theme";

const box = { background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 12, padding: 12, marginBottom: 14 };
const title = { fontSize: 12.5, fontWeight: 700, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 };
const small = { fontSize: 11.5, color: colors.muted, margin: "0 0 8px", lineHeight: 1.45 };
const btn = {
  flex: 1,
  border: `1px solid ${colors.border}`,
  background: colors.surface,
  color: colors.ink,
  borderRadius: 10,
  padding: "8px 8px",
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  textDecoration: "none"
};

function welcomeMessage(event, newcomers) {
  const names = newcomers.map((t) => `• ${t.name}${(t.quantity || 1) > 1 ? ` (+${t.quantity - 1})` : ""}`).join("\n");
  return [
    `Ciao ! Ce soir${event?.title ? ` à « ${event.title} »` : ""}, ${newcomers.length} personne${newcomers.length > 1 ? "s viennent" : " vient"} pour la première fois :`,
    names,
    "",
    "Merci de les accueillir à leur arrivée, de les présenter à 2 ou 3 habitués et de vérifier qu'elles ne restent pas seules. Grazie ! 🍹"
  ].join("\n");
}

const APP_URL = "https://spritz-connection.vercel.app";

function photosMessage(event) {
  return [
    `Grazie à toutes et à tous pour ${event?.title ? `« ${event.title} »` : "la soirée"} ! 🍹`,
    "📸 Vous avez pris des photos ou des vidéos ? Déposez-les ici pour que tout le monde en profite, et retrouvez celles des autres :",
    `${APP_URL}/photos/${event?.id}`,
    "",
    event?.visibility === "private" ? "" : "En laissant votre email sur la page, vous recevrez aussi les invitations à nos prochaines soirées, en avant-première."
  ].join("\n");
}

// Admin, sous la liste des billets : nouveaux à accueillir, liste d'attente, notes de la soirée
export default function AdminEventExtras({ event, tickets, extras, adminSecret }) {
  const [notice, setNotice] = useState("");
  const [winner, setWinner] = useState(null);
  const newcomers = (tickets || []).filter((t) => t.firstTime);
  const waitlist = extras?.waitlist || [];
  const ratings = extras?.ratings;
  const isPast = event && new Date(event.event_date).getTime() < Date.now();
  const msg = welcomeMessage(event, newcomers);
  const contacts = extras?.contacts || [];
  const [removed, setRemoved] = useState([]);
  const media = (extras?.media || []).filter((m) => !removed.includes(m.id));
  const noPhoto = (tickets || []).filter((t) => t.noPhoto);
  async function deleteMedia(m) {
    if (!window.confirm(`Supprimer ${m.media_type === "video" ? "cette vidéo" : "cette photo"} ? C'est définitif.`)) return;
    const res = await fetch("/api/manage-guests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminSecret, action: "media-delete", photoId: m.id })
    });
    if (res.ok) setRemoved((r) => [...r, m.id]);
    else setNotice("Suppression impossible, réessaie.");
  }
  const photosMsg = photosMessage(event);
  const copy = (text, done) =>
    navigator.clipboard
      .writeText(text)
      .then(() => setNotice(done))
      .catch(() => setNotice("Copie impossible."));

  return (
    <>
      <div style={box}>
        <div style={title}>
          <Sparkles size={13} color={colors.orange} /> Accueil des nouveaux ({newcomers.length})
        </div>
        {newcomers.length === 0 ? (
          <p style={{ ...small, margin: 0 }}>Personne ne vient pour la première fois (d'après les inscriptions avec email ou mobile).</p>
        ) : (
          <>
            <p style={small}>
              Première soirée Spritz Connection pour : <strong style={{ color: colors.ink }}>{newcomers.map((t) => t.name).join(", ")}</strong>. Envoie la liste à
              la personne de la Crew qui accueille ce soir.
            </p>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                style={btn}
                onClick={() =>
                  navigator.clipboard
                    .writeText(msg)
                    .then(() => setNotice("Message copié."))
                    .catch(() => setNotice("Copie impossible."))
                }
              >
                <Copy size={13} /> Copier le message
              </button>
              <a style={btn} href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">
                <MessageCircle size={13} /> WhatsApp
              </a>
            </div>
            {notice && <p style={{ fontSize: 12, color: colors.olive, margin: "8px 0 0" }}>{notice}</p>}
          </>
        )}
      </div>

      {(waitlist.length > 0 || !isPast) && (
        <div style={box}>
          <div style={title}>
            <Hourglass size={13} color={colors.orange} /> Liste d'attente ({waitlist.reduce((n, w) => n + (w.quantity || 1), 0)} place
            {waitlist.reduce((n, w) => n + (w.quantity || 1), 0) > 1 ? "s" : ""})
          </div>
          {waitlist.length === 0 ? (
            <p style={{ ...small, margin: 0 }}>Personne pour l'instant. Elle s'ouvre toute seule sur la page de la soirée quand c'est complet.</p>
          ) : (
            <>
              <p style={small}>Quand une place se libère, les premiers de la liste sont prévenus par email automatiquement.</p>
              {waitlist.map((w, i) => (
                <div key={w.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "6px 0", borderTop: `1px solid ${colors.border}`, fontSize: 12.5 }}>
                  <div>
                    <strong>
                      {i + 1}. {w.name}
                    </strong>
                    {w.quantity > 1 && <span style={{ color: colors.muted }}> · {w.quantity} places</span>}
                    <div style={{ color: colors.muted, fontSize: 11.5 }}>
                      {w.phone} · {w.email}
                    </div>
                  </div>
                  {w.notified && <span style={{ color: colors.olive, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>✓ prévenu·e</span>}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {event && (
        <div style={box}>
          <div style={title}>
            <Camera size={13} color={colors.orange} /> Photos et contacts ({contacts.length})
          </div>
          <p style={small}>
            Pour les personnes inscrites via Meet5 ou ailleurs, sans email dans l'app. Pendant la soirée : pose le QR code sur les tables. Après : partage le lien
            des photos dans le groupe Meet5 pour inviter chacun à déposer ses photos et vidéos. Chacun laisse son email, reçoit le soir même le mail de
            remerciement (avis Google, dépôt de photos) et les invitations aux prochaines soirées.
          </p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <a style={btn} href={`/event/${event.id}/qr-table`} target="_blank" rel="noreferrer">
              <QrCode size={13} /> QR code de table
            </a>
            <a style={btn} href={`/event/${event.id}/qr-entree`} target="_blank" rel="noreferrer">
              <QrCode size={13} /> QR code de l'entrée
            </a>
            <button style={btn} onClick={() => copy(photosMsg, "Message des photos copié : colle-le dans le groupe Meet5.")}>
              <Copy size={13} /> Message photos
            </button>
            <a style={btn} href={`https://wa.me/?text=${encodeURIComponent(photosMsg)}`} target="_blank" rel="noreferrer">
              <MessageCircle size={13} /> WhatsApp
            </a>
          </div>
          {contacts.some((c) => c.source === "table") && (
            <div style={{ marginTop: 8 }}>
              <button
                style={{ ...btn, width: "100%", background: colors.orange, color: "#fff", border: "none" }}
                onClick={() => {
                  const pool = contacts.filter((c) => c.source === "table");
                  setWinner(pool[Math.floor(Math.random() * pool.length)]);
                }}
              >
                🎁 Tirer au sort ({contacts.filter((c) => c.source === "table").length} participant·e·s)
              </button>
              {winner && (
                <div style={{ marginTop: 8, padding: 10, borderRadius: 10, background: colors.bg, textAlign: "center" }}>
                  <div style={{ fontSize: 11, color: colors.muted }}>Gagnant·e</div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: colors.navy }}>{winner.name}</div>
                  <div style={{ fontSize: 11.5, color: colors.muted }}>
                    {winner.email}
                    {winner.phone ? ` · ${winner.phone}` : ""}
                  </div>
                </div>
              )}
            </div>
          )}
          {noPhoto.length > 0 && (
            <p style={{ ...small, marginTop: 10, color: colors.ink }}>
              📵 Ne souhaitent pas apparaître sur les photos : <strong>{noPhoto.map((t) => t.name).join(", ")}</strong>
            </p>
          )}
          <div style={{ ...title, marginTop: 12 }}>
            Photos et vidéos déposées ({media.length})
            <a href={`/photos/${event.id}`} target="_blank" rel="noreferrer" style={{ marginLeft: "auto", fontSize: 11.5, color: colors.orange }}>
              Ouvrir la page
            </a>
          </div>
          {media.length === 0 ? (
            <p style={{ ...small, margin: 0 }}>Aucune pour l'instant. Tout le monde peut en déposer dès le début de la soirée, depuis la page photos.</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
              {media.map((m) => (
                <div key={m.id} style={{ position: "relative", aspectRatio: "1 / 1", borderRadius: 8, overflow: "hidden", background: colors.bg }}>
                  <a href={m.photo_url} target="_blank" rel="noreferrer" title={m.uploader_name || m.uploader_email || ""}>
                    {m.media_type === "video" ? (
                      <video src={m.photo_url} muted playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <img src={m.photo_url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    )}
                  </a>
                  {m.media_type === "video" && <span style={{ position: "absolute", left: 4, bottom: 2, fontSize: 12 }}>🎬</span>}
                  <button
                    onClick={() => deleteMedia(m)}
                    aria-label="Supprimer"
                    style={{ position: "absolute", top: 3, right: 3, border: "none", borderRadius: 20, background: "rgba(6,43,73,0.75)", color: "#fff", fontSize: 11, padding: "1px 6px", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          {contacts.length > 0 && (
            <div style={{ marginTop: 8 }}>
              {contacts.map((c) => (
                <div key={c.email} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "6px 0", borderTop: `1px solid ${colors.border}`, fontSize: 12.5 }}>
                  <div>
                    <strong>{c.name}</strong>
                    <div style={{ color: colors.muted, fontSize: 11.5 }}>
                      {c.email}
                      {c.phone ? ` · ${c.phone}` : ""}
                    </div>
                  </div>
                  <span style={{ color: colors.muted, fontSize: 11, whiteSpace: "nowrap" }}>
                    {c.source === "table" ? "QR de table" : "page photos"}
                    {c.thanks_sent_at ? " · ✓ remercié·e" : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
          {notice && <p style={{ fontSize: 12, color: colors.olive, margin: "8px 0 0" }}>{notice}</p>}
        </div>
      )}

      {isPast && (
        <div style={box}>
          <div style={title}>
            <Star size={13} color={colors.orange} /> Notes de la soirée
          </div>
          {!ratings || ratings.count === 0 ? (
            <p style={{ ...small, margin: 0 }}>Pas encore de note. La demande part avec l'email de remerciement, le lendemain vers 11 h.</p>
          ) : (
            <>
              <div style={{ fontSize: 22, fontWeight: 800, color: colors.navy }}>
                {String(ratings.average).replace(".", ",")} / 5{" "}
                <span style={{ fontSize: 12, fontWeight: 600, color: colors.muted }}>
                  ({ratings.count} note{ratings.count > 1 ? "s" : ""})
                </span>
              </div>
              {ratings.comments.map((c, i) => (
                <div key={i} style={{ borderTop: `1px solid ${colors.border}`, padding: "6px 0", fontSize: 12.5 }}>
                  <span style={{ color: colors.gold }}>{"★".repeat(c.rating)}</span>
                  <span style={{ color: colors.border }}>{"★".repeat(5 - c.rating)}</span> {c.comment}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
