import { NO_SHOW_NOTICE, VENUE_NOTICE } from "../lib/venueNotice";
import React, { useEffect } from "react";
import { Minus, Plus, Users, UserRound } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import { HEARD_FROM_OPTIONS, emptyGroup, groupPayload } from "../lib/groupPayload.js";
import { emailOk, isInvitationChoice, phoneOk } from "../lib/invitationChoices.js";
import { authHeaders } from "../lib/sumupClient.js";
import InvitationChoice from "./InvitationChoice.jsx";

export const MAX_GROUP = 10; // aligné avec api/_registration.js

export { HEARD_FROM_OPTIONS, emptyGroup, groupPayload };

// Coordonnées d'un membre connecté déjà connues du serveur (null si la lecture échoue : on les demande)
async function fetchMyContact() {
  try {
    const res = await fetch("/api/register-free", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ action: "my-contact" })
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Vérification avant envoi : renvoie un message d'erreur ou ""
// L'email est obligatoire pour les inscriptions sans compte : on y envoie le billet.
// Le mobile est obligatoire pour tout le monde (avec ou sans compte) : il sert à te joindre
// en cas de problème le jour de la soirée.
export function groupError(group, user, { requireEmail = true } = {}) {
  if (user && !group.contactReady) return "Un instant, on retrouve tes coordonnées…";
  if (!group.firstName.trim()) return "Indique ton prénom.";
  if (!group.lastName.trim()) return "Indique ton nom.";
  if (!user) {
    if (requireEmail && !group.guestEmail.trim()) return "Indique ton email : on t'y envoie ton billet.";
    if (group.guestEmail.trim() && !emailOk(group.guestEmail)) {
      return "L'adresse email ne semble pas valide.";
    }
  }
  if (!group.guestPhone.trim()) return "Indique ton numéro de mobile.";
  if (!phoneOk(group.guestPhone)) return "Le numéro de mobile ne semble pas valide.";
  if (!group.privateEvent && !group.invitationsKnown && !isInvitationChoice(group.invitations)) return "Dis-nous si tu veux être invité·e aux prochaines soirées.";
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
export default function GroupForm({ group, onChange, user, seatsLeft, requireEmail = true, onLogin, unitLabel, hideQuantity = false, privateEvent = false }) {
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

  // Membre connecté : on ne redemande que ce qui manque
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    fetchMyContact().then((c) => {
      if (!live) return;
      onChange((g) => {
        const [first = "", ...rest] = String(c?.name || "").trim().split(/\s+/);
        const next = {
          ...g,
          firstName: first,
          lastName: rest.join(" "),
          guestPhone: c?.phone || g.guestPhone,
          invitationsKnown: !!c?.invitationsKnown,
          contactReady: true
        };
        return { ...next, editContact: !(next.firstName && next.lastName && phoneOk(next.guestPhone)) };
      });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  useEffect(() => {
    onChange((g) => ({ ...g, privateEvent }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privateEvent]);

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

      {user && !group.contactReady && (
        <div style={sectionStyle(contactIsFirst)}>
          <p style={{ fontSize: 12.5, color: colors.muted, margin: 0 }}>On retrouve tes coordonnées…</p>
        </div>
      )}

      {user && group.contactReady && !group.editContact && (
        <div style={{ ...sectionStyle(contactIsFirst), flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ minWidth: 0, fontSize: 13, lineHeight: 1.5 }}>
            <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
              <UserRound size={14} color={colors.orange} /> {group.firstName} {group.lastName}
            </div>
            <div style={{ color: colors.muted, fontSize: 12.5, overflowWrap: "anywhere" }}>{group.guestPhone} · {user.email}</div>
            <div style={{ color: colors.muted, fontSize: 11, lineHeight: 1.4, marginTop: 4 }}>{VENUE_NOTICE} {NO_SHOW_NOTICE}</div>
          </div>
          <button
            type="button"
            onClick={() => set({ editContact: true })}
            style={{ background: "none", border: "none", padding: 6, color: colors.blue, fontWeight: 700, fontSize: 12.5, cursor: "pointer", textDecoration: "underline" }}
          >
            Modifier
          </button>
        </div>
      )}

      {(!user || (group.contactReady && group.editContact)) && (
        <div style={sectionStyle(contactIsFirst)}>
          <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
            <UserRound size={14} color={colors.orange} /> {group.quantity > 1 && !user ? "Qui inscrit le groupe ?" : "Tes coordonnées"}
          </div>
          {!user && onLogin && (
            <p style={{ fontSize: 12, color: colors.muted, margin: 0, lineHeight: 1.45 }}>
              Déjà venu·e ?{" "}
              <button
                type="button"
                onClick={onLogin}
                style={{ background: "none", border: "none", padding: 0, color: colors.blue, fontWeight: 700, fontSize: 12, cursor: "pointer", textDecoration: "underline" }}
              >
                Connecte-toi
              </button>
              {" "}pour ne rien ressaisir.
            </p>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input placeholder="Prénom *" aria-label="Prénom" autoComplete="given-name" value={group.firstName} onChange={(e) => set({ firstName: e.target.value })} style={inputStyle} />
            <input placeholder="Nom *" aria-label="Nom" autoComplete="family-name" value={group.lastName} onChange={(e) => set({ lastName: e.target.value })} style={inputStyle} />
          </div>
          <input type="tel" placeholder="Mobile *" aria-label="Mobile" autoComplete="tel" value={group.guestPhone} onChange={(e) => set({ guestPhone: e.target.value })} style={inputStyle} />
          {!user && (
            <input
              type="email"
              placeholder={requireEmail ? "Email *" : "Email (facultatif)"}
              aria-label="Email"
              autoComplete="email"
              value={group.guestEmail}
              onChange={(e) => set({ guestEmail: e.target.value })}
              style={inputStyle}
            />
          )}
          <p style={{ fontSize: 11, color: colors.muted, margin: "-2px 2px 0", lineHeight: 1.4 }}>
            {user ? "" : "Par email : ton billet et les infos de la soirée. Un compte est créé avec cette adresse pour retrouver tes billets ; tu peux le supprimer à tout moment. "}
            {VENUE_NOTICE} {NO_SHOW_NOTICE}
          </p>
        </div>
      )}

      {!privateEvent && !group.invitationsKnown && (!user || group.contactReady) && (
        <div style={sectionStyle(false)}>
          <InvitationChoice value={group.invitations} onChange={(invitations) => set({ invitations })} />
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

      {privateEvent && (
        <div style={sectionStyle(false)}>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, cursor: "pointer", lineHeight: 1.4 }}>
            <input
              type="checkbox"
              checked={!!group.newsletter}
              onChange={(e) => set({ newsletter: e.target.checked })}
              style={{ marginTop: 2, width: 16, height: 16, flexShrink: 0 }}
            />
            <span>
              Je veux recevoir les soirées Spritz Connection <span style={{ color: colors.muted }}>(facultatif, par email, désinscription en un clic)</span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
}
