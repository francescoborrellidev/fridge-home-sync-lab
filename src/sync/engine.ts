// The device side of synchronization: an outbox, the last list confirmed by the server, and the
// rules that move changes from one to the other. No DOM, no timers: see device.ts for those.
import {
  applyChanges,
  type ConflictReason,
  fieldsOf,
  sameFields,
  type Fields,
  type Item,
  type Mutation,
  type Outcome,
} from '../../shared/domain.ts';
import type { Box } from '../../shared/store.ts';

export interface Entry {
  mutation: Mutation;
  /** Set when the change collides with the server's row: it waits for a choice. */
  conflict?: Extract<Outcome, { status: 'conflict' }>;
  /** Set when the server rejected the request as invalid: it can only be discarded. */
  refusal?: string;
}

export type Answer = Outcome | { status: 'refused'; message: string };

export interface DeviceState {
  /** Last list received from the server. */
  confirmed: Item[];
  /** Changes made here and not yet confirmed, oldest first. */
  outbox: Entry[];
  online: boolean;
  /** False until the server has answered once: until then `confirmed` says nothing. */
  loaded: boolean;
}

export interface Transport {
  send(mutation: Mutation): Promise<Answer>;
  /** Deleted rows included. */
  list(): Promise<Item[]>;
}

export interface VisibleItem extends Fields {
  id: string;
  version: number;
  state: 'confirmed' | 'pending' | 'conflict' | 'refused';
}

export const emptyDevice = (confirmed: readonly Item[]): DeviceState => ({
  confirmed: [...confirmed],
  outbox: [],
  online: true,
  loaded: false,
});

/** What the person sees: the confirmed list with this device's pending changes on top. */
export function visibleItems({ confirmed, outbox }: DeviceState): VisibleItem[] {
  const rows = new Map<string, VisibleItem>(
    confirmed.map((item) => [
      item.id,
      { ...fieldsOf(item), id: item.id, version: item.version, state: 'confirmed' },
    ]),
  );
  for (const { mutation, conflict, refusal } of outbox) {
    const { itemId, before, after, baseVersion } = mutation;
    const row = rows.get(itemId);
    const stuck =
      row?.state === 'conflict' || row?.state === 'refused'
        ? row.state
        : conflict
          ? 'conflict'
          : refusal
            ? 'refused'
            : null;
    const state = stuck ?? 'pending';
    if (after) {
      const fields = row && before ? applyChanges(row, before, after) : after;
      rows.set(itemId, { ...fields, id: itemId, version: row?.version ?? baseVersion, state });
    } else if (stuck && before) {
      // A refused deletion stays on screen until the person decides.
      rows.set(itemId, { ...before, id: itemId, version: row?.version ?? baseVersion, state });
    } else rows.delete(itemId);
  }
  return [...rows.values()];
}

export const enqueue = (box: Box<DeviceState>, mutation: Mutation): Promise<void> =>
  box.update((state) => ({ ...state, outbox: [...state.outbox, { mutation }] }));

/** The oldest mutation that may be sent: everything behind a stuck one on the same item waits. */
export function nextToSend(outbox: readonly Entry[]): Mutation | null {
  const held = new Set<string>();
  for (const { mutation, conflict, refusal } of outbox) {
    if (conflict || refusal) held.add(mutation.itemId);
    else if (!held.has(mutation.itemId)) return mutation;
  }
  return null;
}

function settle(state: DeviceState, sent: Mutation, outcome: Answer): DeviceState {
  const index = state.outbox.findIndex((entry) => entry.mutation.id === sent.id);
  if (index === -1) return state;
  if (outcome.status === 'conflict') {
    const outbox = state.outbox.with(index, { mutation: sent, conflict: outcome });
    return { ...state, outbox };
  }
  if (outcome.status === 'refused') {
    const outbox = state.outbox.with(index, { mutation: sent, refusal: outcome.message });
    return { ...state, outbox };
  }
  const { item } = outcome;
  const others = state.confirmed.filter((row) => row.id !== sent.itemId);
  const confirmed =
    !item || item.deleted
      ? others
      : state.confirmed.some((row) => row.id === item.id)
        ? state.confirmed.map((row) => (row.id === item.id ? item : row))
        : [...others, item];
  return { ...state, confirmed, outbox: state.outbox.toSpliced(index, 1) };
}

