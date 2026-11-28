import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import crypto from 'node:crypto';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { MediaLibrary, decodeId, IMAGE_EXT, AUDIO_EXT } from './library.js';
import Busboy from 'busboy';
import { pipeline } from 'node:stream/promises';
import { startDiscovery, DISCOVERY_PORT } from './discovery.js';
import { SecurityStore } from './security.js';
import { startAdmin } from './admin.js';

const HERE = process.env.EFMD_ROOT ? path.resolve(process.env.EFMD_ROOT) : path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.EFMD_ROOT ? path.resolve(process.env.EFMD_ROOT) : path.resolve(HERE, '..');
const VERSION = '1.1.0';

function readConfig() {
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
  } catch {}
  const args = process.argv.slice(2);
  const arg = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  return {
    library: path.resolve(process.env.EFMD_LIBRARY || arg('library') || file.library || path.join(ROOT, 'library')),
    port: Number(process.env.EFMD_PORT || arg('port') || file.port || 8787),
    name: process.env.EFMD_NAME || file.name || 'EFMD ARCHIVE',
    host: file.host || '0.0.0.0',
    tlsCert: process.env.EFMD_TLS_CERT || arg('tls-cert') || file.tls?.cert || file.tlsCert || null,
    tlsKey: process.env.EFMD_TLS_KEY || arg('tls-key') || file.tls?.key || file.tlsKey || null,
    publicUrl: process.env.EFMD_PUBLIC_URL || file.publicUrl || null,
    adminPort: Number(process.env.EFMD_ADMIN_PORT || file.adminPort || 8788),
  };
}

const config = readConfig();
if (config.tlsCert) config.tlsCert = path.resolve(ROOT, config.tlsCert);
if (config.tlsKey) config.tlsKey = path.resolve(ROOT, config.tlsKey);
const secure = Boolean(config.tlsCert && config.tlsKey);
const publicDir = path.join(ROOT, 'public');
const cacheDir = path.join(ROOT, '.cache');
const sharedDir = path.resolve(process.env.EFMD_SHARED || path.join(ROOT, 'shared'));
try { fs.mkdirSync(sharedDir, { recursive: true }); } catch {}
const PACKAGE_FILES = [
  { id: 'client', label: 'EFMD 客户端 APK', file: 'EFMD-Archive.apk' },
  { id: 'server', label: 'EFMD Server APK', file: 'EFMD-Server.apk' },
  { id: 'setup', label: 'EFMD Windows 安装程序', file: 'EFMD-Setup.exe' },
];
const packagePath = (file) => {
  const candidates = [path.join(ROOT, 'dist', file), path.join(publicDir, 'download', file)];
  return candidates.find((candidate) => { try { return fs.statSync(candidate).isFile(); } catch { return false; } }) || null;
};
const safeName = (value) => String(value || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 160);
const uniquePath = (dir, name) => {
  let candidate = path.join(dir, name);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; i < 1000; i++) {
    candidate = path.join(dir, `${base} (${i})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
};
const collectUpload = (req, targetDir, allowedExtensions) => new Promise((resolve, reject) => {
  let bb;
  try { bb = Busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 30, fileSize: 2 * 1024 * 1024 * 1024 } }); }
  catch (error) { reject(error); return; }
  const writes = [];
  const saved = [];
  let failure = null;
  bb.on('file', (field, file, info) => {
    const name = safeName(info.filename);
    const ext = name ? path.extname(name).toLowerCase() : '';
    if (!name || (allowedExtensions && !allowedExtensions.has(ext))) {
      file.resume();
      failure = failure || `不支持的文件类型：${name || '未命名文件'}`;
      return;
    }
    const dest = uniquePath(targetDir, name);
    const write = pipeline(file, fs.createWriteStream(dest)).then(async () => {
      if (file.truncated) { await fsp.unlink(dest).catch(() => {}); failure = '文件超过大小限制。'; return; }
      const stat = await fsp.stat(dest);
      saved.push({ name: path.basename(dest), size: stat.size, mtime: stat.mtime.toISOString() });
    });
    writes.push(write);
  });
  bb.on('error', reject);
  bb.on('close', async () => {
    try {
      await Promise.all(writes);
      if (failure) reject(new Error(failure)); else resolve(saved);
    } catch (error) { reject(error); }
  });
  req.pipe(bb);
});

const library = new MediaLibrary({ root: config.library, cacheDir });
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
});

const security = new SecurityStore(ROOT);
const sessions = new Map();
const SESSION_COOKIE = 'efmd_session';

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function sessionUser(req) {
  if (!security.authEnabled) return null;
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  const user = security.findUser(session.username);
  if (!user) {
    sessions.delete(token);
    return null;
  }
  session.role = user.role;
  return { username: user.username, role: user.role };
}

function currentUser(req) {
  if (!security.authEnabled) return { username: 'local', role: 'admin' };
  return sessionUser(req);
}

function sessionCookie(req, token, maxAge) {
  const secure = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}${secure ? '; Secure' : ''}`;
}

const rateBuckets = new Map();
function rateLimit(key, windowMs, max) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return { ok: bucket.count <= max, remaining: Math.max(0, max - bucket.count), retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
}

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) if (session.expiresAt <= now) sessions.delete(token);
  for (const [key, bucket] of rateBuckets) if (bucket.resetAt <= now) rateBuckets.delete(key);
}, 60_000).unref();

