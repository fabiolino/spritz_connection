import React from "react";
import { Minus, Plus, Users, UserRound } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import { getCrewRef } from "../lib/referral";

export const MAX_GROUP = 10; // aligné avec api/_registration.js

const PHONE_KEY = "spritz_phone";
const HEARD_KEY = "spritz_heard_from";

// « Comment nous as-tu connus ? » — mêmes clés que HEARD_FROM dans api/_registration.js
export const HEARD_FROM_OPTIONS = [
  { key: "meet5", label: "Meet5" },
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "ami", label: "Un·e ami·e" },
  { key: "lieu", label: "Le lieu de la soirée" },
  { key: "whatsapp", label: "Groupe WhatsApp" },
  { key: "google", label: "Google / site web" },
  { key: "meetup", label: "Meetup" },
  { key: "autre", label: "Autre" }
];

// Réponse déjà donnée sur cet appareil : on ne repose pas la question
function savedHeardFrom() {
  try {
    const v = localStorage.getItem(HEARD_KEY) || "";
    return HEARD_FROM_OPTIONS.some((o) => o.key === v) ? v : "";
  } catch {
    return "";
  }
}

// Le mobile saisi une fois est gardé sur l'appareil pour préremplir les inscriptions suivantes
function savedPhone() {
  try {
    return localStorage.getItem(PHONE_KEY) || "";
  } catch {
    return "";
  }
}

export function emptyGroup() {
  return { quantity: 1, names: [], guestName: "", guestEmail: "", guestPhone: savedPhone(), heardFrom: savedHeardFrom(), heardFromSaved: !!savedHeardFrom(), noPhoto: false };
}

const PHONE_OK = (v) => {
  const digits = String(v || "").replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 15 && /^[+\d\s().-]+$/.test(String(v).trim());
};

// Données à envoyer au serveur
export function groupPayload(group, user) {
  try {
    if (group.guestPhone.trim()) localStorage.setItem(PHONE_KEY, group.guestPhone.trim());
    if (group.heardFrom) localStorage.setItem(HEARD_KEY, group.heardFrom);
  } catch {
    /* stockage indisponible : sans importance */
  }
  return {
    quantity: group.quantity,
    guestPhone: group.guestPhone.trim(), // mobile obligatoire, avec ou sans compte
    attendeeNames: group.names.slice(0, group.quantity - 1).map((n) => n.trim()).filter(Boolean),
    refCode: getCrewRef(), // lien perso d'un membre Spritz Crew, s'il y en a un
    heardFrom: group.heardFrom || null, // « Comment nous as-tu connus ? »
    noPhoto: !!group.noPhoto, // préfère ne pas apparaître sur les photos de la soirée
    ...(user
      ? {}
      : {
          guestName: group.guestName.trim(),
          guestEmail: group.guestEmail.trim()
        })
  };
}

// Vérification avant envoi : renvoie un message d'erreur ou ""
// L'email est obligatoire pour les inscriptions sans compte : on y envoie le billet.
// Le mobile est obligatoire pour tout le monde (avec ou sans compte) : il sert à te joindre
// en cas de problème le jour de la soirée.
export function groupError(group, user, { requireEmail = true } = {}) {
  if (!user) {
    if (!group.guestName.trim()) return "Indique ton prénom et ton nom.";
    if (requireEmail && !group.guestEmail.trim()) return "Indique ton email : on t'y envoie ton billet.";
    if (group.guestEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(group.guestEmail.trim())) {
      return "L'adresse email ne semble pas valide.";
    }
  }
  if (!group.guestPhone.trim()) return "Indique ton numéro de mobile : on ne t'appelle qu'en cas de problème.";
  if (!PHONE_OK(group.guestPhone)) return "Le numéro de mobile ne semble pas valide.";
  if (!group.heardFrom) return "Dis-nous comment tu nous as connus (une réponse suffit).";
  return "";
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  background: colors.surface,
  border: `1px solid ${colors.border}`,
  borderRadius: 12,
  padding: "11px 12px",
  fontSize: 14,
  color: colors.ink,
  outline: "none",
  fontFamily: "inherit"
};

