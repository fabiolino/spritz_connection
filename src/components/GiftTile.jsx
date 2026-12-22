import React from "react";
import { useNavigate } from "react-router-dom";
import { colors, fonts } from "../lib/theme";
import { GIFT_FORMULAS, GIFT_NAME, GIFT_VALIDITY_MONTHS } from "../lib/giftCatalog";

// Encadré « Offrir une soirée » de l'accueil, au format des soirées
const FROM_PRICE = Math.min(...GIFT_FORMULAS.map((f) => f.unit));

export default function GiftTile() {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate("/cadeau")}
      style={{
        display: "flex",
        width: "100%",
        padding: 0,
        border: "none",
        borderRadius: 20,
        overflow: "hidden",
        marginBottom: 16,
        cursor: "pointer",
        textAlign: "left",
        fontFamily: fonts.body,
        background: colors.gold,
        color: colors.navy,
        boxShadow: "0 8px 18px rgba(6,43,73,0.18)"
      }}
    >
      <span
        aria-hidden="true"
        style={{ flex: "0 0 42%", maxWidth: 130, minHeight: 206, background: "url(/cadeaux/accueil.jpg) center / cover" }}
      />
      <span style={{ flex: 1, minWidth: 0, padding: "16px 14px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <i style={{ display: "block", width: 34, height: 5, background: colors.red, borderRadius: 99, transform: "rotate(-6deg)", marginBottom: 9 }} />
        <strong style={{ fontFamily: fonts.display, fontSize: 21, lineHeight: 1.1, marginBottom: 6 }}>Offrir une soirée</strong>
        <span style={{ fontSize: 12.5, lineHeight: 1.4, marginBottom: 12 }}>
          {GIFT_NAME}, le bon cadeau dès {FROM_PRICE} €. Valable {GIFT_VALIDITY_MONTHS === 12 ? "1 an" : `${GIFT_VALIDITY_MONTHS} mois`}.
        </span>
        <span style={{ alignSelf: "flex-start", background: colors.navy, color: "#FFFAF0", borderRadius: 99, padding: "8px 14px", fontSize: 12.5, fontWeight: 700 }}>
          🎁 Je l'offre
        </span>
      </span>
    </button>
  );
}