function authStatus(req) {
  const user = sessionUser(req);
  return {
    enabled: security.authEnabled,
    authenticated: Boolean(user),
    user,
    canWrite: !security.authEnabled ? true : Boolean(user && user.role !== 'viewer'),
  };
}

app.get('/api/auth/status', (req, res) => {
  const status = authStatus(req);
  status.adminUrl = `http://127.0.0.1:${config.adminPort}`;
  res.setHeader('Cache-Control', 'no-store');
  res.json(status);
});

app.post('/api/auth/login', (req, res) => {
  if (!security.authEnabled) return res.status(400).json({ error: 'auth_disabled', message: '登录未启用。' });
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const key = `login:${req.ip || req.socket.remoteAddress}`;
  const limited = rateLimit(key, security.rateLimit.loginWindowMs, security.rateLimit.loginMax);
  if (!limited.ok) {
    res.setHeader('Retry-After', String(limited.retryAfter));
    return res.status(429).json({ error: 'rate_limited', message: '登录尝试过多，请稍后再试。' });
  }
  const user = security.verify(username, password);
  if (!user) return res.status(401).json({ error: 'invalid_credentials', message: '用户名或密码错误。' });
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { username: user.username, role: user.role, expiresAt: Date.now() + security.sessionSeconds * 1000 });
  res.setHeader('Set-Cookie', sessionCookie(req, token, security.sessionSeconds));
  res.json({ ok: true, user: { username: user.username, role: user.role } });
});

app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
  res.json({ ok: true });
});

app.use((req, res, next) => {
  if (!security.authEnabled) return next();
  if (req.path.startsWith('/api/auth/')) return next();
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/media/') && !req.path.startsWith('/download/')) return next();
  if (!currentUser(req)) return res.status(401).json({ error: 'auth_required', message: '请先登录。' });
  req.user = currentUser(req);
  next();
});

app.use((req, res, next) => {
  if (!security.authEnabled) return next();
  if (!req.user) return next();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (req.path === '/api/auth/logout') return next();
  if (req.user.role === 'viewer') return res.status(403).json({ error: 'readonly', message: '当前账号只读，不能上传或删除。' });
  next();
});

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/media/') && !req.path.startsWith('/download/')) return next();
  const limited = rateLimit(`all:${req.ip || req.socket.remoteAddress}`, security.rateLimit.windowMs, security.rateLimit.max);
  res.setHeader('X-RateLimit-Remaining', String(limited.remaining));
  if (!limited.ok) {
    res.setHeader('Retry-After', String(limited.retryAfter));
    return res.status(429).json({ error: 'rate_limited', message: '请求过于频繁，请稍后再试。' });
  }
  next();
});

function addresses() {
  const out = [];
  for (const [iface, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ iface, address: a.address });
    }
  }
  return out;
}

function primaryAddress() {
  const all = addresses();
  const privateOne = all.find((a) => /^192\.168\./.test(a.address)) || all.find((a) => /^10\./.test(a.address)) || all.find((a) => /^172\.(1[6-9]|2\d|3[01])\./.test(a.address));
  return (privateOne || all[0] || { address: '127.0.0.1' }).address;
}

const sendBuf = (res, buf, mime, maxAge = 3600) => {
  res.setHeader('Content-Type', mime || 'application/octet-stream');
  res.setHeader('Cache-Control', `public, max-age=${maxAge}`);
  res.setHeader('Content-Length', buf.length);
  res.end(buf);
};

