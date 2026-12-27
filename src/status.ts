import type { DeviceState } from './sync/engine.ts';

const changes = (count: number) => (count === 1 ? '1 change' : `${count} changes`);

/** The one line under each phone's name. */
export function statusText(data: DeviceState, syncing: boolean, error: string | null): string {
  const waiting = data.outbox.length;
  const stuck = data.outbox.some((entry) => entry.conflict ?? entry.refusal);
  const local = waiting ? `${changes(waiting)} saved on this phone only.` : '';
  if (!data.online) {
    // Only a request sent before the switch moved can still be running.
    if (syncing) return 'Offline. Finishing the change that was already on its way.';
    return `Offline. ${local || 'Nothing waiting.'}`;
  }
  if (error) return `${error} ${local} Retrying.`;
  if (stuck) return `Needs your choice. ${local}`;
  if (!data.loaded) return `Loading the list… ${local}`.trim();
  if (syncing) return `Sending. ${local}`;
  return waiting ? local : 'Everything confirmed by the server.';
}
