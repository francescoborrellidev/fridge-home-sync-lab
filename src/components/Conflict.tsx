import type { Fields } from '../../shared/domain.ts';
import { compare, type Entry } from '../sync/engine.ts';

const Version = ({ title, fields }: { title: string; fields: Fields | null }) => (
  <div className="version">
    <h3>{title}</h3>
    {fields ? (
      <p>
        <strong>{fields.name}</strong>
        <span>{fields.quantity || 'no amount'}</span>
        <span>{fields.done ? 'bought' : 'to buy'}</span>
      </p>
    ) : (
      <p>
        <strong>Deleted</strong>
      </p>
    )}
  </div>
);

export function Conflict(props: {
  outbox: readonly Entry[];
  itemId: string;
  name: string;
  onChoose: (choice: 'mine' | 'theirs') => void;
}) {
  const refusal = props.outbox.find((entry) => entry.mutation.itemId === props.itemId)?.refusal;
  if (refusal) {
    return (
      <div className="conflict" role="group" aria-label={`Refused change to ${props.name}`}>
        <p>The server did not accept this change. {refusal}</p>
        <div className="choices">
          <button type="button" onClick={() => props.onChoose('theirs')}>
            Discard my changes to this item
          </button>
        </div>
      </div>
    );
  }
  const comparison = compare(props.outbox, props.itemId);
  if (!comparison) return null;
  const { mine, theirs } = comparison;
  const [keepMine, keepTheirs] = !theirs
    ? ['Restore with my version', 'Keep it deleted']
    : !mine
      ? ['Delete it anyway', 'Keep the server version']
      : ['Keep my version', 'Use the server version'];

  return (
    <div
      className="conflict"
      role="group"
      aria-label={`Conflict on ${props.name}: choose a version`}
    >
      <p>
        {!theirs
          ? 'The other phone deleted this while you were changing it.'
          : !mine
            ? 'You deleted this, but it was changed in the meantime.'
            : 'Both phones changed this. Which one should the list keep?'}
      </p>
      <div className="versions">
        <Version title="Yours, on this phone" fields={mine} />
        <Version title="On the server" fields={theirs} />
      </div>
      <div className="choices">
        <button type="button" onClick={() => props.onChoose('mine')}>
          {keepMine}
        </button>
        <button type="button" onClick={() => props.onChoose('theirs')}>
          {keepTheirs}
        </button>
      </div>
    </div>
  );
}