app.get('/api/ping', (req, res) => {
  res.json({ service: 'efmd', protocol: 1, name: config.name, version: VERSION, port: actualPort });
});

app.get('/api/info', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    service: 'efmd',
    protocol: 1,
    name: config.name,
    version: VERSION,
    port: actualPort,
    addresses: addresses(),
    primaryAddress: primaryAddress(),
    discoveryPort: DISCOVERY_PORT,
    scheme: secure ? 'https' : 'http',
    secure,
    publicUrl: config.publicUrl || null,
    library: library.library.rootName,
    libraryPath: library.root,
    counts: library.library.counts,
    scannedAt: library.library.scannedAt,
    scan: library.state,
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
  });
});

app.get('/api/library', async (req, res) => {
  await library.ensureFresh();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ service: 'efmd', version: VERSION, ...library.libraryIndex(), scan: library.state });
});

app.get('/api/collections/:id', async (req, res) => {
  await library.ensureFresh();
  const collection = library.findCollection(req.params.id);
  if (!collection) return res.status(404).json({ error: 'not_found', message: '没有这个文件夹。' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ collection: library.publicCollection(collection), scan: library.state });
});

app.get('/api/items/:id', async (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ item: found.item, collection: { id: found.collection.id, name: found.collection.name } });
});

app.get('/api/lyrics/:id', async (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const out = await library.lyricsFor(found.item);
  res.setHeader('Cache-Control', 'no-store');
  res.json(out);
});

app.get('/api/thumb/:id', async (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).end();
  const thumb = await library.thumbFor(found.item, req.query.w);
  if (!thumb) return res.status(404).end();
  sendBuf(res, thumb.data, thumb.mime, 86400);
});

const artCache = path.join(cacheDir, 'art');
app.get('/api/art/:id', async (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).end();
  const key = crypto.createHash('sha1').update(`${found.item.rel}|${found.item.mtime}|v2`).digest('hex');
  const cached = path.join(artCache, `${key}.jpg`);
  try {
    const buf = await fsp.readFile(cached);
    return sendBuf(res, buf, 'image/jpeg', 86400);
  } catch {}
  const art = await library.artFor(found.item);
  if (!art) return res.status(404).end();
  if (art.mime === 'image/jpeg') {
    fsp.writeFile(cached, art.data).catch(() => {});
  }
  sendBuf(res, art.data, art.mime, 86400);
});

const listSharedFiles = async () => {
  const shared = [];
  try {
    const entries = await fsp.readdir(sharedDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const stat = await fsp.stat(path.join(sharedDir, entry.name)).catch(() => null);
      if (stat) shared.push({ name: entry.name, size: stat.size, mtime: stat.mtime.toISOString(), url: '/api/files/download/' + encodeURIComponent(entry.name) });
    }
    shared.sort((a, b) => b.mtime.localeCompare(a.mtime));
  } catch {}
  return shared;
};
const listPackages = () => PACKAGE_FILES.map((entry) => {
  const abs = packagePath(entry.file);
  let stat = null;
  try { stat = abs ? fs.statSync(abs) : null; } catch {}
  return { ...entry, available: Boolean(stat), size: stat?.size || 0, url: '/download/' + encodeURIComponent(entry.file) };
});
const listMedia = () => {
  const media = [];
  for (const collection of library.library.collections) {
    for (const item of collection.items) {
      media.push({
        ...item,
        collectionId: collection.id,
        collectionName: collection.name,
        downloadUrl: '/api/download/' + encodeURIComponent(item.id),
      });
    }
  }
  media.sort((a, b) => String(b.time).localeCompare(String(a.time)));
  return media;
};
const moveFile = async (from, to) => {
  try { await fsp.rename(from, to); }
  catch { await fsp.copyFile(from, to); await fsp.unlink(from); }
};

app.get('/api/files', async (req, res) => {
  const shared = await listSharedFiles();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ shared, packages: listPackages(), sharedDir: path.basename(sharedDir) });
});

app.get('/api/manage', async (req, res) => {
  await library.ensureFresh();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    media: listMedia(),
    collections: library.libraryIndex().collections,
    shared: await listSharedFiles(),
    packages: listPackages(),
    sharedDir: path.basename(sharedDir),
    libraryPath: library.root,
  });
});

