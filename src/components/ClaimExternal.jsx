import React, { useEffect, useRef, useState } from "react";
import { Mail } from "lucide-react";
import { colors } from "../lib/theme";

// « Inscrit·e via Meet5 ou une autre application ? » — la personne laisse son email
// (et son mobile) pour recevoir son billet. Ouvert directement par le lien
// /event/<id>?billet=1, à publier sur Meet5.
export default function ClaimExternal({ eventId, autoOpen = false, style }) {
  const [open, setOpen] = useState(autoOpen);
  const [name, setName] = useState("");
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
    setSending(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/create-sumup-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim-external", eventId, name: name.trim(), email: email.trim(), phone: phone.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Envoi impossible pour le moment.");
      else setMessage(data.message);
    } catch {
      setError("Impossible de contacter le serveur");
    }
    setSending(false);
  }

  const input = {
    width: "100%",
    boxSizing: "border-box",
    background: colors.bg,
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
      onSubmit={handleSubmit}
      style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 14, padding: 12, ...style }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}>
        <Mail size={14} color={colors.orange} /> Tu t'es inscrit·e via Meet5 ou une autre application ?
      </div>
      <p style={{ fontSize: 11.5, color: colors.muted, margin: "0 0 8px", lineHeight: 1.4 }}>
        Pour recevoir la confirmation de ton inscription et ton billet, indique ton email. Utilise le même prénom que sur l'application.
      </p>
      {message ? (
        <p style={{ fontSize: 12.5, color: colors.olive, margin: 0, lineHeight: 1.45 }}>{message}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input required placeholder="Prénom et nom *" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} style={input} />
          <input required type="email" placeholder="Email * (on t'y envoie ton billet)" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={input} />
          <input type="tel" placeholder="Mobile (pour te joindre en cas de problème)" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={input} />
          <button
            type="submit"
            disabled={sending}
            style={{ background: colors.orange, color: "#fff", border: "none", borderRadius: 10, padding: "10px 14px", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
          >
            {sending ? "Envoi…" : "Recevoir mon billet"}
          </button>
        </div>
      )}
      {error && <p style={{ fontSize: 12, color: colors.red, margin: "8px 0 0" }}>{error}</p>}
    </form>
  );
}
