// The guarantees every store must give, run against the in-browser store and against D1.
import { expect, it } from 'vitest';
import type { Item, Outcome } from '../shared/domain.ts';
import type { Store } from '../shared/store.ts';

const item = (version: number, name: string): Item => ({
  id: 'contract-item',
  name,
  quantity: '1',
  done: false,
  version,
  deleted: false,
});
const applied = (row: Item): Outcome => ({ status: 'applied', item: row });

export function storeContract(getStore: () => Store): void {
  const commit = (mutationId: string, expectedVersion: number, write: Item) =>
    getStore().commit({
      mutationId,
      itemId: write.id,
      outcome: applied(write),
      expectedVersion,
      write,
    });

  it('writes only over the version the decision was based on', async () => {
    expect(await commit('m1', 0, item(1, 'first'))).toBe('committed');
    expect(await commit('m2', 1, item(2, 'second'))).toBe('committed');

    expect(await commit('m3', 1, item(2, 'late'))).toBe('stale');
    expect(await commit('m4', 0, item(1, 'late add'))).toBe('stale');
    expect((await getStore().get('contract-item'))?.name).toBe('second');
    // A refused commit leaves no outcome behind: the mutation can be decided again.
    expect(await getStore().outcomeOf('m3')).toBeNull();
    expect(await getStore().outcomeOf('m4')).toBeNull();
  });

  it('never records a second outcome, or effect, for the same mutation', async () => {
    await commit('m1', 0, item(1, 'first'));
    expect(await commit('m1', 1, item(2, 'again'))).not.toBe('committed');
    expect((await getStore().get('contract-item'))?.name).toBe('first');
    expect(await getStore().outcomeOf('m1')).toEqual(applied(item(1, 'first')));
  });

  it('treats names of object properties as ordinary ids', async () => {
    expect(await getStore().get('constructor')).toBeNull();
    expect(await getStore().outcomeOf('constructor')).toBeNull();
    expect(await commit('constructor', 0, { ...item(1, 'first'), id: 'constructor' })).toBe(
      'committed',
    );
    expect((await getStore().get('constructor'))?.name).toBe('first');
  });
}
