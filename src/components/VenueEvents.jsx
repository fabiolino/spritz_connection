import React, { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Pencil, Trash2, X } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import { useCategories } from "../lib/CategoriesContext";

// Formule « l'app seule » : le lieu crée et gère lui-même ses soirées depuis son espace.
// Ses soirées sont publiques : tous les inscrits de l'app les voient, comme celles des autres lieux.
// Une soirée payante se règle par le lien de paiement SumUp du lieu, toujours le même.

const EMPTY = { title: "", event_date: "", category: "autre", description: "", price: "", sumupLink: "", seats: "", phone: "", address: "", coverPhotoUrl: "" };

// Lien SumUp gardé sur ce téléphone pour ne pas avoir à le recoller à chaque soirée.
function savedLinkKey(token) {
  return `sc-venue-sumup-${token}`;
}
function readSavedLink(token) {
  try {
    return localStorage.getItem(savedLinkKey(token)) || "";
  } catch {
    return "";
  }
}
function saveLink(token, link) {
  try {
    if (link) localStorage.setItem(savedLinkKey(token), link);
  } catch {
    /* stockage indisponible : sans conséquence */
  }
}

// "2026-12-18T19:30:00+00:00" -> "2026-12-18T20:30" (heure de Paris, pour le champ du formulaire)
function toParisInput(iso) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(iso));
  const g = (t) => parts.find((p) => p.type === t)?.value;
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

async function call(token, body) {
  const res = await fetch("/api/create-event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ venueToken: token, ...body })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Une erreur est survenue. Réessayez.");
  return json;
}

const input = {
  width: "100%",
  boxSizing: "border-box",
  border: `1.5px solid ${colors.border}`,
  borderRadius: 12,
  padding: "11px 12px",
  fontSize: 15,
  fontFamily: "inherit",
  background: "#fff",
  color: colors.ink
};
const label = { display: "block", fontSize: 12.5, fontWeight: 800, color: colors.navy, margin: "12px 0 5px" };
const hint = { fontSize: 11.5, color: colors.muted, margin: "4px 0 0", lineHeight: 1.4 };

