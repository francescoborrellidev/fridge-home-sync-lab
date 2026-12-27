// The boundaries that matter, over HTTP against the Worker and D1. Rule-by-rule cases are unit tests.
import { request } from 'node:http';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Item, Mutation, Outcome } from '../../shared/domain.ts';
import { MILK, mutation } from '../fixtures.ts';

const BASE = 'http://127.0.0.1:8792';

async function post<T>(path: string, body: unknown) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json()) as T };
}
const send = (change: Mutation) => post<Outcome>('/api/mutations', change);
const items = async () => {
  const response = await fetch(`${BASE}/api/items`);
  const { items: rows } = await response.json<{ items: Item[] }>();
  return rows.filter((item) => !item.deleted);
};
const find = async (id: string) => (await items()).find((item) => item.id === id);

beforeEach(async () => {
  await post('/api/reset', {});
});

describe('Worker + D1', () => {
  it('starts from the sample list and persists a change', async () => {
    expect(await items()).toHaveLength(4);
    expect((await send(mutation('milk', null, MILK))).status).toBe(200);
    expect(await find('milk')).toMatchObject({ ...MILK, version: 1 });
  });

  it('applies a repeated mutation once', async () => {
    const add = mutation('milk', null, MILK);
    const results = await Promise.all([send(add), send(add), send(add)]);
    results.push(await send(add));
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
    expect(await items()).toHaveLength(5);
    expect(await find('milk')).toMatchObject({ version: 1 });
  });

  it('never accepts two different values for the same field and base', async () => {
    const ids = Array.from({ length: 8 }, (_, index) => `race-${index}`);
    await Promise.all(ids.map((id) => send(mutation(id, null, MILK))));
    for (const id of ids) {
      const results = await Promise.all(
        ['one', 'two', 'three'].map((name) => send(mutation(id, MILK, { ...MILK, name }))),
      );
      expect(results.map((result) => result.status).sort()).toEqual([200, 409, 409]);
      expect(await find(id)).toMatchObject({ version: 2 });
    }
  });

  it('answers 409 with the current row, and keeps it', async () => {
    await send(mutation('milk', null, MILK));
    await send(mutation('milk', MILK, null));
    const late = await send(mutation('milk', MILK, { ...MILK, done: true }));
    expect(late.status).toBe(409);
    expect(late.data).toMatchObject({ reason: 'deleted', current: { deleted: true, version: 2 } });
    expect(await find('milk')).toBeUndefined();
  });

  it('refuses a request addressed to another host', async () => {
    const status = await new Promise((resolve, reject) => {
      request(`${BASE}/api/items`, { headers: { host: 'sync-lab.example' } }, (response) => {
        response.resume();
        resolve(response.statusCode);
      })
        .on('error', reject)
        .end();
    });
    expect(status).toBe(403);
  });
});
