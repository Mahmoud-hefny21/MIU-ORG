import { request } from 'node:https';

export function forwardApi(req, res, upstream, secret) {
  const target = new URL(upstream);
  const incoming = new URL(req.url, 'http://localhost');
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('API_UPSTREAM_URL must be an HTTPS origin.');
  }
  target.pathname = incoming.pathname;
  target.search = incoming.search;
  const headers = Object.fromEntries(['accept', 'authorization', 'content-type', 'content-length', 'cookie', 'origin']
    .filter(name => req.headers[name] !== undefined).map(name => [name, req.headers[name]]));
  if (secret) headers['x-queue-proxy-key'] = secret;
  headers['x-queue-client-ip'] = req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress;

  return new Promise((resolve, reject) => {
    const proxy = request(target, { method: req.method, headers }, response => {
      res.statusCode = response.statusCode;
      for (const name of ['content-type', 'content-length', 'cache-control', 'set-cookie', 'retry-after']) {
        if (response.headers[name] !== undefined) res.setHeader(name, response.headers[name]);
      }
      response.on('error', error => res.destroy(error));
      response.pipe(res);
    });
    proxy.setTimeout(50000, () => proxy.destroy(new Error('Upstream API timed out.')));
    proxy.on('error', reject);
    res.on('finish', resolve);
    res.on('close', () => { proxy.destroy(); resolve(); });
    req.pipe(proxy);
  });
}
