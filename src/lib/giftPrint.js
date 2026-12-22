// Bon cadeau à imprimer : une page A4 dessinée dans un <canvas>, enregistrée en PDF.
// Tout est à fond perdu : moitié haute = recto, moitié basse = verso (dédicace, code, QR code).
// Pliée en deux, impression à l'extérieur, la page tient dans une enveloppe A5.
import { loadImage, loadPosterFonts, qrImage, roundRect, wrap } from "./poster";
import { giftDesign, giftValidity } from "./giftCatalog";

const W = 1654; // A4 à 200 points par pouce
const H = 2339;
const FOLD = 1170; // pli : recto au-dessus, verso en dessous
const NAVY = "#062B49";
const BODY = "'Space Grotesk', sans-serif";

const euro = (n) => n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";

// Confettis du logo, sur les bords du verso
const CONFETTI = [
  [70, 70, 15, "#F05A19"], [150, 130, 9, "#4A8FC0"], [60, 190, 10, "#FFC52B"], [240, 62, 10, "#DC4326"], [340, 96, 8, "#2B5BAB"],
  [900, 60, 11, "#FFC52B"], [985, 120, 14, "#DC4326"], [800, 88, 8, "#4A8FC0"], [1010, 235, 9, "#2B5BAB"], [50, 330, 8, "#DC4326"],
  [66, 1000, 12, "#4A8FC0"], [130, 1085, 15, "#DC4326"], [230, 1115, 9, "#FFC52B"], [55, 1115, 9, "#F05A19"], [1000, 1000, 10, "#F05A19"],
  [935, 1095, 14, "#2B5BAB"], [820, 1122, 9, "#DC4326"], [1015, 1110, 9, "#FFC52B"], [48, 700, 9, "#FFC52B"], [1018, 690, 8, "#4A8FC0"]
];

export async function drawGift(canvas, card, url) {
  const amore = card.design === "amore";
  const [front, qr] = await Promise.all([
    loadImage(`/cadeaux/impression-${giftDesign(card.design).id}.jpg`),
    qrImage(url),
    loadPosterFonts()
  ]);
  if (!front || !qr) throw new Error("visuel ou QR code indisponible");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const accent = amore ? "#C62A1E" : "#F05A19";
  const panel = amore ? "#A8201F" : NAVY;

  // Recto : moitié haute, jusqu'aux bords
  ctx.drawImage(front, 0, 0, W, FOLD);

  // Verso : moitié basse, jusqu'aux bords. À gauche la dédicace, à droite le bon
  ctx.save();
  ctx.translate(0, FOLD);
  const h = H - FOLD;
  const split = 1060;
  ctx.fillStyle = "#FDF3E6";
  ctx.fillRect(0, 0, split, h);
  CONFETTI.forEach(([x, y, r, color]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.textAlign = "center";
  const cx = split / 2;
  const name = card.recipient ? `Pour ${card.recipient}` : "Pour toi";
  const message =
    card.message ||
    (amore ? "Trois verres, trois lieux, une promenade à l'italienne." : "Une soirée italienne t'attend. Choisis ta date, on s'occupe du reste.");
  const sign = amore ? `con amore, ${card.from}` : `De la part de ${card.from}`;
  // Le message remplit la place disponible, sans jamais être coupé
  let px = 92;
  let lines = [];
  for (; px > 34; px -= 2) {
    ctx.font = `400 ${px}px 'Caveat Brush', cursive`;
    lines = wrap(ctx, message, 840, 99);
    if (lines.length * px * 1.16 <= 480) break;
  }
  const block = 105 + 45 + lines.length * px * 1.16 + 45 + 78;
  let y = (h - block) / 2 + 85;
  ctx.fillStyle = NAVY;
  ctx.font = "700 100px Fraunces, serif";
  ctx.fillText(name, cx, y, 860);
  y += 65;
  ctx.font = `400 ${px}px 'Caveat Brush', cursive`;
  lines.forEach((l) => {
    y += px * 1.16;
    ctx.fillText(l, cx, y, 860);
  });
  y += 115;
  ctx.fillStyle = accent;
  ctx.font = "400 74px 'Caveat Brush', cursive";
  ctx.fillText(sign, cx, y, 860);

  // Le bon : panneau de couleur, comme le talon d'un billet
  const pw = W - split;
  const px0 = split + pw / 2;
  ctx.fillStyle = panel;
  ctx.fillRect(split, 0, pw, h);
  ctx.fillStyle = "#FDF3E6";
  for (let d = 24; d < h; d += 48) {
    ctx.beginPath();
    ctx.arc(split, d, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const text = (t, font, color, ty, max = 500) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(t, px0, ty, max);
  };
  const [title, who] = card.label.split(" — ");
  text(title, "700 52px Fraunces, serif", "#FFFFFF", 112);
  if (who) text(who, `500 34px ${BODY}`, "#FFFFFF", 162);
  text(euro(card.value), "700 92px Fraunces, serif", "#FFC52B", 268);
  ctx.fillStyle = "#FFFFFF";
  roundRect(ctx, px0 - 180, 312, 360, 360, 26);
  ctx.fill();
  ctx.drawImage(qr, px0 - 162, 330, 324, 324);
  text(card.code, "700 47px Menlo, Consolas, monospace", "#FFFFFF", 742);
  const bought = new Date(card.paidAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const [v1, v2] = amore ? ["Valable le", giftValidity(card.design).replace("Valable le ", "")] : ["Valable 1 an à partir de la date d'achat", `Acheté le ${bought}`];
  text(v1, `500 28px ${BODY}`, "#FFFFFF", 802, 530);
  text(v2, `700 34px ${BODY}`, "#FFFFFF", 848);
  [
    ...(amore
      ? ["Scanne le QR code pour réserver tes places.", "3 verres : un dans chacun des 3 lieux.", "Selon les places disponibles."]
      : [
          "Scanne le QR code et choisis ta soirée,",
          "selon les places disponibles.",
          "Plus chère : la différence se paie en ligne.",
          "Moins chère : le reste n'est ni rendu ni reporté."
        ]),
    new URL("/conditions", url).href.replace(/^https?:\/\//, "")
  ].forEach((t, i) => text(t, `500 23px ${BODY}`, "rgba(255,255,255,0.88)", 916 + i * 34));
  ctx.restore();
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