/** What the person wants the item to be after all these changes, starting from `current`. */
function wanted(current: Fields | null, chain: readonly Entry[]): Fields | null {
  return chain.reduce<Fields | null>((mine, { mutation: { before, after } }) => {
    if (!after || !mine || !before) return after;
    return applyChanges(mine, before, after);
  }, current);
}

const alive = (item: Item | null): Fields | null => (item && !item.deleted ? fieldsOf(item) : null);

/** Takes in a fresh list, and lets every waiting conflict see what the server has now. */
function refreshed(state: DeviceState, rows: readonly Item[]): DeviceState {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const moot = new Set<string>();
  const outbox = state.outbox.map((entry): Entry => {
    const { conflict, mutation } = entry;
    const row = byId.get(mutation.itemId);
    if (!conflict || !row || row.version <= (conflict.current?.version ?? 0)) return entry;
    const chain = state.outbox.filter((other) => other.mutation.itemId === mutation.itemId);
    // Deleted here and deleted there: nothing left to choose.
    if (row.deleted && !wanted(alive(row), chain)) moot.add(mutation.itemId);
    const reason: ConflictReason = row.deleted ? 'deleted' : 'changed';
    return { mutation, conflict: { status: 'conflict' as const, reason, current: row } };
  });
  return {
    ...state,
    loaded: true,
    confirmed: rows.filter((row) => !row.deleted),
    outbox: outbox.filter((entry) => !moot.has(entry.mutation.itemId)),
  };
}

/**
 * Sends the outbox in order, then refreshes the list. Throws on a network or server failure and
 * leaves the rest queued. Stops as soon as the device goes offline; a request already on its way
 * is allowed to finish. The caller must not run two of these at once for the same device.
 */
export async function syncOnce(box: Box<DeviceState>, transport: Transport): Promise<void> {
  for (;;) {
    const { online, outbox } = await box.read();
    if (!online) return;
    const next = nextToSend(outbox);
    if (!next) break;
    const answer = await transport.send(next);
    // Removing from the outbox and storing the result is one write: closing the app in between
    // leaves the mutation queued, and sending it again is harmless.
    await box.update((state) => settle(state, next, answer));
  }
  const rows = await transport.list();
  await box.update((state) => refreshed(state, rows));
}

export interface Comparison {
  itemId: string;
  /** What this device would end up with. `null`: deleted. */
  mine: Fields | null;
  /** What the server has. `null`: deleted. */
  theirs: Fields | null;
}

/** Folds the refused mutation and everything queued behind it into the two options to choose from. */
export function compare(outbox: readonly Entry[], itemId: string): Comparison | null {
  const chain = outbox.filter((entry) => entry.mutation.itemId === itemId);
  const refused = chain[0]?.conflict;
  if (!refused) return null;
  const theirs = alive(refused.current);
  // Only the fields this device touched override the server's.
  return { itemId, mine: wanted(theirs, chain), theirs };
}

/**
 * Keeping "mine" replaces the whole chain with one new mutation; "theirs" drops the chain, which is
 * also the only way out for a rejected change.
 */
export function resolve(
  box: Box<DeviceState>,
  itemId: string,
  choice: 'mine' | 'theirs',
  mutationId: string,
): Promise<void> {
  return box.update((state) => {
    const comparison = compare(state.outbox, itemId);
    const first = state.outbox.find((entry) => entry.mutation.itemId === itemId);
    const current = first?.conflict?.current;
    if (first?.refusal) {
      return { ...state, outbox: state.outbox.filter((e) => e.mutation.itemId !== itemId) };
    }
    if (!comparison) return state;
    const outbox = state.outbox.filter((entry) => entry.mutation.itemId !== itemId);
    const { mine, theirs } = comparison;
    const differs = mine && theirs ? !sameFields(mine, theirs) : mine !== theirs;
    if (choice === 'mine' && differs) {
      outbox.push({
        mutation: {
          id: mutationId,
          itemId,
          baseVersion: current?.version ?? 0,
          before: theirs,
          after: mine,
        },
      });
    }
    const confirmed = state.confirmed.filter((row) => row.id !== itemId);
    if (current && !current.deleted) confirmed.push(current);
    return { ...state, confirmed, outbox };
  });
}
