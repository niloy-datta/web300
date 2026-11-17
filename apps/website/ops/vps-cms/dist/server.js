/**
 * Fastify CMS Backend for SHL Static Website
 *
 * Replaces legacy ops/vps-cms/server.py.
 * Nginx authenticates /admin/ with HTTP Basic Auth before proxying requests to this service.
 * This process MUST listen on loopback (127.0.0.1), never on a public interface.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import Fastify from 'fastify';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const HERE = __dirname;
export const DATA = path.resolve(process.env.SHL_CMS_DATA || '/srv/shl-cms');
export const DATABASE = path.join(DATA, 'cms.sqlite3');
export const SEED = path.join(DATA, 'seed.json');
export const MEDIA = path.join(DATA, 'media');
export const BUILD = path.resolve(process.env.SHL_CMS_BUILD || '/usr/local/bin/shl-cms-build');
export const SITE_ORIGIN = process.env.SHL_CMS_ORIGIN || 'https://shlshl.com';
export const PORT = Number(process.env.PORT || process.env.SHL_CMS_PORT || 8765);
export const HOST = process.env.HOST || process.env.SHL_CMS_HOST || '127.0.0.1';
export const MAX_JSON = 2 * 1024 * 1024; // 2 MB
export const MAX_IMAGE = 3 * 1024 * 1024; // 3 MB
export function connect(databasePath = DATABASE) {
    const dir = path.dirname(databasePath);
    if (!fs.existsSync(dir)) {
        try {
            fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        }
        catch {
            // ignore if exists or running in restricted non-root test environment
        }
    }
    const db = new DatabaseSync(databasePath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 30000;');
    return db;
}
export function digest(value) {
    return crypto.createHash('sha256').update(value, 'utf-8').digest('hex');
}
export function timestamp() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}
export function initialize(db, seedPath = SEED, mediaPath) {
    const dataDir = path.dirname(seedPath);
    if (!fs.existsSync(dataDir)) {
        try {
            fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        }
        catch {
            // ignore if exists or running in restricted non-root test environment
        }
    }
    const resolvedMedia = mediaPath || (seedPath !== SEED ? path.join(dataDir, 'media') : MEDIA);
    if (!fs.existsSync(resolvedMedia)) {
        try {
            fs.mkdirSync(resolvedMedia, { recursive: true, mode: 0o700 });
        }
        catch {
            // ignore if exists or running in restricted non-root test environment
        }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    revision TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`);
    const existing = db.prepare('SELECT 1 FROM versions LIMIT 1;').get();
    if (!existing && fs.existsSync(seedPath)) {
        const raw = fs.readFileSync(seedPath, 'utf-8');
        const parsed = JSON.parse(raw);
        const serialized = JSON.stringify(parsed);
        const rev = digest(serialized);
        const created = timestamp();
        db.prepare('INSERT INTO versions (revision, content, created_at) VALUES (?, ?, ?);')
            .run(rev, serialized, created);
    }
}
export function getCurrentVersion(db) {
    const row = db.prepare('SELECT id, revision, content, created_at FROM versions ORDER BY id DESC LIMIT 1;').get();
    if (!row) {
        throw new Error('CMS has no content');
    }
    return row;
}
export function exportContent(db, targetPath) {
    const row = getCurrentVersion(db);
    const parsed = JSON.parse(row.content);
    fs.writeFileSync(targetPath, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
}
export function validContent(content) {
    if (typeof content !== 'object' || content === null || Array.isArray(content)) {
        return false;
    }
    const obj = content;
    if (typeof obj.version !== 'number' || !Number.isInteger(obj.version)) {
        return false;
    }
    const required = [
        'settings',
        'hero',
        'services',
        'sections',
        'team',
        'testimonials',
        'trading',
        'about',
        'coverage',
        'articles',
    ];
    return required.every((key) => key in obj && obj[key] !== undefined && obj[key] !== null);
}
export function getImageExtension(buf) {
    if (buf.length < 12)
        return null;
    // PNG: \x89PNG\r\n\x1a\n
    if (buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a) {
        return '.png';
    }
    // JPEG: \xff\xd8\xff
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return '.jpg';
    }
    // WebP: RIFF....WEBP
    if (buf[0] === 0x52 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x46 &&
        buf[8] === 0x57 &&
        buf[9] === 0x45 &&
        buf[10] === 0x42 &&
        buf[11] === 0x50) {
        return '.webp';
    }
    return null;
}
export function buildApp(opts = {}) {
    const db = opts.db || connect();
    const mediaDir = opts.mediaDir || MEDIA;
    const dataDir = opts.dataDir || DATA;
    const buildCommand = opts.buildCommand || BUILD;
    const siteOrigin = opts.siteOrigin || SITE_ORIGIN;
    let publishInProgress = false;
    const app = Fastify({
        logger: opts.logger !== false,
        bodyLimit: MAX_IMAGE,
    });
    // Parse raw buffers for images and binary uploads up to 3MB
    app.addContentTypeParser(['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'], { parseAs: 'buffer', bodyLimit: MAX_IMAGE }, (_req, body, done) => {
        done(null, body);
    });
    // Security and Cache headers on every response
    app.addHook('onSend', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store');
        reply.header('X-Content-Type-Options', 'nosniff');
    });
    // Standardized error handler matching legacy status codes and payloads
    app.setErrorHandler((error, _request, reply) => {
        if (error.statusCode === 413) {
            return reply.status(413).send({ error: 'File or request is too large' });
        }
        if (error.statusCode === 415) {
            return reply.status(415).send({ error: 'Expected JSON' });
        }
        const status = error.statusCode || 500;
        app.log.error(error);
        return reply.status(status).send({ error: error.message || 'Internal Server Error' });
    });
    function checkOriginAndAdmin(req, reply) {
        const origin = req.headers['origin'];
        const adminHeader = req.headers['x-shl-admin'];
        if (origin !== siteOrigin || adminHeader !== '1') {
            reply.status(403).send({ error: 'Request origin was not accepted' });
            return false;
        }
        return true;
    }
    // 1. GET /admin/api/state
    app.get('/admin/api/state', async (_req, reply) => {
        try {
            const row = getCurrentVersion(db);
            return reply.status(200).send({
                revision: row.revision,
                content: JSON.parse(row.content),
                publishedAt: row.created_at,
            });
        }
        catch {
            return reply.status(500).send({ error: 'CMS has no content' });
        }
    });
    // 2. GET /admin/api/history
    app.get('/admin/api/history', async (_req, reply) => {
        const rows = db.prepare('SELECT id, revision, created_at FROM versions ORDER BY id DESC LIMIT 30;').all();
        return reply.status(200).send(rows.map((r) => ({
            id: r.id,
            revision: r.revision,
            createdAt: r.created_at,
        })));
    });
    // 3. GET /admin/api/history/:id
    app.get('/admin/api/history/:id', async (req, reply) => {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return reply.status(404).send({ error: 'Version not found' });
        }
        const row = db.prepare('SELECT content FROM versions WHERE id = ?;').get(id);
        if (!row) {
            return reply.status(404).send({ error: 'Version not found' });
        }
        return reply.status(200).send({ content: JSON.parse(row.content) });
    });
    // 4. GET /admin/api/media
    app.get('/admin/api/media', async (_req, reply) => {
        if (!fs.existsSync(mediaDir)) {
            return reply.status(200).send([]);
        }
        const entries = fs.readdirSync(mediaDir, { withFileTypes: true });
        const files = entries
            .filter((e) => e.isFile())
            .map((e) => {
            const fullPath = path.join(mediaDir, e.name);
            const stat = fs.statSync(fullPath);
            return { name: e.name, mtimeMs: stat.mtimeMs };
        })
            .sort((a, b) => b.mtimeMs - a.mtimeMs);
        return reply.status(200).send(files.map((f) => ({
            name: f.name,
            path: '/editor-media/' + f.name,
        })));
    });
    // 5. POST /admin/api/upload
    app.post('/admin/api/upload', async (req, reply) => {
        if (!checkOriginAndAdmin(req, reply))
            return;
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.length < 1 || body.length > MAX_IMAGE) {
            if (Buffer.isBuffer(body) && body.length > MAX_IMAGE) {
                return reply.status(413).send({ error: 'File or request is too large' });
            }
            if (Buffer.isBuffer(body) && body.length === 0) {
                return reply.status(413).send({ error: 'File or request is too large' });
            }
            return reply.status(400).send({ error: 'Upload a PNG, JPEG or WebP image' });
        }
        const ext = getImageExtension(body);
        if (!ext) {
            return reply.status(400).send({ error: 'Upload a PNG, JPEG or WebP image' });
        }
        if (!fs.existsSync(mediaDir)) {
            fs.mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
        }
        const filename = crypto.randomBytes(16).toString('hex') + ext;
        const destination = path.join(mediaDir, filename);
        try {
            fs.writeFileSync(destination, body, { flag: 'wx' });
            return reply.status(200).send({ path: '/editor-media/' + filename });
        }
        catch (err) {
            app.log.error(err);
            return reply.status(500).send({ error: 'Failed to save uploaded image' });
        }
    });
    // 6. POST /admin/api/publish
    app.post('/admin/api/publish', async (req, reply) => {
        if (!checkOriginAndAdmin(req, reply))
            return;
        const contentType = req.headers['content-type'] || '';
        if (!contentType.toLowerCase().startsWith('application/json')) {
            return reply.status(415).send({ error: 'Expected JSON' });
        }
        const body = req.body;
        if (!body ||
            typeof body !== 'object' ||
            !('content' in body) ||
            !('baseRevision' in body) ||
            typeof body.baseRevision !== 'string') {
            return reply.status(400).send({ error: 'Invalid content' });
        }
        const { content, baseRevision } = body;
        if (!validContent(content)) {
            return reply.status(400).send({ error: 'Required website sections are missing' });
        }
        if (publishInProgress) {
            return reply.status(409).send({ error: 'Someone published a newer version. Reload before publishing.' });
        }
        publishInProgress = true;
        try {
            const current = getCurrentVersion(db);
            if (current.revision !== baseRevision) {
                return reply.status(409).send({ error: 'Someone published a newer version. Reload before publishing.' });
            }
            const serialized = JSON.stringify(content);
            const candidateFilename = `candidate-${crypto.randomBytes(8).toString('hex')}.json`;
            const candidatePath = path.join(dataDir, candidateFilename);
            try {
                fs.writeFileSync(candidatePath, JSON.stringify(content, null, 2) + '\n', 'utf-8');
                // Execute build with 900s timeout
                await new Promise((resolve, reject) => {
                    const isWindowsBatch = process.platform === 'win32' && /\.(bat|cmd)$/i.test(buildCommand);
                    const executable = isWindowsBatch ? (process.env.comspec || 'cmd.exe') : buildCommand;
                    const spawnArgs = isWindowsBatch ? ['/c', buildCommand, candidatePath] : [candidatePath];
                    const child = spawn(executable, spawnArgs, {
                        stdio: ['ignore', 'pipe', 'pipe'],
                        timeout: 900_000,
                    });
                    let stdout = '';
                    let stderr = '';
                    child.stdout?.on('data', (d) => {
                        stdout += d.toString();
                        if (stdout.length > 8000)
                            stdout = stdout.slice(-8000);
                    });
                    child.stderr?.on('data', (d) => {
                        stderr += d.toString();
                        if (stderr.length > 8000)
                            stderr = stderr.slice(-8000);
                    });
                    child.on('error', (err) => {
                        if (err.code === 'ETIMEDOUT') {
                            const timeoutErr = new Error('Website build timed out; existing site remains live');
                            timeoutErr.statusCode = 504;
                            return reject(timeoutErr);
                        }
                        reject(err);
                    });
                    child.on('close', (code, signal) => {
                        if (signal === 'SIGTERM' || signal === 'SIGKILL') {
                            const timeoutErr = new Error('Website build timed out; existing site remains live');
                            timeoutErr.statusCode = 504;
                            return reject(timeoutErr);
                        }
                        if (code !== 0) {
                            if (stdout || stderr) {
                                console.error('Website build output:', stdout, stderr);
                            }
                            const buildErr = new Error('Website build failed; existing site remains live');
                            buildErr.statusCode = 500;
                            return reject(buildErr);
                        }
                        resolve();
                    });
                });
                const revision = digest(serialized);
                const created = timestamp();
                db.prepare('INSERT INTO versions (revision, content, created_at) VALUES (?, ?, ?);')
                    .run(revision, serialized, created);
                return reply.status(200).send({ revision, message: 'Published to shlshl.com' });
            }
            catch (err) {
                const errorObj = err;
                if (errorObj.statusCode === 504) {
                    return reply.status(504).send({ error: 'Website build timed out; existing site remains live' });
                }
                return reply.status(500).send({ error: 'Website build failed; existing site remains live' });
            }
            finally {
                try {
                    if (fs.existsSync(candidatePath)) {
                        fs.unlinkSync(candidatePath);
                    }
                }
                catch {
                    // ignore cleanup errors
                }
            }
        }
        finally {
            publishInProgress = false;
        }
    });
    // Static files for fallback /admin/ view
    const cspHeader = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; base-uri 'none'; form-action 'self'";
    app.get('/admin/', async (_req, reply) => {
        const file = path.join(HERE, 'index.html');
        if (fs.existsSync(file)) {
            reply.header('Content-Type', 'text/html; charset=utf-8');
            reply.header('Content-Security-Policy', cspHeader);
            return reply.send(fs.readFileSync(file));
        }
        return reply.status(404).send({ error: 'Not found' });
    });
    app.get('/admin/app.js', async (_req, reply) => {
        const file = path.join(HERE, 'app.js');
        if (fs.existsSync(file)) {
            reply.header('Content-Type', 'text/javascript; charset=utf-8');
            reply.header('Content-Security-Policy', cspHeader);
            return reply.send(fs.readFileSync(file));
        }
        return reply.status(404).send({ error: 'Not found' });
    });
    app.get('/admin/admin.css', async (_req, reply) => {
        const file = path.join(HERE, 'admin.css');
        if (fs.existsSync(file)) {
            reply.header('Content-Type', 'text/css; charset=utf-8');
            reply.header('Content-Security-Policy', cspHeader);
            return reply.send(fs.readFileSync(file));
        }
        return reply.status(404).send({ error: 'Not found' });
    });
    app.setNotFoundHandler(async (_req, reply) => {
        return reply.status(404).send({ error: 'Not found' });
    });
    return app;
}
// CLI Execution entry point
if (process.argv[1] && (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js') || process.argv[1].endsWith('server.mjs'))) {
    const args = process.argv.slice(2);
    const db = connect();
    initialize(db);
    if (args.length === 2 && args[0] === 'export') {
        const target = path.resolve(args[1]);
        exportContent(db, target);
        process.exit(0);
    }
    else if (args.length === 0 || (args.length === 1 && args[0] === 'start')) {
        const app = buildApp({ db });
        app.listen({ host: HOST, port: PORT }, (err, address) => {
            if (err) {
                console.error('Failed to start CMS server:', err);
                process.exit(1);
            }
            console.log(`SHL CMS listening on ${address}`);
        });
    }
    else {
        console.error('usage: server.js [export OUTPUT]');
        process.exit(1);
    }
}
//# sourceMappingURL=server.js.map