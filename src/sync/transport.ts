import type { Item, Mutation, Outcome } from '../../shared/domain.ts';
import type { Transport } from './engine.ts';

export type Fault = 'none' | 'lose-response' | 'server-error';
export type Fetcher = (request: Request) => Promise<Response>;

export const apiRequest = (path: string, origin: string, body?: unknown): Request =>
  new Request(new URL(path, origin), {
    signal: AbortSignal.timeout(8000),
    ...(body !== undefined && {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });

export async function readItems(response: Response): Promise<Item[]> {
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  return ((await response.json()) as { items: Item[] }).items;
}

/** `takeFault` hands over the failure armed in the demo controls, once. */
export function createTransport(
  fetcher: Fetcher,
  origin: string,
  takeFault: () => Fault,
): Transport {
  return {
    async send(mutation: Mutation) {
      const fault = takeFault();
      if (fault === 'server-error') throw new Error('The server answered 500.');
      const response = await fetcher(apiRequest('/api/mutations', origin, mutation));
      // The server has handled it; the device never finds out.
      if (fault === 'lose-response') throw new Error('The response was lost on the way back.');
      // Sending the same invalid request again cannot help; anything else might pass later.
      if (response.status === 400 || response.status === 413) {
        const { error } = (await response.json()) as { error: { message: string } };
        return { status: 'refused', message: error.message };
      }
      if (response.status !== 200 && response.status !== 409) {
        throw new Error(`The server answered ${response.status}.`);
      }
      return (await response.json()) as Outcome;
    },
    list: async () => readItems(await fetcher(apiRequest('/api/items', origin))),
  };
}
