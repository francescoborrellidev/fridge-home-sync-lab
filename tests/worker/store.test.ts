// The D1 store on its own, against the same contract as the in-browser store.
import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { createD1Store } from '../../worker/d1-store.ts';
import type { Env } from '../../worker/index.ts';
import { storeContract } from '../store-contract.ts';

const platform = await getPlatformProxy<Env>({ persist: false });
const db = platform.env.DB;
const schema = readFileSync('migrations/0001_init.sql', 'utf8')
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

describe('D1 store', () => storeContract(() => createD1Store(db)));
