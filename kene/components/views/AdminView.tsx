"use client";

import { useMemo, useState } from "react";
import { useStore } from "../store";
import { Badge, Card, cn } from "../ui";
import {
  IconCheck,
  IconClock,
  IconLock,
  IconLogout,
  IconMapPin,
  IconPhone,
  IconSearch,
  IconShield,
  IconTrash,
} from "../icons";
import { FEATURES } from "@/lib/features";
import { timeAgo } from "@/lib/format";
import { COMMUNE_COORDS } from "@/lib/geo";
import type { ActivityItem, Pharmacy, VerificationStatus } from "@/lib/types";

const ABIDJAN_COMMUNES = Object.keys(COMMUNE_COORDS);
const HOURS = Array.from({ length: 25 }, (_, hour) => hour);

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const STATUS_META: Record<
  VerificationStatus,
  { label: string; tone: "green" | "amber" | "red" }
> = {
  verified: { label: "Validée", tone: "green" },
  pending: { label: "En attente", tone: "amber" },
  suspended: { label: "Suspendue", tone: "red" },
};

const ACTIVITY_KIND_META: Record<
  ActivityItem["kind"],
  { label: string; tone: "green" | "amber" | "blue" | "violet" | "neutral" }
> = {
  admin: { label: "Admin", tone: "violet" },
  pharmacy: { label: "Officine", tone: "green" },
  stock: { label: "Stock", tone: "blue" },
  beds: { label: FEATURES.hospitals ? "Urgences" : "Activité", tone: "amber" },
  system: { label: "Système", tone: "neutral" },
};

