import React, { useState } from "react";
import { Gift } from "lucide-react";
import { colors, fonts } from "../lib/theme";

const euro = (n) => (Number(n) || 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " €";
const day = (d) => new Date(d).toLocaleDateString("fr-FR");

// Admin : cartes vendues, utilisées, et ce qu'il faut reverser aux lieux
export default function AdminGiftCards({ adminSecret }) {
  const [cards, setCards] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function call(action, extra = {}) {
    const res = await fetch("/api/manage-guests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminSecret, action, ...extra })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Erreur");
    return json;
  }
  async function load() {
    setBusy(true);
    setError("");
    try { setCards((await call("gift-list")).cards); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  async function cancel(c) {
    if (!window.confirm(`Désactiver ${c.code} ? Le remboursement de ${euro(c.value)} se fait à part, dans SumUp.`)) return;
    try { await call("gift-cancel", { giftId: c.id }); } catch (e) { return setError(e.message); }
    load();
  }
  const state = (c) => c.cancelled_at ? "Annulée" : c.used_at ? "Utilisée" : new Date(c.expires_at) < new Date() ? "Expirée" : "Disponible";

  return (
    <div style={{ marginBottom: 28 }}>
      <h2 style={{ fontFamily: fonts.display, fontSize: 16, margin: "0 0 8px" }}><Gift size={16} color={colors.orange} style={{ verticalAlign: -2 }} /> Cartes cadeaux</h2>
      <button type="button" onClick={load} disabled={busy || !adminSecret} style={{ background: colors.navy, color: "#fff", border: "none", borderRadius: 10, padding: "9px 14px", fontWeight: 700, cursor: "pointer" }}>
        {busy ? "Chargement…" : cards ? "Actualiser" : "Voir les cartes vendues"}
      </button>
      {error && <p role="alert" style={{ color: colors.red, fontSize: 13 }}>{error}</p>}
      {cards && !cards.length && <p style={{ fontSize: 13, color: colors.muted }}>Aucune carte vendue pour l'instant.</p>}
      {(cards || []).map((c) => (
        <div key={c.id} style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 12, padding: 12, marginTop: 8, fontSize: 13, lineHeight: 1.5 }}>
          <strong>{state(c)} · {euro(c.value)}</strong> · {c.label}<br />
          {c.code} · achetée le {day(c.paid_at)} par {c.buyer_name} ({c.buyer_email})
          {c.event && <><br />Utilisée pour {c.event.title}, le {day(c.event.event_date)}{c.event.venues?.name ? ` (${c.event.venues.name})` : ""} : {euro(c.used_amount)} encaissés par Spritz Connection, part du lieu à reverser</>}
          {state(c) === "Disponible" && <><br /><button type="button" onClick={() => cancel(c)} style={{ background: "none", border: "none", padding: 0, color: colors.red, fontWeight: 700, cursor: "pointer" }}>Désactiver après remboursement</button></>}
        </div>
      ))}
    </div>
  );
}
