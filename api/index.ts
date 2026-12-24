import type { IncomingMessage, ServerResponse } from 'node:http';
import { windwiseMiddleware } from '../server/windwiseHandler.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'https://windwise.local');
  const forwardedPath = parsed.searchParams.get('__windwise_path');
  if (forwardedPath !== null) {
    parsed.searchParams.delete('__windwise_path');
    const cleanPath = forwardedPath.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  }
  await windwiseMiddleware(req, res);
}
