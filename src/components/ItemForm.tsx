import { useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import { NAME_MAX, QUANTITY_MAX } from '../../shared/domain.ts';

/** Add and edit. The typed text is local state: a refresh from the server never replaces it. */
export function ItemForm(props: {
  label: string;
  submitText: string;
  onSubmit: (fields: { name: string; quantity: string }) => Promise<boolean>;
  initial?: { name: string; quantity: string };
  inputId?: string;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(props.initial?.name ?? '');
  const [quantity, setQuantity] = useState(props.initial?.quantity ?? '');

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    void props.onSubmit({ name: name.trim(), quantity: quantity.trim() }).then((saved) => {
      // Clear only what was saved, not what has been typed since.
      if (saved && !props.initial) {
        setName((typed) => (typed === name ? '' : typed));
        setQuantity((typed) => (typed === quantity ? '' : typed));
      }
    });
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') props.onCancel?.();
  };

  return (
    <form className="item-form" aria-label={props.label} onSubmit={submit} onKeyDown={escape}>
      <label className="grow">
        Item
        <input
          id={props.inputId}
          value={name}
          maxLength={NAME_MAX}
          required
          autoFocus={props.initial !== undefined}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="amount">
        How much
        <input
          value={quantity}
          maxLength={QUANTITY_MAX}
          autoComplete="off"
          onChange={(event) => setQuantity(event.target.value)}
        />
      </label>
      <button type="submit" className="primary">
        {props.submitText}
      </button>
      {props.onCancel && (
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      )}
    </form>
  );
}
