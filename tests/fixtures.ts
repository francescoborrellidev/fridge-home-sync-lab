// Synthetic data for tests only.
import type { Fields, Mutation } from '../shared/domain.ts';

export const MILK: Fields = { name: '[test] Milk', quantity: '1 l', done: false };

export const mutation = (
  itemId: string,
  before: Fields | null,
  after: Fields | null,
  baseVersion = before ? 1 : 0,
): Mutation => ({ id: crypto.randomUUID(), itemId, baseVersion, before, after });
