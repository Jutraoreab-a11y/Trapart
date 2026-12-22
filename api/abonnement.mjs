// Donne l'offre réelle du compte connecté (seule source de vérité de l'app).
// GET ?session=cs_… au retour du paiement : confirme tout de suite auprès de Stripe, sans attendre le webhook.
import { json, sameOrigin } from "../lib/http.mjs";
import { stripe } from "../lib/stripe.mjs";
import { userFromRequest, supabaseReady, getAbonnement } from "../lib/supabase.mjs";
import { synchroniser, estActif, placesMvp } from "../lib/abonnement.mjs";

const HEURE = 3600e3;

export async function GET(request) {
  if (!sameOrigin(request)) return json({ error: "Origine non autorisée" }, 403);
  if (!supabaseReady()) return json({ error: "Les comptes FALT ne sont pas encore activés." }, 503);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Connectez-vous pour voir votre abonnement." }, 401);
  try {
    const sid = new URL(request.url).searchParams.get("session") || "";
    let ab = null;
    if (/^cs_[A-Za-z0-9_]{10,200}$/.test(sid)) {
      const s = await stripe("GET", "checkout/sessions/" + sid).catch(() => null);
      // La session doit appartenir à ce compte : on ne récupère pas l'abonnement d'un autre.
      if (s && s.status === "complete" && s.client_reference_id === user.id && s.subscription) ab = await synchroniser(s.subscription, user.id);
    }
    if (!ab) ab = await getAbonnement(user.id);
    // Filet de sécurité si un webhook a été manqué : relecture chez Stripe au plus une fois par heure.
    if (ab && ab.stripe_subscription_id && ab.updated_at && Date.now() - new Date(ab.updated_at).getTime() > HEURE) {
      ab = (await synchroniser(ab.stripe_subscription_id, user.id).catch(() => null)) || ab;
    }
    const actif = estActif(ab);
    return json({
      plan: actif ? ab.plan : "", billing: actif ? ab.billing : null, mvp: actif && !!ab.mvp,
      status: ab ? ab.status : null, fin: ab ? ab.current_period_end : null,
      gerable: !!(ab && ab.stripe_customer_id), places_mvp: await placesMvp(),
    }, 200, { "Cache-Control": "no-store" });
  } catch (e) {
    console.error("abonnement :", e.message);
    return json({ error: "Abonnement illisible pour le moment." }, 502);
  }
}
