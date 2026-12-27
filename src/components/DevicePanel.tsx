import { useState, useSyncExternalStore } from 'react';
import { fieldsOf, sameFields, type Fields } from '../../shared/domain.ts';
import { statusText } from '../status.ts';
import type { Device } from '../sync/device.ts';
import { visibleItems, type VisibleItem } from '../sync/engine.ts';
import type { Fault } from '../sync/transport.ts';
import { Conflict } from './Conflict.tsx';
import { BinIcon, PencilIcon, PhoneIcon, TickIcon } from './icons.tsx';
import { ItemForm } from './ItemForm.tsx';
import { Outbox } from './Outbox.tsx';

/** Focus an element once React has put it on screen. */
const focusLater = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus());

export function DevicePanel(props: { device: Device; owner: string; shown: boolean }) {
  const { device, owner, shown } = props;
  const { data, syncing, error, fault } = useSyncExternalStore(device.subscribe, device.snapshot);
  // The item as it was when editing began: that is what the person is changing.
  const [editing, setEditing] = useState<VisibleItem | null>(null);
  const [storageError, setStorageError] = useState('');
  const id = (suffix: string) => `${device.name}-${suffix}`;

  /** True once the change is safely on this phone. */
  const save = async (item: VisibleItem | null, after: Fields | null): Promise<boolean> => {
    setStorageError('');
    if (item && after && sameFields(item, after)) return true;
    try {
      await device.change({
        itemId: item?.id ?? crypto.randomUUID(),
        baseVersion: item?.version ?? 0,
        before: item && fieldsOf(item),
        after,
      });
      return true;
    } catch {
      setStorageError('This change could not be saved on the phone. Try again.');
      return false;
    }
  };

  const stopEditing = (item: VisibleItem) => {
    setEditing(null);
    focusLater(id(`edit-${item.id}`));
  };

  const editForm = (item: VisibleItem) => (
    <ItemForm
      label={`Edit ${item.name}`}
      initial={item}
      submitText="Save"
      onSubmit={async (fields) => {
        const saved = await save(item, { ...fields, done: item.done });
        if (saved) stopEditing(item);
        return saved;
      }}
      onCancel={() => stopEditing(item)}
    />
  );

  const items = data ? visibleItems(data) : [];
  // The other phone may delete the item being edited. It stays in the list, under the same key,
  // so the form is not remounted and the typed text survives.
  const orphan = editing && !items.some((item) => item.id === editing.id) ? editing : null;
  const rows = orphan ? [...items, orphan] : items;

  return (
    <section
      className={`phone phone-${device.name}`}
      data-shown={shown}
      aria-labelledby={id('title')}
    >
      <header className="phone-head">
        <h2 id={id('title')} tabIndex={-1}>
          {owner}&rsquo;s phone
        </h2>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={data?.online ?? true}
            disabled={!data}
            onChange={(event) => {
              setStorageError('');
              device
                .setOnline(event.target.checked)
                .catch(() => setStorageError('The switch could not be saved on this phone.'));
            }}
          />
          Online
        </label>
        <p className="status" role="status">
          {data ? statusText(data, syncing, error) : (error ?? 'Loading the list…')}
        </p>
        <div className="tools">
          <button type="button" disabled={!data?.online} onClick={() => void device.retryNow()}>
            Sync now
          </button>
          <label>
            Next send
            <select
              value={fault}
              onChange={(event) => device.setFault(event.target.value as Fault)}
            >
              <option value="none">works</option>
              <option value="lose-response">loses the response</option>
              <option value="server-error">gets a 500</option>
            </select>
          </label>
        </div>
      </header>

      <div className="paper">
        <ItemForm
          label={`Add to ${owner}’s list`}
          inputId={id('add')}
          submitText="Add"
          onSubmit={(fields) => save(null, { ...fields, done: false })}
        />
        {storageError && (
          <p className="error" role="alert">
            {storageError}
          </p>
        )}
        {data?.loaded && rows.length === 0 && (
          <p className="empty">Nothing to buy. Add something above.</p>
        )}
        <ul className="items" aria-label={`${owner}’s shopping list`}>
          {rows.map((item) => {
            // Not `disabled`: that would throw keyboard focus away when a conflict arrives.
            const stuck = item.state === 'conflict' || item.state === 'refused';
            return (
              <li key={item.id} data-state={item.state}>
                {orphan?.id === item.id && (
                  <p className="error" role="alert">
                    &ldquo;{item.name}&rdquo; was removed while you were editing. Saving will ask
                    you what to keep.
                  </p>
                )}
                {editing?.id === item.id ? (
                  editForm(editing)
                ) : (
                  <div className="row">
                    <label className="buy">
                      <input
                        type="checkbox"
                        checked={item.done}
                        aria-disabled={stuck}
                        onChange={() => {
                          if (!stuck) void save(item, { ...fieldsOf(item), done: !item.done });
                        }}
                      />
                      <span className="name">{item.name}</span>
                    </label>
                    <span className="quantity">{item.quantity}</span>
                    <span className="stamp">
                      {item.state === 'confirmed' ? <TickIcon /> : <PhoneIcon />}
                      {
                        {
                          confirmed: 'on server',
                          pending: 'on this phone',
                          conflict: 'conflict',
                          refused: 'refused',
                        }[item.state]
                      }
                    </span>
                    <button
                      type="button"
                      className="icon"
                      id={id(`edit-${item.id}`)}
                      aria-label={`Edit ${item.name}`}
                      aria-disabled={stuck}
                      onClick={() => {
                        if (!stuck) setEditing(item);
                      }}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      className="icon"
                      aria-label={`Delete ${item.name}`}
                      aria-disabled={stuck}
                      onClick={() => {
                        if (stuck) return;
                        void save(item, null).then((saved) => saved && focusLater(id('add')));
                      }}
                    >
                      <BinIcon />
                    </button>
                  </div>
                )}
                {data && stuck && (
                  <Conflict
                    outbox={data.outbox}
                    itemId={item.id}
                    name={item.name}
                    onChoose={(choice) => {
                      void device
                        .resolve(item.id, choice)
                        .then(() => focusLater(id('title')))
                        .catch(() => setStorageError('Your choice could not be saved. Try again.'));
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {data && <Outbox outbox={data.outbox} />}
    </section>
  );
}
