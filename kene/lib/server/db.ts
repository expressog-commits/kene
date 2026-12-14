import { FEATURES } from "@/lib/features";
import {
  DEMO_ACCOUNTS,
  FAKE_SEED_ACCOUNT_IDS,
  FAKE_SEED_ACTIVITY_IDS,
  FAKE_SEED_HOSPITAL_IDS,
  FAKE_SEED_PHARMACY_IDS,
  MEDICINES,
  seedState,
} from "@/lib/seed";
import type {
  ActivityItem,
  AppState,
  DemoAccount,
  Hospital,
  Medicine,
  Pharmacy,
  ProfessionalAccount,
  ProfessionalType,
  VerificationStatus,
} from "@/lib/types";
import { createRecoveryCode, createSalt, hashAccessCode } from "./crypto";
import { prisma } from "./prisma";

export interface AccountRecord extends ProfessionalAccount {
  codeHash: string;
  codeSalt: string;
  recoveryHash: string;
  recoverySalt: string;
}

export interface SessionRecord {
  tokenHash: string;
  accountId: string;
  createdAt: string;
  expiresAt: string;
}

export interface OutboxItem {
  id: string;
  to: string;
  accountId: string;
  managerName: string;
  establishmentName: string;
  recoveryCode: string;
  kind: "created" | "reset";
  attempts: number;
  nextAttemptAt: string;
  createdAt: string;
  lastError?: string;
}

const shared = globalThis as typeof globalThis & {
  __keneSeedPromise?: Promise<void>;
  __keneCatalogPromise?: Promise<void>;
  __keneCatalogSynced?: boolean;
};

function buildSeedAccounts() {
  return DEMO_ACCOUNTS.map((account) => {
    const codeSalt = createSalt();
    const recoverySalt = createSalt();
    return {
      id: account.id,
      type: account.type,
      establishmentId: account.establishmentId,
      email: account.email,
      managerName: account.managerName,
      role: account.role,
      createdAt: new Date(account.createdAt),
      lastLoginAt: null,
      codeSalt,
      codeHash: hashAccessCode(account.accessCode, codeSalt),
      recoverySalt,
      recoveryHash: hashAccessCode(account.recoveryCode, recoverySalt),
    };
  });
}

export async function resetDatabase(): Promise<void> {
  const seed = seedState();
  const accounts = buildSeedAccounts();

  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany();
    await tx.outboxEmail.deleteMany();
    await tx.stockItem.deleteMany();
    await tx.emergencyUnit.deleteMany();
    await tx.activityLog.deleteMany();
    await tx.account.deleteMany();
    await tx.appSetting.deleteMany();
    await tx.pharmacy.deleteMany();
    await tx.medicine.deleteMany();
    await tx.hospital.deleteMany();

    await tx.pharmacy.createMany({
      data: seed.pharmacies.map((pharmacy) => ({
        id: pharmacy.id,
        name: pharmacy.name,
        quartier: pharmacy.quartier,
        address: pharmacy.address,
        phone: pharmacy.phone,
        whatsapp: pharmacy.whatsapp,
        distanceKm: pharmacy.distanceKm,
        latitude: pharmacy.latitude,
        longitude: pharmacy.longitude,
        openFrom: pharmacy.openFrom,
        openTo: pharmacy.openTo,
        onDuty: pharmacy.onDuty,
        dutyNote: pharmacy.dutyNote,
        verificationStatus: pharmacy.verificationStatus,
        licenseNumber: pharmacy.licenseNumber,
        verifiedAt: pharmacy.verifiedAt ? new Date(pharmacy.verifiedAt) : null,
        updatedAt: pharmacy.updatedAt ? new Date(pharmacy.updatedAt) : new Date(),
      })),
    });

    await tx.medicine.createMany({
      data: seed.medicines.map((medicine) => ({
        id: medicine.id,
        name: medicine.name,
        dci: medicine.dci,
        form: medicine.form,
        category: medicine.category,
        basePrice: medicine.basePrice,
      })),
    });

    await tx.stockItem.createMany({
      data: seed.stock.map((item) => ({
        pharmacyId: item.pharmacyId,
        medicineId: item.medicineId,
        price: item.price,
        quantity: item.quantity,
        updatedAt: new Date(item.updatedAt),
      })),
    });

    await tx.hospital.createMany({
      data: seed.hospitals.map((hospital) => ({
        id: hospital.id,
        name: hospital.name,
        quartier: hospital.quartier,
        address: hospital.address,
        phone: hospital.phone,
        whatsapp: hospital.whatsapp,
        distanceKm: hospital.distanceKm,
        latitude: hospital.latitude,
        longitude: hospital.longitude,
        updatedAt: new Date(hospital.updatedAt),
      })),
    });

    await tx.emergencyUnit.createMany({
      data: seed.hospitals.flatMap((hospital) =>
        hospital.units.map((unit) => ({
          id: unit.id,
          hospitalId: hospital.id,
          label: unit.label,
          totalBeds: unit.totalBeds,
          occupiedBeds: unit.occupiedBeds,
          waitingMinutes: unit.waitingMinutes,
        })),
      ),
    });

    await tx.appSetting.create({
      data: {
        id: "default",
        activePharmacyId: seed.settings.activePharmacyId,
        activeHospitalId: seed.settings.activeHospitalId,
        plan: seed.settings.plan,
      },
    });

    await tx.activityLog.createMany({
      data: seed.activity.map((entry) => ({
        id: entry.id,
        at: new Date(entry.at),
        kind: entry.kind,
        label: entry.label,
      })),
    });

    await tx.account.createMany({
      data: accounts,
    });
  });

  shared.__keneCatalogSynced = false;
}

