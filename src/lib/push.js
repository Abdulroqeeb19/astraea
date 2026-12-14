/* Push notification helpers for the browser. */
const VAPID_PUBLIC_KEY = (typeof window !== 'undefined' && window.COSMORYTH_VAPID_PUBLIC_KEY) || '';

export function isPushSupported() {
  return typeof window !== 'undefined'
    && 'Notification' in window
    && 'serviceWorker' in navigator
    && 'PushManager' in window;
}

export function notificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  try { return await Notification.requestPermission(); }
  catch (e) { return Notification.permission || 'denied'; }
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export async function getPushSubscription() {
  if (!isPushSupported()) return null;
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  if (!reg || !reg.pushManager) return null;
  return reg.pushManager.getSubscription();
}

export async function subscribeToPush(publicKey = VAPID_PUBLIC_KEY) {
  if (!isPushSupported()) return null;
  const permission = await requestNotificationPermission();
  if (permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  if (!reg || !reg.pushManager) return null;
  const key = publicKey || VAPID_PUBLIC_KEY;
  const options = key
    ? { userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }
    : { userVisibleOnly: true };
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe(options);
  try { localStorage.setItem('cosmoryth.pushSubscription', JSON.stringify(sub)); } catch (e) { /* storage blocked */ }
  // Best effort: tell the server. Never block on it.
  try {
    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub }),
    });
  } catch (e) { /* offline or no endpoint */ }
  return sub;
}

export async function unsubscribeFromPush() {
  const sub = await getPushSubscription();
  if (sub) {
    try { localStorage.removeItem('cosmoryth.pushSubscription'); } catch (e) { /* ignore */ }
    try { await sub.unsubscribe(); } catch (e) { /* ignore */ }
    try {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
    } catch (e) { /* ignore */ }
  }
  return true;
}

export async function sendTestNotification() {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;
  try { new Notification('Cosmoryth', { body: 'Notifications are on.', icon: '/icon.svg' }); return true; }
  catch (e) { return false; }
}

export async function togglePushNotifications() {
  const sub = await getPushSubscription();
  if (sub) { await unsubscribeFromPush(); return false; }
  const res = await subscribeToPush();
  return !!res;
}

export default {
  isPushSupported,
  notificationPermission,
  requestNotificationPermission,
  subscribeToPush,
  unsubscribeFromPush,
  getPushSubscription,
  togglePushNotifications,
  sendTestNotification,
};
