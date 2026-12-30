import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { colors, fonts } from "../lib/theme";
import { aperoCall } from "../lib/aperoApi";
import { APERO, euro } from "../lib/aperoLatteria";

// En bas de l'accueil, après nos soirées. Invisible tant que les réservations sont fermées.
export default function AperoTile() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => { aperoCall("apero-info").then((i) => setOpen(!!i.open)).catch(() => {}); }, []);
  if (!open) return null;
  return (
    <button type="button" onClick={() => navigate("/apero-latteria")} style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderRadius: 20, padding: 18, marginBottom: 16, cursor: "pointer", fontFamily: fonts.body, background: colors.orange, color: "#fff" }}>
      <strong style={{ display: "block", fontFamily: fonts.display, fontSize: 22, lineHeight: 1.15, marginBottom: 6 }}>Un apéro à La Latteria, le soir que tu veux</strong>
      <span style={{ display: "block", fontSize: 14, lineHeight: 1.4 }}>{euro(APERO.price)} par personne, le jeudi ou le vendredi. Voucher valable un an.</span>
    </button>
  );
}