async function ensureAdminAccount(): Promise<void> {
  const existingAdmin = await prisma.account.findFirst({
    where: { type: "admin" },
    select: { id: true },
  });
  if (existingAdmin) {
    return;
  }

  const email = (process.env.KENE_ADMIN_EMAIL || "admin@kene.ci")
    .trim()
    .toLowerCase();
  const code = process.env.KENE_ADMIN_CODE?.trim() || "";
  if (!email || code.length < 6) {
    return;
  }
  const recoveryCode =
    process.env.KENE_ADMIN_RECOVERY_CODE?.trim() || createRecoveryCode();
  const codeSalt = createSalt();
  const recoverySalt = createSalt();

  await prisma.account.create({
    data: {
      id: "acc_admin_kene",
      type: "admin",
      establishmentId: "",
      email,
      managerName: "Administration Kéné",
      role: "Administrateur",
      createdAt: new Date(),
      lastLoginAt: null,
      codeSalt,
      codeHash: hashAccessCode(code, codeSalt),
      recoverySalt,
      recoveryHash: hashAccessCode(recoveryCode, recoverySalt),
    },
  });
}

export async function ensureProductionCatalog(): Promise<void> {
  if (shared.__keneCatalogSynced) {
    return;
  }
  if (shared.__keneCatalogPromise) {
    return shared.__keneCatalogPromise;
  }

  const run = (async () => {
    const fakeAccountIds = [...FAKE_SEED_ACCOUNT_IDS];
    const fakePharmacyIds = [...FAKE_SEED_PHARMACY_IDS];
    const fakeHospitalIds = [...FAKE_SEED_HOSPITAL_IDS];
    const fakeActivityIds = [...FAKE_SEED_ACTIVITY_IDS];

    await prisma.$transaction([
      prisma.session.deleteMany({
        where: { accountId: { in: fakeAccountIds } },
      }),
      prisma.account.deleteMany({
        where: { id: { in: fakeAccountIds } },
      }),
      prisma.stockItem.deleteMany({
        where: { pharmacyId: { in: fakePharmacyIds } },
      }),
      prisma.pharmacy.deleteMany({
        where: { id: { in: fakePharmacyIds } },
      }),
      prisma.hospital.deleteMany({
        where: { id: { in: fakeHospitalIds } },
      }),
      prisma.activityLog.deleteMany({
        where: { id: { in: fakeActivityIds } },
      }),
    ]);

    for (const medicine of MEDICINES) {
      await prisma.medicine.upsert({
        where: { id: medicine.id },
        update: {
          name: medicine.name,
          dci: medicine.dci,
          form: medicine.form,
          category: medicine.category,
          basePrice: medicine.basePrice,
        },
        create: {
          id: medicine.id,
          name: medicine.name,
          dci: medicine.dci,
          form: medicine.form,
          category: medicine.category,
          basePrice: medicine.basePrice,
        },
      });
    }

    await prisma.appSetting.upsert({
      where: { id: "default" },
      update: {},
      create: {
        id: "default",
        activePharmacyId: "",
        activeHospitalId: "",
        plan: "Standard",
      },
    });

    await ensureAdminAccount();

    shared.__keneCatalogSynced = true;
  })();

  shared.__keneCatalogPromise = run;
  try {
    await run;
  } finally {
    shared.__keneCatalogPromise = undefined;
  }
}

export async function ensureSeeded(): Promise<void> {
  if (shared.__keneSeedPromise) {
    return shared.__keneSeedPromise;
  }

  const run = (async () => {
    await ensureProductionCatalog();
  })();

  shared.__keneSeedPromise = run;
  try {
    await run;
  } finally {
    shared.__keneSeedPromise = undefined;
  }
}

export function mapAccountRecord(account: {
  id: string;
  type: string;
  establishmentId: string;
  email: string;
  managerName: string;
  role: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  codeHash: string;
  codeSalt: string;
  recoveryHash: string;
  recoverySalt: string;
}): AccountRecord {
  return {
    id: account.id,
    type: account.type as ProfessionalType,
    establishmentId: account.establishmentId,
    email: account.email,
    managerName: account.managerName,
    role: account.role,
    createdAt: account.createdAt.toISOString(),
    lastLoginAt: account.lastLoginAt ? account.lastLoginAt.toISOString() : undefined,
    codeHash: account.codeHash,
    codeSalt: account.codeSalt,
    recoveryHash: account.recoveryHash,
    recoverySalt: account.recoverySalt,
  };
}

