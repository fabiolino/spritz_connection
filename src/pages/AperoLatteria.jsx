import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { NAV_HEIGHT } from "../components/BottomNav.jsx";
import { colors, fonts } from "../lib/theme";
import { aperoCall } from "../lib/aperoApi";
import { APERO, euro, persons } from "../lib/aperoLatteria";

const field = { display: "block", width: "100%", boxSizing: "border-box", border: "1px solid #C5CED6", borderRadius: 12, padding: 12, fontSize: 16, fontFamily: "inherit", color: colors.navy, background: "#fff", marginTop: 5 };
const label = { display: "block", fontSize: 14, fontWeight: 700, marginBottom: 14 };

// Prendre un voucher libre pour un apéro de La Latteria
export default function AperoLatteria() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [info, setInfo] = useState(null);
  const [form, setForm] = useState({ people: 1, payMethod: "place", gift: false, recipientName: "", message: "", guestName: "", guestEmail: "", guestPhone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    aperoCall("apero-info").then(setInfo).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (user) setForm((f) => ({ ...f, guestName: f.guestName || profile?.name || "", guestEmail: f.guestEmail || user.email || "" }));
  }, [user, profile]);

  async function book(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { id } = await aperoCall("apero-book", { ...form, people: Number(form.people) });
      navigate(`/voucher/${id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div style={{ background: "#fff", color: colors.navy, minHeight: "100vh", boxSizing: "border-box", marginBottom: `calc(-${NAV_HEIGHT}px - env(safe-area-inset-bottom))`, padding: `16px 16px calc(${40 + NAV_HEIGHT}px + env(safe-area-inset-bottom))` }}>
      <button type="button" onClick={() => navigate("/")} aria-label="Retour aux soirées" style={{ background: "none", border: "none", padding: 6, marginLeft: -6, color: colors.navy, cursor: "pointer" }}><ChevronLeft size={24} /></button>
      <h1 style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 1.15, margin: "4px 0 8px" }}>Un apéro à La Latteria, le soir que tu veux</h1>
      <p style={{ fontSize: 15, lineHeight: 1.5, margin: "0 0 4px" }}>{APERO.content}. Tous les jeudis et vendredis, {APERO.hours}. <strong>{euro(APERO.price)} par personne</strong>, à régler à La Latteria. Ton voucher est valable un an : tu viens sans choisir de date.</p>
      <p style={{ fontSize: 14, color: colors.muted, margin: "0 0 20px" }}>{APERO.address}</p>

      {error && <p role="alert" style={{ color: colors.red }}>{error}</p>}
      {!info && !error && <p style={{ color: colors.muted }}>Chargement…</p>}
      {info && !info.open && <p>Les réservations ne sont pas encore ouvertes.</p>}
      {info?.open && (
        <form onSubmit={book}>
          {info.byLink && (
            <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, fontWeight: 700, marginBottom: 14 }}>
              <input type="checkbox" checked={form.gift} onChange={(e) => setForm((f) => ({ ...f, gift: e.target.checked }))} style={{ width: 22, height: 22, accentColor: colors.orange }} />
              C'est pour offrir
            </label>
          )}
          {form.gift && (
            <>
              <label style={label}>À qui l'offres-tu ?<input required maxLength={80} value={form.recipientName} onChange={set("recipientName")} style={field} /></label>
              <label style={label}>Un petit mot (facultatif)<textarea rows={3} maxLength={300} value={form.message} onChange={set("message")} style={{ ...field, resize: "vertical" }} /></label>
            </>
          )}
          <label style={label}>{form.gift ? "Pour combien de personnes ?" : "Combien êtes-vous, toi compris ?"}
            <select value={form.people} onChange={set("people")} style={field}>
              {Array.from({ length: APERO.maxPeople }, (_, i) => <option key={i} value={i + 1}>{persons(i + 1)}, {euro(APERO.price * (i + 1))}</option>)}
            </select>
          </label>
          {info.byLink && !form.gift && (
            <label style={label}>Comment veux-tu payer La Latteria ?
              <select value={form.payMethod} onChange={set("payMethod")} style={field}>
                <option value="place">Sur place</option>
                <option value="lien">En ligne, avec le lien de La Latteria</option>
              </select>
            </label>
          )}
          <label style={label}>{form.gift ? "Ton prénom et ton nom" : "Prénom et nom"}<input required autoComplete="name" value={form.guestName} onChange={set("guestName")} style={field} /></label>
          <label style={label}>Email<input required type="email" autoComplete="email" value={form.guestEmail} onChange={set("guestEmail")} style={field} /></label>
          <label style={label}>Mobile<input required type="tel" autoComplete="tel" value={form.guestPhone} onChange={set("guestPhone")} style={field} /></label>
          <p style={{ fontSize: 13.5, lineHeight: 1.5, color: colors.muted }}>{form.gift && "Un cadeau se paie d'avance, avec le lien de La Latteria. Il devient valable quand elle confirme ton paiement. "}Ton voucher t'est envoyé par email, et à La Latteria avec ton nom et ton mobile. Tu peux l'annuler tant qu'il n'est ni payé ni utilisé.</p>
          <button disabled={busy} style={{ width: "100%", background: colors.orange, color: "#fff", border: "none", borderRadius: 14, padding: 15, fontWeight: 700, fontSize: 16, cursor: "pointer", fontFamily: "inherit" }}>
            {busy ? "Un instant…" : `${form.gift ? "Offrir" : "Prendre"} un voucher pour ${persons(Number(form.people))}`}
          </button>
        </form>
      )}
    </div>
  );
}
