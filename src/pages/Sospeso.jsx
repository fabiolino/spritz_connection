import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, Lock } from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import { colors, fonts } from "../lib/theme";
import { SOSPESO_DRINKS, SOSPESO_NAME, SOSPESO_PRICE, sospesoOffer } from "../lib/sospeso";
import { sospesoCall, useSospeso } from "../lib/useSospeso";
import { authHeaders } from "../lib/sumupClient";
import GroupForm, { emptyGroup, groupError, groupPayload } from "../components/GroupForm.jsx";
import SospesoField, { emptySospeso } from "../components/SospesoField.jsx";

const btn = (bg, fg, border) => ({ display: "block", width: "100%", boxSizing: "border-box", background: bg, color: fg, border: `2px solid ${border || bg}`, borderRadius: 14, padding: 14, fontWeight: 700, fontSize: 16, fontFamily: "inherit", cursor: "pointer", marginTop: 10, textAlign: "center" });
const input = { width: "100%", boxSizing: "border-box", border: "1px solid #C9D2DA", borderRadius: 12, padding: "11px 12px", fontSize: 16, fontFamily: "inherit", color: colors.ink, background: "#fff", marginTop: 5 };
const label = { display: "block", fontSize: 13, fontWeight: 700, marginBottom: 12 };
const check = { display: "flex", gap: 10, fontSize: 13.5, lineHeight: 1.45, margin: "14px 0" };
const box = { width: 20, height: 20, flexShrink: 0, accentColor: colors.orange };
const when = (d) => new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