export async function loadPublicState(
  auth: { account: AccountRecord } | null,
): Promise<AppState> {
  await ensureSeeded();

  const pharmacyWhere =
    auth?.account.type === "admin"
      ? undefined
      : auth?.account.type === "pharmacy"
        ? {
            OR: [
              { verificationStatus: "verified" },
              { id: auth.account.establishmentId },
            ],
          }
        : { verificationStatus: "verified" };

  const [pharmaciesRaw, medicinesRaw, hospitalsRaw, settingsRow, activityRaw] =
    await Promise.all([
      prisma.pharmacy.findMany({
        where: pharmacyWhere,
        orderBy: [{ distanceKm: "asc" }, { name: "asc" }],
      }),
      prisma.medicine.findMany(),
      FEATURES.hospitals
        ? prisma.hospital.findMany({
            include: { units: true },
            orderBy: [{ distanceKm: "asc" }, { name: "asc" }],
          })
        : Promise.resolve([]),
      prisma.appSetting.findUnique({ where: { id: "default" } }),
      auth?.account.type === "admin"
        ? prisma.activityLog.findMany({
            where: FEATURES.hospitals ? undefined : { kind: { not: "beds" } },
            orderBy: { at: "desc" },
            take: 40,
          })
        : Promise.resolve([]),
    ]);

  const pharmacies: Pharmacy[] = pharmaciesRaw.map((pharmacy) => ({
    id: pharmacy.id,
    name: pharmacy.name,
    quartier: pharmacy.quartier,
    address: pharmacy.address,
    phone: pharmacy.phone,
    whatsapp: pharmacy.whatsapp,
    distanceKm: pharmacy.distanceKm,
    latitude: pharmacy.latitude,
    longitude: pharmacy.longitude,
    openFrom: pharmacy.openFrom,
    openTo: pharmacy.openTo,
    onDuty: pharmacy.onDuty,
    dutyNote: pharmacy.dutyNote,
    verificationStatus: pharmacy.verificationStatus as VerificationStatus,
    licenseNumber: pharmacy.licenseNumber,
    verifiedAt: pharmacy.verifiedAt
      ? pharmacy.verifiedAt.toISOString()
      : undefined,
    updatedAt: pharmacy.updatedAt.toISOString(),
  }));

  const pharmacyIds = pharmacies.map((p) => p.id);
  const stockRaw = pharmacyIds.length
    ? await prisma.stockItem.findMany({
        where: { pharmacyId: { in: pharmacyIds } },
      })
    : [];

  const medicines: Medicine[] = medicinesRaw.map((medicine) => ({
    id: medicine.id,
    name: medicine.name,
    dci: medicine.dci,
    form: medicine.form,
    category: medicine.category,
    basePrice: medicine.basePrice,
  }));

  const hospitals: Hospital[] = hospitalsRaw.map((hospital) => ({
    id: hospital.id,
    name: hospital.name,
    quartier: hospital.quartier,
    address: hospital.address,
    phone: hospital.phone,
    whatsapp: hospital.whatsapp,
    distanceKm: hospital.distanceKm,
    latitude: hospital.latitude,
    longitude: hospital.longitude,
    updatedAt: hospital.updatedAt.toISOString(),
    units: hospital.units.map((unit) => ({
      id: unit.id,
      label: unit.label,
      totalBeds: unit.totalBeds,
      occupiedBeds: unit.occupiedBeds,
      waitingMinutes: unit.waitingMinutes,
    })),
  }));

  return {
    pharmacies,
    medicines,
    hospitals,
    stock: stockRaw.map((item) => ({
      pharmacyId: item.pharmacyId,
      medicineId: item.medicineId,
      price: item.price,
      quantity: item.quantity,
      updatedAt: item.updatedAt.toISOString(),
    })),
    settings: settingsRow
      ? {
          activePharmacyId: settingsRow.activePharmacyId,
          activeHospitalId: settingsRow.activeHospitalId,
          plan: settingsRow.plan,
        }
      : {
          activePharmacyId: "",
          activeHospitalId: "",
          plan: "Standard",
        },
    activity: activityRaw.map((entry) => ({
      id: entry.id,
      at: entry.at.toISOString(),
      kind: entry.kind as ActivityItem["kind"],
      label: entry.label,
    })),
  };
}

export async function getClaimedEstablishmentIds(): Promise<string[]> {
  const rows = await prisma.account.findMany({
    where: { establishmentId: { not: "" } },
    select: { establishmentId: true },
  });
  return rows.map((row) => row.establishmentId);
}

export function getVisibleDemoAccounts(): DemoAccount[] {
  if (!FEATURES.showDemoAccounts) return [];
  return DEMO_ACCOUNTS.filter(
    (account) =>
      account.type !== "admin" &&
      (FEATURES.hospitals || account.type !== "hospital"),
  );
}
