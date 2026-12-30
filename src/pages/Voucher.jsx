import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { NAV_HEIGHT } from "../components/BottomNav.jsx";
import { colors, fonts } from "../lib/theme";
import { aperoCall } from "../lib/aperoApi";
import { APERO, CAN_CANCEL, euro, persons, voucherPayment } from "../lib/aperoLatteria";
import VoucherCard from "../components/VoucherCard.jsx";

const button = (primary) => ({ display: "block", width: "100%", boxSizing: "border-box", textAlign: "center", textDecoration: "none", background: primary ? colors.navy : "#fff", color: primary ? "#fff" : colors.navy, border: `2px solid ${colors.navy}`, borderRadius: 14, padding: 13, fontWeight: 700, fontSize: 15, cursor: "pointer", marginTop: 10, fontFamily: "inherit" });

// Le voucher d'un apéro. Avec ?lieu=… (lien reçu par La Latteria) : confirmer le paiement et l'arrivée.
export default function Voucher() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const key = params.get("lieu") || undefined;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [arrived, setArrived] = useState(null);

  async function run(action, extra) {
    setBusy(true);
    setError("");
    try {
      setData(await aperoCall(action, { id, key, ...extra }));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  useEffect(() => { run("voucher-get"); }, [id, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = data?.voucher;
  const state = v && voucherPayment(v).state;
  async function share() {
    const url = window.location.href;
    const text = `Ciao ${v.recipient_name} ! Je t'offre un apéro à ${APERO.venueName}. Ton voucher est ici :`;
    if (navigator.share) {
      try { await navigator.share({ title: "Un apéro pour toi", text, url }); } catch {}
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener");
    }
  }
  const count = arrived ?? v?.arrived_people ?? v?.people;
  return (
    <div style={{ background: "#fff", minHeight: "100vh", boxSizing: "border-box", marginBottom: `calc(-${NAV_HEIGHT}px - env(safe-area-inset-bottom))`, padding: `20px 16px calc(${40 + NAV_HEIGHT}px + env(safe-area-inset-bottom))` }}>
      {error && <p role="alert" style={{ color: colors.red }}>{error}</p>}
      {!v && !error && <p style={{ color: colors.muted }}>Chargement…</p>}
      {v?.gift && v.message && <p style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 1.4, margin: "0 0 16px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{v.message}</p>}
      {v && <VoucherCard v={v} />}
      {v && data.venue && !v.cancelled_at && (
        <section style={{ marginTop: 20 }}>
          <h2 style={{ fontFamily: fonts.display, fontSize: 19, margin: "0 0 4px" }}>Pour La Latteria</h2>
          <p style={{ margin: 0, fontSize: 14 }}>Mobile {v.gift ? "de l'acheteur" : "du client"} : <a href={`tel:${v.phone}`} style={{ color: colors.navy }}>{v.phone}</a></p>
          <button type="button" disabled={busy} style={button(!v.paid_at)} onClick={() => run("voucher-confirm", { paid: !v.paid_at })}>
            {v.paid_at ? "Annuler la confirmation du paiement" : `J'ai reçu ${euro(voucherPayment(v).total)}`}
          </button>
          <label style={{ display: "block", fontWeight: 700, fontSize: 14, marginTop: 18 }}>
            Personnes venues
            <select value={count} onChange={(e) => setArrived(Number(e.target.value))} style={{ display: "block", width: "100%", marginTop: 5, padding: 12, fontSize: 16, borderRadius: 12, border: "1px solid #C5CED6", background: "#fff", color: colors.navy, fontFamily: "inherit" }}>
              {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>{persons(i + 1)}</option>)}
            </select>
          </label>
          <button type="button" disabled={busy || state === "gift"} style={{ ...button(!v.arrived_at), opacity: state === "gift" ? 0.5 : 1 }} onClick={() => run("voucher-confirm", { arrived: count })}>
            {v.arrived_at ? "Corriger le nombre" : "Confirmer l'arrivée"}
          </button>
          {v.arrived_at && <button type="button" disabled={busy} style={button(false)} onClick={() => run("voucher-confirm", { arrived: null })}>Annuler l'arrivée</button>}
          {v.arrived_at && <p role="status" style={{ fontSize: 14 }}>Enregistré : {persons(v.arrived_people)} venue{v.arrived_people > 1 ? "s" : ""}.</p>}
        </section>
      )}
      {v && !data.venue && !v.cancelled_at && (
        <>
          {data.payLink && <a href={data.payLink} style={button(true)}>Payer {euro(voucherPayment(v).total)} à La Latteria</a>}
          {data.payLink && <p style={{ fontSize: 14, lineHeight: 1.5 }}>Indique le numéro {v.number} au moment du paiement, pour que La Latteria le retrouve.</p>}
          {state === "gift" && <p style={{ fontSize: 14, lineHeight: 1.5 }}>Dès que La Latteria confirme le paiement, tu reçois un email et tu peux envoyer ce cadeau.</p>}
          {v.gift && state === "paid" && <button type="button" style={button(true)} onClick={share}>Envoyer ce cadeau à {v.recipient_name}</button>}
          {["due", "link", "paid"].includes(state) && <p style={{ fontSize: 14, lineHeight: 1.5 }}>Viens le jeudi ou le vendredi de ton choix et montre ce voucher à ton arrivée. La Latteria l'a reçu aussi.</p>}
          {CAN_CANCEL.includes(state) && (
            <button type="button" disabled={busy} style={button(false)} onClick={() => window.confirm(`Annuler le voucher ${v.number} ?`) && run("voucher-cancel")}>{v.gift ? "Annuler ce cadeau" : "Annuler mon voucher"}</button>
          )}
        </>
      )}
    </div>
  );
}
