import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { CheckCircle2, Hand } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import { postContact } from "../components/ContactForm.jsx";
import ClaimExternal from "../components/ClaimExternal.jsx";

// /arrivee/<soirée> : page du QR code posé à l'accueil, pour les personnes sans billet
// (inscrites via Meet5 ou une autre application, ou accompagnant quelqu'un).
export default function Arrival() {
  const { id } = useParams();
  const [event, setEvent] = useState(null);
  const [error, setError] = useState("");
  const [who, setWho] = useState("");
  const [done, setDone] = useState(null);

  useEffect(() => {
    postContact({ action: "contact-info", eventId: id })
      .then((d) => setEvent(d.event))
      .catch((e) => setError(e.message));
  }, [id]);

  const page = { minHeight: "100vh", boxSizing: "border-box", padding: "28px 20px 60px", background: "#fff" };

  if (error || event?.past === undefined) {
    return (
      <div style={{ ...page, textAlign: "center" }}>
        <p style={{ fontFamily: fonts.display, fontSize: 19, fontWeight: 700 }}>{error || "…"}</p>
        {error && <Link to="/" style={{ color: colors.orange, fontWeight: 700 }}>Voir les prochaines soirées</Link>}
      </div>
    );
  }

  if (done) {
    const Icon = done.matched ? CheckCircle2 : Hand;
    return (
      <div style={{ ...page, background: done.matched ? colors.olive : colors.orange, color: "#fff", textAlign: "center", paddingTop: 90 }}>
        <Icon size={76} />
        <h1 style={{ fontFamily: fonts.display, fontSize: 30, margin: "14px 0 8px" }}>Ciao {done.firstName} !</h1>
        <p style={{ fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>Montre cet écran à l'accueil.</p>
        {done.due > 0 && (
          <p style={{ fontSize: 20, fontWeight: 800, background: "rgba(255,255,255,0.18)", borderRadius: 14, padding: 14, margin: "16px 0" }}>
            À régler sur place : {done.due.toLocaleString("fr-FR")} €
          </p>
        )}
        <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: 0 }}>
          {who === "companion"
            ? "Tu accompagnes quelqu'un : coordonnées enregistrées."
            : done.matched
            ? "Inscription retrouvée, ton billet arrive par email."
            : "Coordonnées enregistrées. L'accueil vérifie ton nom sur la liste."}
        </p>
      </div>
    );
  }

  return (
    <div style={page}>
      <div style={{ fontSize: 11, letterSpacing: "0.18em", fontWeight: 700, color: colors.orange }}>SPRITZ CONNECTION</div>
      <h1 style={{ fontFamily: fonts.display, fontSize: 27, color: colors.navy, margin: "4px 0 4px" }}>Benvenuti ! 🍹</h1>
      <p style={{ margin: "0 0 18px", color: colors.muted, fontSize: 14 }}>{event.title}</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
        {[
          ["external", "Je viens par Meet5 ou une autre appli"],
          ["companion", "J'accompagne quelqu'un"]
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={who === key}
            onClick={() => setWho(key)}
            style={{
              border: `2px solid ${who === key ? colors.orange : colors.border}`,
              background: who === key ? "rgba(240,90,25,0.08)" : "#fff",
              color: colors.ink,
              borderRadius: 14,
              padding: "14px 10px",
              fontSize: 14,
              fontWeight: 700,
              fontFamily: "inherit",
              cursor: "pointer"
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {who && <ClaimExternal eventId={id} autoOpen atDoor companion={who === "companion"} privateEvent={!!event.private} onDone={setDone} />}
      <p style={{ fontSize: 12.5, color: colors.muted, lineHeight: 1.5, marginTop: 16 }}>Tu as déjà ton billet ? Montre simplement son QR code à l'accueil.</p>
    </div>
  );
}
