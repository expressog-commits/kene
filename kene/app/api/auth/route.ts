import { randomUUID } from "node:crypto";
import { z } from "zod";
import { serviceId } from "@/lib/engine";
import { FEATURES } from "@/lib/features";
import { ABIDJAN_CENTER, coordsForQuartier, haversineKm } from "@/lib/geo";
import { logActivity } from "@/lib/server/activity";
import {
  clearSessionCookie,
  createSession,
  establishmentName,
  getAuth,
  publicSession,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSession,
  setSessionCookie,
} from "@/lib/server/auth";
import {
  createRecoveryCode,
  createSalt,
  hashAccessCode,
  verifyAccessCode,
} from "@/lib/server/crypto";
import {
  ensureSeeded,
  getClaimedEstablishmentIds,
  getVisibleDemoAccounts,
  loadPublicState,
  mapAccountRecord,
  type AccountRecord,
} from "@/lib/server/db";
import {
  clientKey,
  isSameOrigin,
  isValidEmail,
  isValidPhone,
  jsonError,
  jsonOk,
  parseZod,
  rawTrimmed,
  readJson,
  text,
} from "@/lib/server/http";
import { isMailConfigured } from "@/lib/server/mailer";
import { enqueueRecoveryEmail, processOutbox } from "@/lib/server/outbox";
import { prisma } from "@/lib/server/prisma";
import { rateLimit } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

const DUMMY_SALT = createSalt();
const DUMMY_HASH = hashAccessCode("kene-dummy-check", DUMMY_SALT);

const loginSchema = z.object({
  action: z.literal("login"),
  email: z.string().max(160),
  code: z.string(),
});

const registerSchema = z.object({
  action: z.literal("register"),
  type: z.enum(["pharmacy", "hospital"]),
  email: z.string().max(160),
  accessCode: z.string().optional(),
  code: z.string().optional(),
  managerName: z.string().max(80),
  role: z.string().max(80).optional(),
  existingEstablishmentId: z.string().max(60).optional(),
  name: z.string().max(120).optional(),
  quartier: z.string().max(80).optional(),
  address: z.string().max(180).optional(),
  phone: z.string().max(40).optional(),
  licenseNumber: z.string().max(60).optional(),
});

const recoverSchema = z.object({
  action: z.literal("recover"),
  email: z.string().max(160),
  recoveryCode: z.string().max(40),
  newCode: z.string(),
});

const changeCodeSchema = z.object({
  action: z.literal("change-code"),
  current: z.string(),
  next: z.string(),
});

async function sessionPayload(account: AccountRecord, signedInAt: string) {
  const isAdmin = account.type === "admin";
  const [state, session, claimedEstablishmentIds] = await Promise.all([
    loadPublicState({ account }),
    publicSession(account, signedInAt),
    isAdmin ? getClaimedEstablishmentIds() : Promise.resolve([]),
  ]);
  return {
    state,
    session,
    claimedEstablishmentIds,
    demoAccounts: getVisibleDemoAccounts(),
  };
}

