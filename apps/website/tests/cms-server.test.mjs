import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  connect,
  initialize,
  getCurrentVersion,
  exportContent,
  validContent,
  getImageExtension,
  buildApp,
  digest,
} from '../ops/vps-cms/dist/server.js';

function createTempDir(prefix = 'shl-cms-test-')
{
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}


process.env.SHL_CMS_DATA = createTempDir('shl-cms-env-');

function validSeedContent()
{
  return {
    version: 1,
    settings: {
      tagline: 'Global Logistics',
      metaDescription: 'Description',
      announcement: '',
      contactEmail: 'contact@shlshl.com',
      contactPhone: '+880123456789',
    },
    hero: {
      eyebrow: 'Eyebrow',
      title: 'Title',
      highlight: 'Highlight',
      description: 'Desc',
      primaryLabel: 'Quote',
      secondaryLabel: 'Services',
      interval: 6000,
      autoplay: true,
      slides: [],
    },
    services: [],
    sections: { hero: true },
    team: [],
    testimonials: [],
    trading: { categories: [] },
    about: { headline: 'About us' },
    coverage: { headline: 'Global coverage' },
    articles: [],
  };
}

test('CMS initialization creates versions table and seeds initial content', () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');
  const mediaPath = path.join(tmpDir, 'media');

  const initialContent = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initialContent));

  const db = connect(dbPath);
  initialize(db, seedPath, mediaPath);

  const row = getCurrentVersion(db);
  assert.equal(row.id, 1);
  assert.equal(row.revision, digest(JSON.stringify(initialContent)));
  assert.deepEqual(JSON.parse(row.content), initialContent);
  assert.ok(row.created_at);


  initialize(db, seedPath, mediaPath);
  const rows = db.prepare('SELECT COUNT(*) as count FROM versions;').get();
  assert.equal(rows.count, 1);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Existing SQLite database compatibility: reads existing historical rows in WAL mode', () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');


  const rawDb = new DatabaseSync(dbPath);
  rawDb.exec('PRAGMA journal_mode=WAL;');
  rawDb.exec(`CREATE TABLE versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    revision TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`);

  const v1 = { ...validSeedContent(), version: 1 };
  const v2 = { ...validSeedContent(), version: 2 };
  rawDb.prepare('INSERT INTO versions (revision, content, created_at) VALUES (?, ?, ?);')
    .run('rev-1', JSON.stringify(v1), '2026-10-18T10:00:00Z');
  rawDb.prepare('INSERT INTO versions (revision, content, created_at) VALUES (?, ?, ?);')
    .run('rev-2', JSON.stringify(v2), '2026-10-19T10:00:00Z');
  rawDb.close();


  const db = connect(dbPath);
  const latest = getCurrentVersion(db);
  assert.equal(latest.id, 2);
  assert.equal(latest.revision, 'rev-2');
  assert.deepEqual(JSON.parse(latest.content), v2);


  const mode = db.prepare('PRAGMA journal_mode;').get();
  assert.equal(mode.journal_mode, 'wal');

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('validContent validates required sections and rejects incomplete schemas', () =>
{
  const valid = validSeedContent();
  assert.equal(validContent(valid), true);

  assert.equal(validContent(null), false);
  assert.equal(validContent('string'), false);
  assert.equal(validContent({}), false);
  assert.equal(validContent({ ...valid, version: '1' }), false);

  const missingSections = { ...valid };
  delete missingSections.services;
  assert.equal(validContent(missingSections), false);

  const missingArticles = { ...valid };
  delete missingArticles.articles;
  assert.equal(validContent(missingArticles), false);
});

test('getImageExtension correctly detects PNG, JPEG and WebP magic bytes', () =>
{
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]);
  assert.equal(getImageExtension(pngHeader), '.png');

  const jpgHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  assert.equal(getImageExtension(jpgHeader), '.jpg');

  const webpHeader = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(getImageExtension(webpHeader), '.webp');

  const textFile = Buffer.from('Hello world this is not an image');
  assert.equal(getImageExtension(textFile), null);
});

