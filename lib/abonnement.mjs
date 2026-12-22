// Règles d'abonnement FALT : l'offre vient toujours de Stripe, jamais du navigateur.
import { stripe } from "./stripe.mjs";
import { upsertAbonnement, lireAbonnements } from "./supabase.mjs";

export const MVP_MAX = 50;
// past_due : Stripe relance encore la carte, l'accès reste ouvert pendant ce temps.
export const ACTIFS = ["trialing", "active", "past_due"];
export const estActif = ab => !!ab && ACTIFS.includes(ab.status);

// Retrouve l'offre à partir du tarif réellement payé. Un tarif inconnu n'ouvre aucun droit.
export function offreDuTarif(priceId) {
  for (const [nom, plan, mvp] of [["PRO", "pro", false], ["ULTRA", "ultra", false], ["MVP", "ultra", true]])
    for (const f of ["MENSUEL", "ANNUEL"])
      if (priceId && process.env[`STRIPE_PRICE_${nom}_${f}`] === priceId) return { plan, mvp, billing: f.toLowerCase() };
  return null;
}

const idDe = x => (typeof x === "string" ? x : (x && x.id) || null);

export function ligneDepuis(sub, userId) {
  const item = sub.items && sub.items.data && sub.items.data[0];
  const offre = offreDuTarif(item && item.price && item.price.id);
  const fin = sub.current_period_end || (item && item.current_period_end);
  if (!offre || !userId) return null;
  return {
    user_id: userId, ...offre, status: sub.status,
    stripe_customer_id: idDe(sub.customer), stripe_subscription_id: sub.id,
    current_period_end: fin ? new Date(fin * 1000).toISOString() : null,
  };
}

// Relit l'abonnement chez Stripe et l'enregistre. L'ordre d'arrivée des événements n'a donc pas d'importance.
export async function synchroniser(subId, userIdConnu) {
  const sub = await stripe("GET", "subscriptions/" + encodeURIComponent(subId));
  let userId = userIdConnu || (sub.metadata && sub.metadata.user_id);
  if (!userId) userId = ((await lireAbonnements("stripe_subscription_id=eq." + encodeURIComponent(sub.id)))[0] || {}).user_id;
  const ligne = ligneDepuis(sub, userId);
  if (!ligne) return null;
  // La fin d'un ancien abonnement ne coupe pas celui qui l'a remplacé.
  const actuel = (await lireAbonnements("user_id=eq." + encodeURIComponent(userId)))[0];
  if (actuel && actuel.stripe_subscription_id !== sub.id && estActif(actuel) && !estActif(ligne)) return actuel;
  await upsertAbonnement(ligne);
  return ligne;
}

export async function placesMvp() {
  const pris = await lireAbonnements(`mvp=eq.true&status=in.(${ACTIFS.join(",")})`, "user_id");
  return Math.max(0, MVP_MAX - pris.length);
}
