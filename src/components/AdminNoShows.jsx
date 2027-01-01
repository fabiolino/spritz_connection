import React, { useCallback, useEffect, useState } from "react";
import { UserX, Copy, Phone, Mail, MessageCircle, RefreshCw } from "lucide-react";
import { colors } from "../lib/theme";
import { eveningDay, noShowLine, noShowMessage, paymentLabel, plural, whatsappNumber } from "../lib/noShow";

const box = { background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 12, padding: 12, marginBottom: 14 };
const pill = {
  display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, fontWeight: 700, borderRadius: 20, padding: "5px 10px",
  border: `1px solid ${colors.border}`, background: "none", color: colors.navy, textDecoration: "none", cursor: "pointer"
};
const small = { fontSize: 12, color: colors.muted, lineHeight: 1.45 };

// Admin : qui était inscrit et n'a pas été contrôlé à l'entrée. Aucun message ne part tout seul.
export default function AdminNoShows({ event, adminSecret }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(null);
  const [showPresent, setShowPresent] = useState(false);
  const eventId = event?.id;

  const call = useCallback(async (body) => {
    const res = await fetch("/api/manage-guests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminSecret, ...body })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Impossible de charger la liste");
    return json;
  }, [adminSecret]);

  const load = useCallback(async () => {
    if (!eventId) return;
    setError("");
    try {
      setData(await call({ action: "no-shows", eventId }));
    } catch (err) {
      setError(err.message);
    }
  }, [call, eventId]);

  useEffect(() => { load(); }, [load]);

  async function setArrived(p, arrived) {
    setBusy(p.id);
    setNotice("");
    try {
      await call({ action: "set-arrival", registrationId: p.id, arrived });
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(null);
  }

  if (!event || (!data && !error) || data?.phase === "avant") return null;

  const sure = data?.control === "ok";
  const heading = sure ? `No-shows (${data.missing})` : "No-shows : contrôle à compléter";
  const copy = () =>
    navigator.clipboard
      .writeText([`No-shows, ${event.title}, ${eveningDay(event)}`, ...data.absent.map(noShowLine)].join("\n"))
      .then(() => setNotice("Liste copiée."))
      .catch(() => setNotice("Copie impossible."));

  return (
    <div style={box}>
      <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
        <UserX size={14} color={colors.orange} /> {data ? heading : "No-shows"}
        <button onClick={load} style={{ ...pill, marginLeft: "auto" }}><RefreshCw size={11} /> Actualiser</button>
      </div>
      {error && <p style={{ color: colors.red, fontSize: 12, margin: "0 0 6px" }}>{error}</p>}
      {data && (
        <>
          <p style={{ ...small, margin: "0 0 8px" }}>
            <strong style={{ color: colors.ink }}>{plural(data.arrived, "personne arrivée", "personnes arrivées")} sur {data.expected} attendues.</strong>
            {data.duplicates > 0 && ` ${plural(data.duplicates, "double inscription non comptée", "doubles inscriptions non comptées")}.`}
            {data.phase === "pendant" && " La soirée n'est pas finie : la liste peut encore changer."}
          </p>
          {data.expected > 0 && !sure && (
            <p style={{ fontSize: 12.5, lineHeight: 1.45, background: "rgba(255,197,43,0.2)", borderRadius: 10, padding: "8px 10px", margin: "0 0 8px", color: colors.ink }}>
              {data.control === "aucun" ? "Personne n'a été contrôlé à l'entrée" : "Moins de la moitié des inscrits ont été contrôlés à l'entrée"} : on ne peut
              pas savoir qui était absent. Touche « Est venu·e » pour les personnes que tu as vues ; la liste des no-shows apparaît quand au moins la moitié est pointée.
            </p>
          )}
          {data.unconfirmed.length > 0 && data.phase === "finie" && (
            <p style={{ ...small, margin: "0 0 8px" }}>Pas comptés, car leur paiement n'a jamais été confirmé : {data.unconfirmed.join(", ")}.</p>
          )}
          {data.expected > 0 && data.absent.length === 0 && <p style={{ ...small, margin: 0, color: colors.olive, fontWeight: 700 }}>Tout le monde est venu.</p>}
          {data.absent.map((p) => (
            <Person key={p.id} p={p} event={event} sure={sure} busy={busy === p.id} onArrived={(n) => setArrived(p, n)} />
          ))}
          {sure && data.absent.length > 0 && (
            <>
              <button onClick={copy} style={{ ...pill, width: "100%", boxSizing: "border-box", justifyContent: "center", padding: 9, marginTop: 8 }}>
                <Copy size={13} /> Copier la liste
              </button>
              <p style={{ ...small, fontSize: 11.5, margin: "6px 0 0" }}>Rien ne leur est envoyé automatiquement : WhatsApp et Email ouvrent un message que tu peux modifier avant de l'envoyer.</p>
            </>
          )}
          {notice && <p style={{ fontSize: 12, color: colors.olive, margin: "6px 0 0" }}>{notice}</p>}
          {data.present.length > 0 && (
            <button onClick={() => setShowPresent((v) => !v)} style={{ background: "none", border: "none", padding: "8px 0 0", fontSize: 12, fontWeight: 700, color: colors.navy, textDecoration: "underline", cursor: "pointer" }}>
              {showPresent ? "Masquer les arrivés" : "Voir les arrivés, ou corriger une erreur"}
            </button>
          )}
          {showPresent && data.present.map((p) => (
            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "6px 0", borderTop: `1px solid ${colors.border}`, fontSize: 12.5 }}>
              <span>
                <strong>{p.name}</strong>{p.places > 1 && ` ×${p.places}`}
                <span style={{ color: colors.muted }}>{p.byAdmin ? " · corrigé à la main" : ` · ${new Date(p.arrivedAt).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}`}</span>
              </span>
              <Arrivals p={p} busy={busy === p.id} onArrived={(n) => setArrived(p, n)} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// Une place : un bouton. Un groupe : le nombre de personnes venues.
function Arrivals({ p, busy, onArrived }) {
  if (p.places === 1)
    return (
      <button disabled={busy} onClick={() => onArrived(p.arrived ? 0 : 1)} style={{ ...pill, flexShrink: 0, ...(p.arrived ? {} : { borderColor: colors.olive, color: colors.olive }) }}>
        {p.arrived ? "Absent·e en fait" : "✓ Est venu·e"}
      </button>
    );
  return (
    <label style={{ fontSize: 11.5, fontWeight: 700, color: colors.navy, flexShrink: 0 }}>
      Venus :{" "}
      <select value={p.arrived} disabled={busy} onChange={(e) => onArrived(Number(e.target.value))} style={{ fontSize: 13, padding: "3px 4px", borderRadius: 8 }}>
        {Array.from({ length: p.places + 1 }, (_, n) => <option key={n} value={n}>{n} sur {p.places}</option>)}
      </select>
    </label>
  );
}

function Person({ p, event, sure, busy, onArrived }) {
  const wa = whatsappNumber(p.phone);
  const msg = noShowMessage(p, event);
  const partial = p.arrived > 0;
  return (
    <div style={{ padding: "9px 0", borderTop: `1px solid ${colors.border}`, fontSize: 12.5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{p.name}</div>
          <div style={{ color: colors.ink }}>
            {partial ? `${p.missing} absent${p.missing > 1 ? "s" : ""} sur ${p.places} places` : plural(p.places, "place", "places")} ·{" "}
            <strong style={{ color: p.payment === "payer" || p.payment === "attente" ? "#9A6B00" : colors.olive }}>{paymentLabel(p)}</strong>
          </div>
          {p.with.length > 0 && <div style={{ color: colors.muted, fontSize: 11.5 }}>avec {p.with.join(", ")}</div>}
          <div style={{ color: colors.muted, fontSize: 11.5, wordBreak: "break-word" }}>
            {[p.phone, p.mail].filter(Boolean).join(" · ") || "Pas de coordonnées"}
            {p.source && ` · via ${p.source}`}
          </div>
          {p.seen && <div style={{ color: "#9A6B00", fontSize: 11.5, fontWeight: 700 }}>A laissé ses coordonnées sur place pendant la soirée : sans doute présent·e</div>}
        </div>
        <Arrivals p={p} busy={busy} onArrived={onArrived} />
      </div>
      {sure && !partial && (p.phone || p.mail) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
          {wa && <a style={pill} href={`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><MessageCircle size={12} /> WhatsApp</a>}
          {p.phone && <a style={pill} href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}><Phone size={12} /> Appeler</a>}
          {p.mail && <a style={pill} href={`mailto:${p.mail}?subject=${encodeURIComponent(event.title)}&body=${encodeURIComponent(msg)}`}><Mail size={12} /> Email</a>}
        </div>
      )}
    </div>
  );
}
