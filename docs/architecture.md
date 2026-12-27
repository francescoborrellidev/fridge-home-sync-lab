# Architecture

## Parts

```mermaid
flowchart LR
  subgraph device[One device]
    UI[React UI]
    DB[(IndexedDB<br/>confirmed list + outbox)]
    Sync[Sync loop<br/>one per device, locked]
    SW[Service worker<br/>application shell]
    Cache[(Cache Storage)]
  end
  subgraph server[Server: Worker, or simulated in the page]
    API[API handler<br/>shared/api.ts]
    Store[(D1, or IndexedDB<br/>items + outcomes)]
  end
  UI -- queue a change --> DB
  DB -- confirmed + outbox --> UI
  Sync -- oldest mutation --> API
  API -- applied or conflict --> Sync
  Sync -- result, in one write --> DB
  API -- compare version and write --> Store
  SW --- Cache
  SW -- HTML, JS, CSS --> UI
```

What the person sees is computed: the last confirmed list with the outbox applied on top. There is
no second, "optimistic" copy to keep in step, or to roll back.

The service worker never touches `/api`. Data offline comes from IndexedDB.

## Offline, reconnect, conflict

```mermaid
sequenceDiagram
  actor Alex
  actor Sam
  participant A as Alex's device
  participant S as Server
  participant B as Sam's device
  Note over A,B: Both see "Rolled oats", version 1
  Alex->>A: offline, rename to "Porridge oats"
  Sam->>B: offline, rename to "Jumbo oats"
  Note over A,B: each change is queued with before = "Rolled oats"
  A->>S: reconnect: mutation a1
  S-->>A: 200 applied, version 2
  B->>S: reconnect: mutation b1
  S-->>B: 409 changed, current = "Porridge oats"
  B->>Sam: both versions, side by side
  Sam->>B: keep mine
  B->>S: mutation b2, before = "Porridge oats"
  S-->>B: 200 applied, version 3
  A->>S: next refresh
  S-->>A: "Jumbo oats"
```

## One write at a time

The handler reads the item, decides with a pure function (`decide` in `shared/domain.ts`), then asks
the store to commit on condition that the version has not moved. In D1 that is one batch, which runs
as a transaction; in the browser it is one IndexedDB transaction. A refused commit means reading and
deciding again.

## Cache versions

The build writes the list of files and a hash of their contents into `sw.js`. A new deploy changes
the hash, so it installs into its own cache and waits. The page offers **Update and reload**; only
then does the new worker take over and delete the old cache.

It takes over every open tab at once. Another tab keeps running the old page, which has already
loaded its files (one script, one stylesheet, no lazy chunks), and reloads when its own button is
pressed. An app that loads code on demand would need to keep the old cache until its last tab
closed.

## Trade-offs

- **Whole-list refresh** instead of a change feed: trivial and correct at this size.
- **One mutation per request**: more requests, but order and partial failure need no extra rules.
- **One stored value per device** in IndexedDB instead of object stores per record: every update is
  atomic by construction, at the cost of rewriting a small list each time.
