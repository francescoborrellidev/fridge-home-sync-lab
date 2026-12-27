# Sync contract

## Data

An **item** is `{ id, name, quantity, done, version, deleted }`. The server increases `version` on
every change. A deletion keeps the row with `deleted: true`.

A **mutation** is one change made on one device:

| Field         | Meaning                                                                    |
| ------------- | -------------------------------------------------------------------------- |
| `id`          | Unique, chosen by the device. The idempotency key.                         |
| `itemId`      | Chosen by the device too, so an item can be edited before it is confirmed. |
| `baseVersion` | Version of the item the device had seen; `0` if never confirmed.           |
| `before`      | `{ name, quantity, done }` as the device saw it; `null` to add or restore. |
| `after`       | What the person wanted; `null` to delete.                                  |

## Endpoints

| Request               | Response                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `GET /api/items`      | `200 { items }`, deleted ones included (`deleted: true`)                                          |
| `POST /api/mutations` | `200 { status: "applied", item }` or `409 { status: "conflict", reason, current }`                |
| `POST /api/reset`     | `200 { items }`: the sample list, all history dropped                                             |
| errors                | `400` invalid, `404`, `413` too large, `415` not JSON, `500`, each `{ error: { code, message } }` |

`reason` is `changed` or `deleted`. `current` is the server row, including a deleted one.

## Rules

1. **Same id, same answer.** The first outcome of a mutation is stored and returned to every retry,
   conflicts included, even if the list has changed since.
2. **Atomic.** An outcome and its write are stored together, only if the item still has the version
   the decision was based on. Otherwise the server decides again.
3. **Merge when nothing is lost.** For an edit, each field the device changed (`before` differs from
   `after`) is applied if the server still has `before`, or already has `after`.

## Conflicts

Device A's change has arrived first; device B was looking at the older item.

| A did             | B then sends                     | Result                                                  |
| ----------------- | -------------------------------- | ------------------------------------------------------- |
| edit              | edit of other fields             | merged                                                  |
| edit              | the same new value               | applied, nothing to write                               |
| edit              | another value for the same field | **conflict** `changed`                                  |
| tick              | tick (or untick after untick)    | merged: a two-valued field cannot disagree here         |
| delete            | edit or tick                     | **conflict** `deleted`                                  |
| edit or tick      | delete                           | **conflict** `changed`: B has not seen what it discards |
| delete            | delete                           | applied, nothing to write                               |
| delete, seen by B | restore (`before: null`)         | applied: `baseVersion` proves B saw the deletion        |

## The outbox

- Persisted on the device, sent strictly one at a time, oldest first. Changes are never combined: an
  item added and deleted while offline sends both.
- A mutation leaves the queue in the same write that stores its result. If the app closes before
  that, it is sent again and rule 1 makes that harmless.
- A network error or `500` stops the queue, which keeps its order. It retries after 2, 4, 8, 16 and
  then every 30 seconds, or at once on the triggers listed in the README.
- Switching a device offline stops the queue. A request already on its way is allowed to finish, and
  the status line says so until it does.
- A `409` marks that mutation as refused. **Later mutations for the same item are held**; other items
  carry on.
- The person chooses between the server's row and theirs: the server's row with each held change
  applied on top, in order, so the last thing they wanted wins even if it is where they started.
  _Keep mine_ replaces the whole chain with one new mutation based on the row shown. _Use the server
  version_ drops the chain.
- While a conflict waits, each refresh updates the server's side, including a deletion. If the
  waiting change was itself a deletion, there is nothing left to choose and it is dropped.
- A `400` or `413` means the request itself is wrong and resending it cannot help. The mutation is set
  aside with the server's message, later ones for that item are held, other items carry on, and the
  only action is to discard them. To correct it, discard and make the change again. Any other error
  status is retried.
- Tabs on the same device share the outbox. A lock lets one of them send at a time.
