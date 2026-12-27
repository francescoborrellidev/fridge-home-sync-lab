import { decide, parseMutation, type Mutation, type Outcome } from './domain.ts';
import type { Store } from './store.ts';

const MAX_BODY = 2000;
const ATTEMPTS = 5;

const fail = (status: number, code: string, message: string): Response =>
  Response.json({ error: { code, message } }, { status });

async function apply(store: Store, mutation: Mutation): Promise<Outcome> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    // Same mutation id, same outcome: this is what makes a retry safe.
    const known = await store.outcomeOf(mutation.id);
    if (known) return known;
    const current = await store.get(mutation.itemId);
    const { outcome, write } = decide(current, mutation);
    const result = await store.commit({
      mutationId: mutation.id,
      itemId: mutation.itemId,
      outcome,
      expectedVersion: current?.version ?? 0,
      ...(write && { write }),
    });
    if (result === 'committed') return outcome;
  }
  throw new Error(`Mutation ${mutation.id} kept losing the race`);
}

/** The HTTP contract, run by the Worker and by the in-browser server. See docs/sync-contract.md. */
export function createApi(store: Store, onError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    const route = `${request.method} ${new URL(request.url).pathname}`;
    try {
      if (route === 'GET /api/items') return Response.json({ items: await store.list() });
      if (request.method !== 'POST') return fail(404, 'not_found', 'No such endpoint.');
      // A JSON content type forces a CORS preflight, so another web page cannot write here.
      if (!request.headers.get('content-type')?.startsWith('application/json')) {
        return fail(415, 'unsupported_media_type', 'Send application/json.');
      }
      if (route === 'POST /api/reset') {
        await store.reset();
        return Response.json({ items: await store.list() });
      }
      if (route !== 'POST /api/mutations') return fail(404, 'not_found', 'No such endpoint.');
      const text = await request.text();
      if (text.length > MAX_BODY) return fail(413, 'too_large', 'Request body is too large.');
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return fail(400, 'invalid_json', 'The body is not valid JSON.');
      }
      const mutation = parseMutation(body);
      if (!mutation) return fail(400, 'invalid_mutation', 'The mutation is not valid.');
      const outcome = await apply(store, mutation);
      return Response.json(outcome, { status: outcome.status === 'applied' ? 200 : 409 });
    } catch (error) {
      onError(error);
      return fail(500, 'internal_error', 'Unexpected server error.');
    }
  };
}