// Lo Spritz Sospeso : /sospeso (voir, prendre, offrir) et /sospeso?merci=<paiement>
export default function Sospeso() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [params] = useSearchParams();
  const status = useSospeso();
  const paymentId = params.get("merci");
  const [step, setStep] = useState(paymentId ? "paid" : "home");
  const [paid, setPaid] = useState(null);
  const [group, setGroup] = useState(emptyGroup());
  const [coming, setComing] = useState(false);
  const [gift, setGift] = useState({ ...emptySospeso, count: 1 });
  const [giver, setGiver] = useState({ name: "", email: "" });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) setGiver((g) => ({ name: g.name || profile?.name || "", email: user.email || "" }));
  }, [user, profile]);

  // Retour de SumUp : la confirmation peut prendre quelques secondes
  useEffect(() => {
    if (!paymentId) return;
    let timer;
    let tries = 0;
    let on = true;
    const look = async () => {
      const r = await sospesoCall("paid", { id: paymentId }).catch(() => ({}));
      if (!on) return;
      if (r.paid || r.failed || ++tries >= 15) setPaid(r.paid ? "yes" : r.failed ? "no" : "late");
      else timer = setTimeout(look, 3000);
    };
    look();
    return () => { on = false; clearTimeout(timer); };
  }, [paymentId]);

  function go(next) {
    setError("");
    setStep(next);
    window.scrollTo(0, 0);
  }
  async function send(action, body, done) {
    setBusy(true);
    setError("");
    try {
      done(await sospesoCall(action, body, await authHeaders()));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  function take() {
    const problem = groupError(group, user) || (coming ? "" : "Coche la case pour confirmer que tu viens.");
    if (problem) return setError(problem);
    send("take", { ...groupPayload(group, user), coming, eventId: status.event.id }, (r) => navigate(`/ticket/${r.registrationId}`));
  }
  function buy() {
    if (!accepted) return setError("Coche la case des conditions pour continuer.");
    send("buy", { count: gift.count, message: gift.message, signature: gift.anonymous ? "" : gift.signature, giverName: giver.name, giverEmail: giver.email, accepted }, (r) => { window.location.href = r.url; });
  }

  const n = status?.available || 0;
  const event = status?.event;
  const alert = error && <p role="alert" style={{ color: colors.red, fontSize: 13.5 }}>{error}</p>;

  return (
    <div style={{ background: "#fff", minHeight: "100vh", padding: "0 20px 40px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "18px 0 14px" }}>
        <button type="button" aria-label="Retour" onClick={() => (step === "home" || step === "paid" ? navigate("/") : go("home"))} style={{ background: "none", border: "none", color: colors.ink, cursor: "pointer" }}>
          <ChevronLeft size={22} />
        </button>
        <h1 style={{ fontFamily: fonts.display, fontSize: 24, margin: 0, color: colors.navy }}>{SOSPESO_NAME}</h1>
      </div>

      {step === "paid" && (
        <div>
          <h2 style={{ fontFamily: fonts.display, fontSize: 28, color: colors.navy, margin: "10px 0" }}>
            {paid === "yes" ? "Grazie !" : paid === "no" ? "Le paiement n'a pas abouti" : paid === "late" ? "Paiement en cours de confirmation" : "Un instant…"}
          </h2>
          <p style={{ fontSize: 15, lineHeight: 1.5 }}>
            {paid === "yes" ? "Quelqu'un passera une belle soirée grâce à toi. Tu reçois une confirmation par email."
              : paid === "no" ? "Aucun montant n'a été débité. Tu peux réessayer."
              : paid === "late" ? "Si ton paiement est passé, tu recevras une confirmation par email dans quelques minutes."
              : "On vérifie ton paiement."}
          </p>
          {paid && <button type="button" onClick={() => navigate("/")} style={btn(colors.navy, "#fff")}>Voir les soirées</button>}
        </div>
      )}

      {step !== "paid" && !status && <p style={{ color: colors.muted }}>Chargement…</p>}
      {step !== "paid" && status && (!status.open || !event) && (
        <p style={{ fontSize: 15, lineHeight: 1.5 }}>Lo Spritz Sospeso n'est pas ouvert pour le moment. Reviens bientôt !</p>
      )}

      {status?.open && event && step === "home" && (
        <>
          <div role="img" aria-label="Deux verres de spritz" style={{ height: 230, borderRadius: 20, background: "url(/cadeaux/accueil.jpg) center 30% / cover" }} />
          <h2 style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 1.12, color: colors.navy, margin: "20px 0 8px" }}>{sospesoOffer(n)}</h2>
          {n > 0 && <p style={{ fontSize: 17, margin: "0 0 10px" }}>{n > 1 ? "L'une d'elles est peut-être pour toi." : "Elle est peut-être pour toi."}</p>}
          <p style={{ fontSize: 14, lineHeight: 1.5, color: colors.muted, margin: "0 0 14px" }}>
            Comme le café suspendu de Naples : quelqu'un paie, quelqu'un d'autre en profite.
          </p>
          {n > 0 && <button type="button" onClick={() => go("take")} style={btn(colors.navy, "#fff")}>Prendre une place</button>}
          <button type="button" onClick={() => go("give")} style={n > 0 ? btn("#fff", colors.navy, colors.navy) : btn(colors.orange, "#fff")}>{n > 0 ? "En offrir une" : "Offrir une place"}</button>
        </>
      )}

      {status?.open && event && step === "take" && (
        <>
          <h2 style={{ fontFamily: fonts.display, fontSize: 25, color: colors.navy, margin: "6px 0" }}>Une soirée t'attend</h2>
          <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: "0 0 14px" }}><strong>{event.title}</strong>, {when(event.event_date)}<br />{event.address}<br />{status.label}, déjà payés. {SOSPESO_DRINKS}</p>
          <div style={{ background: colors.navy, color: "#fff", borderRadius: 18, padding: 16, marginBottom: 16 }}>
            <strong style={{ fontSize: 16 }}>On ne te demande pas pourquoi.</strong>
            <p style={{ fontSize: 14, lineHeight: 1.45, margin: "6px 0 0" }}>Si tu peux payer ta place, laisse celle-ci à quelqu'un d'autre.</p>
          </div>
          <GroupForm group={group} onChange={setGroup} user={user} hideQuantity onLogin={() => navigate("/login")} />
          <label style={check}>
            <input type="checkbox" checked={coming} onChange={(e) => setComing(e.target.checked)} style={box} />
            <span>Je viens vraiment. Si j'ai un empêchement, je rends la place dans l'app.</span>
          </label>
          {alert}
          <button type="button" disabled={busy} onClick={take} style={btn(colors.orange, "#fff")}>{busy ? "Un instant…" : "Je prends la place"}</button>
        </>
      )}

      {status?.open && event && step === "give" && (
        <>
          <SospesoField value={gift} onChange={setGift} min={1} />
          <label style={label}>Prénom et nom
            <input style={input} value={giver.name} onChange={(e) => setGiver({ ...giver, name: e.target.value })} maxLength={80} autoComplete="name" />
          </label>
          <label style={label}>Email, pour la confirmation
            <input style={input} type="email" disabled={!!user} value={giver.email} onChange={(e) => setGiver({ ...giver, email: e.target.value })} maxLength={120} autoComplete="email" />
          </label>
          <p style={{ fontSize: 13, lineHeight: 1.5, color: colors.muted, margin: 0 }}>
            Ton nom n'est jamais montré à la personne invitée. Si personne ne prend la place, elle attend la soirée suivante. Tu peux être remboursé·e tant qu'elle n'est pas prise.
          </p>
          <label style={check}>
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} style={box} />
            <span>J'accepte les <Link to="/conditions#sospeso" target="_blank" style={{ color: colors.orangeDark }}>conditions de Lo Spritz Sospeso</Link>.</span>
          </label>
          {alert}
          <button type="button" disabled={busy} onClick={buy} style={btn(colors.orange, "#fff")}><Lock size={15} style={{ verticalAlign: -2 }} /> {busy ? "Un instant…" : `Payer ${gift.count * SOSPESO_PRICE} €`}</button>
        </>
      )}
    </div>
  );
}
