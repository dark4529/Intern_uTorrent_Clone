import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import https from 'node:https';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import type { EventStore } from '../db/mongo.js';
import type { Repository } from '../db/mysql.js';
import { getProxyAgent, proxyConfig } from '../discovery/tracker-client.js';
import { UserError } from '../errors.js';
import type { Session } from '../session.js';
import { buildMagnet } from '../torrent/magnet.js';
import type { UploadStore } from '../uploads.js';
import { details, files, peers, pieces, summary, trackers } from './views.js';

interface Deps { session: Session; uploads: UploadStore; db: Repository; events: EventStore; nodeName: string; staticDir: string; browseRoot?: string }

const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction): void => {
  Promise.resolve().then(() => fn(req, res)).catch(next);
};

function whole(v: unknown, name: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new UserError(`${name} must be a whole number of at least ${min}`);
  return v;
}
const string = (v: unknown, name: string): string => {
  if (typeof v !== 'string') throw new UserError(`${name} must be text`);
  return v;
};
const optional = <T>(v: unknown, read: (v: unknown) => T): T | undefined => (v === undefined || v === null ? undefined : read(v));

const SETTINGS = ['download_dir', 'ul_limit_bps', 'dl_limit_bps', 'max_peers', 'upload_slots', 'auto_extract', 'compression_level'];

export function sameMachineOnly(req: Request, res: Response, next: NextFunction): void {
  const local = /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?$/;
  const { host, origin } = req.headers;
  if (!local.test(host ?? '') || (origin !== undefined && !local.test(origin))) {
    res.status(403).json({ error: 'Requests are only accepted from this computer' });
    return;
  }
  next();
}

