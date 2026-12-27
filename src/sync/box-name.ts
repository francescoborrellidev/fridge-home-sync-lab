/**
 * `npm run dev` and `npm run dev:full` share an origin. What was queued for the simulated server
 * must never be sent to the Worker, so each mode keeps its own data.
 */
export const boxName = (usesWorker: boolean, name: string): string =>
  `sync-lab:${usesWorker ? 'worker:' : ''}${name}`;
