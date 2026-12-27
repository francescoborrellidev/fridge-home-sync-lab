import { createApi } from '../shared/api.ts';
import { isLocalRequest } from '../shared/local-only.ts';
import { createD1Store } from './d1-store.ts';

export interface Env {
  DB: D1Database;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!isLocalRequest(request.url)) {
      return Response.json(
        { error: { code: 'forbidden', message: 'This API is local only.' } },
        { status: 403 },
      );
    }
    const api = createApi(createD1Store(env.DB), (error) => {
      // Justified console use: it is how a Worker writes to its logs.
      // eslint-disable-next-line no-console
      console.error({
        message: 'unexpected_error',
        path: new URL(request.url).pathname,
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    });
    return api(request);
  },
};
