import React from "react";
import { colors, fonts } from "../lib/theme";
import { APERO, SHOWS_AMOUNT, dayLabel, persons, voucherHolder, voucherPayment } from "../lib/aperoLatteria";

const TONE = { due: [colors.orange, "#fff"], link: [colors.gold, colors.navy], gift: [colors.gold, colors.navy], paid: ["#1E7A46", "#fff"], cancelled: [colors.muted, "#fff"], used: [colors.muted, "#fff"], expired: [colors.muted, "#fff"] };

// Le voucher, identique à celui des emails (voucherHtml dans api/_aperos.js)
export default function VoucherCard({ v }) {
  const pay = voucherPayment(v);
  const [bg, fg] = TONE[pay.state];
  return (
    <div style={{ border: `2px solid ${colors.orange}`, borderRadius: 18, overflow: "hidden", background: "#fff", color: colors.navy }}>
      <div style={{ background: colors.orange, color: "#fff", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px" }}>
        <img src="/logo-rond.png" width="72" height="72" alt="Spritz Connection" style={{ display: "block" }} />
        <div style={{ fontSize: 14, lineHeight: 1.35 }}>
          Voucher Spritz Connection<br />
          <strong style={{ fontSize: 22, whiteSpace: "nowrap" }}>{v.number}</strong>
        </div>
      </div>
      <div style={{ padding: "18px 18px 4px", fontSize: 15, lineHeight: 1.5 }}>
        <h1 style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 1.15, margin: "0 0 8px" }}>Pour {persons(v.people)}</h1>
        <strong style={{ overflowWrap: "anywhere" }}>{voucherHolder(v)}</strong>
        <div>Apéro à {APERO.venueName}, {APERO.when}, {APERO.hours}</div>
        <div><strong>Valable jusqu'au {dayLabel(v.expires_on)}</strong>, en une seule fois</div>
        <div style={{ color: colors.muted, fontSize: 13.5, marginTop: 4 }}>{APERO.address}<br />{APERO.content}, par personne</div>
      </div>
      <div role="status" style={{ margin: "14px 18px 18px", background: bg, color: fg, borderRadius: 12, padding: "14px 16px" }}>
        <strong style={{ display: "block", fontSize: 19, lineHeight: 1.25 }}>{pay.title}</strong>
        <span style={{ display: "block", fontSize: 14, lineHeight: 1.45, marginTop: 3 }}>{SHOWS_AMOUNT.includes(pay.state) && `${pay.detail}. `}{pay.note}</span>
      </div>
    </div>
  );
}
