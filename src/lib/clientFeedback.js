// Questions posées au commanditaire d'une soirée privée (page, serveur et Admin)
export const CLIENT_RATINGS = [
  { key: "global", label: "Votre note globale" },
  { key: "animation", label: "L'animation" },
  { key: "organisation", label: "L'organisation et les échanges avant la soirée" },
  { key: "ambiance", label: "L'ambiance et la participation des invités" },
  { key: "app", label: "Les invitations et inscriptions dans l'app" }
];

const YES_NO = [
  { key: "oui", label: "Oui" },
  { key: "peut-etre", label: "Peut-être" },
  { key: "non", label: "Non" }
];
export const CLIENT_CHOICES = [
  { key: "again", label: "Referiez-vous une soirée avec nous ?", options: YES_NO },
  { key: "recommend", label: "Nous recommanderiez-vous ?", options: YES_NO }
];

export const CLIENT_TEXTS = [
  { key: "liked", label: "Ce que vous avez le plus apprécié" },
  { key: "improve", label: "Ce que nous pourrions améliorer" }
];

export const choiceLabel = (question, key) => question.options.find((o) => o.key === key)?.label || "";
