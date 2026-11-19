import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');
const cms = JSON.parse(read('content/site-content.json'));

test('public Insights page has published, useful starter articles', () =>
{
  const published = cms.articles.filter((article) => article.published);
  assert.ok(published.length >= 3);
  assert.ok(published.every((article) => article.title.trim() && article.excerpt.trim() && article.body.trim()));
  assert.ok(published.every((article) => article.cover.startsWith('/')));
});

test('visitor page renders CMS articles and provides keyboard-accessible article expansion', () =>
{
  const page = read('app/insights/page.tsx');
  assert.match(page, /cms\.articles/);
  assert.match(page, /post\.published/);
  assert.match(page, /<details/);
  assert.match(page, /<summary>Read full article/);
});
