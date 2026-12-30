import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { colors, fonts } from "../lib/theme";
import { aperoCall } from "../lib/aperoApi";
import { APERO, euro } from "../lib/aperoLatteria";

// En bas de l'accueil, après nos soirées. Invisible tant que les réservations sont fermées.
export default function AperoTile() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => { aperoCall("apero-info").then((i) => setOpen(!!i.open && i.days.length > 0)).catch(() => {}); }, []);
  if (!open) return null;
  return (
    <button type="button" onClick={() => navigate("/apero-latteria")} style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderRadius: 20, padding: 18, marginBottom: 16, cursor: "pointer", fontFamily: fonts.body, background: colors.orange, color: "#fff" }}>
      <strong style={{ display: "block", fontFamily: fonts.display, fontSize: 22, lineHeight: 1.15, marginBottom: 6 }}>Les autres soirs, l'apéro continue à La Latteria</strong>
      <span style={{ display: "block", fontSize: 14, lineHeight: 1.4 }}>Le jeudi et le vendredi, {euro(APERO.price)} par personne. Réserve ton voucher.</span>
    </button>
  );
}
