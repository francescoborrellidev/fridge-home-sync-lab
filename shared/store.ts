import type { Item, Outcome } from './domain.ts';

export interface Commit {
  mutationId: string;
  itemId: string;
  outcome: Outcome;
  /** Version the decision was based on (0: no such row). */
  expectedVersion: number;
  write?: Item;
}

/**
 * `committed`: stored. `stale`: the item moved on, decide again. `duplicate`: this mutation already
 * has an outcome. Nothing is written in the last two cases.
 */
export type CommitResult = 'committed' | 'stale' | 'duplicate';

export interface Store {
  list(): Promise<Item[]>;
  get(itemId: string): Promise<Item | null>;
  outcomeOf(mutationId: string): Promise<Outcome | null>;
  commit(commit: Commit): Promise<CommitResult>;
  reset(): Promise<void>;
}

/** A value that can only be changed atomically. */
export interface Box<T> {
  read(): Promise<T>;
  update(change: (value: T) => T): Promise<void>;
}

export function memoryBox<T>(initial: T): Box<T> {
  let value = structuredClone(initial);
  return {
    read: () => Promise.resolve(structuredClone(value)),
    update: (change) => {
      value = change(structuredClone(value));
      return Promise.resolve();
    },
  };
}

export interface ServerState {
  items: Record<string, Item>;
  outcomes: Record<string, Outcome>;
}

export const serverState = (seed: readonly Item[]): ServerState => ({
  items: Object.fromEntries(seed.map((item) => [item.id, item])),
  outcomes: {},
});

/** The server store used by the in-browser simulation (and by unit tests). */
export function createBoxStore(box: Box<ServerState>, seed: readonly Item[]): Store {
  return {
    async list() {
      return Object.values((await box.read()).items).filter((item) => !item.deleted);
    },
    async get(itemId) {
      return (await box.read()).items[itemId] ?? null;
    },
    async outcomeOf(mutationId) {
      return (await box.read()).outcomes[mutationId] ?? null;
    },
    async commit({ mutationId, itemId, outcome, expectedVersion, write }) {
      let result: CommitResult = 'committed';
      await box.update((state) => {
        if (state.outcomes[mutationId]) result = 'duplicate';
        else if ((state.items[itemId]?.version ?? 0) !== expectedVersion) result = 'stale';
        else {
          state.outcomes[mutationId] = outcome;
          if (write) state.items[itemId] = write;
        }
        return state;
      });
      return result;
    },
    reset: () => box.update(() => serverState(seed)),
  };
}
