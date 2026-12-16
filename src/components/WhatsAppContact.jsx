import React from "react";
import { colors, fonts } from "../lib/theme";
import { whatsappContactUrl } from "../lib/contact";

export function WhatsAppGlyph({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4a.5.5 0 0 0 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.2-.2-.4-.3Z" />
    </svg>
  );
}

// Bouton « Nous écrire sur WhatsApp » (WhatsApp Business de Spritz Connection).
// variant "card" : encadré avec titre ; "button" : simple bouton pleine largeur.
export default function WhatsAppContact({ message, title = "Une question ?", subtitle = "Écris-nous directement sur WhatsApp, on te répond vite.", label = "Nous écrire sur WhatsApp", variant = "card", style }) {
  const link = (
    <a
      href={whatsappContactUrl(message)}
      target="_blank"
      rel="noreferrer"
      style={{
        width: "100%",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        background: "#25D366",
        color: "#fff",
        borderRadius: 14,
        padding: 12,
        fontSize: 14,
        fontWeight: 700,
        textDecoration: "none",
        ...(variant === "button" ? style : null)
      }}
    >
      <WhatsAppGlyph size={17} /> {label}
    </a>
  );
  if (variant === "button") return link;
  return (
    <div
      style={{
        background: colors.surface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        padding: 14,
        boxShadow: "0 3px 10px rgba(6,43,73,0.05)",
        ...style
      }}
    >
      <div style={{ fontFamily: fonts.display, fontSize: 15, fontWeight: 700, marginBottom: 4 }}>{title}</div>
      <p style={{ fontSize: 11.5, color: colors.muted, margin: "0 0 10px", lineHeight: 1.4 }}>{subtitle}</p>
      {link}
    </div>
  );
}
