import React from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { colors, fonts } from "../lib/theme";

// Conditions de la formule « l'app seule » pour les lieux partenaires,
// avec l'accord de traitement des données (article 28 du RGPD).
const UPDATED = "30 décembre 2026";
const CONTACT = "fabio@spritzconnection.fr";

const SECTIONS = [
  {
    title: "1. Objet",
    paragraphs: [
      "Les présentes conditions s'appliquent aux lieux (restaurants, bars, salles) qui utilisent l'application Spritz Connection pour publier et gérer leurs propres soirées, dans la formule « l'app seule ». Elles sont acceptées par le lieu lorsqu'il publie sa première soirée depuis son espace.",
      "Spritz Connection est édité par Fabio Casilli, entrepreneur individuel, SIRET 877 504 050 00015, 41 rue de la Procession, 75015 Paris, France."
    ]
  },
  {
    title: "2. Ce que comprend la formule",
    paragraphs: [
      "Le lieu accède à un espace privé, par un lien personnel, qui lui permet de créer, modifier et supprimer ses soirées, de suivre les inscrits en temps réel, de contrôler les billets à l'entrée et de confirmer les paiements reçus.",
      "Les soirées du lieu sont publiées dans l'application et visibles par l'ensemble de ses utilisateurs, au même titre que celles des autres lieux. Réciproquement, les personnes qui s'inscrivent aux soirées du lieu découvrent les soirées des autres lieux présents dans l'application.",
      "Une formation à la prise en main est assurée par Spritz Connection au démarrage."
    ]
  },
  {
    title: "3. Prix",
    paragraphs: [
      "L'utilisation est gratuite pendant les 3 premiers mois, à compter de la publication de la première soirée du lieu.",
      "À l'issue de cette période, et si le lieu continue d'utiliser l'application, Spritz Connection facture une commission de 5 % hors taxes sur les ventes réalisées via l'application (montants des réservations payées pour les soirées du lieu). Il n'y a ni abonnement, ni frais d'installation, ni engagement de durée.",
      "La commission est facturée chaque mois, sur la base des réservations payées enregistrées dans l'application le mois précédent. Le lieu peut cesser à tout moment d'utiliser la formule ; les soirées déjà vendues restent dues selon les mêmes conditions."
    ]
  },
  {
    title: "4. Rôle du lieu : organisateur et vendeur",
    paragraphs: [
      "Le lieu est l'organisateur et le vendeur de ses soirées. Il fixe librement leur contenu, leur prix et le nombre de places. Le paiement des participants est versé directement sur son compte SumUp, par son propre lien de paiement.",
      "Le lieu s'engage à confirmer dans son espace les paiements reçus (bouton « Paiement reçu ») ; une réservation non confirmée est libérée au bout de 24 heures, et au plus tard au début de la soirée.",
      "Le lieu est responsable du bon déroulement de ses soirées, de leur conformité à la réglementation applicable à son établissement, de l'information des participants en cas d'annulation ou de modification, et des éventuels remboursements.",
      "Le lieu s'interdit de publier des soirées dont le contenu serait illicite, trompeur ou contraire à l'esprit convivial de l'application. Spritz Connection peut retirer une telle soirée après en avoir informé le lieu."
    ]
  },
  {
    title: "5. Rôle de Spritz Connection",
    paragraphs: [
      "Spritz Connection fournit l'application et s'efforce d'en assurer la disponibilité, sans garantie d'un fonctionnement ininterrompu. Spritz Connection n'est pas l'organisateur des soirées du lieu et n'encaisse aucune somme pour son compte.",
      "Spritz Connection reste responsable des comptes des utilisateurs de l'application et de leurs données d'inscription, conformément à sa politique de confidentialité."
    ]
  },
  {
    title: "6. Données personnelles des participants (article 28 du RGPD)",
    paragraphs: [
      "Pour la billetterie des soirées du lieu, Spritz Connection traite pour le compte du lieu les données des personnes qui réservent : nom, prénom, téléphone, email, nombre de places, noms des accompagnants, options choisies, statut du paiement et de l'entrée. Sont aussi traités le nom, le téléphone et l'email des accompagnants qui les laissent à l'arrivée. Le lieu accède à la liste de ses soirées dans son espace. L'email n'y figure que si la personne l'a donné après avoir été informée de cette transmission. Sur la page « Espace des lieux » de spritzconnection.fr, ouverte lieu par lieu, les noms et les coordonnées ne sont plus affichés 7 jours après la soirée.",
      "Spritz Connection s'engage à ne traiter ces données que pour la billetterie et la gestion des entrées des soirées du lieu ; à en garantir la confidentialité et la sécurité (accès par lien personnel ou par code envoyé à l'adresse email du lieu, base de données hébergée dans l'Union européenne) ; à n'y faire accéder que les personnes qui en ont besoin ; à aider le lieu à répondre aux demandes des personnes concernées ; à l'informer sans délai de toute violation de données dont il aurait connaissance ; et à supprimer ou restituer ces données à la fin de la collaboration, sous réserve des obligations légales de conservation.",
      "Les sous-traitants ultérieurs utilisés sont l'hébergeur de la base de données (Supabase, serveurs en Union européenne), l'hébergeur de l'application (Vercel, dont certains traitements ont lieu aux États-Unis, dans le cadre des clauses contractuelles types de la Commission européenne), l'hébergeur du site spritzconnection.fr (Hatchable, société américaine : la liste passe par ses serveurs quand le lieu la consulte sur le site, sans y être conservée) et le service d'envoi d'emails (Brevo, France). Le lieu en est informé par les présentes et sera prévenu de tout changement.",
      "De son côté, le lieu s'engage à n'utiliser les données consultées dans son espace que pour préparer l'accueil des participants et les joindre au sujet de la soirée concernée, jamais pour ses promotions ; à supprimer après la soirée tout fichier téléchargé ; à garder confidentiels son lien et ses codes d'accès et à ne pas les partager hors de son équipe."
    ]
  },
  {
    title: "7. Durée et fin de la collaboration",
    paragraphs: [
      "La formule est conclue sans durée minimale. Chacune des parties peut y mettre fin à tout moment, par simple email. Le lien d'accès du lieu est alors désactivé ; les soirées déjà vendues sont honorées par le lieu."
    ]
  },
  {
    title: "8. Contact",
    paragraphs: [`Pour toute question : ${CONTACT}.`]
  }
];

export default function VenueTerms() {
  const navigate = useNavigate();
  const p = { fontSize: 14, lineHeight: 1.65, margin: "0 0 10px", color: colors.ink };
  return (
    <div style={{ padding: "0 20px 48px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "18px 0 6px" }}>
        <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))} style={{ background: "none", border: "none", color: colors.ink, cursor: "pointer" }} aria-label="Retour">
          <ChevronLeft size={22} />
        </button>
        <h1 style={{ fontFamily: fonts.display, fontSize: 22, margin: 0, color: colors.navy }}>Conditions des lieux partenaires</h1>
      </div>
      <p style={{ ...p, color: colors.muted, fontSize: 12.5 }}>Formule « l'app seule » · Dernière mise à jour : {UPDATED}</p>
      {SECTIONS.map((section) => (
        <section key={section.title} style={{ marginTop: 22 }}>
          <h2 style={{ fontFamily: fonts.display, fontSize: 17, color: colors.navy, margin: "0 0 8px" }}>{section.title}</h2>
          {section.paragraphs.map((paragraph, j) => <p key={j} style={p}>{paragraph}</p>)}
        </section>
      ))}
    </div>
  );
}
