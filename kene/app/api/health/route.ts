import { NextResponse } from "next/server";
import { ensureSeeded } from "@/lib/server/db";
import { clientKey, jsonError } from "@/lib/server/http";
import { prisma } from "@/lib/server/prisma";
import { rateLimit } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

const HEALTH_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const limit = rateLimit(clientKey(request, "health"), 60, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de requêtes. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  try {
    await ensureSeeded();
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        ok: true,
        status: "healthy",
        database: "ok",
        timestamp: new Date().toISOString(),
      },
      { headers: HEALTH_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { error: "Base de données indisponible." },
      { status: 503, headers: HEALTH_HEADERS },
    );
  }
}