app.post('/api/manage/upload', async (req, res) => {
  try {
    let target = library.root;
    const collectionId = String(req.query.collection || '');
    if (collectionId) {
      const collection = library.findCollection(collectionId);
      if (!collection) return res.status(404).json({ error: 'collection_not_found' });
      target = path.resolve(library.root, collection.rel);
    }
    const media = [];
    const shared = [];
    const mediaExt = new Set([...IMAGE_EXT, ...AUDIO_EXT, '.lrc']);
    const bb = Busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 40, fileSize: 2 * 1024 * 1024 * 1024 } });
    const writes = [];
    let failure = null;
    bb.on('file', (field, file, info) => {
      const name = safeName(info.filename);
      const ext = name ? path.extname(name).toLowerCase() : '';
      const isMedia = mediaExt.has(ext);
      const destDir = isMedia ? target : sharedDir;
      const dest = uniquePath(destDir, name || 'file');
      const task = pipeline(file, fs.createWriteStream(dest)).then(async () => {
        if (file.truncated) { await fsp.unlink(dest).catch(() => {}); failure = '文件超过大小限制。'; return; }
        const stat = await fsp.stat(dest);
        const entry = { name: path.basename(dest), size: stat.size, mtime: stat.mtime.toISOString(), kind: isMedia ? 'media' : 'shared' };
        (isMedia ? media : shared).push(entry);
      });
      writes.push(task);
    });
    bb.on('error', (error) => { failure = error.message; });
    bb.on('close', async () => {
      try {
        await Promise.all(writes);
        if (failure) return res.status(400).json({ error: 'upload_failed', message: failure });
        if (media.length) library.scan({ background: true });
        res.json({ ok: true, media, shared });
      } catch (error) {
        res.status(400).json({ error: 'upload_failed', message: error.message });
      }
    });
    req.pipe(bb);
  } catch (error) {
    res.status(400).json({ error: 'upload_failed', message: error.message });
  }
});

app.post('/api/manage/move', async (req, res) => {
  const name = safeName(req.body?.name);
  const from = path.join(sharedDir, name);
  if (!name || !from.startsWith(sharedDir + path.sep) || !fs.existsSync(from)) return res.status(404).json({ error: 'not_found' });
  const ext = path.extname(name).toLowerCase();
  if (!IMAGE_EXT.has(ext) && !AUDIO_EXT.has(ext) && ext !== '.lrc') return res.status(400).json({ error: 'not_media', message: '只有图片、音频和 LRC 可以移入媒体库。' });
  const to = uniquePath(library.root, name);
  try {
    await moveFile(from, to);
    library.scan({ background: true });
    res.json({ ok: true, name: path.basename(to) });
  } catch (error) {
    res.status(400).json({ error: 'move_failed', message: error.message });
  }
});

app.delete('/api/manage/library/:id', async (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const abs = library.resolveRel(found.item.rel);
  if (!abs) return res.status(404).json({ error: 'not_found' });
  try {
    await fsp.unlink(abs);
    const lrc = abs.replace(/\.[^.]+$/, '.lrc');
    await fsp.unlink(lrc).catch(() => {});
    library.scan({ background: true });
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: 'delete_failed', message: error.message });
  }
});

app.post('/api/files/upload', async (req, res) => {
  try {
    const files = await collectUpload(req, sharedDir, null);
    res.json({ ok: true, files });
  } catch (error) {
    res.status(400).json({ error: 'upload_failed', message: error.message });
  }
});

app.get('/api/files/download/:name', (req, res) => {
  const name = safeName(req.params.name);
  const abs = path.join(sharedDir, name);
  if (!abs.startsWith(sharedDir + path.sep) || !fs.existsSync(abs)) return res.status(404).end();
  res.download(abs, name);
});

app.delete('/api/files/:name', async (req, res) => {
  const name = safeName(req.params.name);
  const abs = path.join(sharedDir, name);
  if (!abs.startsWith(sharedDir + path.sep)) return res.status(400).end();
  try { await fsp.unlink(abs); res.json({ ok: true }); } catch { res.status(404).json({ error: 'not_found' }); }
});

app.post('/api/upload', async (req, res) => {
  let target = library.root;
  const collectionId = String(req.query.collection || '');
  if (collectionId) {
    const collection = library.findCollection(collectionId);
    if (!collection) return res.status(404).json({ error: 'collection_not_found' });
    target = path.resolve(library.root, collection.rel);
  }
  if (!target.startsWith(path.resolve(library.root))) return res.status(400).json({ error: 'bad_target' });
  try {
    await fsp.mkdir(target, { recursive: true });
    const allowed = new Set([...IMAGE_EXT, ...AUDIO_EXT, '.lrc']);
    const files = await collectUpload(req, target, allowed);
    library.scan({ background: true });
    res.json({ ok: true, files });
  } catch (error) {
    res.status(400).json({ error: 'upload_failed', message: error.message });
  }
});

