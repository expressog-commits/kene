"use client";

import { useEffect, useState } from "react";
import { useStore } from "../store";
import {
  IconArrowLeft,
  IconChevronRight,
  IconDownload,
  IconLogout,
  IconPharmacy,
  IconPhone,
  IconShare,
  IconShield,
  IconTrash,
} from "../icons";

export interface SettingsViewProps {
  onBack: () => void;
  onOpenAccount: () => void;
  onOpenAdmin?: () => void;
  onFindNearby?: () => void;
}

export default function SettingsView({
  onBack,
  onOpenAccount,
  onOpenAdmin,
  onFindNearby: _onFindNearby,
}: SettingsViewProps) {
  const {
    session,
    signOut,
    canInstallPwa,
    isPwaInstalled,
    installPwa,
    favoritePharmacyIds,
    recentSearches,
    clearPatientPrefs,
    notify,
  } = useStore();

  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
  }, []);

  const hasLocalPrefs =
    favoritePharmacyIds.length > 0 || recentSearches.length > 0;

  const handleShare = async () => {
    const shareUrl =
      typeof window !== "undefined" ? window.location.origin : "https://kene.ci";
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: "Kéné — Pharmacies d'Abidjan",
          text: "Trouvez rapidement vos médicaments et les pharmacies de garde à Abidjan.",
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard?.writeText(shareUrl);
      notify("Lien Kéné copié !");
    } catch {
      notify("Partage annulé.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-slate-900">
      <div className="mx-auto w-full max-w-xl px-4 pb-16 pt-4 sm:px-6">
        <header className="flex items-center gap-3 py-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Retour aux pharmacies"
            className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-900 transition hover:bg-black/5"
          >
            <IconArrowLeft className="h-6 w-6" />
          </button>
          <h1 className="font-display text-[22px] font-bold tracking-tight text-slate-900">
            Paramètres
          </h1>
        </header>

        <div className="mt-5 space-y-6">
          <section aria-labelledby="settings-app-heading">
            <h2
              id="settings-app-heading"
              className="mb-2 px-1 text-sm font-semibold text-slate-500"
            >
              Application
            </h2>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {isPwaInstalled ? (
                <div
                  aria-disabled="true"
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
                >
                  <span className="flex items-center gap-3.5">
                    <IconDownload className="h-5 w-5 shrink-0 text-slate-900" />
                    <span className="text-[15px] font-medium text-slate-900">
                      Installer l&apos;application
                    </span>
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    Installée
                  </span>
                </div>
              ) : canInstallPwa ? (
                <button
                  type="button"
                  onClick={() => void installPwa()}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                >
                  <span className="flex items-center gap-3.5">
                    <IconDownload className="h-5 w-5 shrink-0 text-slate-900" />
                    <span className="text-[15px] font-medium text-slate-900">
                      Installer l&apos;application
                    </span>
                  </span>
                  <span className="text-sm font-semibold text-brand-700">
                    Installer
                  </span>
                </button>
              ) : isIos ? (
                <div className="flex min-h-[60px] w-full items-center gap-3.5 px-4 py-3.5 text-left">
                  <IconDownload className="h-5 w-5 shrink-0 text-slate-900" />
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-slate-900">
                      Installer l&apos;application
                    </p>
                    <p className="text-xs text-slate-500">
                      Dans Safari : Partager → Sur l&apos;écran d&apos;accueil
                    </p>
                  </div>
                </div>
              ) : (
                <a
                  href="/kene-android.apk"
                  download="kene-android.apk"
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                >
                  <span className="flex items-center gap-3.5">
                    <IconDownload className="h-5 w-5 shrink-0 text-slate-900" />
                    <span className="text-[15px] font-medium text-slate-900">
                      Installer l&apos;application
                    </span>
                  </span>
                  <IconChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </a>
              )}

              <button
                type="button"
                onClick={() => void handleShare()}
                className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
              >
                <span className="flex items-center gap-3.5">
                  <IconShare className="h-5 w-5 shrink-0 text-slate-900" />
                  <span className="text-[15px] font-medium text-slate-900">
                    Partager Kéné
                  </span>
                </span>
                <IconChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </button>

              <a
                href="tel:185"
                className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-rose-50/60"
              >
                <span className="flex items-center gap-3.5">
                  <IconPhone className="h-5 w-5 shrink-0 text-rose-600" />
                  <span className="text-[15px] font-semibold text-rose-700">
                    Appeler le SAMU (185)
                  </span>
                </span>
                <IconChevronRight className="h-4 w-4 shrink-0 text-rose-400" />
              </a>

              <a
                href="tel:180"
                className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-rose-50/60"
              >
                <span className="flex items-center gap-3.5">
                  <IconPhone className="h-5 w-5 shrink-0 text-rose-600" />
                  <span className="text-[15px] font-semibold text-rose-700">
                    Appeler les Pompiers GSPM (180)
                  </span>
                </span>
                <IconChevronRight className="h-4 w-4 shrink-0 text-rose-400" />
              </a>
            </div>
          </section>

          <section aria-labelledby="settings-account-heading">
            <h2
              id="settings-account-heading"
              className="mb-2 px-1 text-sm font-semibold text-slate-500"
            >
              Compte
            </h2>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {session?.type === "admin" ? (
                <button
                  type="button"
                  onClick={() => (onOpenAdmin ? onOpenAdmin() : onOpenAccount())}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    <IconShield className="h-5 w-5 shrink-0 text-slate-900" />
                    <span className="truncate text-[15px] font-medium text-slate-900">
                      Administration Kéné
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      Connecté
                    </span>
                    <IconChevronRight className="h-4 w-4 text-slate-400" />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    <IconPharmacy className="h-5 w-5 shrink-0 text-slate-900" />
                    <span className="truncate text-[15px] font-medium text-slate-900">
                      {session?.type === "pharmacy"
                        ? session.establishmentName
                        : "Espace Pharmacien"}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {session?.type === "pharmacy" ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        Connecté
                      </span>
                    ) : (
                      <IconChevronRight className="h-4 w-4 text-slate-400" />
                    )}
                  </span>
                </button>
              )}

              {session ? (
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    notify("Déconnecté.");
                  }}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                >
                  <span className="flex items-center gap-3.5">
                    <IconLogout className="h-5 w-5 shrink-0 text-slate-900" />
                    <span className="text-[15px] font-medium text-slate-900">
                      Se déconnecter
                    </span>
                  </span>
                  <IconChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ) : null}
            </div>
          </section>
        </div>

        <footer className="mt-8 space-y-3 px-1 text-center">
          {hasLocalPrefs ? (
            <button
              type="button"
              onClick={() => {
                clearPatientPrefs();
                notify("Favoris et recherches locales effacés.");
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 underline-offset-4 transition hover:text-slate-800 hover:underline"
            >
              <IconTrash className="h-3.5 w-3.5" />
              <span>
                Effacer mes favoris et recherches locales (
                {favoritePharmacyIds.length} fav. · {recentSearches.length} rech.)
              </span>
            </button>
          ) : null}

          <p className="text-xs leading-relaxed text-slate-500">
            Position GPS, favoris et recherches restent uniquement sur cet
            appareil — outil d&apos;information sans vente ni réservation en ligne.
          </p>
        </footer>
      </div>
    </div>
  );
}
