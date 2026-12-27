# Changelog

## 0.1.1

Fixes from an independent review.

- Switching a phone offline now stops a queue that is already being sent.
- The simulation and the Worker mode no longer share browser data. The sample list comes from a
  migration.
- A waiting conflict follows the server's newer versions and deletions, and "yours" is composed from
  the whole chain of changes.
- Storage failures are reported, never stop the retry loop, and a stored change is not called lost.
- Keyboard focus survives the arrival of a conflict; conflict groups are named after the item.
- "Update and reload" works in a second tab.
- The list is shown as loading until the server has answered.
- Ids such as `constructor` no longer break the simulated server.
- A change rejected as invalid can be discarded instead of blocking the queue.
- API: `GET /api/items` now includes deleted items.

## 0.1.0

First version.

- Shared shopping list on two simulated devices, with persistent outbox and online switch.
- Idempotent API with atomic version check, field merge and conflict resolution.
- Installable PWA with a hand-written, versioned shell cache.
- The same API on a Cloudflare Worker with local D1.
- Demo controls: lost response, server error, staged conflict, reset.
- Unit, Worker integration and end-to-end tests, including accessibility checks.
