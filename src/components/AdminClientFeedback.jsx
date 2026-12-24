import React, { useState } from "react";
import { colors } from "../lib/theme";
import { appUrl } from "../lib/invite";
import { CLIENT_RATINGS, CLIENT_CHOICES, CLIENT_TEXTS, choiceLabel } from "../lib/clientFeedback.js";

// Admin, soirée privée : lien du questionnaire à envoyer au commanditaire, et ses réponses
export default function AdminClientFeedback({ event, adminSecret }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  if (event?.visibility !== "private") return null;
  const url = data ? appUrl(`/commanditaire/${data.token}`) : "";

  async function load() {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/manage-guests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminSecret, action: "client-link", eventId: event.id })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
    } catch (err) {
      setNotice(err.message || "Impossible de contacter le serveur");
    }
    setBusy(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Lien copié : envoie-le au commanditaire, à lui seul.");
    } catch {
      setNotice(url);
    }
  }

  const a = data?.answers;
  const row = (label, value) => (
    <div key={label} style={{ borderTop: `1px solid ${colors.border}`, padding: "6px 0", fontSize: 12.5 }}>
      <span style={{ color: colors.muted }}>{label} : </span>
      <strong>{value}</strong>
    </div>
  );
  return (
    <div style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Questionnaire du commanditaire</div>
      <p style={{ fontSize: 11.5, color: colors.muted, margin: "0 0 8px", lineHeight: 1.45 }}>
        Un lien privé où il donne son avis après la soirée et voit le taux de satisfaction des participants, sans leurs noms ni leurs commentaires.
      </p>
      <button
        onClick={data ? copy : load}
        disabled={busy}
        style={{ width: "100%", border: `1px solid ${colors.orange}`, background: "none", color: colors.orange, borderRadius: 10, padding: 9, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}
      >
        {busy ? "Préparation…" : data ? "Copier le lien du commanditaire" : "Afficher le lien et les réponses"}
      </button>
      {notice && <p style={{ fontSize: 12, margin: "8px 0 0", wordBreak: "break-all" }}>{notice}</p>}
      {data && !a && <p style={{ fontSize: 12, color: colors.muted, margin: "8px 0 0" }}>Pas encore de réponse.</p>}
      {a && (
        <div style={{ marginTop: 8 }}>
          {CLIENT_RATINGS.filter((q) => a[q.key]).map((q) => row(q.label, `${a[q.key]}/5`))}
          {CLIENT_CHOICES.filter((q) => a[q.key]).map((q) => row(q.label, choiceLabel(q, a[q.key])))}
          {CLIENT_TEXTS.filter((q) => a[q.key]).map((q) => row(q.label, a[q.key]))}
          {row("Peut être cité comme témoignage", a.quote ? "Oui" : "Non")}
        </div>
      )}
    </div>
  );
}
