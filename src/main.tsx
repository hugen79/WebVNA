import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { useStore, get, set } from './store'
import { detectBrowserLang, ensureLang } from './i18n'
import * as controller from './controller'

// Dev-only handle for debugging from the browser console.
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__webvna = { useStore, controller }

// PWA: register the service worker so the app can be installed and used offline.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* installability is optional */ });
  });
}

// The default language follows the browser (English when nothing matches); an explicitly chosen
// language is kept. The dictionary is loaded before the first paint so the UI never flashes English.
void (async () => {
  const s = get();
  let lang = s.langAuto ? detectBrowserLang() : s.lang;
  try {
    await ensureLang(lang);
  } catch {
    lang = "en"; // offline and never cached
  }
  if (get().lang !== lang) set({ lang });
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
})();
