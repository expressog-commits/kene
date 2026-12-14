import { getAuth, publicSession } from "@/lib/server/auth";
import {
  ensureSeeded,
  getClaimedEstablishmentIds,
  getVisibleDemoAccounts,
  loadPublicState,
} from "@/lib/server/db";
import { clientKey, jsonError, jsonOk } from "@/lib/server/http";
import { processOutbox } from "@/lib/server/outbox";
import { rateLimit } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limit = rateLimit(clientKey(request, "state"), 120, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de requêtes. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  try {
    await ensureSeeded();
    void processOutbox();
    const auth = await getAuth();
    const isAdmin = auth?.account.type === "admin";
    const [state, session, claimedEstablishmentIds] = await Promise.all([
      loadPublicState(auth),
      auth
        ? publicSession(auth.account, auth.session.createdAt)
        : Promise.resolve(null),
      isAdmin ? getClaimedEstablishmentIds() : Promise.resolve([]),
    ]);

    return jsonOk({
      state,
      session,
      claimedEstablishmentIds,
      demoAccounts: getVisibleDemoAccounts(),
    });
  } catch {
    return jsonError("Données indisponibles.", 500);
  }
}
