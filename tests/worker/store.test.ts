// The D1 store on its own, against the same contract as the in-browser store.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { SEED } from '../../shared/seed.ts';
import { createD1Store } from '../../worker/d1-store.ts';
import type { Env } from '../../worker/index.ts';
import { storeContract } from '../store-contract.ts';

const platform = await getPlatformProxy<Env>({ persist: false });
const db = platform.env.DB;
const schema = readdirSync('migrations')
  .sort()
  .map((file) => readFileSync(`migrations/${file}`, 'utf8'))
  .join('\n')
  .replace(/^--.*$/gm, '')
  .split(';')
  .filter((statement) => statement.trim());

beforeEach(async () => {
  await db.batch(
    ['DROP TABLE IF EXISTS items', 'DROP TABLE IF EXISTS outcomes', ...schema].map((sql) =>
      db.prepare(sql),
    ),
  );
});
afterAll(() => platform.dispose());

describe('D1 store', () => {
  it('has the sample list right after the migrations, without anyone asking', async () => {
    expect(await createD1Store(db).list()).toEqual(SEED);
  });
  it('lists only what is there', async () => {
    await db.prepare('DELETE FROM items').run();
    expect(await createD1Store(db).list()).toEqual([]);
  });
  storeContract(() => createD1Store(db));
});
