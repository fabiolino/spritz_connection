// Bon cadeau à imprimer : une page A4 dessinée dans un <canvas>, enregistrée en PDF.
// Moitié haute : le visuel. Moitié basse : prénom, message, code et QR code.
// Pliée en deux, la page tient dans une enveloppe A5.
import { loadImage, loadPosterFonts, qrImage, roundRect, wrap } from "./poster";
import { giftDesign } from "./giftCatalog";

const W = 1654; // A4 à 200 points par pouce
const H = 2339;
const NAVY = "#062B49";
const MUTED = "#5C6B7A";
const BODY = "'Space Grotesk', sans-serif";

const euro = (n) => n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";

export async function drawGift(canvas, card, url) {
  const [visual, qr] = await Promise.all([loadImage(giftDesign(card.design).src), qrImage(url), loadPosterFonts()]);
  const accent = card.design === "amore" ? "#C62A1E" : "#F05A19";
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";

  // Moitié haute
  const size = 1020;
  if (visual) {
    ctx.save();
    roundRect(ctx, (W - size) / 2, 75, size, size, 36);
    ctx.clip();
    ctx.drawImage(visual, (W - size) / 2, 75, size, size);
    ctx.restore();
  }

  // Repères de pliage, discrets
  ctx.strokeStyle = "#C9C2B2";
  ctx.lineWidth = 2;
  for (const x of [30, W - 80]) {
    ctx.beginPath();
    ctx.moveTo(x, H / 2);
    ctx.lineTo(x + 50, H / 2);
    ctx.stroke();
  }

  // Dédicace
  let y = H / 2 + 135;
  const line = (text, font, color, maxWidth) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, y, maxWidth);
  };
  line(card.recipient ? `Pour ${card.recipient}` : "Une soirée italienne t'attend", "700 82px Fraunces, serif", NAVY, 1300);
  if (card.message) {
    // Le message garde toute sa longueur : on réduit la taille plutôt que de le couper
    let px = 60;
    let lines;
    for (; px >= 34; px -= 2) {
      ctx.font = `400 ${px}px 'Caveat Brush', cursive`;
      lines = wrap(ctx, card.message, 1240, 99);
      if (lines.length * px * 1.2 <= 300) break;
    }
    y += 30;
    ctx.fillStyle = NAVY;
    lines.forEach((l) => {
      y += px * 1.2;
      ctx.fillText(l, W / 2, y, 1300);
    });
  }
  y += 95;
  line(card.design === "amore" ? `con amore, ${card.from}` : `De la part de ${card.from}`, "400 66px 'Caveat Brush', cursive", accent, 1300);

  // Encadré : à quoi donne droit le bon, code et QR
  const top = 1800;
  ctx.setLineDash([16, 12]);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  roundRect(ctx, 177, top, 1300, 330, 32);
  ctx.stroke();
  ctx.setLineDash([]);
  if (qr) ctx.drawImage(qr, 1180, top + 35, 260, 260);
  ctx.textAlign = "left";
  const left = (text, font, color, dy) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, 230, top + dy, 900);
  };
  left(card.label, `700 40px ${BODY}`, NAVY, 78);
  left(card.code, "700 58px Menlo, Consolas, monospace", accent, 160);
  left(`Valeur ${euro(card.value)}, pour une seule soirée`, `500 32px ${BODY}`, NAVY, 222);
  left(`À réserver avant le ${new Date(card.expiresAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`, `500 32px ${BODY}`, NAVY, 272);

  ctx.textAlign = "center";
  y = 2190;
  line("Scanne le QR code, choisis ta soirée, et le code se remplit à l'inscription. Selon les places disponibles.", `500 27px ${BODY}`, MUTED, 1420);
  y = 2234;
  line("Soirée plus chère : la différence se paie en ligne. Moins chère : le reste n'est ni rendu ni reporté.", `500 27px ${BODY}`, MUTED, 1420);
  y = 2278;
  line(`Conditions : ${new URL("/conditions", url).href.replace(/^https?:\/\//, "")}`, `500 27px ${BODY}`, MUTED, 1420);
}

// PDF minimal : une page A4 contenant l'image JPEG de la page
export function jpegToPdf(jpeg, width, height) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (d) => {
    const bytes = typeof d === "string" ? enc.encode(d) : d;
    parts.push(bytes);
    length += bytes.length;
  };
  const obj = (n, ...body) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };
  const draw = "q 595.28 0 0 841.89 0 0 cm /I Do Q";
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>");
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream");
  obj(5, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const xref = length;
  push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(offsets[n]).padStart(10, "0")} 00000 n \n`).join("")}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}

export async function giftPdf(card, url) {
  const canvas = document.createElement("canvas");
  await drawGift(canvas, card, url);
  const blob = await new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("image vide"))), "image/jpeg", 0.92));
  const pdf = jpegToPdf(new Uint8Array(await blob.arrayBuffer()), W, H);
  return new File([pdf], "il-regalo-bon-cadeau.pdf", { type: "application/pdf" });
}

// Téléphone : feuille de partage (imprimer, enregistrer, envoyer). Ordinateur : téléchargement.
export async function saveGiftPdf(file) {
  if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  }
  const href = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = href;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
}
