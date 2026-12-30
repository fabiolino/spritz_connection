import React, { useEffect, useState } from "react";
import { Copy, Smartphone } from "lucide-react";
import { colors } from "../lib/theme";

const call = (body) =>
  fetch("/api/list-members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// Admin : mobiles des personnes qui ont accepté d'être invitées par SMS ou WhatsApp
export default function AdminMobiles({ adminSecret }) {
  const [rows, setRows] = useState([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!adminSecret) return;
    call({ adminSecret })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => setRows(d.mobiles || []))
      .catch(() => setNotice("Liste indisponible."));
  }, [adminSecret]);

  async function copy() {
    const text = rows.map((r) => r.mobile).join(", ");
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Numéros copiés.");
    } catch {
      window.prompt("Copie ces numéros :", text);
    }
  }

  async function stop(r) {
    if (!window.confirm(`Ne plus inviter ${r.name || r.email} par SMS ou WhatsApp ?`)) return;
    const res = await call({ adminSecret, action: "mobile-stop", email: r.email }).catch(() => null);
    if (res?.ok) setRows((l) => l.filter((x) => x.email !== r.email));
    else setNotice("Retrait impossible, réessaie.");
  }

  return (
    <div style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <Smartphone size={14} color={colors.orange} /> D'accord pour SMS ou WhatsApp ({rows.length})
        </div>
        {rows.length > 0 && (
          <button onClick={copy} style={{ border: `1px solid ${colors.border}`, background: colors.surface, borderRadius: 10, padding: "6px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", gap: 5, alignItems: "center" }}>
            <Copy size={12} /> Copier les numéros
          </button>
        )}
      </div>
      <p style={{ fontSize: 11.5, color: colors.muted, margin: "6px 0 0", lineHeight: 1.45 }}>
        Termine chaque invitation par « Spritz Connection. Répondez STOP pour ne plus en recevoir », et retire ici qui répond STOP.
      </p>
      {rows.map((r) => (
        <div key={r.email} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5, borderTop: `1px solid ${colors.border}`, marginTop: 8, paddingTop: 8 }}>
          <span>{r.name || r.email} · {r.mobile}</span>
          <button onClick={() => stop(r)} style={{ border: "none", background: "none", color: colors.red, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>STOP reçu</button>
        </div>
      ))}
      {notice && <p style={{ fontSize: 12, color: colors.olive, margin: "8px 0 0" }}>{notice}</p>}
    </div>
  );
}
