// Déploiement Vercel : POST /api/sumup-webhook
// À configurer dans le tableau de bord SumUp comme URL de webhook :
//   https://spritz-connection.vercel.app/api/sumup-webhook
//
// Règle importante : SumUp relance la notification (après 1 min, 5 min, 20 min, puis 2 h)
// tant qu'on ne répond pas 2xx. On ne répond donc « reçu » (200) qu'une fois le paiement
// réellement traité ; en cas d'erreur temporaire (SumUp ou base injoignable, billet non
// envoyé), on répond 500 pour que SumUp renvoie la notification et qu'on réessaie.
// Le traitement est répétable sans risque : la place n'est comptée qu'une fois
// (mise à jour conditionnelle paid=false → true) et le billet n'est envoyé qu'une fois
// (confirmation_sent_at).

import { createClient } from "@supabase/supabase-js";
import { sendRegistrationEmail } from "./_email.js";
import { settleGiftCard } from "./_giftcards.js";
import { settleSospesi, thankGiver } from "./_sospeso.js";
import { addTaken, settleReferralOnPaid, sumupCredentials } from "./_registration.js";

const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

function retryLater(res, reason, detail) {
  console.error("Webhook SumUp — à réessayer :", reason, detail || "");
  return res.status(500).json({ received: false, retry: true, reason });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Méthode non autorisée" });
  }

  const checkoutId = req.body?.id;
  if (!checkoutId) {
    return res.status(200).json({ received: true, skipped: "no checkout id" });
  }

  try {
    // Quelle inscription, et quel compte SumUp l'a encaissée (compte du lieu ou compte Spritz Connection) ?
    const { data: known, error: knownError } = await supabaseAdmin
      .from("registrations")
      .select("id, sumup_account")
      .eq("sumup_checkout_id", checkoutId)
      .maybeSingle();
    if (knownError) return retryLater(res, "lecture inscription", knownError.message);
    if (!known) {
      // Achat d'une carte cadeau ?
      const { data: card, error: cardError } = await supabaseAdmin.from("gift_cards").select("*").eq("sumup_checkout_id", checkoutId).maybeSingle();
      if (cardError) return retryLater(res, "lecture bon cadeau", cardError.message);
      if (card) {
        const result = await settleGiftCard(supabaseAdmin, card);
        if (result.retry) return retryLater(res, result.retry, card.id);
        return res.status(200).json({ received: true, giftCard: true });
      }
      // Place offerte à un inconnu, achetée seule ? (table absente avant la migration : on continue)
      const { data: gifts } = await supabaseAdmin.from("sospesi").select("purchase_id").eq("sumup_checkout_id", checkoutId).limit(1);
      if (gifts?.length) {
        const result = await settleSospesi(supabaseAdmin, gifts[0].purchase_id);
        if (result.retry) return retryLater(res, result.retry, gifts[0].purchase_id);
        return res.status(200).json({ received: true, sospeso: true });
      }
      // Paiement qui ne vient pas de l'app (ou déjà supprimé) : rien à faire, inutile de relancer
      return res.status(200).json({ received: true, skipped: "unknown checkout" });
    }

    const creds = sumupCredentials(known.sumup_account);
    if (!creds) {
      // Jamais de repli silencieux sur le compte Spritz : on laisse SumUp relancer le temps de corriger la configuration
      return retryLater(res, "compte SumUp non configuré", known.sumup_account || "(compte par défaut)");
    }

    let verifyRes;
    let checkout;
    try {
      verifyRes = await fetch(`https://api.sumup.com/v0.1/checkouts/${encodeURIComponent(checkoutId)}`, {
        headers: { Authorization: `Bearer ${creds.apiKey}` }
      });
      checkout = await verifyRes.json().catch(() => ({}));
    } catch (e) {
      return retryLater(res, "SumUp injoignable", e?.message);
    }
    if (!verifyRes.ok) return retryLater(res, "vérification SumUp refusée", verifyRes.status);

    // Le paiement doit avoir été encaissé sur le compte attendu
    if (checkout.merchant_code && checkout.merchant_code !== creds.merchantCode) {
      console.error("Webhook SumUp : compte marchand inattendu pour", checkoutId);
      return res.status(200).json({ received: true, status: checkout.status, mismatch: true });
    }

    if (checkout.status !== "PAID") {
      // PENDING / FAILED / EXPIRED : rien n'est confirmé. Un paiement intégré ne bloque aucune place
      // tant qu'il n'est pas payé, il n'y a donc rien à libérer.
      return res.status(200).json({ received: true, status: checkout.status });
    }

    // Mise à jour conditionnelle : si la page billet a déjà confirmé le paiement,
    // rien ne se passe (la place n'est comptée qu'une seule fois).
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("registrations")
      .update({ paid: true, paid_at: new Date().toISOString() })
      .eq("sumup_checkout_id", checkoutId)
      .eq("paid", false)
      .select("id, event_id, quantity, user_id, used_referral_credit");
    if (updateError) return retryLater(res, "enregistrement du paiement", updateError.message);
    const reg = updated && updated[0];

    if (reg) {
      // Une inscription de groupe occupe autant de places que de personnes
      if (reg.event_id) await addTaken(supabaseAdmin, reg.event_id, reg.quantity || 1);
      await settleReferralOnPaid(supabaseAdmin, reg);
    }

    // Billet : envoyé une seule fois. Si l'envoi échoue alors que la personne a une adresse,
    // on demande à SumUp de relancer : le prochain passage réessaiera l'envoi.
    const { data: state, error: stateError } = await supabaseAdmin
      .from("registrations")
      .select("id, guest_email, user_id, confirmation_sent_at")
      .eq("id", known.id)
      .maybeSingle();
    if (stateError) return retryLater(res, "lecture après paiement", stateError.message);
    if (state && !state.confirmation_sent_at && (state.guest_email || state.user_id)) {
      const sent = await sendRegistrationEmail(supabaseAdmin, state.id);
      if (!sent) return retryLater(res, "billet non envoyé", state.id);
    }

    if (!(await thankGiver(supabaseAdmin, "source_registration_id", known.id))) return retryLater(res, "merci non envoyé (place offerte)", known.id);

    return res.status(200).json({ received: true, status: checkout.status });
  } catch (err) {
    return retryLater(res, "erreur inattendue", err?.message);
  }
}
