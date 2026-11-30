/* Notifications, wake lock, storage persistence, service worker and file export */
let lock = null, wantLock = false;
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker?.ready;
    /* iOS web apps only support notifications shown through the service worker */
    if (registration) await registration.showNotification(title, { body, tag: `com-${title}-${Date.now()}`, icon: 'icons/icon-192.png' });
    else new Notification(title, { body });
  } catch (error) { console.warn('Notification failed', error); }
}
async function acquire() {
  if (!wantLock || lock || document.hidden || !navigator.wakeLock) return;
  try {
    const next = await navigator.wakeLock.request('screen');
    if (!wantLock) { await next.release(); return; }
    lock = next;
    lock.addEventListener('release', () => { lock = null; });
  } catch (error) { console.warn('Wake lock unavailable', error); }
}
export function keepAwake(on) {
  wantLock = on;
  if (on) return acquire();
  const held = lock;
  lock = null;
  return held?.release();
}
export function initSystem(onUpdate) {
  document.addEventListener('visibilitychange', acquire);
  navigator.storage?.persist?.().catch(() => { /* best effort */ });
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false, asked = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if ((hadController || asked) && !reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const offer = worker => onUpdate(() => { asked = true; worker.postMessage('activate'); });
    if (reg.waiting && hadController) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker); });
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => { /* offline */ }); });
  }).catch(error => console.warn('Service worker failed', error));
}
/* iOS home-screen apps save files through the share sheet */
export async function exportFile(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (isStandalone() && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (error) { if (error.name === 'AbortError') return false; console.warn(error); }
  }
  const a = document.createElement('a'), url = URL.createObjectURL(file);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
