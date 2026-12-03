import { createApp } from '../server/index.js';
import { forwardApi } from '../server/upstream.js';

let application;

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.searchParams.get('__queue_path');
  if (path !== null) {
    url.searchParams.delete('__queue_path');
    req.url = '/api/' + path + url.search;
  }
  try {
    if (process.env.API_UPSTREAM_URL) return await forwardApi(req, res, process.env.API_UPSTREAM_URL, process.env.API_PROXY_SECRET);
    application ??= createApp();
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
