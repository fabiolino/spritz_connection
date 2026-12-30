import React from "react";
import { colors } from "../lib/theme";
import { INVITATION_CHOICES } from "../lib/invitationChoices";

export default function InvitationChoice({ value, onChange }) {
  return (
    <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ fontSize: 13, fontWeight: 700, padding: 0, marginBottom: 6 }}>
        On t'invite aux prochaines soirées ? <span style={{ color: colors.orange }}>*</span>
      </legend>
      {INVITATION_CHOICES.map((c) => {
        const on = value === c.key;
        return (
          <label
            key={c.key}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              border: `1.5px solid ${on ? colors.orange : colors.border}`,
              background: on ? "rgba(240,90,25,0.08)" : colors.surface,
              borderRadius: 12,
              padding: "9px 12px",
              fontSize: 13.5,
              fontWeight: on ? 700 : 500,
              cursor: "pointer"
            }}
          >
            <input type="radio" name="invitations" checked={on} onChange={() => onChange(c.key)} style={{ width: 16, height: 16, margin: 0, accentColor: colors.orange }} />
            {c.label}
          </label>
        );
      })}
      <p style={{ fontSize: 11, color: colors.muted, margin: "0 2px", lineHeight: 1.4 }}>
        Tu changes d'avis quand tu veux : lien dans chaque email, « STOP » en réponse à un message.{" "}
        <a href="/confidentialite" target="_blank" rel="noreferrer" style={{ color: colors.muted }}>Confidentialité</a>
      </p>
    </fieldset>
  );
}
