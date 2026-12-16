// Configuration publique des comptes FALT (adresse de la base et clé publique « anon »).
// Ces deux valeurs sont faites pour être lues par le navigateur ; la clé service ne sort jamais d'ici.
import { json } from "../lib/http.mjs";

export function GET() {
  const url = process.env.SUPABASE_URL || "";
  const anon = process.env.SUPABASE_ANON_KEY || "";
  if (!url || !anon) return json({ actif: false }, 200, { "Cache-Control": "no-store" });
  return json({ actif: true, url, anon }, 200, { "Cache-Control": "public, max-age=300" });
}
