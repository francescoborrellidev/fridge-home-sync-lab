// Runtime of one device: when to synchronize, and what the UI can ask of it.
import type { Fields, Item } from '../../shared/domain.ts';
import type { Box } from '../../shared/store.ts';
import {
  emptyDevice,
  enqueue,
  resolve,
  syncOnce,
  type DeviceState,
  type Transport,
} from './engine.ts';
import type { Fault } from './transport.ts';

export interface Snapshot {
  data: DeviceState | null;
  syncing: boolean;
  /** Why the last attempt failed; cleared by the next success. */
  error: string | null;
  fault: Fault;
}

export interface Change {
  itemId: string;
  baseVersion: number;
  before: Fields | null;
  after: Fields | null;
}

const POLL_MS = 3000;
const backoff = (failures: number) => Math.min(1000 * 2 ** failures, 30_000);

export type DeviceName = 'alex' | 'sam';
export type Device = ReturnType<typeof createDevice>;

export function createDevice(
  name: DeviceName,
  box: Box<DeviceState>,
  transportFor: (takeFault: () => Fault) => Transport,
  changed: () => void,
) {
  let snapshot: Snapshot = { data: null, syncing: false, error: null, fault: 'none' };
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  const listeners = new Set<() => void>();

  const emit = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  const refresh = async () => emit({ data: await box.read() });
  const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

  const report = (error: unknown) => emit({ error: describe(error) });

  const raw = transportFor(() => {
    const { fault } = snapshot;
    if (fault !== 'none') emit({ fault: 'none' });
    return fault;
  });
  const transport: Transport = {
    send: (mutation) => {
      emit({ syncing: true });
      return raw.send(mutation);
    },
    list: () => raw.list(),
  };

  // One synchronization at a time per device, across every open tab.
  const locked = <T>(task: () => Promise<T>) => navigator.locks.request(`sync-lab:${name}`, task);

  const sync = async (): Promise<void> => {
    clearTimeout(timer);
    try {
      await locked(async () => {
        try {
          await syncOnce(box, transport);
          failures = 0;
          emit({ error: null });
        } finally {
          emit({ syncing: false });
          await refresh();
        }
      });
    } catch (error) {
      failures += 1;
      report(error);
    } finally {
      // Whatever failed, the next attempt is scheduled.
      changed();
      clearTimeout(timer);
      if (running) timer = setTimeout(() => void sync(), failures ? backoff(failures) : POLL_MS);
    }
  };

  const saved = async () => {
    // The change is stored: failing to read it back must not make it look lost.
    await refresh().catch(report);
    changed();
    void sync();
  };

  /** Back online, back to the foreground, or asked by the person: do not wait for the backoff. */
  const retryNow = () => {
    failures = 0;
    return sync();
  };

  return {
    name,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => snapshot,
    refresh,
    retryNow,
    locked,
    start() {
      running = true;
      void refresh()
        .catch(report)
        .finally(() => void retryNow());
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
    /** Resolves once the change is stored on this device; sending happens afterwards. */
    async change(change: Change) {
      await enqueue(box, { id: crypto.randomUUID(), ...change });
      await saved();
    },
    async resolve(itemId: string, choice: 'mine' | 'theirs') {
      await locked(() => resolve(box, itemId, choice, crypto.randomUUID()));
      await saved();
    },
    async setOnline(online: boolean) {
      // The switch moves at once; the stored value follows.
      const { data } = snapshot;
      if (data) emit({ data: { ...data, online } });
      try {
        await box.update((state) => ({ ...state, online }));
      } catch (error) {
        emit({ data });
        throw error;
      }
      failures = 0;
      emit({ error: null });
      await refresh().catch(report);
      changed();
      if (online) await sync();
    },
    setFault: (fault: Fault) => emit({ fault }),
    /** Forget everything on this device. Call inside `locked`. */
    async wipe(items: Item[]) {
      await box.update(() => ({ ...emptyDevice(items), loaded: true }));
      failures = 0;
      emit({ error: null, fault: 'none' });
      await refresh();
    },
  };
}
