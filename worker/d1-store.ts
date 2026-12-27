import type { Item, Outcome } from '../shared/domain.ts';
import { SEED } from '../shared/seed.ts';
import type { Store } from '../shared/store.ts';

type Row = Omit<Item, 'done' | 'deleted'> & { done: number; deleted: number };

const toItem = (row: Row): Item => ({ ...row, done: row.done === 1, deleted: row.deleted === 1 });

const VALUES = (item: Item) => [
  item.name,
  item.quantity,
  Number(item.done),
  item.version,
  Number(item.deleted),
  item.id,
];

export function createD1Store(db: D1Database): Store {
  const insert = (item: Item) =>
    db
      .prepare(
        'INSERT INTO items (name, quantity, done, version, deleted, id) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(...VALUES(item));

  const reset = async () => {
    await db.batch([
      db.prepare('DELETE FROM items'),
      db.prepare('DELETE FROM outcomes'),
      ...SEED.map(insert),
    ]);
  };

  return {
    async list() {
      // A brand new database starts with the sample list. Deleted rows count: it happens once.
      if ((await db.prepare('SELECT COUNT(*) AS n FROM items').first<number>('n')) === 0) {
        await reset();
      }
      const { results } = await db
        .prepare('SELECT * FROM items WHERE deleted = 0 ORDER BY rowid')
        .all<Row>();
      return results.map(toItem);
    },
    async get(itemId) {
      const row = await db.prepare('SELECT * FROM items WHERE id = ?').bind(itemId).first<Row>();
      return row && toItem(row);
    },
    async outcomeOf(mutationId) {
      const json = await db
        .prepare('SELECT outcome FROM outcomes WHERE mutation_id = ?')
        .bind(mutationId)
        .first<string>('outcome');
      return json === null ? null : (JSON.parse(json) as Outcome);
    },
    async commit({ mutationId, itemId, outcome, expectedVersion, write }) {
      // D1 runs a batch as one transaction. Both statements carry the same version condition.
      const unchanged = 'COALESCE((SELECT version FROM items WHERE id = ?), 0) = ?';
      const statements = [
        db
          .prepare(`INSERT INTO outcomes (mutation_id, outcome) SELECT ?, ? WHERE ${unchanged}`)
          .bind(mutationId, JSON.stringify(outcome), itemId, expectedVersion),
      ];
      if (write) {
        statements.push(
          expectedVersion === 0
            ? insert(write)
            : db
                .prepare(
                  `UPDATE items SET name = ?, quantity = ?, done = ?, version = ?, deleted = ?
                   WHERE id = ? AND version = ?`,
                )
                .bind(...VALUES(write), expectedVersion),
        );
      }
      try {
        const [recorded] = await db.batch(statements);
        return recorded?.meta.changes ? 'committed' : 'stale';
      } catch (error) {
        // A primary key clash: the same mutation, or the same new item, arrived twice at once.
        if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
          return error.message.includes('outcomes.') ? 'duplicate' : 'stale';
        }
        throw error;
      }
    },
    reset,
  };
}
