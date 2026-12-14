"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaSnapshot {
  canInstall: boolean;
  isInstalled: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
const listeners = new Set<() => void>();

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia = window.matchMedia?.("(display-mode: standalone)").matches;
  const safariStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return standaloneMedia || safariStandalone;
}

function emitPwaChange() {
  for (const listener of listeners) listener();
}

export function getPwaSnapshot(): PwaSnapshot {
  return {
    canInstall: deferredPrompt !== null && !installedFlag && !detectStandalone(),
    isInstalled: installedFlag || detectStandalone(),
  };
}

export function subscribePwa(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function triggerPwaInstall(): Promise<boolean> {
  if (!deferredPrompt) return false;
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  emitPwaChange();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") {
      installedFlag = true;
      emitPwaChange();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export default function PwaManager() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    setOffline(!navigator.onLine);
    if (detectStandalone()) {
      installedFlag = true;
      emitPwaChange();
    }

    let swRegistration: ServiceWorkerRegistration | null = null;
    let lastSwUpdateAt = 0;
    const SW_UPDATE_THROTTLE_MS = 5 * 60_000;

    const triggerSwUpdate = () => {
      if (!swRegistration) return;
      const now = Date.now();
      if (now - lastSwUpdateAt < SW_UPDATE_THROTTLE_MS) return;
      lastSwUpdateAt = now;
      swRegistration.update().catch(() => undefined);
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          swRegistration = reg;
          lastSwUpdateAt = Date.now();
          reg.update().catch(() => undefined);
        })
        .catch(() => undefined);
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
      emitPwaChange();
    };

    const onInstalled = () => {
      deferredPrompt = null;
      installedFlag = true;
      emitPwaChange();
    };

    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerSwUpdate();
      }
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[70] rounded-xl border border-sun-300 bg-sun-50 px-3.5 py-2 text-xs font-medium text-sun-900 shadow-lift"
    >
      Connexion perdue — mode hors-ligne actif
    </div>
  );
}