export async function GET(request: Request) {
  const limit = rateLimit(clientKey(request, "auth:get"), 120, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de requêtes. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  try {
    await ensureSeeded();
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

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return jsonError("Origine non autorisée.", 403);
  }

  const body = await readJson(request);
  if (!body) return jsonError("Requête invalide.");

  const action = text(body.action, 40);

  try {
    await ensureSeeded();
    if (action === "login") return await login(request, body);
    if (action === "register") return await register(request, body);
    if (action === "logout") return await logout();
    if (action === "change-code") return await changeCode(request, body);
    if (action === "recover") return await recover(request, body);
    return jsonError("Action inconnue.");
  } catch {
    return jsonError("Une erreur serveur est survenue.", 500);
  }
}

async function login(request: Request, body: Record<string, unknown>) {
  const ipLimit = rateLimit(clientKey(request, "login:ip"), 20, 15 * 60_000);
  if (!ipLimit.allowed) {
    return jsonError(
      `Trop de tentatives. Réessayez dans ${ipLimit.retryAfter} secondes.`,
      429,
    );
  }

  const parsed = parseZod(loginSchema, body);
  if (!parsed.success) {
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  const email = text(parsed.data.email, 160).toLowerCase();
  const code = rawTrimmed(parsed.data.code);

  const limit = rateLimit(clientKey(request, `login:${email}`), 8, 15 * 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de tentatives. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  if (!isValidEmail(email) || !code || code.length > 72) {
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  const row = await prisma.account.findUnique({ where: { email } });
  if (!row) {
    verifyAccessCode(code, DUMMY_SALT, DUMMY_HASH);
    return jsonError("Email ou mot de passe incorrect.", 401);
  }
  if (!verifyAccessCode(code, row.codeSalt, row.codeHash)) {
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  if (row.type === "hospital" && !FEATURES.hospitals) {
    return jsonError("L'espace hôpital est actuellement désactivé.", 403);
  }

  const now = new Date();
  const updated = await prisma.account.update({
    where: { id: row.id },
    data: { lastLoginAt: now },
  });
  const account = mapAccountRecord(updated);
  await revokeSession();
  const token = await createSession(account.id);
  setSessionCookie(token);

  const labelName = await establishmentName(account);
  const spaceLabel =
    account.type === "admin"
      ? "administration"
      : account.type === "pharmacy"
        ? "pharmacie"
        : "hôpital";
  await logActivity(
    account.type === "admin" ? "admin" : "system",
    `Connexion au back-office ${spaceLabel} — ${labelName}.`,
  );

  return jsonOk(await sessionPayload(account, now.toISOString()));
}

async function register(request: Request, body: Record<string, unknown>) {
  const limit = rateLimit(clientKey(request, "register"), 5, 60 * 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de créations de compte. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  const parsed = parseZod(registerSchema, body);
  if (!parsed.success) {
    return jsonError(parsed.error);
  }

  const { type } = parsed.data;
  if (type === "hospital" && !FEATURES.hospitals) {
    return jsonError("L'inscription hôpital est actuellement désactivée.", 403);
  }

  const email = text(parsed.data.email, 160).toLowerCase();
  const code = rawTrimmed(parsed.data.accessCode ?? parsed.data.code);
  const managerName = text(parsed.data.managerName, 80);
  const role = text(parsed.data.role, 80);
  const existingEstablishmentId = text(parsed.data.existingEstablishmentId, 60);
  const name = text(parsed.data.name, 120);
  const quartier = text(parsed.data.quartier, 80);
  const address = text(parsed.data.address, 180);
  const phone = text(parsed.data.phone, 40);
  const licenseNumber = text(parsed.data.licenseNumber, 60);

  if (!isValidEmail(email)) return jsonError("Adresse email invalide.");
  if (code.length < 6 || code.length > 72) {
    return jsonError(
      "Le mot de passe doit contenir entre 6 et 72 caractères.",
    );
  }
  if (!managerName) return jsonError("Indiquez le nom du responsable.");

  const emailTaken = await prisma.account.findUnique({ where: { email } });
  if (emailTaken) {
    return jsonError("Un compte existe déjà avec cet email.", 409);
  }

  if (existingEstablishmentId) {
    return jsonError("Veuillez créer la fiche de votre pharmacie.", 400);
  }

  if (!name || !quartier || !address || !phone) {
    return jsonError(
      "Complétez le nom, le quartier, l'adresse et le téléphone.",
    );
  }
  if (!isValidPhone(phone)) {
    return jsonError("Numéro de téléphone invalide (8 à 15 chiffres requis).");
  }

  const establishmentId = randomUUID();
  const estName = name;

  const now = new Date();
  const codeSalt = createSalt();
  const recoveryCode = createRecoveryCode();
  const recoverySalt = createSalt();
  const accountId = randomUUID();
  const finalRole =
    role ||
    (type === "pharmacy"
      ? "Pharmacien responsable"
      : "Responsable des urgences");

  const createdRow = await prisma.$transaction(async (tx) => {
    const coords = coordsForQuartier(quartier);
    const distanceKm = haversineKm(ABIDJAN_CENTER, coords);

    if (type === "pharmacy") {
      await tx.pharmacy.create({
        data: {
          id: establishmentId,
          name,
          quartier,
          address,
          phone,
          whatsapp: phone,
          distanceKm,
          latitude: coords.lat,
          longitude: coords.lng,
          openFrom: 8,
          openTo: 20,
          onDuty: false,
          dutyNote: "",
          verificationStatus: "pending",
          licenseNumber,
          verifiedAt: null,
          updatedAt: now,
        },
      });
    } else {
      await tx.hospital.create({
        data: {
          id: establishmentId,
          name,
          quartier,
          address,
          phone,
          whatsapp: phone,
          distanceKm,
          latitude: coords.lat,
          longitude: coords.lng,
          updatedAt: now,
          units: {
            create: {
              id: serviceId("Urgences adultes", []),
              label: "Urgences adultes",
              totalBeds: 10,
              occupiedBeds: 0,
              waitingMinutes: 15,
            },
          },
        },
      });
    }

    return tx.account.create({
      data: {
        id: accountId,
        type,
        establishmentId,
        email,
        managerName,
        role: finalRole,
        createdAt: now,
        lastLoginAt: now,
        codeSalt,
        codeHash: hashAccessCode(code, codeSalt),
        recoverySalt,
        recoveryHash: hashAccessCode(recoveryCode, recoverySalt),
      },
    });
  });

  const account = mapAccountRecord(createdRow);
  const token = await createSession(account.id);
  setSessionCookie(token);

  await logActivity(
    type === "pharmacy" ? "pharmacy" : "system",
    `Création du compte ${type === "pharmacy" ? "pharmacie" : "hôpital"} — ${estName}.`,
  );

  if (isMailConfigured()) {
    await enqueueRecoveryEmail({
      accountId: account.id,
      to: account.email,
      managerName: account.managerName,
      establishmentName: estName,
      recoveryCode,
      kind: "created",
    });
    void processOutbox();
  }

  return jsonOk({
    ...(await sessionPayload(account, now.toISOString())),
    recoveryCode,
  });
}

async function recover(request: Request, body: Record<string, unknown>) {
  const ipLimit = rateLimit(clientKey(request, "recover:ip"), 10, 15 * 60_000);
  if (!ipLimit.allowed) {
    return jsonError(
      `Trop de tentatives. Réessayez dans ${ipLimit.retryAfter} secondes.`,
      429,
    );
  }

  const rawEmail = text(body.email, 160).toLowerCase();
  const limit = rateLimit(
    clientKey(request, `recover:${rawEmail}`),
    5,
    15 * 60_000,
  );
  if (!limit.allowed) {
    return jsonError(
      `Trop de tentatives. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  const parsed = parseZod(recoverSchema, body);
  if (!parsed.success) {
    return jsonError("Email ou code de secours incorrect.", 401);
  }

  const email = text(parsed.data.email, 160).toLowerCase();
  const recoveryCode = text(parsed.data.recoveryCode, 40).toUpperCase();
  const newCode = rawTrimmed(parsed.data.newCode);

  if (!isValidEmail(email) || !recoveryCode) {
    return jsonError("Email ou code de secours incorrect.", 401);
  }
  if (newCode.length < 6 || newCode.length > 72) {
    return jsonError(
      "Le nouveau mot de passe doit contenir entre 6 et 72 caractères.",
    );
  }

  const row = await prisma.account.findUnique({ where: { email } });
  if (
    !row ||
    !row.recoveryHash ||
    !row.recoverySalt ||
    !verifyAccessCode(recoveryCode, row.recoverySalt, row.recoveryHash)
  ) {
    return jsonError("Email ou code de secours incorrect.", 401);
  }

  const codeSalt = createSalt();
  const nextRecoveryCode = createRecoveryCode();
  const recoverySalt = createSalt();

  await prisma.account.update({
    where: { id: row.id },
    data: {
      codeSalt,
      codeHash: hashAccessCode(newCode, codeSalt),
      recoverySalt,
      recoveryHash: hashAccessCode(nextRecoveryCode, recoverySalt),
    },
  });

  await revokeAllSessions(row.id);
  clearSessionCookie();

  const account = mapAccountRecord(row);
  const labelName = await establishmentName(account);
  await logActivity(
    "system",
    `Code d'accès réinitialisé par code de secours — ${labelName}.`,
  );

  if (isMailConfigured()) {
    await enqueueRecoveryEmail({
      accountId: account.id,
      to: account.email,
      managerName: account.managerName,
      establishmentName: labelName,
      recoveryCode: nextRecoveryCode,
      kind: "reset",
    });
    void processOutbox();
  }

  return jsonOk({
    recovered: true,
    newRecoveryCode: nextRecoveryCode,
  });
}

async function logout() {
  const auth = await getAuth();
  if (auth) {
    const labelName = await establishmentName(auth.account);
    await logActivity("system", `Déconnexion du back-office — ${labelName}.`);
    await revokeSession();
  }
  clearSessionCookie();

  const state = await loadPublicState(null);

  return jsonOk({
    state,
    session: null,
    claimedEstablishmentIds: [],
    demoAccounts: getVisibleDemoAccounts(),
  });
}

async function changeCode(
  request: Request,
  body: Record<string, unknown>,
) {
  const limit = rateLimit(clientKey(request, "code-change"), 10, 15 * 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de tentatives. Réessayez dans ${limit.retryAfter} secondes.`,
      429,
    );
  }

  const parsed = parseZod(changeCodeSchema, body);
  if (!parsed.success) {
    return jsonError(parsed.error);
  }

  const current = rawTrimmed(parsed.data.current);
  const next = rawTrimmed(parsed.data.next);
  if (next.length < 6 || next.length > 72) {
    return jsonError(
      "Le nouveau mot de passe doit contenir entre 6 et 72 caractères.",
    );
  }

  const auth = await getAuth();
  if (!auth) {
    return jsonError("Connectez-vous pour modifier le mot de passe.", 401);
  }

  if (
    !current ||
    current.length > 72 ||
    !verifyAccessCode(current, auth.account.codeSalt, auth.account.codeHash)
  ) {
    return jsonError("Mot de passe actuel incorrect.", 401);
  }
  if (current === next) {
    return jsonError("Le nouveau mot de passe est identique à l'actuel.");
  }

  const salt = createSalt();
  await prisma.account.update({
    where: { id: auth.account.id },
    data: {
      codeSalt: salt,
      codeHash: hashAccessCode(next, salt),
    },
  });

  await revokeOtherSessions(auth.account.id);
  await logActivity(
    "system",
    `Mot de passe modifié — ${await establishmentName(auth.account)}.`,
  );

  return jsonOk(
    await sessionPayload(auth.account, new Date().toISOString()),
  );
}