// Bouton − n + (nombre de personnes, quantité d'une option…)
export function Stepper({ value, min = 0, max = 99, onChange, label }) {
  const btn = (disabled) => ({
    width: 34,
    height: 34,
    borderRadius: 10,
    border: `1.5px solid ${disabled ? colors.border : colors.orange}`,
    background: colors.surface,
    color: disabled ? colors.border : colors.orange,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: disabled ? "not-allowed" : "pointer",
    padding: 0
  });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
      <button
        type="button"
        aria-label={`Moins${label ? " — " + label : ""}`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        style={btn(value <= min)}
      >
        <Minus size={16} />
      </button>
      <span style={{ minWidth: 18, textAlign: "center", fontWeight: 800, fontSize: 16 }}>{value}</span>
      <button
        type="button"
        aria-label={`Plus${label ? " — " + label : ""}`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        style={btn(value >= max)}
      >
        <Plus size={16} />
      </button>
    </div>
  );
}

// Nombre de personnes + prénoms des accompagnants + coordonnées si pas de compte.
// hideQuantity : événement à formules, où le nombre de personnes vient des formules choisies
// (group.quantity est alors piloté par l'écran qui contient le formulaire).
export default function GroupForm({ group, onChange, user, seatsLeft, requireEmail = true, onLogin, unitLabel, hideQuantity = false }) {
  const max = Math.max(1, Math.min(MAX_GROUP, seatsLeft ?? MAX_GROUP));
  const set = (patch) => onChange({ ...group, ...patch });
  // Sans le bloc « nombre de personnes », la première section visible n'a pas de trait au-dessus
  const sectionStyle = (first) => ({
    borderTop: first ? "none" : `1px solid ${colors.border}`,
    marginTop: first ? 0 : 12,
    paddingTop: first ? 0 : 12,
    display: "flex",
    flexDirection: "column",
    gap: 8
  });
  const contactIsFirst = hideQuantity;
  const namesIsFirst = hideQuantity && !!user;

  function setName(i, value) {
    const names = [...group.names];
    names[i] = value;
    set({ names });
  }

  return (
    <div
      style={{
        background: colors.surface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        padding: 14,
        marginBottom: 14
      }}
    >
      {!hideQuantity && (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div style={{ fontFamily: fonts.display, fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
            <Users size={15} color={colors.orange} /> Nombre de personnes
          </div>
          <div style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
            {group.quantity > 1
              ? `Une seule inscription${unitLabel ? `, ${unitLabel}` : ""} pour tout le groupe`
              : `Tu viens à plusieurs ? Inscris tout le monde en une fois.`}
          </div>
        </div>
        <Stepper value={group.quantity} min={1} max={max} onChange={(q) => set({ quantity: q })} label="personnes" />
      </div>
      )}
      {!hideQuantity && seatsLeft != null && seatsLeft <= MAX_GROUP && group.quantity >= max && (
        <p style={{ fontSize: 11.5, color: colors.muted, margin: "8px 0 0" }}>
          {seatsLeft} place{seatsLeft > 1 ? "s" : ""} restante{seatsLeft > 1 ? "s" : ""}.
        </p>
      )}

      {!user && (
        <div style={sectionStyle(contactIsFirst)}>
          <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
            <UserRound size={14} color={colors.orange} /> {group.quantity > 1 ? "Qui inscrit le groupe ?" : "Tes coordonnées"}
          </div>
          <input
            placeholder="Prénom et nom *"
            autoComplete="name"
            value={group.guestName}
            onChange={(e) => set({ guestName: e.target.value })}
            style={inputStyle}
          />
          <input
            type="email"
            placeholder={requireEmail ? "Email * (on t'y envoie ton billet)" : "Email (facultatif)"}
            autoComplete="email"
            value={group.guestEmail}
            onChange={(e) => set({ guestEmail: e.target.value })}
            style={inputStyle}
          />
          <p style={{ fontSize: 11, color: colors.muted, margin: "-2px 2px 0", lineHeight: 1.4 }}>
            On t'y envoie ton billet, et un compte Spritz Connection est créé avec cet email pour te faire connaître toute la programmation de nos soirées tout au long de l'année. Désinscription en un clic, suppression du compte à tout moment.
          </p>
          <input
            type="tel"
            placeholder="Mobile * (pour te joindre en cas de problème)"
            autoComplete="tel"
            value={group.guestPhone}
            onChange={(e) => set({ guestPhone: e.target.value })}
            style={inputStyle}
          />
          <p style={{ fontSize: 11, color: colors.muted, margin: "-2px 2px 0", lineHeight: 1.4 }}>
            Ton mobile est transmis au lieu de la soirée, uniquement pour te joindre si besoin le jour J.
          </p>
          <p style={{ fontSize: 11.5, color: colors.muted, margin: 0, lineHeight: 1.45 }}>
            Pas besoin de créer un compte toi-même ni de télécharger l'app.
            {onLogin && (
              <>
                {" "}Déjà inscrit·e sur Spritz Connection ?{" "}
                <button
                  type="button"
                  onClick={onLogin}
                  style={{ background: "none", border: "none", padding: 0, color: colors.blue, fontWeight: 700, fontSize: 11.5, cursor: "pointer", textDecoration: "underline" }}
                >
                  Se connecter
                </button>
              </>
            )}
          </p>
        </div>
      )}

      {user && (
        <div style={sectionStyle(contactIsFirst)}>
          <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
            <UserRound size={14} color={colors.orange} /> Ton mobile
          </div>
          <input
            type="tel"
            placeholder="Mobile * (pour te joindre en cas de problème)"
            autoComplete="tel"
            value={group.guestPhone}
            onChange={(e) => set({ guestPhone: e.target.value })}
            style={inputStyle}
          />
          <p style={{ fontSize: 11, color: colors.muted, margin: "-2px 2px 0", lineHeight: 1.4 }}>
            Transmis au lieu de la soirée, uniquement pour te joindre si besoin le jour J.
          </p>
        </div>
      )}

      {!group.heardFromSaved && (
        <div style={sectionStyle(false)}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>
            Comment nous as-tu connus ? <span style={{ color: colors.orange }}>*</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {HEARD_FROM_OPTIONS.map((o) => {
              const on = group.heardFrom === o.key;
              return (
                <button
                  key={o.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ heardFrom: o.key })}
                  style={{
                    border: `1.5px solid ${on ? colors.orange : colors.border}`,
                    background: on ? "rgba(240,90,25,0.1)" : colors.surface,
                    color: on ? colors.orange : colors.ink,
                    fontWeight: on ? 700 : 500,
                    borderRadius: 99,
                    padding: "7px 12px",
                    fontSize: 12.5,
                    cursor: "pointer",
                    fontFamily: "inherit"
                  }}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <p style={{ fontSize: 11, color: colors.muted, margin: "-2px 2px 0", lineHeight: 1.4 }}>
            Une seule fois : ça nous aide à savoir où parler de nos soirées.
          </p>
        </div>
      )}

      {group.quantity > 1 && (
        <div style={sectionStyle(namesIsFirst && !user)}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>
            Tes accompagnants <span style={{ fontWeight: 400, color: colors.muted, fontSize: 11.5 }}>(facultatif, facilite l'accueil)</span>
          </div>
          {Array.from({ length: group.quantity - 1 }, (_, i) => (
            <input
              key={i}
              placeholder={`Personne ${i + 2} — prénom`}
              value={group.names[i] || ""}
              onChange={(e) => setName(i, e.target.value)}
              style={inputStyle}
            />
          ))}
        </div>
      )}

      <div style={{ ...sectionStyle(false), gap: 6 }}>
        <p style={{ fontSize: 11.5, color: colors.muted, margin: 0, lineHeight: 1.45 }}>
          📸 Des photos et vidéos sont prises pendant la soirée et partagées avec les participants (app, email, Instagram). Tu peux demander le retrait d'une photo à tout moment.
        </p>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, cursor: "pointer", lineHeight: 1.4 }}>
          <input
            type="checkbox"
            checked={!!group.noPhoto}
            onChange={(e) => set({ noPhoto: e.target.checked })}
            style={{ marginTop: 2, width: 16, height: 16, flexShrink: 0 }}
          />
          <span>Je préfère ne pas apparaître sur les photos</span>
        </label>
      </div>
    </div>
  );
}
