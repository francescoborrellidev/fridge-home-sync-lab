import type { Box } from '../../shared/store.ts';

const done = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    const failed = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    transaction.oncomplete = () => resolve();
    transaction.onerror = failed;
    transaction.onabort = failed;
  });

/** One value in its own database; `update` is a single readwrite transaction, atomic across tabs. */
export function idbBox<T>(name: string, initial: T): Box<T> {
  let opened: Promise<IDBDatabase> | undefined;
  const open = () =>
    (opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('box');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB is not available'));
    }));
  const orInitial = (stored: unknown): T =>
    stored === undefined ? structuredClone(initial) : (stored as T);

  return {
    async read() {
      const transaction = (await open()).transaction('box', 'readonly');
      const request = transaction.objectStore('box').get('value');
      await done(transaction);
      return orInitial(request.result);
    },
    async update(change) {
      const transaction = (await open()).transaction('box', 'readwrite');
      const store = transaction.objectStore('box');
      const request = store.get('value');
      request.onsuccess = () => store.put(change(orInitial(request.result)), 'value');
      await done(transaction);
    },
  };
}
