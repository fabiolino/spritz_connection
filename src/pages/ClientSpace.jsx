import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Star, Check } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import { CLIENT_RATINGS, CLIENT_CHOICES, CLIENT_TEXTS } from "../lib/clientFeedback.js";

const card = { background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 18, padding: 20, marginBottom: 14, boxShadow: "0 6px 16px rgba(6,43,73,0.07)" };
const field = { width: "100%", boxSizing: "border-box", border: `1px solid ${colors.border}`, borderRadius: 12, padding: 10, fontSize: 16, fontFamily: "inherit", background: colors.bg, color: colors.ink };
const question = { fontSize: 14, fontWeight: 700, color: colors.navy, margin: "16px 0 6px" };
const check = { display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, lineHeight: 1.45, cursor: "pointer", marginTop: 14 };

async function post(body) {
  const res = await fetch("/api/event-attendees", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Une erreur est survenue. Réessayez dans un instant.");
  return data;
}

// Page du commanditaire d'une soirée privée (/commanditaire/<code>), par lien privé, sans compte :
// satisfaction des participants et questionnaire complet.
export default function ClientSpace() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [answers, setAnswers] = useState({});
  const [newsletter, setNewsletter] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    post({ action: "client-space", token })
      .then((d) => {
        setInfo(d);
        if (d.answers) setAnswers(d.answers);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  const set = (key, value) => setAnswers((a) => ({ ...a, [key]: value }));

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!answers.global) {
      setError("Merci d'indiquer au moins une note globale.");
      return;
    }
    setBusy(true);
    try {
      await post({ action: "client-feedback", token, answers, newsletter, email });
      setSent(true);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (!info) {
    return <p style={{ padding: "70px 24px", textAlign: "center", fontFamily: fonts.display, fontSize: 20, fontWeight: 700, color: colors.navy }}>{error || "…"}</p>;
  }

  const s = info.satisfaction;
  const people = (n) => `${n} participant${n > 1 ? "s" : ""}`;
  return (
    <div style={{ padding: "28px 20px 40px" }}>
      <div style={{ fontSize: 11, letterSpacing: "0.18em", fontWeight: 700, color: colors.orange }}>SPRITZ CONNECTION</div>
      <h1 style={{ fontFamily: fonts.display, fontSize: 26, color: colors.navy, margin: "4px 0", lineHeight: 1.15 }}>{info.event.title}</h1>
      <p style={{ margin: "0 0 18px", color: colors.muted, fontSize: 14 }}>
        {new Date(info.event.eventDate).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      </p>

      {!info.event.past ? (
        <div style={{ ...card, fontSize: 14.5, lineHeight: 1.5 }}>Après la soirée, vous trouverez ici la satisfaction de vos invités et un court questionnaire.</div>
      ) : (
        <>
          <div style={card}>
            <div style={{ fontWeight: 800, color: colors.navy, marginBottom: 8 }}>La satisfaction de vos invités</div>
            {s.enough ? (
              <>
                <div style={{ fontFamily: fonts.display, fontSize: 40, fontWeight: 800, color: colors.orange, lineHeight: 1 }}>{s.satisfied} %</div>
                <p style={{ fontSize: 14, lineHeight: 1.5, margin: "8px 0 0" }}>
                  ont donné 4 ou 5 étoiles. Moyenne : <strong>{String(s.average).replace(".", ",")} / 5</strong>, d'après {s.count} réponses
                  {s.responseRate != null ? ` (${s.responseRate} % des inscriptions)` : ""}.
                </p>
              </>
            ) : (
              <p style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>
                {s.count ? `${people(s.count)} ${s.count > 1 ? "ont" : "a"} répondu. ` : "Pas encore de réponse. "}
                Le résultat s'affiche à partir de 3 réponses, pour que les avis restent anonymes.
              </p>
            )}
          </div>

          {sent ? (
            <div style={{ ...card, display: "flex", gap: 10 }}>
              <Check size={22} color={colors.olive} style={{ flexShrink: 0 }} />
              <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5 }}>Merci, vos réponses nous sont bien parvenues. Vous pouvez revenir sur cette page pour suivre la satisfaction de vos invités.</p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate style={card}>
              <div style={{ fontWeight: 800, color: colors.navy }}>Et vous, qu'en avez-vous pensé ?</div>
              {CLIENT_RATINGS.map((q) => (
                <div key={q.key}>
                  <div style={question}>
                    {q.label} {q.key === "global" && <span style={{ color: colors.orange }}>*</span>}
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => set(q.key, n)} aria-label={`${q.label} : ${n} sur 5`} aria-pressed={answers[q.key] === n} style={{ background: "none", border: "none", padding: 2, cursor: "pointer" }}>
                        <Star size={30} color={colors.gold} fill={n <= (answers[q.key] || 0) ? colors.gold : "none"} strokeWidth={1.6} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {CLIENT_CHOICES.map((q) => (
                <div key={q.key}>
                  <div style={question}>{q.label}</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {q.options.map((o) => {
                      const on = answers[q.key] === o.key;
                      return (
                        <button
                          key={o.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set(q.key, o.key)}
                          style={{ border: `1.5px solid ${on ? colors.orange : colors.border}`, background: on ? "rgba(240,90,25,0.1)" : colors.surface, color: on ? colors.orange : colors.ink, borderRadius: 99, padding: "8px 14px", fontSize: 13.5, fontWeight: on ? 700 : 500, fontFamily: "inherit", cursor: "pointer" }}
                        >
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {CLIENT_TEXTS.map((q) => (
                <div key={q.key}>
                  <label htmlFor={`cs-${q.key}`} style={{ ...question, display: "block" }}>
                    {q.label}
                  </label>
                  <textarea id={`cs-${q.key}`} rows={3} value={answers[q.key] || ""} onChange={(e) => set(q.key, e.target.value)} style={{ ...field, resize: "vertical" }} />
                </div>
              ))}
              <label style={check}>
                <input type="checkbox" checked={!!answers.quote} onChange={(e) => set("quote", e.target.checked)} style={{ marginTop: 2, width: 18, height: 18, flexShrink: 0 }} />
                <span>Vous pouvez citer mon avis comme témoignage.</span>
              </label>
              <label style={check}>
                <input type="checkbox" checked={newsletter} onChange={(e) => setNewsletter(e.target.checked)} style={{ marginTop: 2, width: 18, height: 18, flexShrink: 0 }} />
                <span>Je veux recevoir les soirées Spritz Connection (facultatif, désinscription en un clic).</span>
              </label>
              {newsletter && <input type="email" aria-label="Votre email" placeholder="Votre email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ ...field, marginTop: 8 }} />}
              {error && <p style={{ color: colors.red, fontSize: 13, margin: "12px 0 0" }}>{error}</p>}
              <button type="submit" disabled={busy} style={{ marginTop: 16, width: "100%", background: colors.orange, color: "#fff", border: "none", borderRadius: 14, padding: 14, fontSize: 16, fontWeight: 700, fontFamily: fonts.body, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
                {busy ? "Envoi…" : info.answers ? "Mettre à jour mes réponses" : "Envoyer mes réponses"}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
