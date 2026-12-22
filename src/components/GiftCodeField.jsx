import React, { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { colors } from "../lib/theme";

// Code mémorisé quand l'invité touche « Choisir ma soirée » depuis sa carte
const KEY = "sc-gift-code";
export function rememberGiftCode(code) {
  try { sessionStorage.setItem(KEY, code); } catch {}
}
function savedGiftCode() {
  try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; }
}

const euro = (n) => {
  const v = Number(n) || 0;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
};

export default function GiftCodeField({ gift, onChange, split }) {
  const [code, setCode] = useState(savedGiftCode);
  const [open, setOpen] = useState(() => !!savedGiftCode());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function apply(value) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/create-sumup-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "gift-check", code: value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Vérification impossible. Réessaie.");
      onChange(data);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (code) apply(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const box = { border: `1.5px solid ${gift ? colors.orange : colors.border}`, background: colors.surface, borderRadius: 14, padding: "12px 14px", marginBottom: 16 };

  if (gift) {
    return (
      <div style={box}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14, fontWeight: 700 }}>
          <span><Gift size={15} color={colors.orange} style={{ verticalAlign: -2 }} /> Cadeau de {euro(gift.value)}</span>
          {split && <span style={{ whiteSpace: "nowrap" }}>− {euro(split.gift)}</span>}
        </div>
        {split && (
          <p style={{ fontSize: 12.5, lineHeight: 1.45, color: colors.muted, margin: "6px 0 0" }}>
            {split.toPay > 0
              ? `Il reste ${euro(split.toPay)} à payer en ligne.`
              : split.lost > 0
              ? `Ton cadeau vaut pour une seule soirée : ${euro(split.lost)} ne seront pas utilisés. Tu peux encore ajouter une personne ou une option.`
              : "Ton cadeau couvre toute la réservation."}
          </p>
        )}
        <button type="button" onClick={() => onChange(null)} style={{ background: "none", border: "none", padding: "8px 0 0", color: colors.orangeDark, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
          Ne pas l'utiliser
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={{ background: "none", border: "none", padding: "4px", marginBottom: 14, color: colors.orangeDark, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>
        <Gift size={15} style={{ verticalAlign: -2 }} /> J'ai reçu un cadeau
      </button>
    );
  }
  return (
    <div style={box}>
      <label htmlFor="gift-code" style={{ display: "block", fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Code du cadeau</label>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          id="gift-code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="REGALO-XXXX-XXXX"
          autoComplete="off"
          style={{ flex: 1, minWidth: 0, border: `1px solid ${colors.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 16, color: colors.ink, background: "#fff" }}
        />
        <button type="button" disabled={busy || !code.trim()} onClick={() => apply(code)} style={{ background: colors.navy, color: "#fff", border: "none", borderRadius: 10, padding: "0 14px", fontWeight: 700, cursor: "pointer" }}>
          {busy ? "…" : "Utiliser"}
        </button>
      </div>
      {error && <p role="alert" style={{ color: colors.red, fontSize: 12.5, margin: "8px 0 0" }}>{error}</p>}
    </div>
  );
}
