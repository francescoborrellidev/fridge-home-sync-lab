# Fridge Home Sync Lab

An offline-first shared shopping list demonstrating optimistic updates, conflict handling and
reliable synchronization, built with React, TypeScript, IndexedDB, a hand-written service worker
and Cloudflare Workers.

Two people share a list and the signal drops in the shop. Keeping a queue is easy. The harder part
is what happens afterwards: a response that never arrives, the app closed halfway, two tabs open,
and two people who changed the same thing.

![Both phones changed the same item: Sam's phone shows the two versions and asks which to keep](docs/conflict.png)

## Try it in a minute

```sh
npm ci
npm run dev   # http://localhost:5190
```

No account, key or database needed. The page shows two phones, Alex's and Sam's, each with its own
storage, outbox and online switch. On a narrow screen they show one at a time.

1. Switch **Alex** offline, add something, reload the page. It is still there, marked
   _on this phone_. Switch back online: it becomes _on server_ and appears on Sam's phone.
2. Set **Next send** to _loses the response_ and add something. The server has it, the phone does
   not know; the retry is recognised and the item is not duplicated.
3. Press **Reset and stage a conflict**, then choose a version on Sam's phone.

There is no hosted demo: clone the repository and run it on your machine.

## What is implemented, simulated, out of scope

**Implemented**

- Add, edit, tick and delete, shown at once and queued in a persistent, ordered outbox.
- A visible difference between _saved on this phone_ and _confirmed by the server_.
- Idempotent server: the same mutation id gets the same outcome and has one effect.
- Atomic version check on every write, with field-level merge and an explicit choice when a merge
  would discard someone's change. [Sync contract and conflict table](docs/sync-contract.md).
- A change the server rejects as invalid is set aside, to be discarded, without blocking other
  items.
- Retry with backoff, and at once when the browser comes back online, the page returns to the
  foreground or you press **Sync now**. No Background Sync.
- Installable PWA: manifest, icons, and a service worker that caches the application shell, with a
  prompt when a new version is waiting.
- The same API on a Cloudflare Worker with D1.

**Simulated**

- The second device: both "phones" are two stores in one page.
- The server, by default: the API handler runs in the browser and keeps its data in IndexedDB.
- The network: the **Online** switch and the **Next send** failures belong to the demo. Cutting your
  real connection does not reach a server that lives in the page.

**Out of scope**

Accounts, households and invitations, push or real-time updates, several lists, ordering, and
anything else a family app needs.

## Offline reload

The service worker exists only in the production build:

```sh
npm run build && npm run preview   # http://localhost:5191
```

Load the page once, stop the server (or cut the network), reload: the app opens and keeps working.

## Run against the Worker and D1

```sh
npm run dev:worker   # applies migrations, serves the API on :8792
npm run dev:full     # in a second terminal: the UI on :5190, proxying /api
```

The browser keeps this mode's data apart from the simulation's, so nothing queued in one is sent to
the other. The server's data persists in `.wrangler/` between runs; **Reset demo** restores the sample list. In the
browser console a refused mutation appears as a `409` request: that is the contract.

## Checks

Requires Node 22.18 or later.

```sh
npm run lint
npm run typecheck
npm test              # rules: conflicts, idempotency, outbox, failures
npm run test:worker   # D1 store contract and the Worker over HTTP
npx playwright install chromium   # once
npm run test:e2e      # build, then sync, offline reload, keyboard and axe checks
```

## Limits

- **No authentication.** The Worker is meant for your machine and answers `403` to any non-loopback
  hostname. That guards against an accidental deploy; it is **not access control**, since a client on
  your network can send whatever `Host` header it likes.
- A merge compares values: a field changed and changed back in the meantime counts as unchanged.
- Outcomes and deleted rows are kept forever. A real system would expire them, and would then need a
  rule for devices that have been away longer than that.
- Unsent changes live in browser storage. Clearing site data loses them, and the app does not ask for
  persistent storage.
- The other phone's changes arrive by polling every few seconds.
- Needs a current browser (Web Locks, IndexedDB, service workers). Automated tests run on Chromium
  only.

## Architecture

```
shared/      types, sync policy, API handler, stores
worker/      Cloudflare Worker and D1 store
src/sync/    outbox, device runtime, IndexedDB, transport
src/         React UI and service worker
migrations/  D1 schema
tests/       unit, Worker integration, end to end
```

Diagrams: [docs/architecture.md](docs/architecture.md). Contract:
[docs/sync-contract.md](docs/sync-contract.md). Decision:
[ADR 0001](docs/adr/0001-compare-values-and-ask.md).

| All confirmed                                   | Offline, with a queue                                           |
| ----------------------------------------------- | --------------------------------------------------------------- |
| ![Two phones with the same list](docs/list.png) | ![Alex is offline with three changes waiting](docs/offline.png) |

## Relationship with Fridge Home

Fridge Home is a family organisation app by [Francesco Borrelli](https://www.francescoborrelli.dev).
Its code is private. This repository is a separate demonstration written from scratch around one
flow, a shared shopping list on an unreliable connection. It contains no code, schemas, texts,
users or visual identity from the product, and it does not describe how the product synchronizes.

## Licence

[MIT](LICENSE), © 2026 Francesco Borrelli. Icons are original; no fonts are bundled.
