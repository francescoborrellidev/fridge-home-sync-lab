// Regressions found in review: stopping a queue, refreshing conflicts, composing chains, refusals.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../../shared/api.ts';
import type { Fields } from '../../shared/domain.ts';
import {
  createBoxStore,
  memoryBox,
  serverState,
  type Box,
  type Store,
} from '../../shared/store.ts';
import {
  compare,
  emptyDevice,
  enqueue,
  resolve,
  syncOnce,
  visibleItems,
  type DeviceState,
  type Transport,
} from '../../src/sync/engine.ts';
import { boxName } from '../../src/sync/box-name.ts';
import { statusText } from '../../src/status.ts';
import { createTransport } from '../../src/sync/transport.ts';
import { MILK, mutation } from '../fixtures.ts';

const OAT: Fields = { ...MILK, name: 'Oat milk' };
const SOY: Fields = { ...MILK, name: 'Soy milk' };

let store: Store;
let server: Transport;
let alex: Box<DeviceState>;
let sam: Box<DeviceState>;

beforeEach(() => {
  store = createBoxStore(memoryBox(serverState([])), []);
  server = createTransport(
    createApi(store, () => undefined),
    'http://localhost',
    () => 'none',
  );
  alex = memoryBox(emptyDevice([]));
  sam = memoryBox(emptyDevice([]));
});

const queue = (box: Box<DeviceState>, before: Fields | null, after: Fields | null) =>
  enqueue(box, mutation('milk', before, after));
const outbox = async (box: Box<DeviceState>) => (await box.read()).outbox;
const view = async (box: Box<DeviceState>) => visibleItems(await box.read());

async function shared(): Promise<void> {
  await queue(alex, null, MILK);
  await syncOnce(alex, server);
  await syncOnce(sam, server);
}
async function samDoes(before: Fields, after: Fields | null): Promise<void> {
  await queue(sam, before, after);
  await syncOnce(sam, server);
}

describe('switching offline', () => {
  it('stops the queue after the request already on its way', async () => {
    for (const id of ['a', 'b', 'c']) await enqueue(alex, mutation(id, null, MILK));
    const list = vi.fn(() => server.list());
    await syncOnce(alex, {
      list,
      send: async (change) => {
        await alex.update((state) => ({ ...state, online: false }));
        return server.send(change);
      },
    });
    expect(await outbox(alex)).toHaveLength(2);
    expect(await store.list()).toHaveLength(1);
    expect(list).not.toHaveBeenCalled();
  });
});

describe('a real server error', () => {
  it('keeps the change queued', async () => {
    await queue(alex, null, MILK);
    store.outcomeOf = () => Promise.reject(new Error('[test] storage is gone'));
    await expect(syncOnce(alex, server)).rejects.toThrow('500');
    expect(await outbox(alex)).toHaveLength(1);
  });
});

describe('a conflict that the server moves past', () => {
  async function conflicted() {
    await shared();
    await samDoes(MILK, SOY);
    await queue(alex, MILK, OAT);
    await syncOnce(alex, server);
  }

  it('shows the newest server version', async () => {
    await conflicted();
    await samDoes(SOY, { ...SOY, quantity: '9 l' });
    await syncOnce(alex, server);
    expect(compare(await outbox(alex), 'milk')?.theirs).toMatchObject({ quantity: '9 l' });
  });

  it('notices that the item was deleted, and can still restore it', async () => {
    await conflicted();
    await samDoes(SOY, null);
    await syncOnce(alex, server);
    expect(compare(await outbox(alex), 'milk')?.theirs).toBeNull();
    await resolve(alex, 'milk', 'mine', 'resolution-1');
    await syncOnce(alex, server);
    expect(await outbox(alex)).toEqual([]);
    expect(await view(alex)).toMatchObject([{ name: 'Oat milk', state: 'confirmed' }]);
  });

  it('drops a refused deletion once somebody else has deleted the item', async () => {
    await shared();
    await samDoes(MILK, SOY);
    await queue(alex, MILK, null);
    await syncOnce(alex, server);
    await samDoes(SOY, null);
    await syncOnce(alex, server);
    expect(await outbox(alex)).toEqual([]);
    expect(await view(alex)).toEqual([]);
  });
});

describe('the version of mine', () => {
  async function refused(...chain: [Fields, Fields][]) {
    await shared();
    await samDoes(MILK, SOY);
    for (const [before, after] of chain) await queue(alex, before, after);
    await syncOnce(alex, server);
    return compare(await outbox(alex), 'milk');
  }

  it('is the last thing wanted, even when it equals where the chain started', async () => {
    const comparison = await refused([MILK, OAT], [OAT, MILK]);
    expect(comparison?.mine).toEqual(MILK);
    expect(comparison?.theirs).toEqual(SOY);
  });

  it('keeps an earlier rename when a later change was made from an older view', async () => {
    const comparison = await refused([MILK, OAT], [MILK, { ...MILK, quantity: '2 l' }]);
    expect(comparison?.mine).toEqual({ ...OAT, quantity: '2 l' });
  });
});

describe('a change the server rejects as invalid', () => {
  const INVALID = { ...MILK, name: 'x'.repeat(61) };

  it('is set aside, holds its own item only, and can be discarded', async () => {
    await queue(alex, null, INVALID);
    await queue(alex, INVALID, OAT);
    await enqueue(alex, mutation('bread', null, MILK));
    await syncOnce(alex, server);

    expect(await store.list()).toMatchObject([{ id: 'bread' }]);
    expect(await outbox(alex)).toHaveLength(2);
    expect((await outbox(alex))[0]?.refusal).toContain('not valid');
    expect((await view(alex)).find((row) => row.id === 'milk')?.state).toBe('refused');

    await resolve(alex, 'milk', 'theirs', 'unused');
    expect(await outbox(alex)).toEqual([]);
  });
});

describe('before the first answer', () => {
  it('does not claim to know the list', async () => {
    expect((await alex.read()).loaded).toBe(false);
    await syncOnce(alex, server);
    expect((await alex.read()).loaded).toBe(true);
  });
});

describe('the status line', () => {
  const state = (online: boolean, loaded: boolean) => ({ ...emptyDevice([]), online, loaded });

  it('says it is loading until the server has answered', () => {
    expect(statusText(state(true, false), false, null)).toBe('Loading the list…');
  });

  it('owns up to a request already on its way when the phone goes offline', () => {
    expect(statusText(state(false, true), true, null)).toContain('already on its way');
    expect(statusText(state(false, true), false, null)).toBe('Offline. Nothing waiting.');
  });
});

describe('local data', () => {
  it('is kept apart between the simulated server and the Worker', () => {
    for (const name of ['alex', 'sam']) {
      expect(boxName(true, name)).not.toBe(boxName(false, name));
    }
  });
});
