import React, { useState } from "react";
import { colors, fonts } from "../lib/theme";
import { dayLabel, parisDay, persons, voucherHolder, voucherPayment } from "../lib/aperoLatteria";

const link = (color) => ({ background: "none", border: "none", padding: "4px 12px 0 0", color, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 13 });
const month = (d) => new Date(d).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", month: "long", year: "numeric" });

// Admin : apéros réguliers de La Latteria. Les personnes venues dans le mois servent à calculer la commission.
export default function AdminAperos({ adminSecret }) {
  const [data, setData] = useState(null);
  const [payLink, setPayLink] = useState("");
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
      const next = await call("apero-list");
      setData(next);
      setPayLink(next.payLink);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  const waiting = (data?.vouchers || []).filter((v) => !v.cancelled_at && !v.arrived_at && v.expires_on >= parisDay());
  const months = {};
  for (const v of data?.vouchers || []) {
    if (!v.cancelled_at && v.arrived_at) months[month(v.arrived_at)] = (months[month(v.arrived_at)] || 0) + v.arrived_people;
  }

  return (
    <div style={{ marginBottom: 28 }}>
      <h2 style={{ fontFamily: fonts.display, fontSize: 16, margin: "0 0 8px" }}>Apéros de La Latteria (jeudis et vendredis)</h2>
      <button type="button" onClick={() => run()} disabled={busy || !adminSecret} style={{ background: colors.navy, color: "#fff", border: "none", borderRadius: 10, padding: "9px 14px", fontWeight: 700, cursor: "pointer" }}>
        {busy ? "Chargement…" : data ? "Actualiser" : "Voir les vouchers"}
      </button>
      {error && <p role="alert" style={{ color: colors.red, fontSize: 13 }}>{error}</p>}
      {data && (
        <div style={{ fontSize: 13, lineHeight: 1.5 }}>
          <p>
            {data.open ? "Réservations ouvertes." : "Fermé : personne ne le voit dans l'app."}{" "}
            <button type="button" disabled={busy} style={link(data.open ? colors.red : colors.olive)} onClick={() => window.confirm(data.open ? "Fermer les réservations ?" : "Ouvrir les réservations à tout le monde ?") && run("apero-settings", { open: !data.open })}>
              {data.open ? "Fermer" : "Ouvrir au public"}
            </button>
          </p>
          <label>Lien de paiement de La Latteria (vide : paiement sur place seulement)
            <input value={payLink} onChange={(e) => setPayLink(e.target.value)} placeholder="https://" style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 9, margin: "4px 0", borderRadius: 10, border: "1px solid #C5CED6", fontFamily: "inherit", fontSize: 14 }} />
          </label>
          <button type="button" disabled={busy || payLink === data.payLink} style={link(colors.olive)} onClick={() => run("apero-settings", { payLink })}>Enregistrer le lien</button>
          <p>{waiting.length} voucher{waiting.length > 1 ? "s" : ""} à utiliser, pour {persons(waiting.reduce((n, v) => n + v.people, 0))}.</p>
          {Object.entries(months).map(([m, came]) => (
            <p key={m}><strong>{m} : {persons(came)} venue{came > 1 ? "s" : ""}</strong></p>
          ))}
          {!data.vouchers.length && <p style={{ color: colors.muted }}>Aucun voucher pour l'instant.</p>}
          {data.vouchers.map((v) => (
            <div key={v.id} style={{ background: "#fff", border: "1px solid #E3E8ED", borderRadius: 12, padding: 12, marginTop: 8 }}>
              <strong>{v.number} · {persons(v.people)}</strong> · {voucherPayment(v).title}<br />
              Valable jusqu'au {dayLabel(v.expires_on)} · {voucherHolder(v)} · {v.email} · {v.phone}
              {v.arrived_people != null && <><br />Venues : {v.arrived_people}</>}
              {!v.cancelled_at && (!v.client_email_sent_at || !v.venue_email_sent_at || (v.gift && v.paid_at && !v.gift_ready_sent_at)) && (
                <><br /><span style={{ color: colors.red }}>Email non parti : {[!v.client_email_sent_at && "client", !v.venue_email_sent_at && "La Latteria", v.gift && v.paid_at && !v.gift_ready_sent_at && "cadeau prêt"].filter(Boolean).join(" et ")}</span>{" "}
                  <button type="button" disabled={busy} style={link(colors.orangeDark)} onClick={() => run("apero-resend", { id: v.id })}>Renvoyer</button></>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
