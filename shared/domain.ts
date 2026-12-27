export interface Fields {
  name: string;
  quantity: string;
  done: boolean;
}

export interface Item extends Fields {
  id: string;
  version: number;
  /** Deleted items are kept, so a late edit can be recognised and offered back to the user. */
  deleted: boolean;
}

/**
 * One change made on one device. `before` is what that device was looking at, `after` what the
 * person wanted: `before: null` creates (or restores) the item, `after: null` deletes it.
 */
export interface Mutation {
  id: string;
  itemId: string;
  /** Server version of the item this device had seen; 0 if the server had never confirmed it. */
  baseVersion: number;
  before: Fields | null;
  after: Fields | null;
}

export type ConflictReason = 'changed' | 'deleted';

export type Outcome =
  | { status: 'applied'; item: Item | null }
  | { status: 'conflict'; reason: ConflictReason; current: Item | null };

export interface Decision {
  outcome: Outcome;
  /** The row to store. Absent when nothing changes. */
  write?: Item;
}

export const NAME_MAX = 60;
export const QUANTITY_MAX = 20;
export const FIELD_NAMES = ['name', 'quantity', 'done'] as const;

export const fieldsOf = ({ name, quantity, done }: Fields): Fields => ({ name, quantity, done });

export const sameFields = (a: Fields, b: Fields): boolean =>
  FIELD_NAMES.every((field) => a[field] === b[field]);

/** `target` with every field that differs between `before` and `after` taken from `after`. */
export function applyChanges(target: Fields, before: Fields, after: Fields): Fields {
  return {
    name: before.name === after.name ? target.name : after.name,
    quantity: before.quantity === after.quantity ? target.quantity : after.quantity,
    done: before.done === after.done ? target.done : after.done,
  };
}

/** The whole synchronization policy. Pure: the caller stores the result atomically. */
export function decide(current: Item | null, mutation: Mutation): Decision {
  const { before, after, itemId, baseVersion } = mutation;
  const alive = current && !current.deleted ? current : null;
  const applied = (item: Item | null): Decision => ({ outcome: { status: 'applied', item } });
  const write = (fields: Fields, deleted: boolean): Decision => {
    const item = { ...fields, id: itemId, version: (current?.version ?? 0) + 1, deleted };
    return { outcome: { status: 'applied', item }, write: item };
  };
  const conflict = (reason: ConflictReason): Decision => ({
    outcome: { status: 'conflict', reason, current },
  });

  if (after === null) {
    if (!alive) return applied(current);
    // Deleting something that changed since the device saw it would discard that change.
    return before && sameFields(alive, before) ? write(alive, true) : conflict('changed');
  }

  if (before === null) {
    if (!current) return write(after, false);
    // Restoring needs proof that the device has seen this very deletion.
    if (current.deleted) {
      return current.version === baseVersion ? write(after, false) : conflict('deleted');
    }
    return sameFields(current, after) ? applied(current) : conflict('changed');
  }

  if (!alive) return conflict('deleted');
  const clash = FIELD_NAMES.some(
    (field) =>
      before[field] !== after[field] &&
      alive[field] !== before[field] &&
      alive[field] !== after[field],
  );
  if (clash) return conflict('changed');
  const merged = applyChanges(alive, before, after);
  return sameFields(alive, merged) ? applied(alive) : write(merged, false);
}

const ID = /^[a-z0-9-]{1,64}$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseFields(value: unknown): Fields | null {
  if (!isRecord(value)) return null;
  const { name, quantity, done } = value;
  if (typeof name !== 'string' || typeof quantity !== 'string' || typeof done !== 'boolean') {
    return null;
  }
  const valid = name.trim() !== '' && name.length <= NAME_MAX && quantity.length <= QUANTITY_MAX;
  return valid ? { name, quantity, done } : null;
}

export function parseMutation(value: unknown): Mutation | null {
  if (!isRecord(value)) return null;
  const { id, itemId, baseVersion } = value;
  if (typeof id !== 'string' || !ID.test(id)) return null;
  if (typeof itemId !== 'string' || !ID.test(itemId)) return null;
  if (typeof baseVersion !== 'number' || !Number.isInteger(baseVersion) || baseVersion < 0) {
    return null;
  }
  const before = value['before'] === null ? null : parseFields(value['before']);
  const after = value['after'] === null ? null : parseFields(value['after']);
  if (value['before'] !== null && !before) return null;
  if (value['after'] !== null && !after) return null;
  if (!before && !after) return null;
  return { id, itemId, baseVersion, before, after };
}
