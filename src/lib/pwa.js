/* PWA helpers: service worker registration, install prompt, updates. */
let registration = null;
let deferredPrompt = null;

export const PWA_MANIFEST = '/manifest.json';

export function isServiceWorkerSupported() {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

export function registerServiceWorker() {
  if (!isServiceWorkerSupported()) return Promise.resolve(null);
  return navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .then((reg) => {
      registration = reg;
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateAvailable();
          }
        });
      });
      return reg;
    })
    .catch(() => null);
}

export function isInstallAvailable() {
  return !!deferredPrompt;
}

export function showInstallAvailable() {
  const banner = document.getElementById('pwa-banner');
  if (banner) {
    banner.hidden = false;
    banner.setAttribute('data-mode', 'install');
  }
  const btn = document.querySelector('[data-install-app], [data-pwa-install-button]');
  if (btn) btn.hidden = false;
}

export async function installApp() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  let outcome = 'dismissed';
  try {
    const choice = await deferredPrompt.userChoice;
    outcome = choice && choice.outcome ? choice.outcome : outcome;
  } catch (e) { /* ignore */ }
  deferredPrompt = null;
  hideInstall();
  if (outcome === 'accepted') {
    const banner = document.getElementById('pwa-banner');
    if (banner) banner.hidden = true;
  }
  return outcome === 'accepted';
}

export function hideInstall() {
  const btn = document.querySelector('[data-install-app], [data-pwa-install-button]');
  if (btn) btn.hidden = true;
}

export function showUpdateAvailable() {
  const btn = document.querySelector('[data-update-app], [data-pwa-update-button]');
  if (btn) btn.hidden = false;
  const banner = document.getElementById('pwa-banner');
  if (banner) {
    banner.hidden = false;
    banner.setAttribute('data-mode', 'update');
  }
}

export function updateApp() {
  if (navigator.serviceWorker && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'SKIP_WAITING' });
  }
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    }, { once: true });
  }
}

export function dismissPwa() {
  const banner = document.getElementById('pwa-banner');
  if (banner) banner.hidden = true;
}

export default {
  registerServiceWorker,
  installApp,
  updateApp,
  dismissPwa,
  isInstallAvailable,
  showInstallAvailable,
  showUpdateAvailable,
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    showInstallAvailable();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    hideInstall();
    const banner = document.getElementById('pwa-banner');
    if (banner) banner.hidden = true;
  });
  // Register early so tests and browsers see it.
  registerServiceWorker();
  window.cosmorythPWA = {
    registerServiceWorker,
    installApp,
    updateApp,
    dismissPwa,
    isInstallAvailable,
  };
}