export default function VenueEvents({ token, venue, onChange }) {
  const { categories } = useCategories();
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState(null); // null = formulaire fermé
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    try {
      const json = await call(token, { action: "venue-list" });
      setEvents(json.events || []);
    } catch {
      /* la liste des soirées reste affichée plus bas : sans conséquence */
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setEditingId(null);
    setError("");
    setDone("");
    setForm({ ...EMPTY, address: venue?.address || "", sumupLink: readSavedLink(token) });
  }

  function openEdit(ev) {
    setEditingId(ev.id);
    setError("");
    setDone("");
    setForm({
      title: ev.title || "",
      event_date: toParisInput(ev.event_date),
      category: ev.category || "autre",
      description: ev.description || "",
      price: Number(ev.price_nonmember) > 0 ? String(ev.price_nonmember) : "",
      sumupLink: ev.sumup_link || readSavedLink(token),
      seats: ev.seats ? String(ev.seats) : "",
      phone: ev.phone || "",
      address: ev.address || "",
      coverPhotoUrl: ev.cover_photo_url || ""
    });
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call(token, { action: editingId ? "venue-update" : "venue-create", eventId: editingId, ...form });
      saveLink(token, form.sumupLink.trim());
      setDone(editingId ? "Soirée mise à jour." : "Soirée publiée : elle est visible dès maintenant dans l'application.");
      setForm(null);
      setEditingId(null);
      await load();
      onChange?.();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function remove(ev) {
    if (!window.confirm(`Supprimer la soirée « ${ev.title} » ?`)) return;
    try {
      await call(token, { action: "venue-delete", eventId: ev.id });
      await load();
      onChange?.();
    } catch (err) {
      window.alert(err.message);
    }
  }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const paid = Number(String(form?.price || "").replace(",", ".")) > 0;

  return (
    <div style={{ marginBottom: 16 }}>
      {!form && (
        <button
          onClick={openNew}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            background: colors.navy,
            color: "#fff",
            border: "none",
            borderRadius: 16,
            padding: "14px",
            fontSize: 16,
            fontWeight: 800,
            cursor: "pointer"
          }}
        >
          <CalendarPlus size={20} /> Créer une soirée
        </button>
      )}

      {done && !form && <p style={{ fontSize: 13, color: colors.olive, fontWeight: 700, margin: "10px 0 0" }}>✓ {done}</p>}

      {events.length > 0 && !form && (
        <div style={{ marginTop: 12, border: `1px solid ${colors.border}`, borderRadius: 16, background: colors.surface, overflow: "hidden" }}>
          <div style={{ padding: "10px 14px", fontSize: 11, letterSpacing: "0.12em", fontWeight: 800, color: colors.muted }}>VOS SOIRÉES</div>
          {events.map((ev) => (
            <div key={ev.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderTop: `1px solid ${colors.border}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, color: colors.navy, fontSize: 14.5 }}>{ev.title}</div>
                <div style={{ fontSize: 12, color: colors.muted }}>
                  {new Date(ev.event_date).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {" · "}
                  {Number(ev.price_nonmember) > 0 ? `${ev.price_nonmember} €` : "Gratuite"}
                  {ev.seats ? ` · ${ev.taken || 0}/${ev.seats} places` : ""}
                </div>
              </div>
              <button onClick={() => openEdit(ev)} title="Modifier" style={iconBtn}>
                <Pencil size={15} />
              </button>
              <button onClick={() => remove(ev)} title="Supprimer" style={{ ...iconBtn, color: colors.red }}>
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      {form && (
        <form onSubmit={submit} style={{ background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 18, padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontFamily: fonts.display, fontSize: 20, fontWeight: 700, color: colors.navy }}>
              {editingId ? "Modifier la soirée" : "Nouvelle soirée"}
            </div>
            <button type="button" onClick={() => setForm(null)} title="Fermer" style={iconBtn}>
              <X size={18} />
            </button>
          </div>

          <label style={label}>Titre *</label>
          <input style={input} value={form.title} onChange={set("title")} maxLength={120} required placeholder="Ex. : Soirée jazz & aperitivo" />

          <label style={label}>Date et heure *</label>
          <input style={input} type="datetime-local" value={form.event_date} onChange={set("event_date")} required />

          <label style={label}>Type de soirée</label>
          <select style={input} value={form.category} onChange={set("category")}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <label style={label}>Description</label>
          <textarea style={{ ...input, minHeight: 90, resize: "vertical" }} value={form.description} onChange={set("description")} maxLength={4000} placeholder="Ce qu'on y vit : musique, menu, ambiance…" />

          <label style={label}>Prix par personne (€)</label>
          <input style={input} inputMode="decimal" value={form.price} onChange={set("price")} placeholder="Vide = soirée gratuite" />

          {paid && (
            <>
              <label style={label}>Votre lien de paiement SumUp *</label>
              <input style={input} type="url" value={form.sumupLink} onChange={set("sumupLink")} required placeholder="https://pay.sumup.com/…" />
              <p style={hint}>
                Le paiement arrive directement sur votre compte SumUp. Le lien est gardé sur ce téléphone pour vos prochaines soirées.
                Quand vous recevez un paiement, confirmez-le dans la liste des inscrits (bouton « Paiement reçu ») : la place reste réservée 24 h.
              </p>
            </>
          )}

          <label style={label}>Nombre de places</label>
          <input style={input} inputMode="numeric" value={form.seats} onChange={set("seats")} placeholder="Vide = sans limite" />

          <label style={label}>Téléphone de contact *</label>
          <input style={input} type="tel" value={form.phone} onChange={set("phone")} required />

          <label style={label}>Adresse *</label>
          <input style={input} value={form.address} onChange={set("address")} required />

          <label style={label}>Photo (lien, facultatif)</label>
          <input style={input} type="url" value={form.coverPhotoUrl} onChange={set("coverPhotoUrl")} placeholder="https://…" />

          {error && <p style={{ color: colors.red, fontSize: 13, margin: "12px 0 0" }}>{error}</p>}

          <button
            type="submit"
            disabled={busy}
            style={{ width: "100%", marginTop: 16, background: colors.orange, color: "#fff", border: "none", borderRadius: 14, padding: 14, fontSize: 16, fontWeight: 800, cursor: "pointer", opacity: busy ? 0.6 : 1 }}
          >
            {busy ? "Enregistrement…" : editingId ? "Enregistrer" : "Publier la soirée"}
          </button>
          <p style={{ ...hint, textAlign: "center" }}>
            La soirée est visible par tous les inscrits de Spritz Connection. En la publiant, vous acceptez les{" "}
            <a href="/conditions-lieux" target="_blank" rel="noreferrer" style={{ color: colors.blue }}>conditions des lieux partenaires</a>.
          </p>
        </form>
      )}
    </div>
  );
}

const iconBtn = {
  background: "none",
  border: `1.5px solid ${colors.border}`,
  borderRadius: 10,
  padding: 7,
  cursor: "pointer",
  color: colors.navy,
  display: "inline-flex"
};

// Bouton « Paiement reçu » pour une réservation réglée par le lien SumUp du lieu.
export async function markVenuePaid(token, eventId, code) {
  return call(token, { action: "venue-mark-paid", eventId, code, paid: true });
}
