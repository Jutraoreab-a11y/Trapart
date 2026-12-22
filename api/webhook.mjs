// Reçoit les événements Stripe et met à jour l'abonnement en base.
// Variables : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Événements à cocher dans Stripe : checkout.session.completed, customer.subscription.created,
// customer.subscription.updated, customer.subscription.deleted
import { json } from "../lib/http.mjs";
import { verifyWebhook } from "../lib/stripe.mjs";
import { supabaseReady } from "../lib/supabase.mjs";
import { synchroniser } from "../lib/abonnement.mjs";

export async function POST(request) {
  const raw = await request.text();
  if (!verifyWebhook(raw, request.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET)) return json({ error: "Signature invalide" }, 400);
  if (!supabaseReady()) return json({ error: "Base de données non configurée" }, 503);
  try {
    const evt = JSON.parse(raw), obj = evt.data.object;
    if (evt.type === "checkout.session.completed" && obj.mode === "subscription" && obj.subscription) {
      await synchroniser(obj.subscription, obj.client_reference_id);
    } else if (/^customer\.subscription\.(created|updated|deleted)$/.test(evt.type)) {
      await synchroniser(obj.id);
    }
  } catch (e) {
    console.error("webhook Stripe :", e.message);
    return json({ error: "Traitement impossible" }, 500); // Stripe réessaiera
  }
  return json({ received: true });
}
