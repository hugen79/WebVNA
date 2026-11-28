// Captures the PWA install prompt as soon as this module is imported, so the "Install app"
// button can live on the Files tab without missing the (one-shot) beforeinstallprompt event.

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

/** True while the browser offers a one-click install prompt. */
export const canInstall = () => deferred != null && !installed;

/** Subscribe to installability changes; returns an unsubscribe function. */
export function onInstallChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Show the browser's install prompt; resolves once the user chose. */
export async function installApp(): Promise<void> {
  if (!deferred) return;
  await deferred.prompt();
  const choice = await deferred.userChoice;
  if (choice.outcome === "accepted") { installed = true; deferred = null; }
  notify();
}