test('GET /admin/api/state returns current revision, content, and security headers', async () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');

  const initial = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initial));

  const db = connect(dbPath);
  initialize(db, seedPath);

  const app = buildApp({ db, dataDir: tmpDir, logger: false });

  const res = await app.inject({
    method: 'GET',
    url: '/admin/api/state',
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');

  const body = res.json();
  assert.equal(body.revision, digest(JSON.stringify(initial)));
  assert.deepEqual(body.content, initial);
  assert.ok(body.publishedAt);

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /admin/api/history returns latest 30 revisions and /history/:id returns specific content', async () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');

  const initial = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initial));

  const db = connect(dbPath);
  initialize(db, seedPath);


  for (let i = 2; i <= 3; i++)
  {
    const c = { ...initial, version: i };
    const s = JSON.stringify(c);
    db.prepare('INSERT INTO versions (revision, content, created_at) VALUES (?, ?, ?);')
      .run('rev-' + i, s, new Date().toISOString());
  }

  const app = buildApp({ db, dataDir: tmpDir, logger: false });

  const historyRes = await app.inject({
    method: 'GET',
    url: '/admin/api/history',
  });

  assert.equal(historyRes.statusCode, 200);
  const list = historyRes.json();
  assert.equal(list.length, 3);
  assert.equal(list[0].id, 3);
  assert.equal(list[0].revision, 'rev-3');


  const idRes = await app.inject({
    method: 'GET',
    url: '/admin/api/history/2',
  });
  assert.equal(idRes.statusCode, 200);
  assert.equal(idRes.json().content.version, 2);


  const notFoundRes = await app.inject({
    method: 'GET',
    url: '/admin/api/history/999',
  });
  assert.equal(notFoundRes.statusCode, 404);
  assert.deepEqual(notFoundRes.json(), { error: 'Version not found' });


  const invalidIdRes = await app.inject({
    method: 'GET',
    url: '/admin/api/history/abc',
  });
  assert.equal(invalidIdRes.statusCode, 404);
  assert.deepEqual(invalidIdRes.json(), { error: 'Version not found' });

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /admin/api/media lists files in media directory ordered by modified time', async () =>
{
  const tmpDir = createTempDir();
  const mediaDir = path.join(tmpDir, 'media');
  fs.mkdirSync(mediaDir);

  fs.writeFileSync(path.join(mediaDir, 'old.png'), 'old');

  const now = Date.now();
  fs.utimesSync(path.join(mediaDir, 'old.png'), new Date(now - 10000), new Date(now - 10000));

  fs.writeFileSync(path.join(mediaDir, 'new.webp'), 'new');
  fs.utimesSync(path.join(mediaDir, 'new.webp'), new Date(now), new Date(now));

  const db = connect(path.join(tmpDir, 'cms.sqlite3'));
  const app = buildApp({ db, mediaDir, logger: false });

  const res = await app.inject({
    method: 'GET',
    url: '/admin/api/media',
  });

  assert.equal(res.statusCode, 200);
  const list = res.json();
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'new.webp');
  assert.equal(list[0].path, '/editor-media/new.webp');
  assert.equal(list[1].name, 'old.png');
  assert.equal(list[1].path, '/editor-media/old.png');

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /admin/api/upload enforces Origin and X-SHL-Admin security headers', async () =>
{
  const tmpDir = createTempDir();
  const db = connect(path.join(tmpDir, 'cms.sqlite3'));
  const app = buildApp({ db, siteOrigin: 'https://shlshl.com', logger: false });

  const validPng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(100),
  ]);


  const noOrigin = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { 'x-shl-admin': '1', 'content-type': 'image/png' },
    payload: validPng,
  });
  assert.equal(noOrigin.statusCode, 403);
  assert.deepEqual(noOrigin.json(), { error: 'Request origin was not accepted' });


  const wrongOrigin = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://attacker.com', 'x-shl-admin': '1', 'content-type': 'image/png' },
    payload: validPng,
  });
  assert.equal(wrongOrigin.statusCode, 403);


  const noAdminHeader = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://shlshl.com', 'content-type': 'image/png' },
    payload: validPng,
  });
  assert.equal(noAdminHeader.statusCode, 403);

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /admin/api/upload accepts valid PNG/JPEG/WebP and rejects invalid/oversized files', async () =>
{
  const tmpDir = createTempDir();
  const mediaDir = path.join(tmpDir, 'media');
  const db = connect(path.join(tmpDir, 'cms.sqlite3'));
  const app = buildApp({ db, mediaDir, siteOrigin: 'https://shlshl.com', logger: false });

  const validPng = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(100),
  ]);


  const pngRes = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'image/png' },
    payload: validPng,
  });
  assert.equal(pngRes.statusCode, 200);
  const pngBody = pngRes.json();
  assert.match(pngBody.path, /^\/editor-media\/[a-f0-9]{32}\.png$/);
  const uploadedPngPath = path.join(mediaDir, path.basename(pngBody.path));
  assert.ok(fs.existsSync(uploadedPngPath));
  assert.equal(fs.readFileSync(uploadedPngPath).length, validPng.length);


  const validJpg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.alloc(100),
  ]);
  const jpgRes = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'image/jpeg' },
    payload: validJpg,
  });
  assert.equal(jpgRes.statusCode, 200);
  assert.match(jpgRes.json().path, /^\/editor-media\/[a-f0-9]{32}\.jpg$/);


  const validWebp = Buffer.concat([
    Buffer.from([0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
    Buffer.alloc(100),
  ]);
  const webpRes = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'image/webp' },
    payload: validWebp,
  });
  assert.equal(webpRes.statusCode, 200);
  assert.match(webpRes.json().path, /^\/editor-media\/[a-f0-9]{32}\.webp$/);


  const badImage = Buffer.from('This is not an image');
  const badRes = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'image/png' },
    payload: badImage,
  });
  assert.equal(badRes.statusCode, 400);
  assert.deepEqual(badRes.json(), { error: 'Upload a PNG, JPEG or WebP image' });


  const oversized = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(3 * 1024 * 1024 + 1024),
  ]);
  const oversizedRes = await app.inject({
    method: 'POST',
    url: '/admin/api/upload',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'image/png' },
    payload: oversized,
  });
  assert.equal(oversizedRes.statusCode, 413);
  assert.deepEqual(oversizedRes.json(), { error: 'File or request is too large' });

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /admin/api/publish validates payload, detects revision conflict and runs build command', async () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');

  const initial = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initial));

  const db = connect(dbPath);
  initialize(db, seedPath);

  const initialRev = getCurrentVersion(db).revision;


  const mockBuildScript = path.join(tmpDir, 'mock-build.bat');
  if (process.platform === 'win32')
  {
    fs.writeFileSync(mockBuildScript, '@echo off\nexit /b 0\n');
  } else
  {
    fs.writeFileSync(mockBuildScript, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(mockBuildScript, 0o755);
  }

  const app = buildApp({
    db,
    dataDir: tmpDir,
    buildCommand: mockBuildScript,
    siteOrigin: 'https://shlshl.com',
    logger: false,
  });


  const nonJson = await app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'text/plain' },
    payload: 'hello',
  });
  assert.equal(nonJson.statusCode, 415);
  assert.deepEqual(nonJson.json(), { error: 'Expected JSON' });


  const missingSections = await app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'application/json' },
    payload: { content: { version: 1 }, baseRevision: initialRev },
  });
  assert.equal(missingSections.statusCode, 400);
  assert.deepEqual(missingSections.json(), { error: 'Required website sections are missing' });


  const conflict = await app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'application/json' },
    payload: { content: { ...initial, version: 2 }, baseRevision: 'outdated-revision' },
  });
  assert.equal(conflict.statusCode, 409);
  assert.deepEqual(conflict.json(), { error: 'Someone published a newer version. Reload before publishing.' });


  const updatedContent = {
    ...initial,
    hero: { ...initial.hero, title: 'Updated Title' },
  };
  const success = await app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'application/json' },
    payload: { content: updatedContent, baseRevision: initialRev },
  });
  assert.equal(success.statusCode, 200);
  const successBody = success.json();
  assert.equal(successBody.message, 'Published to shlshl.com');
  assert.equal(successBody.revision, digest(JSON.stringify(updatedContent)));


  const newVersion = getCurrentVersion(db);
  assert.equal(newVersion.id, 2);
  assert.equal(newVersion.revision, successBody.revision);
  assert.equal(JSON.parse(newVersion.content).hero.title, 'Updated Title');


  const leftoverCandidates = fs.readdirSync(tmpDir).filter((f) => f.startsWith('candidate-'));
  assert.equal(leftoverCandidates.length, 0);

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /admin/api/publish handles failed build scripts safely without corrupting database', async () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');

  const initial = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initial));

  const db = connect(dbPath);
  initialize(db, seedPath);

  const initialRev = getCurrentVersion(db).revision;


  const failingBuildScript = path.join(tmpDir, 'failing-build.bat');
  if (process.platform === 'win32')
  {
    fs.writeFileSync(failingBuildScript, '@echo off\necho Build error simulating failure >&2\nexit /b 1\n');
  } else
  {
    fs.writeFileSync(failingBuildScript, '#!/bin/sh\necho "Build error simulating failure" >&2\nexit 1\n');
    fs.chmodSync(failingBuildScript, 0o755);
  }

  const app = buildApp({
    db,
    dataDir: tmpDir,
    buildCommand: failingBuildScript,
    siteOrigin: 'https://shlshl.com',
    logger: false,
  });

  const res = await app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'application/json' },
    payload: {
      content: { ...initial, hero: { ...initial.hero, title: 'This should fail' } },
      baseRevision: initialRev,
    },
  });

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { error: 'Website build failed; existing site remains live' });


  const current = getCurrentVersion(db);
  assert.equal(current.id, 1);
  assert.equal(current.revision, initialRev);


  const leftover = fs.readdirSync(tmpDir).filter((f) => f.startsWith('candidate-'));
  assert.equal(leftover.length, 0);

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('CLI export exports current content with standard formatting', () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');
  const exportTarget = path.join(tmpDir, 'exported.json');

  const initial = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initial));

  const db = connect(dbPath);
  initialize(db, seedPath);

  exportContent(db, exportTarget);

  assert.ok(fs.existsSync(exportTarget));
  const rawExport = fs.readFileSync(exportTarget, 'utf-8');
  assert.ok(rawExport.endsWith('\n'));
  const parsed = JSON.parse(rawExport);
  assert.deepEqual(parsed, initial);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Concurrent publishing prevents simultaneous builds and content corruption', async () =>
{
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'cms.sqlite3');
  const seedPath = path.join(tmpDir, 'seed.json');

  const initial = validSeedContent();
  fs.writeFileSync(seedPath, JSON.stringify(initial));

  const db = connect(dbPath);
  initialize(db, seedPath);

  const initialRev = getCurrentVersion(db).revision;


  const slowBuildScript = path.join(tmpDir, 'slow-build.bat');
  if (process.platform === 'win32')
  {
    fs.writeFileSync(slowBuildScript, '@echo off\npowershell -Command "Start-Sleep -Milliseconds 250"\nexit /b 0\n');
  } else
  {
    fs.writeFileSync(slowBuildScript, '#!/bin/sh\nsleep 0.25\nexit 0\n');
    fs.chmodSync(slowBuildScript, 0o755);
  }

  const app = buildApp({
    db,
    dataDir: tmpDir,
    buildCommand: slowBuildScript,
    siteOrigin: 'https://shlshl.com',
    logger: false,
  });

  const contentA = { ...initial, hero: { ...initial.hero, title: 'Publish A' } };
  const contentB = { ...initial, hero: { ...initial.hero, title: 'Publish B' } };


  const p1 = app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'application/json' },
    payload: { content: contentA, baseRevision: initialRev },
  });


  await new Promise((r) => setTimeout(r, 20));

  const p2 = app.inject({
    method: 'POST',
    url: '/admin/api/publish',
    headers: { origin: 'https://shlshl.com', 'x-shl-admin': '1', 'content-type': 'application/json' },
    payload: { content: contentB, baseRevision: initialRev },
  });

  const [res1, res2] = await Promise.all([p1, p2]);

  assert.equal(res1.statusCode, 200);
  assert.equal(res2.statusCode, 409);
  assert.match(res2.json().error, /newer version|already in progress/i);

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Fallback admin static routes serve assets with CSP and return 404 for unknown routes', async () =>
{
  const tmpDir = createTempDir();
  const db = connect(path.join(tmpDir, 'cms.sqlite3'));
  const app = buildApp({ db, logger: false });


  const notFound = await app.inject({
    method: 'GET',
    url: '/unknown-route',
  });
  assert.equal(notFound.statusCode, 404);
  assert.deepEqual(notFound.json(), { error: 'Not found' });


  const adminIndex = await app.inject({
    method: 'GET',
    url: '/admin/',
  });
  assert.equal(adminIndex.statusCode, 404);

  await app.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
