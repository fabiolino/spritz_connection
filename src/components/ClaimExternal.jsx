import { NO_SHOW_NOTICE, VENUE_NOTICE, VENUE_NOTICE_COMPANION } from "../lib/venueNotice";
import React, { useEffect, useRef, useState } from "react";
import { Mail } from "lucide-react";
import { colors } from "../lib/theme";
import { emailOk, fullName, isInvitationChoice, phoneOk } from "../lib/invitationChoices";
import InvitationChoice from "./InvitationChoice.jsx";

// « Inscrit·e via Meet5 ou une autre application ? » — la personne laisse son email
// (et son mobile) pour recevoir son billet. Ouvert directement par le lien
// /event/<id>?billet=1, à publier sur Meet5.
export default function ClaimExternal({ eventId, autoOpen = false, atDoor = false, companion = false, privateEvent = false, onDone, style }) {
  const [open, setOpen] = useState(autoOpen);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [invitations, setInvitations] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    if (autoOpen && ref.current) ref.current.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [autoOpen]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (!firstName.trim() || !lastName.trim()) return setError("Indique ton prénom et ton nom.");
    if (!phoneOk(phone)) return setError("Le numéro de mobile ne semble pas valide.");
    if (!emailOk(email)) return setError("L'adresse email ne semble pas valide.");
    if (!privateEvent && !isInvitationChoice(invitations)) return setError("Dis-nous si tu veux être invité·e aux prochaines soirées.");
    setSending(true);
    setMessage("");
    try {
      const res = await fetch("/api/create-sumup-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim-external", eventId, name: fullName(firstName, lastName), email: email.trim(), phone: phone.trim(), invitations, atDoor, companion })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Envoi impossible pour le moment.");
      else {
        setMessage(data.message);
        onDone?.({ firstName: firstName.trim(), matched: data.matched, due: data.due || 0 });
      }
    } catch {
      setError("Impossible de contacter le serveur");
    }
    setSending(false);
  }

  const input = {
    width: "100%",
    boxSizing: "border-box",
    background: atDoor ? "#fff" : colors.bg,
    border: `1px solid ${colors.border}`,
    borderRadius: 10,
    padding: "9px 11px",
    fontSize: 14,
    color: colors.ink,
    outline: "none"
  };

  if (!open) {
    return (
      <div style={{ textAlign: "center", ...style }}>
        <button
          onClick={() => setOpen(true)}
          style={{ background: "none", border: "none", padding: 0, color: colors.blue, fontSize: 12.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}
        >
          Inscrit·e via Meet5 ou une autre appli ? Recevoir mon billet
        </button>
      </div>
    );
  }

  return (
    <form
      ref={ref}
      noValidate
      onSubmit={handleSubmit}
      style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 14, padding: 12, ...style }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}>
        <Mail size={14} color={colors.orange} /> {atDoor ? "Tes coordonnées" : "Tu t'es inscrit·e via Meet5 ou une autre application ?"}
      </div>
      <p style={{ fontSize: 11.5, color: colors.muted, margin: "0 0 8px", lineHeight: 1.4 }}>
        {companion
          ? "Pour recevoir les infos et les photos de la soirée."
          : "Pour recevoir ton billet et les infos de la soirée. Utilise le même prénom que sur l'application."}
      </p>
      {message ? (
        <p style={{ fontSize: 12.5, color: colors.olive, margin: 0, lineHeight: 1.45 }}>{message}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input placeholder="Prénom *" aria-label="Prénom" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} style={input} />
            <input placeholder="Nom *" aria-label="Nom" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} style={input} />
          </div>
          <input type="tel" placeholder="Mobile *" aria-label="Mobile" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={input} />
          <input type="email" placeholder="Email *" aria-label="Email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={input} />
          <p style={{ fontSize: 11, color: colors.muted, margin: "-2px 2px 4px", lineHeight: 1.4 }}>
            {companion ? VENUE_NOTICE_COMPANION : `Un compte est créé avec ton email pour retrouver tes billets ; tu peux le supprimer à tout moment. ${VENUE_NOTICE}${atDoor ? "" : ` ${NO_SHOW_NOTICE}`}`}
          </p>
          {!privateEvent && <InvitationChoice value={invitations} onChange={setInvitations} />}
          <button
            type="submit"
            disabled={sending}
            style={{ background: colors.orange, color: "#fff", border: "none", borderRadius: 10, padding: "10px 14px", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
          >
            {sending ? "Envoi…" : atDoor ? "Valider" : "Recevoir mon billet"}
          </button>
        </div>
      )}
      {error && <p style={{ fontSize: 12, color: colors.red, margin: "8px 0 0" }}>{error}</p>}
    </form>
  );
}
