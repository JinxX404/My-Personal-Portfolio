// Unknown addresses should answer 404. The SPA shell still renders the
// not-found page. Real files and known routes stay 200.
import { shouldServeNotFound } from '../../src/lib/styleD.mjs';

export default async (request, context) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return context.next();
  const { pathname } = new URL(request.url);
  if (!shouldServeNotFound(pathname)) return context.next();

  const response = await context.next();
  if (!response || response.status !== 200) return response;
  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html')) return response;

  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.set('x-robots-tag', 'noindex');
  return new Response(response.body, { status: 404, statusText: 'Not Found', headers });
};

export const config = {
  path: '/*',
  onError: 'bypass',
};
