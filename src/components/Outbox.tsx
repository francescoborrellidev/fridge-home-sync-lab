import type { Mutation } from '../../shared/domain.ts';
import { nextToSend, type Entry } from '../sync/engine.ts';

function describe({ before, after }: Mutation): string {
  if (!after) return `Delete “${before?.name ?? ''}”`;
  if (!before) return `Add “${after.name}”`;
  if (before.name !== after.name) return `Rename “${before.name}” to “${after.name}”`;
  if (before.quantity !== after.quantity) return `Change amount of “${after.name}”`;
  return `${after.done ? 'Tick' : 'Untick'} “${after.name}”`;
}

/** The queue, printed like a till receipt: oldest first. */
export function Outbox({ outbox }: { outbox: readonly Entry[] }) {
  const stuck = new Set(
    outbox.filter((e) => e.conflict ?? e.refusal).map((e) => e.mutation.itemId),
  );
  const next = nextToSend(outbox)?.id;
  return (
    <div className="receipt">
      <h3>Outbox, waiting for the server</h3>
      {outbox.length === 0 ? (
        <p>Empty.</p>
      ) : (
        <ol>
          {outbox.map(({ mutation, conflict, refusal }) => (
            <li key={mutation.id}>
              <span>{describe(mutation)}</span>
              <span>
                {conflict || refusal
                  ? 'refused'
                  : stuck.has(mutation.itemId)
                    ? 'held'
                    : mutation.id === next
                      ? 'next'
                      : 'queued'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
