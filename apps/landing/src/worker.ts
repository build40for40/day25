import type { Env } from './env';
import { HttpError, error } from './http';
import { brief } from './routes/brief';
import { check } from './routes/check';
import { session } from './routes/session';

type Route = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

const routes: Record<string, Route> = {
  '/day25/api/session': session,
  '/day25/api/brief': brief,
  '/day25/api/check': check,
};

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const route = routes[pathname];
    if (!route) return error(404, 'No such route.');
    if (request.method !== 'POST') return error(405, 'Use POST.', { allow: 'POST' });

    try {
      return await route(request, env, ctx);
    } catch (err) {
      if (err instanceof HttpError) return error(err.status, err.message);
      console.error('Route failed', pathname, err instanceof Error ? err.name : typeof err);
      return error(500, 'Something broke on our side.');
    }
  },
} satisfies ExportedHandler<Env>;
