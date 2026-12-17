import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, IncomingMessage, request, Server, ServerResponse } from 'node:http';

export interface GatewayOptions { user: string; password: string; /** Port of each client: the first one at /, the others at /peer2/, /peer3/... */ clients: number[] }

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

/**
 * The only public door of the hosted version. The clients have no login of their own and accept
 * requests from the same machine only, so this server asks for the password and passes requests on.
 */
export function createGateway(o: GatewayOptions): Server {
  const expected = digest(`${o.user}:${o.password}`);

  const signedIn = (req: IncomingMessage): boolean => {
    const given = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
    return given !== null && timingSafeEqual(digest(Buffer.from(given[1], 'base64').toString('utf8')), expected);
  };
  /** The browser sends the password with every request, also with those that another web site triggers. */
  const ownPage = (req: IncomingMessage): boolean => {
    const { origin, host } = req.headers;
    return origin === undefined || origin.replace(/^https?:\/\//, '') === (req.headers['x-forwarded-host'] ?? host);
  };

  return createServer((req, res) => {
    const url = req.url ?? '/';
    const text = (status: number, body: string, headers: Record<string, string> = {}): void => {
      req.resume();
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers }).end(body);
    };
    if (url === '/health') return void probe(o.clients[0], (ok) => text(ok ? 200 : 503, ok ? 'ok' : 'starting'));
    if (!o.password) return text(503, 'Set the environment variable ACCESS_PASSWORD to open this application.');
    if (!signedIn(req)) return void setTimeout(() => text(401, 'Password required', { 'WWW-Authenticate': 'Basic realm="uTorrent Clone", charset="UTF-8"' }), req.headers.authorization ? 1000 : 0);
    if (!ownPage(req)) return text(403, 'Requests from other web sites are not accepted');

    const prefix = /^\/peer(\d+)(?=\/|\?|$)/.exec(url);
    const port = o.clients[prefix ? Number(prefix[1]) - 1 : 0];
    if (port === undefined) return text(404, 'No such client');
    const path = prefix ? url.slice(prefix[0].length) : url;
    if (!path.startsWith('/')) return text(302, '', { Location: `${prefix![0]}/${path}` }); // relative links need the slash
    return forward(req, res, port, path);
  });
}

function forward(req: IncomingMessage, res: ServerResponse, port: number, path: string): void {
  const headers: IncomingMessage['headers'] = { ...req.headers, host: `localhost:${port}` };
  delete headers.origin;
  delete headers.authorization;
  delete headers.connection;
  const out = request({ host: '127.0.0.1', port, path, method: req.method, headers }, (answer) => {
    res.writeHead(answer.statusCode!, answer.headers);
    answer.pipe(res);
  });
  out.on('error', () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(503, { 'Content-Type': 'text/plain', Refresh: '2' }).end('The client is starting...');
  });
  res.on('close', () => out.destroy());
  req.pipe(out);
}

function probe(port: number, done: (ok: boolean) => void): void {
  const req = request({ host: '127.0.0.1', port, path: '/api/v1/settings', timeout: 3000 }, (r) => { r.resume(); done(r.statusCode === 200); });
  req.on('timeout', () => req.destroy(new Error('timed out')));
  req.on('error', () => done(false));
  req.end();
}
