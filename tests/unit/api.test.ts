import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../../shared/api.ts';
import type { Item, Mutation, Outcome } from '../../shared/domain.ts';
import { isLocalRequest } from '../../shared/local-only.ts';
import { createBoxStore, memoryBox, serverState, type Store } from '../../shared/store.ts';
import { MILK, mutation } from '../fixtures.ts';
import { storeContract } from '../store-contract.ts';

let store: Store;
let api: ReturnType<typeof createApi>;
const onError = vi.fn();

beforeEach(() => {
  store = createBoxStore(memoryBox(serverState([])), []);
  api = createApi(store, onError);
});

const request = (body: string, type = 'application/json', path = 'mutations') =>
  api(
    new Request(`http://localhost/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': type },
      body,
    }),
  );
async function send(change: Mutation) {
  const response = await request(JSON.stringify(change));
  return { status: response.status, outcome: (await response.json()) as Outcome };
}
const rows = async () => (await store.list()).filter((item) => !item.deleted);

describe('store', () => storeContract(() => store));

describe('retries', () => {
  it('answers a repeated mutation with the same outcome and no second effect', async () => {
    const add = mutation('milk', null, MILK);
    const first = await send(add);
    const rename = mutation('milk', MILK, { ...MILK, name: 'Oat milk' });
    await send(rename);

    expect(await send(add)).toEqual(first);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ name: 'Oat milk', version: 2 });
  });

  it('handles the same mutation arriving twice at once', async () => {
    const add = mutation('milk', null, MILK);
    const [a, b] = await Promise.all([send(add), send(add)]);
    expect(a).toEqual(b);
    expect(a.status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it('replays a conflict too, even if it would now succeed', async () => {
    await send(mutation('milk', null, MILK));
    await send(mutation('milk', MILK, { ...MILK, name: 'Oat milk' }));
    const late = mutation('milk', MILK, { ...MILK, name: 'Soy milk' });
    expect((await send(late)).status).toBe(409);
    await send(mutation('milk', { ...MILK, name: 'Oat milk' }, MILK, 2));
    expect((await send(late)).status).toBe(409);
  });
});

describe('conflict table', () => {
  const tick = { ...MILK, done: true };
  const oat = { ...MILK, name: 'Oat milk' };
  const soy = { ...MILK, name: 'Soy milk' };
  const two = { ...MILK, quantity: '2 l' };

  beforeEach(async () => {
    await send(mutation('milk', null, MILK));
  });
  const edit = (after: typeof MILK | null) => send(mutation('milk', MILK, after));
  const stored = async () => store.get('milk');

  it('edit / edit on different fields merges both', async () => {
    await edit(oat);
    expect((await edit(two)).status).toBe(200);
    expect(await stored()).toMatchObject({ name: 'Oat milk', quantity: '2 l', version: 3 });
  });

  it('edit / edit with the same value is one change', async () => {
    await edit(oat);
    expect((await edit(oat)).status).toBe(200);
    expect(await stored()).toMatchObject({ version: 2 });
  });

  it('edit / edit on the same field is a conflict and keeps the first', async () => {
    await edit(oat);
    const second = await edit(soy);
    expect(second.status).toBe(409);
    expect(second.outcome).toMatchObject({ reason: 'changed', current: { name: 'Oat milk' } });
    expect(await stored()).toMatchObject({ name: 'Oat milk', version: 2 });
  });

  it('tick / tick merges', async () => {
    await edit(tick);
    expect((await edit(tick)).status).toBe(200);
    expect(await stored()).toMatchObject({ done: true, version: 2 });
  });

  it('delete / delete merges', async () => {
    await edit(null);
    expect((await edit(null)).status).toBe(200);
    expect(await stored()).toMatchObject({ deleted: true, version: 2 });
  });

  it('delete then a late edit is a conflict: the item stays deleted', async () => {
    await edit(null);
    expect((await edit(oat)).outcome).toMatchObject({ status: 'conflict', reason: 'deleted' });
    expect(await rows()).toHaveLength(0);
  });

  it('edit then a late delete is a conflict: the edit survives', async () => {
    await edit(oat);
    expect((await edit(null)).outcome).toMatchObject({ status: 'conflict', reason: 'changed' });
    expect(await rows()).toHaveLength(1);
  });

  it('restores a deleted item only for a device that saw that deletion', async () => {
    await edit(null);
    expect((await send(mutation('milk', null, MILK, 1))).status).toBe(409);
    expect((await send(mutation('milk', null, MILK, 2))).status).toBe(200);
    expect((await rows()) satisfies Item[]).toMatchObject([{ version: 3 }]);
  });
});

describe('concurrency', () => {
  it('lets one of two simultaneous edits of the same field win, and reports the other', async () => {
    await send(mutation('milk', null, MILK));
    const results = await Promise.all(
      ['Oat milk', 'Soy milk'].map((name) => send(mutation('milk', MILK, { ...MILK, name }))),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await store.get('milk')).toMatchObject({ version: 2 });
  });
});

describe('boundaries', () => {
  it.each([
    ['not json', 'application/json', 400],
    ['{"id":"x"}', 'application/json', 400],
    [JSON.stringify(mutation('milk', null, { ...MILK, name: '  ' })), 'application/json', 400],
    [JSON.stringify(mutation('milk', null, null)), 'application/json', 400],
    ['x'.repeat(2001), 'application/json', 413],
    ['{}', 'text/plain', 415],
  ])('refuses %s', async (body, type, status) => {
    expect((await request(body, type)).status).toBe(status);
    expect(await rows()).toHaveLength(0);
  });

  it('refuses a reset without a JSON content type', async () => {
    await send(mutation('milk', null, MILK));
    expect((await request('', 'text/plain', 'reset')).status).toBe(415);
    expect(await rows()).toHaveLength(1);
  });

  it('turns an exception into a 500 and reports it', async () => {
    store.outcomeOf = () => Promise.reject(new Error('[test] storage is gone'));
    expect((await send(mutation('milk', null, MILK))).status).toBe(500);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('serves loopback hosts only', () => {
    expect(isLocalRequest('http://localhost:8792/api/items')).toBe(true);
    expect(isLocalRequest('http://127.0.0.1:8792/api/items')).toBe(true);
    expect(isLocalRequest('https://sync-lab.example.workers.dev/api/items')).toBe(false);
    expect(isLocalRequest('http://localhost.example.com/api/items')).toBe(false);
  });
});
