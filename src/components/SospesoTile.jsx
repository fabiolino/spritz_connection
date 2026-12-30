import React from "react";
import { useNavigate } from "react-router-dom";
import { colors, fonts } from "../lib/theme";
import { SOSPESO_NAME, sospesoOffer } from "../lib/sospeso";
import { useSospeso } from "../lib/useSospeso";

// Encadré de l'accueil, visible seulement quand la fonction est ouverte
export default function SospesoTile() {
  const navigate = useNavigate();
  const status = useSospeso();
  if (!status?.open || !status.event) return null;
  const n = status.available;
  return (
    <button type="button" onClick={() => navigate("/sospeso")} style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderRadius: 20, padding: "18px 18px 16px", marginBottom: 16, cursor: "pointer", fontFamily: fonts.body, background: colors.navy, color: "#fff", boxShadow: "0 8px 18px rgba(6,43,73,0.18)" }}>
      <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: colors.gold }}>{SOSPESO_NAME}</span>
      <strong style={{ display: "block", fontFamily: fonts.display, fontSize: 23, lineHeight: 1.15, margin: "6px 0" }}>{n ? sospesoOffer(n) : "Offre une soirée à un inconnu."}</strong>
      <span style={{ display: "block", fontSize: 13.5, lineHeight: 1.4, marginBottom: 12 }}>
        {n > 1 ? "L'une d'elles est peut-être pour toi." : n === 1 ? "Elle est peut-être pour toi." : "Comme le café suspendu de Naples."}
      </span>
      <span style={{ display: "inline-block", background: colors.orange, borderRadius: 99, padding: "8px 14px", fontSize: 12.5, fontWeight: 700 }}>{n ? "Voir" : "Offrir une place"}</span>
    </button>
  );
}
