import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { colors, fonts } from "../lib/theme";
import { GIFT_NAME, giftDesign, giftValidity } from "../lib/giftCatalog";
import { giftPdf, saveGiftPdf } from "../lib/giftPrint";
import { rememberGiftCode } from "../components/GiftCodeField.jsx";

const euro = (n) => n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";

export default function GiftCard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [card, setCard] = useState(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [pdf, setPdf] = useState(null);

  // Page à imprimer préparée d'avance : le partage sur téléphone doit suivre le toucher sans attendre
  useEffect(() => {
    if (!card?.paid || card.problem) return;
    let gone = false;
    giftPdf(card, window.location.href).then((f) => !gone && setPdf(f)).catch((e) => console.error("PDF du bon cadeau :", e));
    return () => { gone = true; };
  }, [card]);

  // Au retour de SumUp, la confirmation peut prendre quelques secondes
  useEffect(() => {
    let timer;
    let gone = false;
    (async () => {
      try {
        const res = await fetch("/api/create-sumup-checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "gift-get", id })
        });
        const data = await res.json().catch(() => ({}));
        if (gone) return;
        if (!res.ok) return setError(data.error || "Impossible d'afficher ce cadeau.");
        setCard(data.card);
        if (!data.card.paid && tries < 6) timer = setTimeout(() => setTries((t) => t + 1), 3000);
      } catch {
        if (!gone) setError("Connexion impossible. Réessaie dans un instant.");
      }
    })();
    return () => { gone = true; clearTimeout(timer); };
  }, [id, tries]);

  const button = (primary) => ({ width: "100%", background: primary ? colors.orange : "none", color: primary ? "#fff" : colors.orangeDark, border: `2px solid ${colors.orange}`, borderRadius: 14, padding: 13, fontWeight: 700, fontSize: 15, cursor: "pointer", marginTop: 10, fontFamily: "inherit" });
  const wrap = { padding: "20px 20px 40px" };

  if (error) return <div style={wrap}><p role="alert">{error}</p><button style={button(false)} onClick={() => navigate("/")}>Voir les soirées</button></div>;
  if (!card) return <div style={wrap}><p style={{ color: colors.muted }}>Chargement…</p></div>;
  if (!card.paid) {
    return (
      <div style={wrap}>
        <h1 style={{ fontFamily: fonts.display, fontSize: 23, color: colors.navy }}>{tries < 6 ? "On vérifie ton paiement…" : "Paiement non confirmé"}</h1>
        <p style={{ lineHeight: 1.55 }}>{tries < 6 ? "Quelques secondes suffisent en général." : "Si tu as payé, le cadeau arrivera par email dès la confirmation de SumUp. Sinon, tu peux recommencer."}</p>
        {tries >= 6 && <button style={button(true)} onClick={() => navigate("/cadeau")}>Recommencer</button>}
      </div>
    );
  }

  async function share() {
    const url = window.location.href;
    const text = `Ciao${card.recipient ? " " + card.recipient : ""} ! 🎁 Je t'offre une soirée Spritz Connection. Ton cadeau est ici :`;
    if (navigator.share) {
      try { await navigator.share({ title: GIFT_NAME, text, url }); } catch {}
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener");
    }
  }

  return (
    <div style={wrap}>
      <div style={{ background: colors.surface, borderRadius: 20, overflow: "hidden", boxShadow: "0 8px 24px rgba(6,43,73,0.16)" }}>
        <img src={giftDesign(card.design).src} alt={`${GIFT_NAME}, bon cadeau`} style={{ display: "block", width: "100%" }} />
        <div style={{ padding: "18px 20px 22px", textAlign: "center" }}>
          <h1 style={{ fontFamily: fonts.display, fontSize: 22, color: colors.navy, margin: "0 0 6px" }}>
            {card.recipient ? `Pour ${card.recipient}` : "Une soirée italienne t'attend"}
          </h1>
          {card.design === "amore"
            ? <p style={{ margin: "0 0 10px", color: "#C62A1E", fontSize: 26, lineHeight: 1.1, fontFamily: "'Caveat Brush', cursive" }}>con amore, {card.from}</p>
            : <p style={{ margin: "0 0 10px", color: colors.muted, fontSize: 14 }}>De la part de {card.from}</p>}
          {card.message && <p style={{ fontSize: 15.5, lineHeight: 1.5, margin: "0 0 14px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>« {card.message} »</p>}
          <div style={{ border: `2px dashed ${colors.border}`, borderRadius: 14, padding: 14 }}>
            <strong style={{ fontSize: 14.5 }}>{card.label}</strong>
            <div style={{ fontFamily: "Menlo, Consolas, monospace", fontSize: 21, fontWeight: 700, margin: "8px 0", textDecoration: card.problem ? "line-through" : "none" }}>{card.code}</div>
            <div style={{ fontSize: 13, color: colors.muted }}>
              Valeur {euro(card.value)} · acheté le {new Date(card.paidAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
              <br />
              {giftValidity(card.design)}
            </div>
          </div>
        </div>
      </div>
      {card.problem ? (
        <p role="status" style={{ textAlign: "center", fontWeight: 700, marginTop: 16 }}>{card.problem}</p>
      ) : (
        <>
          <button style={button(true)} onClick={() => { rememberGiftCode(card.code); navigate("/"); }}>Choisir ma soirée</button>
          <button style={button(false)} onClick={share}>Envoyer ce cadeau</button>
          <button style={{ ...button(false), opacity: pdf ? 1 : 0.55 }} disabled={!pdf} onClick={() => saveGiftPdf(pdf)}>Imprimer le bon cadeau</button>
          <p style={{ fontSize: 12.5, lineHeight: 1.45, color: colors.muted, margin: "8px 0 0", textAlign: "center" }}>Une feuille A4, en couleur, à plier en deux.</p>
          <p style={{ fontSize: 13, lineHeight: 1.5, color: colors.muted, marginTop: 14 }}>
            {card.design === "amore"
              ? "Réserve la soirée du 14 février : le code se remplit tout seul à l'inscription. Selon les places disponibles."
              : "Choisis une soirée payante : le code se remplit tout seul à l'inscription. Valable pour une seule soirée, selon les places disponibles."}
          </p>
        </>
      )}
    </div>
  );
}