export default function AdminView() {
  const {
    state,
    session,
    claimedEstablishmentIds,
    setPharmacyVerification,
    adminCreatePharmacy,
    adminUpdatePharmacy,
    adminDeletePharmacy,
    adminResetPassword,
    signOut,
    changeAccessCode,
    notify,
  } = useStore();

  const [statusFilter, setStatusFilter] = useState<
    "all" | VerificationStatus
  >(() =>
    state.pharmacies.some(
      (pharmacy) => pharmacy.verificationStatus === "pending",
    )
      ? "pending"
      : "all",
  );
  const [query, setQuery] = useState("");
  const [busyPharmacyId, setBusyPharmacyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resetPasswordId, setResetPasswordId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetPasswordError, setResetPasswordError] = useState<string | null>(
    null,
  );
  const [resetPasswordBusy, setResetPasswordBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createQuartier, setCreateQuartier] = useState(
    ABIDJAN_COMMUNES[0] ?? "Cocody",
  );
  const [createAddress, setCreateAddress] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createWhatsapp, setCreateWhatsapp] = useState("");
  const [createLicense, setCreateLicense] = useState("");
  const [createOpenFrom, setCreateOpenFrom] = useState(8);
  const [createOpenTo, setCreateOpenTo] = useState(20);
  const [createOnDuty, setCreateOnDuty] = useState(false);
  const [createDutyNote, setCreateDutyNote] = useState("");
  const [createStatus, setCreateStatus] =
    useState<VerificationStatus>("verified");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);

  const [editingPharmacyId, setEditingPharmacyId] = useState<string | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editQuartier, setEditQuartier] = useState(
    ABIDJAN_COMMUNES[0] ?? "Cocody",
  );
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editWhatsapp, setEditWhatsapp] = useState("");
  const [editLicense, setEditLicense] = useState("");
  const [editOpenFrom, setEditOpenFrom] = useState(8);
  const [editOpenTo, setEditOpenTo] = useState(20);
  const [editDutyNote, setEditDutyNote] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  const [currentCode, setCurrentCode] = useState("");
  const [nextCode, setNextCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeSaved, setCodeSaved] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);

  const counts = useMemo(() => {
    let verified = 0;
    let pending = 0;
    let suspended = 0;
    for (const pharmacy of state.pharmacies) {
      if (pharmacy.verificationStatus === "verified") verified += 1;
      else if (pharmacy.verificationStatus === "pending") pending += 1;
      else suspended += 1;
    }
    return {
      total: state.pharmacies.length,
      verified,
      pending,
      suspended,
    };
  }, [state.pharmacies]);

  const stockStatsByPharmacy = useMemo(() => {
    const map = new Map<string, { total: number; inStock: number }>();
    for (const item of state.stock) {
      const current = map.get(item.pharmacyId) ?? { total: 0, inStock: 0 };
      current.total += 1;
      if (item.quantity > 0) current.inStock += 1;
      map.set(item.pharmacyId, current);
    }
    return map;
  }, [state.stock]);

  const filteredPharmacies = useMemo(() => {
    const term = normalizeText(query.trim());
    const weight: Record<VerificationStatus, number> = {
      pending: 0,
      verified: 1,
      suspended: 2,
    };
    return [...state.pharmacies]
      .filter((pharmacy) => {
        if (
          statusFilter !== "all" &&
          pharmacy.verificationStatus !== statusFilter
        ) {
          return false;
        }
        if (!term) return true;
        return (
          normalizeText(pharmacy.name).includes(term) ||
          normalizeText(pharmacy.quartier).includes(term) ||
          normalizeText(pharmacy.licenseNumber).includes(term)
        );
      })
      .sort((a, b) => {
        const diff =
          weight[a.verificationStatus] - weight[b.verificationStatus];
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
  }, [state.pharmacies, statusFilter, query]);

  if (!session || session.type !== "admin") return null;

  const handleVerification = async (
    pharmacyId: string,
    pharmacyName: string,
    nextStatus: VerificationStatus,
  ) => {
    if (busyPharmacyId) return;
    setConfirmDeleteId(null);
    setActionError(null);
    setBusyPharmacyId(pharmacyId);
    const result = await setPharmacyVerification(pharmacyId, nextStatus);
    setBusyPharmacyId(null);
    if (!result.ok) {
      const message =
        result.error ?? "Impossible de modifier le statut de cette officine.";
      setActionError(message);
      notify(message);
      return;
    }
    const label =
      nextStatus === "verified"
        ? "validée et rendue visible aux patients"
        : nextStatus === "pending"
          ? "remise en attente de validation"
          : "suspendue";
    notify(`${pharmacyName} ${label}.`);
  };

  const handleDelete = async (pharmacyId: string, pharmacyName: string) => {
    if (busyPharmacyId) return;
    if (confirmDeleteId !== pharmacyId) {
      setConfirmDeleteId(pharmacyId);
      return;
    }
    setActionError(null);
    setBusyPharmacyId(pharmacyId);
    const result = await adminDeletePharmacy(pharmacyId);
    setBusyPharmacyId(null);
    setConfirmDeleteId(null);
    if (!result.ok) {
      const message =
        result.error ?? "Impossible de supprimer cette officine.";
      setActionError(message);
      notify(message);
      return;
    }
    notify(`${pharmacyName} supprimée.`);
  };

  const handleResetPassword = async (
    event: React.FormEvent<HTMLFormElement>,
    pharmacyId: string,
    pharmacyName: string,
  ) => {
    event.preventDefault();
    if (resetPasswordBusy) return;

    const trimmed = resetPasswordValue.trim();
    if (trimmed.length < 6 || trimmed.length > 72) {
      setResetPasswordError(
        "Le mot de passe doit contenir entre 6 et 72 caractères.",
      );
      return;
    }

    setResetPasswordBusy(true);
    setResetPasswordError(null);
    const result = await adminResetPassword(pharmacyId, resetPasswordValue);
    setResetPasswordBusy(false);

    if (!result.ok) {
      setResetPasswordError(
        result.error ?? "Impossible de modifier le mot de passe.",
      );
      return;
    }

    setResetPasswordId(null);
    setResetPasswordValue("");
    setResetPasswordError(null);
    notify("Mot de passe mis à jour pour " + pharmacyName + ".");
  };

  const resetCreateForm = () => {
    setCreateName("");
    setCreateQuartier(ABIDJAN_COMMUNES[0] ?? "Cocody");
    setCreateAddress("");
    setCreatePhone("");
    setCreateWhatsapp("");
    setCreateLicense("");
    setCreateOpenFrom(8);
    setCreateOpenTo(20);
    setCreateOnDuty(false);
    setCreateDutyNote("");
    setCreateStatus("verified");
    setCreateError(null);
  };

  const handleCreatePharmacy = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (createBusy) return;

    const name = createName.trim();
    const address = createAddress.trim();
    const phone = createPhone.trim();
    const whatsapp = createWhatsapp.trim();
    const licenseNumber = createLicense.trim();
    const dutyNote = createDutyNote.trim();

    if (!name || !address || !phone) {
      setCreateError(
        "Renseignez le nom, l'adresse et le numéro de téléphone de la pharmacie.",
      );
      return;
    }
    if (createOpenTo <= createOpenFrom) {
      setCreateError(
        "L'heure de fermeture doit être postérieure à l'heure d'ouverture.",
      );
      return;
    }

    setCreateBusy(true);
    setCreateError(null);
    const result = await adminCreatePharmacy({
      name,
      quartier: createQuartier,
      address,
      phone,
      whatsapp: whatsapp || undefined,
      licenseNumber: licenseNumber || undefined,
      openFrom: createOpenFrom,
      openTo: createOpenTo,
      onDuty: createOnDuty,
      dutyNote: createOnDuty && dutyNote ? dutyNote : undefined,
      verificationStatus: createStatus,
    });
    setCreateBusy(false);

    if (!result.ok) {
      setCreateError(
        result.error ?? "Impossible d'ajouter cette pharmacie.",
      );
      return;
    }

    resetCreateForm();
    setShowCreateForm(false);
    notify(`${name} ajoutée.`);
  };

  const openEditForm = (pharmacy: Pharmacy) => {
    if (editingPharmacyId === pharmacy.id) {
      setEditingPharmacyId(null);
      setEditError(null);
      return;
    }
    setEditingPharmacyId(pharmacy.id);
    setEditName(pharmacy.name);
    setEditQuartier(pharmacy.quartier || (ABIDJAN_COMMUNES[0] ?? "Cocody"));
    setEditAddress(pharmacy.address);
    setEditPhone(pharmacy.phone);
    setEditWhatsapp(pharmacy.whatsapp ?? "");
    setEditLicense(pharmacy.licenseNumber ?? "");
    setEditOpenFrom(pharmacy.openFrom);
    setEditOpenTo(pharmacy.openTo);
    setEditDutyNote(pharmacy.dutyNote ?? "");
    setEditError(null);
    setResetPasswordId(null);
    setResetPasswordValue("");
    setResetPasswordError(null);
    setConfirmDeleteId(null);
  };

  const handleToggleDuty = async (pharmacy: Pharmacy) => {
    if (busyPharmacyId) return;
    setConfirmDeleteId(null);
    setActionError(null);
    setBusyPharmacyId(pharmacy.id);
    const nextOnDuty = !pharmacy.onDuty;
    const result = await adminUpdatePharmacy(pharmacy.id, {
      onDuty: nextOnDuty,
    });
    setBusyPharmacyId(null);
    if (!result.ok) {
      const message =
        result.error ?? "Impossible de modifier le statut de garde.";
      setActionError(message);
      notify(message);
      return;
    }
    notify(
      nextOnDuty
        ? `${pharmacy.name} mise de garde.`
        : `${pharmacy.name} retirée de la garde.`,
    );
  };

  const handleEditPharmacy = async (
    event: React.FormEvent<HTMLFormElement>,
    pharmacy: Pharmacy,
  ) => {
    event.preventDefault();
    if (editBusy) return;

    const name = editName.trim();
    const address = editAddress.trim();
    const phone = editPhone.trim();
    const whatsapp = editWhatsapp.trim();
    const licenseNumber = editLicense.trim();
    const dutyNote = editDutyNote.trim();

    if (!name || !address || !phone) {
      setEditError(
        "Renseignez le nom, l'adresse et le numéro de téléphone de la pharmacie.",
      );
      return;
    }
    if (editOpenTo <= editOpenFrom) {
      setEditError(
        "L'heure de fermeture doit être postérieure à l'heure d'ouverture.",
      );
      return;
    }

    setEditBusy(true);
    setEditError(null);
    const result = await adminUpdatePharmacy(pharmacy.id, {
      name,
      quartier: editQuartier,
      address,
      phone,
      whatsapp,
      licenseNumber,
      openFrom: editOpenFrom,
      openTo: editOpenTo,
      ...(pharmacy.onDuty ? { dutyNote } : {}),
    });
    setEditBusy(false);

    if (!result.ok) {
      setEditError(
        result.error ?? "Impossible de mettre à jour cette pharmacie.",
      );
      return;
    }

    setEditingPharmacyId(null);
    setEditError(null);
    notify(`${name} mise à jour.`);
  };

  return (
    <div className="space-y-4">
      <Card className="px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold text-ink-900">
              Validées : <span className="tabular-nums text-emerald-700">{counts.verified}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-semibold text-ink-900">
              En attente : <span className="tabular-nums text-amber-700">{counts.pending}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-semibold text-ink-900">
              Suspendues : <span className="tabular-nums text-rose-700">{counts.suspended}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={showCreateForm}
              onClick={() => {
                setShowCreateForm((prev) => !prev);
                setCreateError(null);
              }}
              className="btn-primary px-4 py-2 text-xs"
            >
              {showCreateForm ? "Fermer le formulaire" : "+ Ajouter une pharmacie"}
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                notify("Déconnecté de l'espace administration.");
              }}
              className="btn-secondary px-3 py-2 text-xs"
              title={`Connecté en tant que ${session.managerName}`}
            >
              <IconLogout className="h-3.5 w-3.5" />
              Quitter
            </button>
          </div>
        </div>
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink-900">Officines</h2>
          <span className="text-xs text-slate-500">
            {filteredPharmacies.length} affichée
            {filteredPharmacies.length > 1 ? "s" : ""} sur {counts.total}
          </span>
        </div>

        {showCreateForm ? (
          <form
            onSubmit={handleCreatePharmacy}
            className="mt-4 space-y-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                Nouvelle pharmacie réelle
              </h3>
              <span className="text-[11px] text-slate-500">
                Les champs marqués * sont obligatoires
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="admin-create-name">
                  Nom de la pharmacie *
                </label>
                <input
                  id="admin-create-name"
                  className="input"
                  placeholder="Pharmacie Sainte-Marie"
                  value={createName}
                  onChange={(event) => {
                    setCreateName(event.target.value);
                    setCreateError(null);
                  }}
                />
              </div>

              <div>
                <label className="label" htmlFor="admin-create-quartier">
                  Commune *
                </label>
                <select
                  id="admin-create-quartier"
                  className="input"
                  value={createQuartier}
                  onChange={(event) => {
                    setCreateQuartier(event.target.value);
                    setCreateError(null);
                  }}
                >
                  {ABIDJAN_COMMUNES.map((commune) => (
                    <option key={commune} value={commune}>
                      {commune}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="label" htmlFor="admin-create-address">
                  Adresse et repères *
                </label>
                <input
                  id="admin-create-address"
                  className="input"
                  placeholder="Boulevard Latrille, face à la station"
                  value={createAddress}
                  onChange={(event) => {
                    setCreateAddress(event.target.value);
                    setCreateError(null);
                  }}
                />
              </div>

              <div>
                <label className="label" htmlFor="admin-create-phone">
                  Téléphone *
                </label>
                <input
                  id="admin-create-phone"
                  type="tel"
                  className="input"
                  placeholder="+225 07 00 00 00 00"
                  value={createPhone}
                  onChange={(event) => {
                    setCreatePhone(event.target.value);
                    setCreateError(null);
                  }}
                />
              </div>

              <div>
                <label className="label" htmlFor="admin-create-whatsapp">
                  WhatsApp (optionnel)
                </label>
                <input
                  id="admin-create-whatsapp"
                  type="tel"
                  className="input"
                  placeholder="+225 07 00 00 00 00"
                  value={createWhatsapp}
                  onChange={(event) => {
                    setCreateWhatsapp(event.target.value);
                    setCreateError(null);
                  }}
                />
              </div>

              <div>
                <label className="label" htmlFor="admin-create-license">
                  N° d&apos;agrément ONP (optionnel)
                </label>
                <input
                  id="admin-create-license"
                  className="input font-mono"
                  placeholder="CI-ONP-2026-0842"
                  maxLength={60}
                  value={createLicense}
                  onChange={(event) => {
                    setCreateLicense(event.target.value);
                    setCreateError(null);
                  }}
                />
              </div>

              <div>
                <label className="label" htmlFor="admin-create-status">
                  Statut initial
                </label>
                <select
                  id="admin-create-status"
                  className="input"
                  value={createStatus}
                  onChange={(event) => {
                    setCreateStatus(event.target.value as VerificationStatus);
                    setCreateError(null);
                  }}
                >
                  <option value="verified">Validée (visible patients)</option>
                  <option value="pending">En attente de validation</option>
                </select>
              </div>

              <div>
                <label className="label" htmlFor="admin-create-open-from">
                  Heure d&apos;ouverture
                </label>
                <select
                  id="admin-create-open-from"
                  className="input"
                  value={createOpenFrom}
                  onChange={(event) => {
                    setCreateOpenFrom(Number(event.target.value));
                    setCreateError(null);
                  }}
                >
                  {HOURS.slice(0, 24).map((hour) => (
                    <option key={hour} value={hour}>
                      {String(hour).padStart(2, "0")} h 00
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label" htmlFor="admin-create-open-to">
                  Heure de fermeture
                </label>
                <select
                  id="admin-create-open-to"
                  className="input"
                  value={createOpenTo}
                  onChange={(event) => {
                    setCreateOpenTo(Number(event.target.value));
                    setCreateError(null);
                  }}
                >
                  {HOURS.slice(1).map((hour) => (
                    <option key={hour} value={hour}>
                      {String(hour).padStart(2, "0")} h 00
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-900">
                  <input
                    type="checkbox"
                    checked={createOnDuty}
                    onChange={(event) => {
                      setCreateOnDuty(event.target.checked);
                      setCreateError(null);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>De garde 24 h/24</span>
                </label>
                {createOnDuty ? (
                  <input
                    aria-label="Précision de garde (optionnel)"
                    className="input py-1.5 text-xs sm:flex-1"
                    placeholder="Précision de garde (optionnel, ex. Garde semaine)"
                    value={createDutyNote}
                    onChange={(event) => {
                      setCreateDutyNote(event.target.value);
                      setCreateError(null);
                    }}
                  />
                ) : null}
              </div>
            </div>

            {createError ? (
              <p
                role="alert"
                className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                {createError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetCreateForm();
                  setShowCreateForm(false);
                }}
                className="btn-secondary px-3 py-2 text-xs"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={createBusy}
                className="btn-primary px-4 py-2 text-xs"
              >
                <IconCheck className="h-3.5 w-3.5" />
                {createBusy ? "Enregistrement…" : "Ajouter la pharmacie"}
              </button>
            </div>
          </form>
        ) : null}

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div
            role="group"
            aria-label="Filtrer par statut de validation"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { key: "all", label: `Toutes (${counts.total})` },
                { key: "pending", label: `En attente (${counts.pending})` },
                { key: "verified", label: `Validées (${counts.verified})` },
                { key: "suspended", label: `Suspendues (${counts.suspended})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                aria-pressed={statusFilter === tab.key}
                className={cn(
                  "rounded-lg border px-2.5 py-2 text-[11px] font-medium transition",
                  statusFilter === tab.key
                    ? tab.key === "pending"
                      ? "border-sun-300 bg-sun-50 text-sun-800"
                      : tab.key === "suspended"
                        ? "border-red-200 bg-red-50 text-red-700"
                        : "border-brand-500 bg-brand-50 text-brand-800"
                    : "border-slate-200 text-slate-600 hover:border-slate-300",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:min-w-[220px] sm:flex-1">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              aria-label="Rechercher une officine par nom, commune ou numéro d'agrément"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nom, commune ou n° d'agrément…"
              className="input py-2 pl-8 text-xs"
            />
          </div>
        </div>

        {actionError ? (
          <p
            role="alert"
            className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {actionError}
          </p>
        ) : null}

        {state.pharmacies.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-ink-900">
              Aucune pharmacie enregistrée pour le moment
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Ajoutez directement une pharmacie réelle vérifiée ou attendez que
              les officines s&apos;inscrivent depuis l&apos;espace professionnel.
            </p>
            {!showCreateForm ? (
              <button
                type="button"
                onClick={() => {
                  setShowCreateForm(true);
                  setCreateError(null);
                }}
                className="btn-primary mt-4 px-4 py-2 text-xs"
              >
                + Ajouter une pharmacie
              </button>
            ) : null}
          </div>
        ) : filteredPharmacies.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-xs text-slate-500">
              Aucune officine ne correspond à ce filtre.
            </p>
            {(query.trim() || statusFilter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("all");
                }}
                className="btn-secondary mt-3 px-3 py-1.5 text-[11px]"
              >
                Afficher toutes les officines
              </button>
            )}
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {filteredPharmacies.map((pharmacy) => {
              const meta = STATUS_META[pharmacy.verificationStatus];
              const stockCounts = stockStatsByPharmacy.get(pharmacy.id) ?? {
                total: 0,
                inStock: 0,
              };
              const isBusy = busyPharmacyId === pharmacy.id;
              const isClaimed = claimedEstablishmentIds.includes(pharmacy.id);
              const isResetOpen = resetPasswordId === pharmacy.id;
              const isEditOpen = editingPharmacyId === pharmacy.id;

              return (
                <li key={pharmacy.id} className="py-4">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink-900">
                          {pharmacy.name}
                        </p>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {pharmacy.onDuty ? (
                          <Badge tone="blue">De garde 24 h/24</Badge>
                        ) : null}
                      </div>

                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 break-words text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <IconMapPin className="h-3.5 w-3.5 shrink-0" />
                          {pharmacy.quartier} · {pharmacy.address}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <IconPhone className="h-3.5 w-3.5 shrink-0" />
                          {pharmacy.phone}
                        </span>
                      </p>

                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="font-mono font-medium text-ink-900">
                          Agrément : {pharmacy.licenseNumber || "Non renseigné"}
                        </span>
                        <span>
                          {stockCounts.total} référence
                          {stockCounts.total > 1 ? "s" : ""} ({stockCounts.inStock}{" "}
                          en stock)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <IconClock className="h-3.5 w-3.5" />
                          {pharmacy.updatedAt
                            ? `maj ${timeAgo(pharmacy.updatedAt)}`
                            : "—"}
                        </span>
                      </p>

                      {pharmacy.onDuty && pharmacy.dutyNote ? (
                        <p className="text-[11px] text-brand-700">
                          Garde : {pharmacy.dutyNote}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                      <button
                        type="button"
                        disabled={
                          isBusy || pharmacy.verificationStatus === "verified"
                        }
                        onClick={() =>
                          handleVerification(
                            pharmacy.id,
                            pharmacy.name,
                            "verified",
                          )
                        }
                        className="btn-primary px-3 py-2 text-[11px]"
                      >
                        <IconCheck className="h-3.5 w-3.5" />
                        Valider
                      </button>
                      <button
                        type="button"
                        disabled={
                          isBusy || pharmacy.verificationStatus === "suspended"
                        }
                        onClick={() =>
                          handleVerification(
                            pharmacy.id,
                            pharmacy.name,
                            "suspended",
                          )
                        }
                        className="btn border border-red-200 bg-white px-3 py-2 text-[11px] text-red-600 hover:bg-red-50"
                      >
                        Suspendre
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleDuty(pharmacy)}
                        className={cn(
                          "btn border px-3 py-2 text-[11px]",
                          pharmacy.onDuty
                            ? "border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                        )}
                      >
                        {pharmacy.onDuty ? "Retirer garde" : "Mettre de garde"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-expanded={isEditOpen}
                        onClick={() => openEditForm(pharmacy)}
                        className={cn(
                          "btn border px-3 py-2 text-[11px]",
                          isEditOpen
                            ? "border-brand-500 bg-brand-50 text-brand-800"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                        )}
                      >
                        Modifier
                      </button>
                      {isClaimed ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-expanded={isResetOpen}
                          onClick={() => {
                            if (isResetOpen) {
                              setResetPasswordId(null);
                              setResetPasswordValue("");
                              setResetPasswordError(null);
                            } else {
                              setResetPasswordId(pharmacy.id);
                              setResetPasswordValue("");
                              setResetPasswordError(null);
                              setConfirmDeleteId(null);
                              setEditingPharmacyId(null);
                              setEditError(null);
                            }
                          }}
                          className="btn border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700 hover:bg-slate-50"
                        >
                          <IconLock className="h-3.5 w-3.5" />
                          Mot de passe
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleDelete(pharmacy.id, pharmacy.name)
                        }
                        className={cn(
                          "btn px-3 py-2 text-[11px]",
                          confirmDeleteId === pharmacy.id
                            ? "bg-red-600 text-white hover:bg-red-700"
                            : "border border-slate-200 bg-white text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700",
                        )}
                      >
                        <IconTrash className="h-3.5 w-3.5" />
                        {confirmDeleteId === pharmacy.id
                          ? "Confirmer ?"
                          : "Supprimer"}
                      </button>
                      {confirmDeleteId === pharmacy.id ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-secondary px-2.5 py-2 text-[11px]"
                        >
                          Annuler
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {isEditOpen ? (
                    <form
                      onSubmit={(event) =>
                        void handleEditPharmacy(event, pharmacy)
                      }
                      className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            className="label"
                            htmlFor={`admin-edit-name-${pharmacy.id}`}
                          >
                            Nom
                          </label>
                          <input
                            id={`admin-edit-name-${pharmacy.id}`}
                            className="input py-2 text-xs"
                            value={editName}
                            onChange={(event) => {
                              setEditName(event.target.value);
                              setEditError(null);
                            }}
                          />
                        </div>

                        <div>
                          <label
                            className="label"
                            htmlFor={`admin-edit-quartier-${pharmacy.id}`}
                          >
                            Commune
                          </label>
                          <select
                            id={`admin-edit-quartier-${pharmacy.id}`}
                            className="input py-2 text-xs"
                            value={editQuartier}
                            onChange={(event) => {
                              setEditQuartier(event.target.value);
                              setEditError(null);
                            }}
                          >
                            {editQuartier &&
                            !ABIDJAN_COMMUNES.includes(editQuartier) ? (
                              <option value={editQuartier}>
                                {editQuartier}
                              </option>
                            ) : null}
                            {ABIDJAN_COMMUNES.map((commune) => (
                              <option key={commune} value={commune}>
                                {commune}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            className="label"
                            htmlFor={`admin-edit-address-${pharmacy.id}`}
                          >
                            Adresse
                          </label>
                          <input
                            id={`admin-edit-address-${pharmacy.id}`}
                            className="input py-2 text-xs"
                            value={editAddress}
                            onChange={(event) => {
                              setEditAddress(event.target.value);
                              setEditError(null);
                            }}
                          />
                        </div>

                        <div>
                          <label
                            className="label"
                            htmlFor={`admin-edit-phone-${pharmacy.id}`}
                          >
                            Téléphone
                          </label>
                          <input
                            id={`admin-edit-phone-${pharmacy.id}`}
                            type="tel"
                            className="input py-2 text-xs"
                            value={editPhone}
                            onChange={(event) => {
                              setEditPhone(event.target.value);
                              setEditError(null);
                            }}
                          />
                        </div>

                        <div>
                          <label
                            className="label"
                            htmlFor={`admin-edit-whatsapp-${pharmacy.id}`}
                          >
                            WhatsApp
                          </label>
                          <input
                            id={`admin-edit-whatsapp-${pharmacy.id}`}
                            type="tel"
                            className="input py-2 text-xs"
                            value={editWhatsapp}
                            onChange={(event) => {
                              setEditWhatsapp(event.target.value);
                              setEditError(null);
                            }}
                          />
                        </div>

                        <div>
                          <label
                            className="label"
                            htmlFor={`admin-edit-license-${pharmacy.id}`}
                          >
                            N° agrément ONP
                          </label>
                          <input
                            id={`admin-edit-license-${pharmacy.id}`}
                            className="input py-2 font-mono text-xs"
                            maxLength={60}
                            value={editLicense}
                            onChange={(event) => {
                              setEditLicense(event.target.value);
                              setEditError(null);
                            }}
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              className="label"
                              htmlFor={`admin-edit-open-from-${pharmacy.id}`}
                            >
                              Ouverture
                            </label>
                            <select
                              id={`admin-edit-open-from-${pharmacy.id}`}
                              className="input py-2 text-xs"
                              value={editOpenFrom}
                              onChange={(event) => {
                                setEditOpenFrom(Number(event.target.value));
                                setEditError(null);
                              }}
                            >
                              {HOURS.slice(0, 24).map((hour) => (
                                <option key={hour} value={hour}>
                                  {String(hour).padStart(2, "0")} h 00
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label
                              className="label"
                              htmlFor={`admin-edit-open-to-${pharmacy.id}`}
                            >
                              Fermeture
                            </label>
                            <select
                              id={`admin-edit-open-to-${pharmacy.id}`}
                              className="input py-2 text-xs"
                              value={editOpenTo}
                              onChange={(event) => {
                                setEditOpenTo(Number(event.target.value));
                                setEditError(null);
                              }}
                            >
                              {HOURS.slice(1).map((hour) => (
                                <option key={hour} value={hour}>
                                  {String(hour).padStart(2, "0")} h 00
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {pharmacy.onDuty ? (
                          <div className="sm:col-span-2">
                            <label
                              className="label"
                              htmlFor={`admin-edit-duty-note-${pharmacy.id}`}
                            >
                              Note de garde
                            </label>
                            <input
                              id={`admin-edit-duty-note-${pharmacy.id}`}
                              className="input py-2 text-xs"
                              maxLength={160}
                              placeholder="Ex. Sonnette côté avenue, nuit complète…"
                              value={editDutyNote}
                              onChange={(event) => {
                                setEditDutyNote(event.target.value);
                                setEditError(null);
                              }}
                            />
                          </div>
                        ) : null}
                      </div>

                      {editError ? (
                        <p
                          role="alert"
                          className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                        >
                          {editError}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={editBusy}
                          onClick={() => {
                            setEditingPharmacyId(null);
                            setEditError(null);
                          }}
                          className="btn-secondary px-3 py-2 text-[11px]"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={editBusy}
                          className="btn-primary px-3.5 py-2 text-[11px]"
                        >
                          <IconCheck className="h-3.5 w-3.5" />
                          {editBusy ? "Enregistrement…" : "Enregistrer"}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {isClaimed && isResetOpen ? (
                    <form
                      onSubmit={(event) =>
                        void handleResetPassword(
                          event,
                          pharmacy.id,
                          pharmacy.name,
                        )
                      }
                      className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type="password"
                          minLength={6}
                          maxLength={72}
                          autoComplete="new-password"
                          aria-label={`Nouveau mot de passe pour ${pharmacy.name}`}
                          placeholder="Nouveau mot de passe (6 caractères min.)"
                          className="input flex-1 py-2 text-xs"
                          value={resetPasswordValue}
                          onChange={(event) => {
                            setResetPasswordValue(event.target.value);
                            setResetPasswordError(null);
                          }}
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={resetPasswordBusy}
                            className="btn-primary px-3 py-2 text-[11px]"
                          >
                            {resetPasswordBusy
                              ? "Enregistrement…"
                              : "Enregistrer"}
                          </button>
                          <button
                            type="button"
                            disabled={resetPasswordBusy}
                            onClick={() => {
                              setResetPasswordId(null);
                              setResetPasswordValue("");
                              setResetPasswordError(null);
                            }}
                            className="btn-secondary px-3 py-2 text-[11px]"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                      {resetPasswordError ? (
                        <p
                          role="alert"
                          className="mt-2 text-xs font-medium text-red-700"
                        >
                          {resetPasswordError}
                        </p>
                      ) : null}
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <details className="card group overflow-hidden">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink-900 transition hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
          <span>Journal d&apos;activité</span>
          <span className="flex items-center gap-2 text-xs font-normal text-slate-500">
            <span>
              {state.activity.length} entrée{state.activity.length > 1 ? "s" : ""}
            </span>
            <span className="group-open:hidden">Afficher</span>
            <span className="hidden group-open:inline">Masquer</span>
          </span>
        </summary>

        <div className="border-t border-slate-100 p-4 sm:p-5">
          {state.activity.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
              Aucune activité enregistrée pour le moment.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {state.activity.slice(0, 15).map((entry) => {
                const kindMeta = ACTIVITY_KIND_META[entry.kind];
                return (
                  <li
                    key={entry.id}
                    className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Badge tone={kindMeta.tone} className="shrink-0">
                        {kindMeta.label}
                      </Badge>
                      <p className="min-w-0 break-words text-xs text-ink-900">
                        {entry.label}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {timeAgo(entry.at)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </details>

      <details className="card group overflow-hidden">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink-900 transition hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <IconLock className="h-4 w-4 text-brand-600" />
            <span>Changer mon mot de passe</span>
          </span>
          <span className="text-xs font-normal text-slate-500">
            <span className="group-open:hidden">Afficher</span>
            <span className="hidden group-open:inline">Masquer</span>
          </span>
        </summary>

        <div className="border-t border-slate-100 p-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-900">
              {session.managerName} · {session.role}
            </p>
            <p className="mt-0.5 break-all text-[11px] text-slate-500">
              {session.email} · connecté {timeAgo(session.signedInAt)}
            </p>
          </div>

          <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="admin-current-code">
                Mot de passe actuel
              </label>
              <input
                id="admin-current-code"
                type="password"
                autoComplete="current-password"
                className="input"
                value={currentCode}
                onChange={(event) => {
                  setCurrentCode(event.target.value);
                  setCodeError(null);
                  setCodeSaved(false);
                }}
              />
            </div>
            <div>
              <label className="label" htmlFor="admin-next-code">
                Nouveau mot de passe (6 caractères min.)
              </label>
              <input
                id="admin-next-code"
                type="password"
                autoComplete="new-password"
                className="input"
                value={nextCode}
                onChange={(event) => {
                  setNextCode(event.target.value);
                  setCodeError(null);
                  setCodeSaved(false);
                }}
              />
            </div>
            <button
              type="button"
              disabled={codeBusy}
              onClick={async () => {
                if (codeBusy) return;
                const trimmedNext = nextCode.trim();
                if (trimmedNext.length < 6 || trimmedNext.length > 72) {
                  setCodeError(
                    "Le nouveau mot de passe doit contenir entre 6 et 72 caractères.",
                  );
                  setCodeSaved(false);
                  return;
                }
                setCodeBusy(true);
                const result = await changeAccessCode(currentCode, nextCode);
                setCodeBusy(false);
                if (!result.ok) {
                  setCodeError(result.error ?? "Modification impossible.");
                  setCodeSaved(false);
                  return;
                }
                setCurrentCode("");
                setNextCode("");
                setCodeError(null);
                setCodeSaved(true);
                notify("Mot de passe administrateur mis à jour.");
              }}
              className="btn-primary w-full text-xs sm:w-auto"
            >
              <IconCheck className="h-4 w-4" />
              {codeBusy ? "Enregistrement…" : "Mettre à jour"}
            </button>
          </div>

          {codeError ? (
            <p
              role="alert"
              className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {codeError}
            </p>
          ) : null}
          {codeSaved ? (
            <p
              role="status"
              className="mt-3 rounded-xl bg-brand-50 px-3 py-2 text-xs font-medium text-brand-800"
            >
              Mot de passe enregistré. Utilisez-le à la prochaine connexion.
            </p>
          ) : null}

          <p className="mt-4 flex items-center gap-1.5 text-[10px] leading-relaxed text-slate-500">
            <IconShield className="h-3.5 w-3.5 shrink-0 text-brand-500" />
            Les changements de statut de validation s&apos;appliquent
            immédiatement sur la recherche publique des patients.
          </p>
        </div>
      </details>
    </div>
  );
}
