import type { Env } from './env';
import { HttpError, error } from './http';
import { brief } from './routes/brief';
import { check } from './routes/check';
import { session } from './routes/session';

type Route = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

const routes: Record<string, Route> = {
  '/pineapple/api/session': session,
  '/pineapple/api/brief': brief,
  '/pineapple/api/check': check,
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const moved = pathname.match(/^\/day25(\/.*)?$/);
    if (moved) return Response.redirect(`${url.origin}/pineapple${moved[1] ?? '/'}${url.search}`, 301);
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
