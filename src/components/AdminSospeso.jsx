import React, { useState } from "react";
import { colors, fonts } from "../lib/theme";
import { SOSPESO_NAME } from "../lib/sospeso";

const day = (d) => new Date(d).toLocaleDateString("fr-FR");
const link = (color) => ({ background: "none", border: "none", padding: "4px 12px 0 0", color, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" });

// Admin : places offertes, mots à relire, remboursement, ouverture au public
export default function AdminSospeso({ adminSecret }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function call(action, extra = {}) {
    const res = await fetch("/api/manage-guests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adminSecret, action, ...extra }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Erreur");
    return json;
  }
  async function run(action, extra) {
    setBusy(true);
    setError("");
    try {
      if (action) await call(action, extra);
      setData(await call("sospeso-list"));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  const state = (s) => (s.refunded_at ? "Remboursée" : s.taken_at ? "Prise" : "Disponible");
  const review = (s, field) => (
    <>
      <br /><button type="button" disabled={busy} onClick={() => run("sospeso-moderate", { id: s.id, field, ok: true })} style={link(colors.olive)}>Accepter</button>
      <button type="button" disabled={busy} onClick={() => run("sospeso-moderate", { id: s.id, field, ok: false })} style={link(colors.red)}>Refuser</button>
    </>
  );

  return (
    <div style={{ marginBottom: 28 }}>
      <h2 style={{ fontFamily: fonts.display, fontSize: 16, margin: "0 0 8px" }}>{SOSPESO_NAME}</h2>
      <button type="button" onClick={() => run()} disabled={busy || !adminSecret} style={{ background: colors.navy, color: "#fff", border: "none", borderRadius: 10, padding: "9px 14px", fontWeight: 700, cursor: "pointer" }}>
        {busy ? "Chargement…" : data ? "Actualiser" : "Voir les places offertes"}
      </button>
      {error && <p role="alert" style={{ color: colors.red, fontSize: 13 }}>{error}</p>}
      {data && (
        <p style={{ fontSize: 13 }}>
          {data.open ? "Ouvert au public." : "Fermé : personne ne le voit dans l'app."}{" "}
          <button type="button" disabled={busy} style={link(data.open ? colors.red : colors.olive)} onClick={() => window.confirm(data.open ? "Fermer Lo Spritz Sospeso ?" : "Ouvrir Lo Spritz Sospeso à tout le monde ?") && run("sospeso-open", { open: !data.open })}>
            {data.open ? "Fermer" : "Ouvrir au public"}
          </button>
        </p>
      )}
      {data && !data.sospesi.length && <p style={{ fontSize: 13, color: colors.muted }}>Aucune place offerte pour l'instant.</p>}
      {(data?.sospesi || []).map((s) => (
        <div key={s.id} style={{ background: "#fff", border: "1px solid #E3E8ED", borderRadius: 12, padding: 12, marginTop: 8, fontSize: 13, lineHeight: 1.5 }}>
          <strong>{state(s)} · {Number(s.value)} €</strong><br />
          Offerte le {day(s.paid_at)} par {s.giver_name || "?"} ({s.giver_email || "sans email"})
          {(s.message || s.signature) && (
            <><br />Mot : « {s.message || "(sans mot)"} »{s.signature ? `, signé ${s.signature}` : ", anonyme"}{s.message_status === "refused" ? " (refusé)" : ""}
              {s.message_status === "pending" && review(s, "message")}</>
          )}
          {s.taken_at && <><br />Prise le {day(s.taken_at)} par {s.taken_email}</>}
          {s.thanks && <><br />Merci : « {s.thanks} »{s.thanks_status === "refused" ? " (refusé)" : ""}{s.thanks_status === "pending" && review(s, "thanks")}</>}
          {state(s) === "Disponible" && <><br /><button type="button" disabled={busy} style={link(colors.red)} onClick={() => window.confirm("Retirer cette place ? Le remboursement se fait à part, dans le SumUp de La Latteria.") && run("sospeso-refund", { id: s.id })}>Retirer après remboursement</button></>}
        </div>
      ))}
    </div>
  );
}
