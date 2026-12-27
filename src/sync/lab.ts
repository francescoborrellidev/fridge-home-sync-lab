// Wires the two demo devices to a server: simulated in this browser, or the local Worker.
import { createApi } from '../../shared/api.ts';
import { fieldsOf } from '../../shared/domain.ts';
import { SEED } from '../../shared/seed.ts';
import { createBoxStore, serverState } from '../../shared/store.ts';
import { boxName } from './box-name.ts';
import { createDevice, type Device, type DeviceName } from './device.ts';
import { emptyDevice } from './engine.ts';
import { idbBox } from './idb.ts';
import { apiRequest, createTransport, readItems, type Fetcher } from './transport.ts';

export const usesWorker = import.meta.env.MODE === 'worker';

function simulatedServer(): Fetcher {
  const store = createBoxStore(idbBox(boxName(false, 'server'), serverState(SEED)), SEED);
  // An exception in the simulated server must show up in the browser console.
  const api = createApi(store, reportError);
  return async (request) => {
    await new Promise((done) => setTimeout(done, 250));
    return api(request);
  };
}

const fetcher: Fetcher = usesWorker ? (request) => fetch(request) : simulatedServer();
const channel = new BroadcastChannel('sync-lab');
const changed = () => channel.postMessage('changed');

const device = (name: DeviceName) =>
  createDevice(
    name,
    idbBox(boxName(usesWorker, name), emptyDevice([])),
    (takeFault) => createTransport(fetcher, location.origin, takeFault),
    changed,
  );

export const alex = device('alex');
export const sam = device('sam');

export function start(): () => void {
  const devices = [alex, sam];
  const retry = () => {
    if (document.visibilityState === 'visible') for (const each of devices) void each.retryNow();
  };
  channel.onmessage = () => {
    for (const each of devices) void each.refresh();
  };
  addEventListener('online', retry);
  document.addEventListener('visibilitychange', retry);
  for (const each of devices) each.start();
  return () => {
    removeEventListener('online', retry);
    document.removeEventListener('visibilitychange', retry);
    channel.onmessage = null;
    for (const each of devices) each.stop();
  };
}

/** Holds both locks, so nothing in flight (in any tab) can write after the data is cleared. */
export async function reset(): Promise<void> {
  await alex.locked(() =>
    sam.locked(async () => {
      const items = await readItems(await fetcher(apiRequest('/api/reset', location.origin, {})));
      await alex.wipe(items);
      await sam.wipe(items);
    }),
  );
  changed();
}

/** Both devices rename the same item while offline, then reconnect one after the other. */
export async function stageConflict(): Promise<void> {
  await reset();
  const item = alex.snapshot().data?.confirmed.find((row) => row.id === 'seed-oats');
  if (!item) throw new Error('The sample list is missing.');
  const rename = async (who: Device, name: string) => {
    await who.setOnline(false);
    await who.change({
      itemId: item.id,
      baseVersion: item.version,
      before: fieldsOf(item),
      after: { ...fieldsOf(item), name },
    });
  };
  await rename(alex, 'Porridge oats');
  await rename(sam, 'Jumbo oats');
  await alex.setOnline(true);
  await sam.setOnline(true);
}
