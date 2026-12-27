// The device rules against the real API handler, without a browser.
import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../../shared/api.ts';
import type { Fields, Mutation } from '../../shared/domain.ts';
import { createBoxStore, memoryBox, serverState, type Box } from '../../shared/store.ts';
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
import { createTransport, type Fault } from '../../src/sync/transport.ts';
import { MILK, mutation } from '../fixtures.ts';

const OAT: Fields = { ...MILK, name: 'Oat milk' };
const SOY: Fields = { ...MILK, name: 'Soy milk' };

let alex: Box<DeviceState>;
let sam: Box<DeviceState>;
let fault: Fault;
let server: Transport;
let sent: Mutation[];
let listServer: () => Promise<unknown[]>;

beforeEach(() => {
  const store = createBoxStore(memoryBox(serverState([])), []);
  const api = createApi(store, (error) => {
    throw error;
  });
  sent = [];
  fault = 'none';
  const transport = createTransport(api, 'http://localhost', () => {
    const next = fault;
    fault = 'none';
    return next;
  });
  server = {
    send: (change) => {
      sent.push(change);
      return transport.send(change);
    },
    list: () => transport.list(),
  };
  listServer = async () => (await store.list()).filter((item) => !item.deleted);
  alex = memoryBox(emptyDevice([]));
  sam = memoryBox(emptyDevice([]));
});

const queue = (box: Box<DeviceState>, before: Fields | null, after: Fields | null, base?: number) =>
  enqueue(box, mutation('milk', before, after, base));
const view = async (box: Box<DeviceState>) => visibleItems(await box.read());
const outbox = async (box: Box<DeviceState>) => (await box.read()).outbox;

/** Both devices start from the same confirmed item. */
async function shared(): Promise<void> {
  await queue(alex, null, MILK);
  await syncOnce(alex, server);
  await syncOnce(sam, server);
}

describe('outbox', () => {
  it('shows a change at once, as pending, and confirms it after sync', async () => {
    await queue(alex, null, MILK);
    expect(await view(alex)).toMatchObject([{ name: MILK.name, state: 'pending' }]);
    await syncOnce(alex, server);
    expect(await view(alex)).toMatchObject([{ state: 'confirmed', version: 1 }]);
    expect(await outbox(alex)).toEqual([]);
  });

  it('sends an item added offline and edited before the first attempt', async () => {
    await queue(alex, null, MILK);
    await queue(alex, MILK, OAT, 0);
    await syncOnce(alex, server);
    expect(await view(alex)).toMatchObject([{ name: 'Oat milk', state: 'confirmed', version: 2 }]);
  });

  it('sends an item added and deleted offline, leaving nothing', async () => {
    await queue(alex, null, MILK);
    await queue(alex, MILK, null, 0);
    expect(await view(alex)).toEqual([]);
    await syncOnce(alex, server);
    expect(await listServer()).toEqual([]);
    expect(await outbox(alex)).toEqual([]);
  });

  it('applies a chain of changes to one item in order', async () => {
    await shared();
    await queue(alex, MILK, OAT);
    await queue(alex, OAT, SOY);
    await queue(alex, SOY, { ...SOY, done: true });
    await syncOnce(alex, server);
    expect(await view(alex)).toMatchObject([{ name: 'Soy milk', done: true, version: 4 }]);
  });

  it.each(['server-error', 'lose-response'] as const)(
    'keeps the whole queue, in order, after a %s, and does not duplicate on retry',
    async (failure) => {
      await queue(alex, null, MILK);
      await queue(alex, MILK, OAT, 0);
      fault = failure;
      await expect(syncOnce(alex, server)).rejects.toThrow();
      expect(await outbox(alex)).toHaveLength(2);
      expect(await view(alex)).toMatchObject([{ name: 'Oat milk', state: 'pending' }]);

      await syncOnce(alex, server);
      expect(await listServer()).toMatchObject([{ name: 'Oat milk', version: 2 }]);
      expect(await outbox(alex)).toEqual([]);
    },
  );

  it('survives the app closing while a request is in flight', async () => {
    await queue(alex, null, MILK);
    let reached = (): void => undefined;
    const arrived = new Promise<void>((done) => (reached = done));
    // The server handles the request; the app is gone before the answer is read.
    void syncOnce(alex, {
      ...server,
      send: async (change) => {
        await server.send(change);
        reached();
        return new Promise(() => undefined);
      },
    });
    await arrived;
    expect(await outbox(alex)).toHaveLength(1);

    await syncOnce(alex, server);
    expect(sent.map((change) => change.id)).toEqual([sent[0]?.id, sent[0]?.id]);
    expect(await listServer()).toHaveLength(1);
    expect(await outbox(alex)).toEqual([]);
  });
});

describe('conflicts', () => {
  it('holds later changes to the refused item and lets other items through', async () => {
    await shared();
    await queue(sam, MILK, SOY);
    await syncOnce(sam, server);
    await queue(alex, MILK, OAT);
    await queue(alex, OAT, { ...OAT, quantity: '3 l' });
    await enqueue(alex, mutation('bread', null, { ...MILK, name: 'Bread' }));
    await syncOnce(alex, server);

    expect(sent.filter((change) => change.itemId === 'milk')).toHaveLength(3);
    expect(await outbox(alex)).toHaveLength(2);
    expect(await listServer()).toHaveLength(2);
    expect(compare(await outbox(alex), 'milk')).toMatchObject({
      mine: { name: 'Oat milk', quantity: '3 l' },
      theirs: { name: 'Soy milk', quantity: '1 l' },
    });
  });

  async function renamedByBoth() {
    await shared();
    await queue(sam, MILK, { ...SOY, done: true });
    await syncOnce(sam, server);
    await queue(alex, MILK, OAT);
    await syncOnce(alex, server);
  }

  it('keeping mine sends one new mutation and does not revert what I did not touch', async () => {
    await renamedByBoth();
    await resolve(alex, 'milk', 'mine', 'resolution-1');
    expect(await outbox(alex)).toHaveLength(1);
    await syncOnce(alex, server);
    await syncOnce(sam, server);
    for (const box of [alex, sam]) {
      expect(await view(box)).toMatchObject([{ name: 'Oat milk', done: true, state: 'confirmed' }]);
    }
  });

  it('keeping the server version drops my chain', async () => {
    await renamedByBoth();
    await resolve(alex, 'milk', 'theirs', 'resolution-1');
    expect(await outbox(alex)).toEqual([]);
    expect(await view(alex)).toMatchObject([{ name: 'Soy milk', state: 'confirmed' }]);
  });

  it('can restore an item the other device deleted', async () => {
    await shared();
    await queue(sam, MILK, null);
    await syncOnce(sam, server);
    await queue(alex, MILK, OAT);
    await syncOnce(alex, server);
    expect(await view(alex)).toMatchObject([{ name: 'Oat milk', state: 'conflict' }]);

    await resolve(alex, 'milk', 'mine', 'resolution-1');
    await syncOnce(alex, server);
    expect(await listServer()).toMatchObject([{ name: 'Oat milk', version: 3 }]);
  });

  it('can delete anyway after the other device edited the item', async () => {
    await shared();
    await queue(sam, MILK, OAT);
    await syncOnce(sam, server);
    await queue(alex, MILK, null);
    await syncOnce(alex, server);
    // The refused deletion stays visible until a choice is made.
    expect(await view(alex)).toMatchObject([{ state: 'conflict' }]);

    await resolve(alex, 'milk', 'mine', 'resolution-1');
    await syncOnce(alex, server);
    expect(await listServer()).toEqual([]);
  });
});
