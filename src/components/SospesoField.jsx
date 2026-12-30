import React from "react";
import { colors, fonts } from "../lib/theme";
import { SOSPESO_DRINKS, SOSPESO_MAX, SOSPESO_MESSAGE_MAX, SOSPESO_PRICE } from "../lib/sospeso";
import { Stepper } from "./GroupForm.jsx";

export const emptySospeso = { count: 0, message: "", anonymous: true, signature: "" };
const input = { width: "100%", boxSizing: "border-box", border: "1px solid #C9D2DA", borderRadius: 12, padding: "11px 12px", fontSize: 16, fontFamily: "inherit", color: colors.ink, background: "#fff", marginTop: 5 };
const label = { display: "block", fontSize: 13, fontWeight: 700, marginTop: 12 };

// Encadré « Laisse un Spritz Sospeso » : dans l'inscription, et sur la page /sospeso
export default function SospesoField({ value, onChange, min = 0 }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div style={{ border: `2px solid ${value.count ? colors.orange : "#C9D2DA"}`, background: "#fff", borderRadius: 16, padding: 14, marginBottom: 16 }}>
      <div style={{ fontFamily: fonts.display, fontSize: 18, fontWeight: 700, color: colors.navy }}>Laisse un Spritz Sospeso</div>
      <p style={{ fontSize: 13, lineHeight: 1.45, color: colors.muted, margin: "4px 0 12px" }}>
        Offre un buffet et un verre à quelqu'un que tu ne connaîtras jamais. {SOSPESO_DRINKS}
      </p>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Stepper value={value.count} min={min} max={SOSPESO_MAX} onChange={(count) => set({ count })} label="places offertes" />
        <strong>{(value.count || 1) * SOSPESO_PRICE} €</strong>
      </div>
      {value.count > 0 && (
        <>
          <label style={label}>Un mot pour cette personne (facultatif)
            <textarea rows={2} maxLength={SOSPESO_MESSAGE_MAX} value={value.message} onChange={(e) => set({ message: e.target.value })} style={{ ...input, resize: "vertical" }} />
          </label>
          <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13.5, marginTop: 10 }}>
            <input type="checkbox" checked={value.anonymous} onChange={(e) => set({ anonymous: e.target.checked })} style={{ width: 20, height: 20, accentColor: colors.orange }} />
            Rester anonyme
          </label>
          {!value.anonymous && (
            <label style={label}>Signature
              <input maxLength={40} value={value.signature} onChange={(e) => set({ signature: e.target.value })} style={input} placeholder="Ton prénom" />
            </label>
          )}
        </>
      )}
    </div>
  );
}
