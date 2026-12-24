import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronDown, HelpCircle } from "lucide-react";
import { colors, fonts } from "../lib/theme";
import WhatsAppContact from "../components/WhatsAppContact.jsx";

const FAQ = [
  {
    section: "Inscription & paiement",
    items: [
      {
        q: "Comment je m'inscris à un événement ?",
        a: "Ouvre la fiche de l'événement et clique sur le bouton d'inscription. Si l'événement est gratuit, tu confirmes directement. S'il est payant, tu paies en ligne (dans l'app, ou par le lien du lieu quand c'est lui qui organise). Un compte est créé automatiquement avec ton email pour retrouver tes billets."
      },
      {
        q: "Où est-ce que je retrouve mon billet ou ma confirmation ?",
        a: "Ton billet, avec son QR code, t'est envoyé par email dès que ta place est confirmée. Tu le retrouves aussi dans l'app : connecte-toi avec le même email, puis ouvre Mon compte › Mes billets. Montre le QR code à l'entrée."
      },
      {
        q: "Comment annuler ma participation ?",
        a: "Pour un événement gratuit, ouvre ton billet (Mon compte › Mes billets) et touche « Annuler mon inscription ». Pour un événement payant, écris-nous sur WhatsApp (bouton en bas de la fiche de la soirée) — ou reporte ta participation (question suivante)."
      },
      {
        q: "Un imprévu : je peux changer de date pour un événement payant ?",
        a: "Oui, une seule fois par billet, jusqu'à 24 h avant le début. Ouvre ton billet (Mon compte › Mes billets) et touche « Reporter ma participation » : tu choisis une autre date au même tarif et au même endroit, dans la limite des places disponibles. Ton code de billet ne change pas et le billet mis à jour t'est renvoyé par email. À moins de 24 h de l'événement, le report n'est plus possible."
      },
      {
        q: "Pourquoi y a-t-il deux prix ?",
        a: "Le premier est le prix en prévente, quand tu réserves et paies à l'avance. Le second est le prix sur place, le soir même. Ils sont les mêmes pour tout le monde : réserver à l'avance revient moins cher."
      },
      {
        q: "J'ai reçu un bon cadeau, comment l'utiliser ?",
        a: "Choisis une soirée payante organisée par Spritz Connection et saisis le code du bon au moment de réserver. Il est valable 12 mois à compter de l'achat et s'utilise en une seule fois. Si la réservation coûte plus cher que le bon, tu paies seulement la différence."
      },
      {
        q: "Je ne trouve pas mon paiement, que faire ?",
        a: "Vérifie d'abord ta boîte mail (confirmation SumUp). Si le souci persiste, écris-nous sur WhatsApp (bouton en bas de cette page)."
      }
    ]
  },
  {
    section: "Compte & communauté",
    items: [
      {
        q: "Comment je rejoins la communauté Spritz Connection ?",
        a: "Connecte-toi avec ton email : tu reçois un code à 6 chiffres à saisir dans l'app, pas besoin de mot de passe. Si tu t'es déjà inscrit à une soirée avec cet email, ton compte existe déjà."
      },
      {
        q: "Comment je suis invité à un événement privé ?",
        a: "L'organisateur t'invite depuis la communauté ou t'envoie un lien d'invitation. Une fois connecté, l'événement apparaît parmi tes soirées avec un badge 🔒."
      }
    ]
  },
  {
    section: "Organiser un événement",
    items: [
      {
        q: "Comment je propose un événement ?",
        a: "Depuis la page d'accueil, clique sur « Organiser une soirée » et remplis le formulaire. Tu peux proposer un événement gratuit ou payant (avec ton propre lien de paiement dans ce cas)."
      },
      {
        q: "Combien de temps avant que mon événement soit visible ?",
        a: "Chaque proposition est examinée par l'équipe Spritz Connection avant publication — compte quelques heures."
      },
      {
        q: "Si mon événement est payant, l'argent passe par qui ?",
        a: "Directement par le lien de paiement que tu renseignes toi-même (SumUp, Lydia, PayPal…) — Spritz Connection ne touche jamais tes règlements."
      }
    ]
  },
  {
    section: "Application",
    items: [
      {
        q: "Comment installer l'app sur mon téléphone ?",
        a: "Ouvre le site dans ton navigateur, puis utilise « Ajouter à l'écran d'accueil » (iPhone : bouton Partager > Sur l'écran d'accueil — Android : menu ⋮ > Installer l'application)."
      },
      {
        q: "Je dois me reconnecter tout le temps, c'est normal ?",
        a: "Non — une fois connecté, tu dois rester connecté. Si ça arrive, essaie de fermer complètement puis rouvrir l'app ; si le souci persiste, écris-nous sur WhatsApp (bouton en bas de cette page)."
      }
    ]
  }
];

export default function Help() {
  const navigate = useNavigate();
  const [openKey, setOpenKey] = useState(null);

  function toggle(key) {
    setOpenKey((prev) => (prev === key ? null : key));
  }

  return (
    <div style={{ padding: "0 20px 40px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "18px 0 16px" }}>
        <button onClick={() => navigate("/")} style={{ background: "none", border: "none", color: colors.ink, cursor: "pointer" }}>
          <ChevronLeft size={22} />
        </button>
        <h1 style={{ fontFamily: fonts.display, fontSize: 20, margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <HelpCircle size={20} color={colors.orange} /> Aide &amp; questions fréquentes
        </h1>
      </div>

      {FAQ.map((section) => (
        <div key={section.section} style={{ marginBottom: 22 }}>
          <h2 style={{ fontFamily: fonts.display, fontSize: 15, margin: "0 0 10px" }}>{section.section}</h2>
          {section.items.map((item, i) => {
            const key = `${section.section}-${i}`;
            const open = openKey === key;
            return (
              <div
                key={key}
                style={{
                  background: colors.surface,
                  border: `1px solid ${colors.border}`,
                  borderRadius: 12,
                  marginBottom: 8,
                  overflow: "hidden"
                }}
              >
                <button
                  onClick={() => toggle(key)}
                  style={{
                    width: "100%",
                    background: "none",
                    border: "none",
                    padding: "12px 14px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    cursor: "pointer",
                    textAlign: "left"
                  }}
                >
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: colors.ink }}>{item.q}</span>
                  <ChevronDown
                    size={16}
                    color={colors.muted}
                    style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}
                  />
                </button>
                {open && (
                  <div style={{ padding: "0 14px 14px", fontSize: 13, color: colors.muted, lineHeight: 1.5 }}>{item.a}</div>
                )}
              </div>
            );
          })}
        </div>
      ))}

      <WhatsAppContact
        title="Une autre question ?"
        message="Ciao ! J'ai une question sur Spritz Connection."
        subtitle="Écris-nous directement sur WhatsApp : on te répond vite."
        style={{ marginTop: 20 }}
      />
    </div>
  );
}
