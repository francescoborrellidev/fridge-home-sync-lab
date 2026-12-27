/** Registers the shell cache; calls `onUpdate` with an "apply" action when a new version waits. */
export async function registerServiceWorker(onUpdate: (apply: () => void) => void): Promise<void> {
  const registration = await navigator.serviceWorker.register('/sw.js');
  // Without a controller this is the first install, not an update.
  const isUpdate = () => navigator.serviceWorker.controller !== null;
  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      // Another tab may have accepted it already: then there is nothing left to wait for.
      if (worker.state !== 'installed') {
        location.reload();
        return;
      }
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
        once: true,
      });
      worker.postMessage('activate');
    });
  if (registration.waiting && isUpdate()) offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && isUpdate()) offer(worker);
    });
  });
}
