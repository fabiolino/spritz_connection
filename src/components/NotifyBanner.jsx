import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Bell, X, Share, PlusSquare } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import { useAuth } from "../lib/AuthContext";
import { pushSupport, isSubscribed, enablePush } from "../lib/push";

// Bandeau « Active les notifications » sur l'accueil, pour tout compte connecté dont l'appareil
// n'est pas encore abonné. Sans attendre une inscription à une soirée.
// Si la personne le ferme, il revient au bout de 14 jours (mémorisé sur l'appareil).
const KEY = "sc_notify_banner_closed_at";
const AGAIN_AFTER = 14 * 86400000;

function closedRecently() {
  try {
    const t = Number(localStorage.getItem(KEY) || 0);
    return t && Date.now() - t < AGAIN_AFTER;
  } catch {
    return false;
  }
}

export default function NotifyBanner() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const support = pushSupport();

  useEffect(() => {
    let alive = true;
    setVisible(false);
    if (!user || closedRecently() || support === "unsupported") return;
    if (support === "ok" && Notification.permission === "denied") return;
    if (support === "ios-install") {
      setVisible(true);
      return;
    }
    isSubscribed()
      .then((sub) => alive && setVisible(!sub))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user, support]);

  if (!visible || pathname !== "/") return null;

  function close() {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {}
    setVisible(false);
  }

  async function enable() {
    setBusy(true);
    setError("");
    try {
      await enablePush(user.id);
      setDone(true);
      setTimeout(() => setVisible(false), 2500);
    } catch (err) {
      setError(
        err?.message === "denied"
          ? "Les notifications sont bloquées pour ce site : autorise-les dans les réglages du navigateur."
          : "Impossible d'activer les notifications pour le moment."
      );
    }
    setBusy(false);
  }

  return (
    <div
      style={{
        margin: "10px 12px 0",
        background: colors.surface,
        border: `1px solid ${colors.border}`,
        borderLeft: `5px solid ${colors.orange}`,
        borderRadius: 16,
        padding: "12px 14px",
        boxShadow: "0 6px 16px rgba(6,43,73,0.08)",
        position: "relative"
      }}
    >
      <button
        onClick={close}
        aria-label="Fermer"
        style={{ position: "absolute", top: 8, right: 8, background: "none", border: "none", color: colors.muted, cursor: "pointer", padding: 4 }}
      >
        <X size={18} />
      </button>
      <div style={{ fontFamily: fonts.display, fontWeight: 700, fontSize: 16, display: "flex", gap: 7, alignItems: "center", paddingRight: 26 }}>
        <Bell size={16} color={colors.orange} /> {done ? "C'est activé, a presto !" : "Ne rate plus aucune soirée"}
      </div>
      {done ? (
        <p style={{ fontSize: 13, color: colors.muted, margin: "6px 0 0" }}>Tu peux choisir quoi recevoir dans « Mon compte ».</p>
      ) : support === "ios-install" ? (
        <p style={{ fontSize: 13, color: colors.muted, lineHeight: 1.5, margin: "6px 0 0" }}>
          Pour être prévenu·e de chaque nouvelle soirée, installe l'app : dans Safari, touche{" "}
          <Share size={13} style={{ verticalAlign: "-2px" }} /> <strong>Partager</strong> puis{" "}
          <PlusSquare size={13} style={{ verticalAlign: "-2px" }} /> <strong>Sur l'écran d'accueil</strong>, puis ouvre
          Spritz Connection depuis l'icône.
        </p>
      ) : (
        <>
          <p style={{ fontSize: 13, color: colors.muted, margin: "6px 0 10px", lineHeight: 1.5 }}>
            Active les notifications : tu es prévenu·e dès qu'une soirée est programmée, plus un rappel la veille. Pas de spam, promis.
          </p>
          <button
            onClick={enable}
            disabled={busy}
            style={{ background: colors.orange, color: "#fff", border: "none", borderRadius: 12, padding: "9px 16px", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
          >
            {busy ? "Activation…" : "Activer les notifications"}
          </button>
          {error && <p style={{ color: colors.red, fontSize: 12, margin: "8px 0 0" }}>{error}</p>}
        </>
      )}
    </div>
  );
}
