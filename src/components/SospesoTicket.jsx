import React, { useState } from "react";
import { colors, fonts } from "../lib/theme";
import { SOSPESO_MESSAGE_MAX } from "../lib/sospeso";
import { sospesoCall } from "../lib/useSospeso";

const btn = (bg, fg, border) => ({ width: "100%", background: bg, color: fg, border: `2px solid ${border || bg}`, borderRadius: 14, padding: 12, fontWeight: 700, fontSize: 14.5, fontFamily: "inherit", cursor: "pointer", marginTop: 10 });

// Sur le billet d'une place offerte : le mot reçu, le merci, et rendre la place
export default function SospesoTicket({ ticket, onReturned }) {
  const { message, signature, thanked } = ticket.sospeso;
  const [sent, setSent] = useState(thanked);
  const [writing, setWriting] = useState(false);
  const [thanks, setThanks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const upcoming = ticket.event && new Date(ticket.event.event_date) > new Date() && !ticket.checkedInAt;

  async function run(action, body, done) {
    setBusy(true);
    setError("");
    try {
      await sospesoCall(action, { registrationId: ticket.id, ...body });
      done();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  return (
    <div style={{ marginTop: 14 }}>
      {(message || signature) && (
        <div style={{ background: colors.gold, color: colors.navy, borderRadius: 18, padding: 16 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>Un mot de la personne qui t'invite</div>
          {message && <p style={{ fontFamily: fonts.display, fontSize: 19, fontWeight: 600, lineHeight: 1.3, margin: "8px 0 0", overflowWrap: "anywhere" }}>{message}</p>}
          {signature && <p style={{ fontSize: 14, fontWeight: 700, margin: "8px 0 0" }}>{signature}</p>}
        </div>
      )}
      {sent ? (
        <p style={{ fontSize: 13.5, textAlign: "center", margin: "14px 0 0" }}>Ton merci est bien parti. On le relit, puis on le transmet.</p>
      ) : writing ? (
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13, fontWeight: 700 }}>Ton merci
            <textarea rows={2} maxLength={SOSPESO_MESSAGE_MAX} value={thanks} onChange={(e) => setThanks(e.target.value)} style={{ width: "100%", boxSizing: "border-box", border: "1px solid #C9D2DA", borderRadius: 12, padding: "11px 12px", fontSize: 16, fontFamily: "inherit", marginTop: 5 }} />
          </label>
          <button type="button" disabled={busy || !thanks.trim()} onClick={() => run("thank", { thanks }, () => setSent(true))} style={btn(colors.navy, "#fff")}>Envoyer</button>
        </div>
      ) : (
        <button type="button" onClick={() => setWriting(true)} style={btn(colors.navy, "#fff")}>Lui dire merci</button>
      )}
      {upcoming && (
        <button type="button" disabled={busy} style={btn("#fff", colors.navy, colors.navy)} onClick={() => window.confirm("Rendre ta place ? Une autre personne pourra la prendre.") && run("return", {}, onReturned)}>
          Rendre la place
        </button>
      )}
      {error && <p role="alert" style={{ color: colors.red, fontSize: 13 }}>{error}</p>}
    </div>
  );
}
