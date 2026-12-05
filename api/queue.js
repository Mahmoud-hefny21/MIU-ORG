import { createApp } from '../server/index.js';
import { forwardApi } from '../server/upstream.js';
import { clientConfig } from '../server/client-config.js';
import { brandImageUrl } from '../server/media.js';

let application;

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const filename = url.searchParams.get('__brand');
  if (filename !== null && ['GET', 'HEAD'].includes(req.method)) {
    const image = brandImageUrl(process.env, filename);
    res.statusCode = image ? 302 : 404;
    if (image) res.setHeader('Location', image);
    return res.end();
  }
  const path = url.searchParams.get('__queue_path');
  if (path !== null) {
    url.searchParams.delete('__queue_path');
    req.url = '/api/' + path + url.search;
  }
  if (['GET', 'HEAD'].includes(req.method) && new URL(req.url, 'http://localhost').pathname === '/api/config') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(clientConfig(process.env)));
  }
  try {
    if (process.env.DATABASE_PROVIDER !== 'neon' && process.env.API_UPSTREAM_URL) {
      return await forwardApi(req, res, process.env.API_UPSTREAM_URL, process.env.API_PROXY_SECRET);
    }
    const config = process.env.DATABASE_PROVIDER === 'neon'
      ? { ...process.env, API_PROXY_SECRET: undefined }
      : process.env;
    application ??= createApp(config);
    const app = await application;
    return app(req, res);
  } catch (error) {
    application = undefined;
    if (res.headersSent) return res.destroy(error);
    const firewallDenied = /client with ip address.+not allowed|firewall rule/i.test(error.message);
    console.error('API initialization failed:', error.code || error.name, firewallDenied ? 'Azure SQL firewall rejected the function address.' : '');
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'The service is temporarily unavailable.' }));
  }
}