app.get('/api/download/:id', (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const abs = library.resolveRel(found.item.rel);
  if (!abs) return res.status(404).end();
  res.download(abs, found.item.fileName || path.basename(found.item.rel));
});

app.get('/download/:name', (req, res) => {
  const entry = PACKAGE_FILES.find((pkg) => pkg.file === req.params.name);
  if (!entry) return res.status(404).json({ error: 'not_found' });
  const abs = packagePath(entry.file);
  if (!abs) return res.status(404).json({ error: 'not_available', message: '这个包只存在于桌面构建中。' });
  res.download(abs, entry.file);
});

app.get('/api/search', async (req, res) => {
  await library.ensureFresh();
  const q = String(req.query.q || '');
  const results = library.search(q);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ q, results, scan: library.state });
});

app.post('/api/rescan', (req, res) => {
  const state = library.scan({ background: true });
  res.json({ ok: true, scan: state });
});

app.get('/media/:id', (req, res) => {
  const found = library.findItem(req.params.id);
  if (!found) return res.status(404).json({ error: 'not_found' });
  const abs = library.resolveRel(found.item.rel);
  if (!abs) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Accept-Ranges', 'bytes');
  res.sendFile(abs, (err) => {
    if (err && !res.headersSent) res.status(err.statusCode || 404).end();
  });
});

const staticOpts = {
  setHeaders(res, filepath) {
    if (/\.(html|js|css)$/i.test(filepath)) res.setHeader('Cache-Control', 'no-cache');
    else res.setHeader('Cache-Control', 'public, max-age=3600');
  },
};
app.use('/v3', express.static(path.join(ROOT, 'v3', 'dist'), staticOpts));
app.use(express.static(publicDir, staticOpts));

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (!req.accepts('html')) return next();
  if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

let actualPort = config.port;
let server;
let attempts = 0;
let adminServer = null;

function listen(port) {
  try {
    server = secure
      ? https.createServer({ cert: fs.readFileSync(config.tlsCert), key: fs.readFileSync(config.tlsKey) }, app).listen(port, config.host, onListening)
      : app.listen(port, config.host, onListening);
  } catch (error) {
    console.error(`TLS startup failed: ${error.message}`);
    process.exit(1);
  }
  function onListening() {
    actualPort = server.address().port;
    const all = addresses();
    const scheme = secure ? 'https' : 'http';
    const discovery = process.env.EFMD_NO_DISCOVERY === '1' ? null : startDiscovery({
      port: actualPort,
      name: config.name,
      version: VERSION,
      getAddresses: () => all.map((a) => a.address),
      scheme,
    });
    if (config.adminPort) {
      adminServer = startAdmin({ port: config.adminPort, security, log: console.log });
    }
    const line = '─'.repeat(58);
    console.log(`\n┌${line}┐`);
    console.log(`│ EFMD ARCHIVE  ${String(VERSION).padEnd(42)}│`);
    console.log(`│ 媒体库  ${config.library.slice(-44).padEnd(44)}│`);
    console.log(`│ 本机    ${scheme}://127.0.0.1:${String(actualPort).padEnd(36)}│`);
    for (const a of all) console.log(`│ 内网    ${scheme}://${a.address}:${actualPort}`.padEnd(60) + '│');
    if (config.publicUrl) console.log(`│ 公网    ${String(config.publicUrl).padEnd(48)}│`);
    console.log(`│ 发现    UDP ${DISCOVERY_PORT}  ${'EFMD_DISCOVER_V1'.padEnd(31)}│`);
    console.log(`└${line}┘`);
    console.log(`管理     http://127.0.0.1:${config.adminPort}/`);
    console.log('按 Ctrl+C 停止。\n');
    process.on('SIGINT', () => {
      discovery?.close();
      adminServer?.close();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 800).unref();
    });
  }
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && attempts < 10) {
      attempts += 1;
      console.log(`port ${port} busy, trying ${port + 1}`);
      setTimeout(() => listen(port + 1), 120);
    } else {
      console.error(e);
      process.exit(1);
    }
  });
}

listen(actualPort);