export function createApi(d: Deps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(sameMachineOnly);
  const api = express.Router();
  const json = express.json({ limit: '32mb' });
  const { session } = d;

  const allowed = (path: string): boolean => {
    if (!d.browseRoot) return true;
    const rest = relative(d.browseRoot, resolve(path));
    return rest === '' || (rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
  };

  api.get('/stream', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
    const push = async (): Promise<void> => {
      const state = { node: d.nodeName, torrents: session.list().map(summary), jobs: session.jobs.views, stats: await session.stats() };
      res.write(`data: ${JSON.stringify(state)}\n\n`);
    };
    const send = (): void => { push().catch((e: Error) => console.error(e)); };
    send();
    const timer = setInterval(send, 1000);
    req.on('close', () => clearInterval(timer));
  });

  api.get('/torrents', wrap((req, res) => {
    const filter = typeof req.query['filter'] === 'string' ? req.query['filter'] : 'all';
    res.json({ torrents: session.list(filter).map(summary) });
  }));

  api.post('/torrents', json, wrap(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const o = { savePath: optional(b['save_path'], (v) => string(v, 'save_path').trim()), hold: b['hold'] === true, sequential: b['sequential'] === true };
    const t = b['torrent'] !== undefined
      ? await session.addTorrentFile(Buffer.from(string(b['torrent'], 'torrent'), 'base64'), o)
      : await session.addMagnet(string(b['uri'], 'uri'), o);
    res.status(201).json({ info_hash: t.hash, status: t.state.toLowerCase() });
  }));

  api.get('/torrents/:hash', wrap((req, res) => { res.json(details(session, session.find(req.params['hash']))); }));
  api.get('/torrents/:hash/files', wrap((req, res) => { res.json(files(session.find(req.params['hash']))); }));
  api.get('/torrents/:hash/peers', wrap((req, res) => { res.json(peers(session.find(req.params['hash']))); }));
  api.get('/torrents/:hash/trackers', wrap((req, res) => { res.json(trackers(session.find(req.params['hash']))); }));
  api.get('/torrents/:hash/pieces', wrap((req, res) => { res.json(pieces(session.find(req.params['hash']))); }));
  api.get('/torrents/:hash/history', wrap(async (req, res) => {
    res.json(await d.events.recentPieces(session.find(req.params['hash']).torrent.hash, 200));
  }));

  api.get('/torrents/:hash/metainfo', wrap((req, res) => {
    const { torrent } = session.find(req.params['hash']);
    const data = session.torrentFile(torrent);
    res.attachment(`${torrent.name}.torrent`).type('application/x-bittorrent').send(data);
  }));

  api.get('/torrents/:hash/magnet', wrap((req, res) => {
    const { torrent } = session.find(req.params['hash']);
    const urls = torrent.trackers.length > 0 ? torrent.trackers.map((t) => t.url) : session.defaultTrackers;
    const magnetUri = buildMagnet(torrent.infoHash, torrent.name, urls);
    res.json({ info_hash: torrent.hash, name: torrent.name, magnet_uri: magnetUri });
  }));

  api.get('/torrents/:hash/files/:index/content', wrap((req, res) => {
    const { torrent: t } = session.find(req.params['hash']);
    const i = Number(req.params['index']);
    const file = t.meta?.files[i];
    if (!file) throw new UserError('No such file', 404);
    if (!t.isFileComplete(i)) throw new UserError('This file is not complete yet', 409);
    res.download(t.storage!.filePath(i), file.path[file.path.length - 1], { dotfiles: 'allow' });
  }));

  api.get('/torrents/:hash/files/:index/stream', wrap(async (req, res) => {
    const { torrent: t } = session.find(req.params['hash']);
    const i = Number(req.params['index']);
    const file = t.meta?.files[i];
    if (!file || !t.storage || !t.pieces) throw new UserError('No such file', 404);

    if (!t.sequential) t.sequential = true;
    if ((t.filePriority[i] ?? 0) === 0) await session.setPriority(t.hash, [i], 3);

    const fileSize = file.length;
    const pieceLength = t.meta!.pieceLength;
    const fileGlobalStart = file.offset;
    const [, lastFilePiece] = t.storage.piecesOf(i);

    const range = req.headers.range;
    let start = 0;
    let end = Math.min(1024 * 1024 - 1, fileSize - 1);
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      start = Number(parts[0]);
      end = parts[1] ? Number(parts[1]) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1);
    }
    if (start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` }).end();
      return;
    }

    const startPiece = Math.floor((fileGlobalStart + start) / pieceLength);
    const endPiece = Math.floor((fileGlobalStart + end) / pieceLength);
    const lookaheadEnd = Math.min(lastFilePiece, endPiece + 3);

    // Prioritize these exact pieces (plus 3 lookahead pieces) immediately in SequentialStrategy
    const requested: number[] = [];
    for (let p = startPiece; p <= lookaheadEnd; p++) {
      if (!t.pieces.have.has(p)) {
        t.urgentPieces.add(p);
        requested.push(p);
      }
    }

    try {
      while (!req.destroyed && t.mode !== 'stopped' && !t.error) {
        let ready = true;
        for (let p = startPiece; p <= endPiece; p++) {
          if (!t.pieces.have.has(p)) { ready = false; break; }
        }
        if (ready) break;
        await new Promise((r) => setTimeout(r, 150));
      }
    } finally {
      for (const p of requested) t.urgentPieces.delete(p);
    }
    if (req.destroyed) return;

    const buffers: Buffer[] = [];
    for (let p = startPiece; p <= endPiece; p++) {
      const pieceBuf = await t.storage.readPiece(p);
      const pieceGlobalStart = p * pieceLength;
      const sliceFrom = Math.max(0, fileGlobalStart + start - pieceGlobalStart);
      const sliceTo = Math.min(pieceBuf.length, fileGlobalStart + end + 1 - pieceGlobalStart);
      buffers.push(pieceBuf.subarray(sliceFrom, sliceTo));
    }
    const chunk = Buffer.concat(buffers);

    const ext = extname(file.path[file.path.length - 1]).toLowerCase();
    const mime = ext === '.webm' ? 'video/webm' : ext === '.mkv' ? 'video/x-matroska' : 'video/mp4';

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunk.length,
      'Content-Type': mime,
    });
    res.end(chunk);
  }));

  api.patch('/torrents/:hash', json, wrap(async (req, res) => {
    const hash = req.params['hash'], b = req.body as Record<string, unknown>;
    await session.update(hash, {
      ul_limit_bps: optional(b['ul_limit_bps'], (v) => whole(v, 'ul_limit_bps')),
      dl_limit_bps: optional(b['dl_limit_bps'], (v) => whole(v, 'dl_limit_bps')),
      sequential: optional(b['sequential'], (v) => v === true),
      label: optional(b['label'], (v) => string(v, 'label').trim().slice(0, 64)),
    });
    if (b['save_path'] !== undefined) await session.setSavePath(hash, string(b['save_path'], 'save_path').trim());
    if (b['action'] !== undefined) await session.action(hash, string(b['action'], 'action'));
    res.json(summary(session.find(hash)));
  }));

  api.patch('/torrents/:hash/files', json, wrap(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    if (!Array.isArray(b['files'])) throw new UserError('files must be a list of file numbers');
    await session.setPriority(req.params['hash'], b['files'].map((f) => whole(f, 'file')), whole(b['priority'], 'priority', 0, 3));
    res.json(files(session.find(req.params['hash'])));
  }));

  api.delete('/torrents/:hash', wrap(async (req, res) => {
    await session.remove(req.params['hash'], req.query['data'] === 'true');
    res.status(204).end();
  }));

  api.post('/uploads', json, wrap(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    if (!Array.isArray(b['files'])) throw new UserError('files must be a list');
    const list = (b['files'] as Record<string, unknown>[]).map((f) => ({ path: string(f['path'], 'path'), size: whole(f['size'], 'size') }));
    const { id } = await d.uploads.begin(string(b['name'], 'name'), list);
    res.status(201).json({ id });
  }));

  api.put('/uploads/:id/files/:index', wrap(async (req, res) => {
    res.json({ received: await d.uploads.write(req.params['id'], Number(req.params['index']), Number(req.query['offset']), req) });
  }));

  api.get('/uploads/:id', wrap((req, res) => {
    res.json({ files: d.uploads.get(req.params['id']).files.map((f) => ({ size: f.size, received: f.received })) });
  }));
  api.delete('/uploads/:id', wrap(async (req, res) => { await d.uploads.abort(req.params['id']); res.status(204).end(); }));

  api.get('/jobs', wrap(async (_req, res) => { res.json(await d.db.jobs()); }));
  api.delete('/jobs/:id', wrap((req, res) => { session.jobs.cancel(req.params['id']); res.status(204).end(); }));

  api.post('/jobs', json, wrap(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pieceLength = whole(b['piece_length'] ?? 0, 'piece_length', 0, 16 * 1024 * 1024);
    if (pieceLength !== 0 && (pieceLength < 16 * 1024 || (pieceLength & (pieceLength - 1)) !== 0)) throw new UserError('piece_length must be a power of two from 16 KB');
    const urls = Array.isArray(b['trackers']) ? b['trackers'].map((u) => string(u, 'tracker').trim()).filter(Boolean) : session.defaultTrackers;
    for (const u of urls) if (!/^(udp|https?):\/\/\S+$/i.test(u)) throw new UserError(`"${u}" is not a tracker address`);
    const level = whole(b['level'] ?? session.settings.compression_level, 'level', 1, 9);
    const comment = string(b['comment'] ?? '', 'comment').slice(0, 1000);
    const upload = optional(b['upload_id'], (v) => string(v, 'upload_id'));
    const source = upload ? d.uploads.finish(upload) : string(b['source'], 'source').trim();
    if (!isAbsolute(source)) throw new UserError('Choose a file or a folder');
    if (!upload && !allowed(source)) throw new UserError(`Choose something inside ${d.browseRoot}`, 403);
    res.status(201).json(await session.createTorrent({
      source, staged: upload !== undefined, compress: b['compress'] !== false, level, trackers: urls, pieceLength, comment, private: b['private'] === true,
    }));
  }));

  api.get('/network/anonymous', wrap(async (_req, res) => {
    const visibleIp = await new Promise<string>((resolveIp) => {
      const target = 'https://api.ipify.org?format=json';
      const req = https.get(target, { agent: getProxyAgent(target), timeout: 4000 }, (r) => {
        let body = '';
        r.on('data', (c) => { body += c; });
        r.on('end', () => {
          try { resolveIp(JSON.parse(body).ip || 'Unknown'); } catch { resolveIp('Unknown'); }
        });
      });
      req.on('error', () => resolveIp(proxyConfig.enabled ? 'Tor Proxy Offline (Start Tor on 9050/9150)' : 'Offline'));
      req.on('timeout', () => { req.destroy(); resolveIp('Timed out'); });
    });

    res.json({
      enabled: proxyConfig.enabled,
      proxy: `${proxyConfig.host}:${proxyConfig.port}`,
      visible_ip: visibleIp,
    });
  }));

  api.put('/network/anonymous', json, wrap((req, res) => {
    const b = req.body as Record<string, unknown>;
    proxyConfig.enabled = b['enabled'] === true;
    if (typeof b['port'] === 'number') proxyConfig.port = b['port'];
    res.json(proxyConfig);
  }));

  api.get('/settings', (_req, res) => { res.json({ ...session.settings, default_trackers: session.defaultTrackers }); });
  api.put('/settings', json, wrap(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    res.json(await session.saveSettings(Object.fromEntries(SETTINGS.filter((n) => b[n] !== undefined).map((n) => [n, b[n]]))));
  }));
  api.get('/logs', wrap(async (_req, res) => { res.json(await d.events.recentLogs(300)); }));
  api.get('/speed', wrap(async (_req, res) => { res.json(await d.events.speedHistory(new Date(Date.now() - 15 * 60_000))); }));

  api.get('/fs', wrap(async (req, res) => {
    const path = typeof req.query['path'] === 'string' ? req.query['path'] : '';
    if (!path && process.platform === 'win32' && !d.browseRoot) {
      const drives = Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:\\`).filter((x) => existsSync(x));
      return res.json({ path: '', parent: null, entries: drives.map((x) => ({ name: x, path: x, folder: true, size: 0 })) });
    }
    const dir = allowed(path || '/') ? resolve(path || '/') : d.browseRoot!;
    const listed = await readdir(dir, { withFileTypes: true }).catch(() => { throw new UserError(`Cannot open ${dir}`); });
    const entries = await Promise.all(listed.filter((e) => e.isDirectory() || e.isFile()).map(async (e) => {
      const full = join(dir, e.name);
      const info = e.isFile() ? await stat(full).catch(() => undefined) : undefined;
      return { name: e.name, path: full, folder: e.isDirectory(), size: info?.size ?? 0 };
    }));
    entries.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, 'en', { numeric: true }));
    const top = dirname(dir) === dir || dir === d.browseRoot;
    return res.json({ path: dir, name: basename(dir), parent: top ? (process.platform === 'win32' && !d.browseRoot ? '' : null) : dirname(dir), entries });
  }));

  api.use((_req, res) => { res.status(404).json({ error: 'Not found' }); });
  app.use('/api/v1', api);
  app.use(express.static(d.staticDir));
  app.get('*', (_req, res) => {
    const index = join(d.staticDir, 'index.html');
    if (existsSync(index)) res.sendFile(index);
    else res.status(503).type('text').send('The web interface has not been built yet. Run: npm run build');
  });

  app.use((e: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e);
    if (e instanceof UserError) return res.status(e.status).json({ error: e.message, ...e.details });
    if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message });
    console.error(e);
    return res.status(500).json({ error: e.message });
  });
  return app;
}