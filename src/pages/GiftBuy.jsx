import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, Lock } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { colors, fonts } from "../lib/theme";
import { GIFT_AMORE, giftDesign, GIFT_DESIGNS, GIFT_FORMULAS, GIFT_NAME, giftProduct, giftValidity } from "../lib/giftCatalog";

const euro = (n) => n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
const input = { width: "100%", boxSizing: "border-box", border: `1px solid ${colors.border}`, borderRadius: 12, padding: "11px 12px", fontSize: 16, fontFamily: "inherit", color: colors.ink, background: "#fff", marginTop: 5 };
const label = { display: "block", fontSize: 13, fontWeight: 700, marginBottom: 12 };
const h2 = { fontFamily: fonts.display, fontSize: 18, color: colors.navy, margin: "24px 0 10px" };
const choice = (on) => ({
  border: `2px solid ${on ? colors.orange : colors.border}`,
  background: on ? "rgba(240,90,25,0.08)" : colors.surface,
  borderRadius: 14,
  color: colors.ink,
  fontFamily: "inherit",
  cursor: "pointer"
});

export default function GiftBuy() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [params] = useSearchParams();
  const amore = params.get("edition") === "amore";
  const closed = amore && !GIFT_AMORE.open;
  const [chosenDesign, setDesign] = useState(GIFT_DESIGNS[0].id);
  const design = amore ? "amore" : chosenDesign;
  const [people, setPeople] = useState(2);
  const [chosenFormula, setFormula] = useState(GIFT_FORMULAS[0].id);
  const formula = amore ? GIFT_AMORE.id : chosenFormula;
  const [form, setForm] = useState({ buyerName: "", buyerEmail: "", recipientName: "", message: "" });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (user) setForm((f) => ({ ...f, buyerName: f.buyerName || profile?.name || "", buyerEmail: f.buyerEmail || user.email || "" }));
  }, [user, profile]);

  const product = giftProduct(formula, people);

  async function pay(e) {
    e.preventDefault();
    if (!accepted) return setError("Coche la case des conditions pour continuer.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/create-sumup-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "gift-buy", design, formula, people, accepted, ...form })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Le paiement n'a pas pu démarrer.");
      window.location.href = data.url;
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={pay} style={{ padding: "0 20px 40px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "18px 0 12px" }}>
        <button type="button" aria-label="Retour" onClick={() => navigate("/")} style={{ background: "none", border: "none", color: colors.ink, cursor: "pointer" }}>
          <ChevronLeft size={22} />
        </button>
        <h1 style={{ fontFamily: fonts.display, fontSize: 24, margin: 0, color: colors.navy }}>{GIFT_NAME}<span style={{ display: "block", fontFamily: fonts.body, fontSize: 13.5, fontWeight: 600, color: colors.muted, marginTop: 2 }}>Bon cadeau</span></h1>
      </div>
      <img src={giftDesign(design).src} alt={`${GIFT_NAME}, bon cadeau`} style={{ display: "block", width: "100%", borderRadius: 18 }} />
      {!amore && <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
        {GIFT_DESIGNS.map((d) => (
          <button key={d.id} type="button" aria-pressed={design === d.id} onClick={() => setDesign(d.id)} style={{ ...choice(design === d.id), flex: 1, padding: 10, fontSize: 13.5, fontWeight: 700 }}>
            {d.label}
          </button>
        ))}
      </div>}
      <p style={{ fontSize: 14.5, lineHeight: 1.55, margin: "16px 0 0" }}>
        {amore
          ? "Offre une tournée de l'amour à l'italienne : on se promène d'un lieu à l'autre, un verre à chaque étape, et on s'arrête dîner où l'on veut."
          : "Offre une soirée italienne à Paris. La personne choisit sa date quand elle veut, pendant 12 mois."}
      </p>

      <h2 style={h2}>Pour combien de personnes ?</h2>
      <div style={{ display: "flex", gap: 10 }}>
        {[[2, "Pour deux"], [1, "Pour une personne"]].map(([n, l]) => (
          <button key={n} type="button" aria-pressed={people === n} onClick={() => setPeople(n)} style={{ ...choice(people === n), flex: 1, padding: 12, fontSize: 14, fontWeight: 700 }}>{l}</button>
        ))}
      </div>

      <h2 style={h2}>Quelle valeur ?</h2>
      {(amore ? [GIFT_AMORE] : GIFT_FORMULAS).map((f) => (
        <button key={f.id} type="button" aria-pressed={formula === f.id} onClick={() => setFormula(f.id)} style={{ ...choice(formula === f.id), display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", gap: 12, textAlign: "left", padding: "12px 14px", marginBottom: 8 }}>
          <span>
            <strong style={{ display: "block", fontSize: 14.5 }}>{f.label}</strong>
            <span style={{ fontSize: 12.5, color: colors.muted, lineHeight: 1.4 }}>{f.detail}{people === 2 && !amore ? ", par personne" : ""}</span>
          </span>
          <strong style={{ color: colors.orangeDark, whiteSpace: "nowrap" }}>{euro(f.unit * people)}</strong>
        </button>
      ))}

      <h2 style={h2}>Le cadeau</h2>
      <label style={label}>Prénom de la personne (facultatif)
        <input style={input} value={form.recipientName} onChange={set("recipientName")} maxLength={80} autoComplete="off" />
      </label>
      <label style={label}>Ton message (facultatif)
        <textarea style={{ ...input, resize: "vertical" }} rows={3} value={form.message} onChange={set("message")} maxLength={300} />
      </label>

      <h2 style={h2}>Tes coordonnées</h2>
      <label style={label}>Prénom et nom
        <input style={input} value={form.buyerName} onChange={set("buyerName")} required maxLength={80} autoComplete="name" />
      </label>
      <label style={label}>Email, pour recevoir le cadeau
        <input style={input} type="email" value={form.buyerEmail} onChange={set("buyerEmail")} required maxLength={120} autoComplete="email" />
      </label>

      <ul style={{ fontSize: 13, lineHeight: 1.55, color: colors.muted, paddingLeft: 18, margin: "8px 0 14px" }}>
        <li>{giftValidity(design)}, selon les places disponibles.</li>
        {!amore && <li>Pour une seule soirée payante. Plus chère : la différence se paie en ligne. Moins chère : le reste n'est pas rendu.</li>}
        <li>14 jours pour changer d'avis tant que le cadeau n'est pas utilisé.</li>
      </ul>
      <label style={{ display: "flex", gap: 10, fontSize: 13.5, lineHeight: 1.45, marginBottom: 14 }}>
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0, accentColor: colors.orange }} />
        <span>J'accepte les <Link to="/conditions#cadeau" target="_blank" style={{ color: colors.orangeDark }}>conditions des bons cadeaux</Link>.</span>
      </label>
      {error && <p role="alert" style={{ color: colors.red, fontSize: 13.5 }}>{error}</p>}
      <button type="submit" disabled={busy || closed} style={{ width: "100%", background: colors.orange, color: "#fff", border: "none", borderRadius: 14, padding: 15, fontWeight: 700, fontSize: 16, cursor: "pointer", opacity: closed ? 0.55 : 1 }}>
        <Lock size={15} style={{ verticalAlign: -2 }} /> {closed ? "Bientôt en vente" : busy ? "Un instant…" : `Payer ${euro(product.value)}`}
      </button>
    </form>
  );
}
