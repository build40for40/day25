import type { Env } from '../env';
import { error, readJson } from '../http';

const MAX_BODY_BYTES = 1024;

export async function session(request: Request, _env: Env): Promise<Response> {
  await readJson(request, MAX_BODY_BYTES);
  return error(501, 'Not built yet.');
}
