// The device side of synchronization: an outbox, the last list confirmed by the server, and the
// rules that move changes from one to the other. No DOM, no timers: see device.ts for those.
import {
  applyChanges,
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
  /** Set when the server refused the mutation: it waits for a choice. */
  conflict?: Extract<Outcome, { status: 'conflict' }>;
}

export interface DeviceState {
  /** Last list received from the server. */
  confirmed: Item[];
  /** Changes made here and not yet confirmed, oldest first. */
  outbox: Entry[];
  online: boolean;
}

export interface Transport {
  send(mutation: Mutation): Promise<Outcome>;
  list(): Promise<Item[]>;
}

export interface VisibleItem extends Fields {
  id: string;
  version: number;
  state: 'confirmed' | 'pending' | 'conflict';
}

export const emptyDevice = (confirmed: readonly Item[]): DeviceState => ({
  confirmed: [...confirmed],
  outbox: [],
  online: true,
});

/** What the person sees: the confirmed list with this device's pending changes on top. */
export function visibleItems({ confirmed, outbox }: DeviceState): VisibleItem[] {
  const rows = new Map<string, VisibleItem>(
    confirmed.map((item) => [
      item.id,
      { ...fieldsOf(item), id: item.id, version: item.version, state: 'confirmed' },
    ]),
  );
  for (const { mutation, conflict } of outbox) {
    const { itemId, before, after, baseVersion } = mutation;
    const row = rows.get(itemId);
    const state = conflict || row?.state === 'conflict' ? 'conflict' : 'pending';
    if (after) {
      const fields = row && before ? applyChanges(row, before, after) : after;
      rows.set(itemId, { ...fields, id: itemId, version: row?.version ?? baseVersion, state });
    } else if (state === 'conflict' && before) {
      // A refused deletion stays on screen until the person decides.
      rows.set(itemId, { ...before, id: itemId, version: row?.version ?? baseVersion, state });
    } else rows.delete(itemId);
  }
  return [...rows.values()];
}

export const enqueue = (box: Box<DeviceState>, mutation: Mutation): Promise<void> =>
  box.update((state) => ({ ...state, outbox: [...state.outbox, { mutation }] }));

/** The oldest mutation that may be sent: everything behind a conflict on the same item waits. */
export function nextToSend(outbox: readonly Entry[]): Mutation | null {
  const held = new Set<string>();
  for (const { mutation, conflict } of outbox) {
    if (conflict) held.add(mutation.itemId);
    else if (!held.has(mutation.itemId)) return mutation;
  }
  return null;
}

function settle(state: DeviceState, sent: Mutation, outcome: Outcome): DeviceState {
  const index = state.outbox.findIndex((entry) => entry.mutation.id === sent.id);
  if (index === -1) return state;
  if (outcome.status === 'conflict') {
    const outbox = state.outbox.with(index, { mutation: sent, conflict: outcome });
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

/**
 * Sends the outbox in order, then refreshes the list. Throws on a network or server failure and
 * leaves the rest queued. The caller must not run two of these at once for the same device.
 */
export async function syncOnce(box: Box<DeviceState>, transport: Transport): Promise<void> {
  for (;;) {
    const next = nextToSend((await box.read()).outbox);
    if (!next) break;
    const outcome = await transport.send(next);
    // Removing from the outbox and storing the result is one write: closing the app in between
    // leaves the mutation queued, and sending it again is harmless.
    await box.update((state) => settle(state, next, outcome));
  }
  const confirmed = await transport.list();
  await box.update((state) => ({ ...state, confirmed }));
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
  const first = chain[0]?.mutation;
  const last = chain.at(-1)?.mutation;
  if (!refused || !first || !last) return null;
  const current = refused.current && !refused.current.deleted ? fieldsOf(refused.current) : null;
  // Only the fields this device touched override the server's.
  const mine =
    last.after && current && first.before
      ? applyChanges(current, first.before, last.after)
      : last.after;
  return { itemId, mine, theirs: current };
}

/** Keeping "mine" replaces the whole chain with one new mutation; "theirs" drops the chain. */
export function resolve(
  box: Box<DeviceState>,
  itemId: string,
  choice: 'mine' | 'theirs',
  mutationId: string,
): Promise<void> {
  return box.update((state) => {
    const comparison = compare(state.outbox, itemId);
    const current = state.outbox.find((entry) => entry.mutation.itemId === itemId)?.conflict
      ?.current;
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
