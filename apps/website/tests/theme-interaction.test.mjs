import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');

test('the website is always dark and cannot be switched', () =>
{
  const layout = read('app/layout.tsx');
  const context = read('contexts/ThemeContext.tsx');
  const header = read('components/Header.tsx');
  assert.match(layout, /suppressHydrationWarning/);
  assert.match(layout, /dataset.theme='dark'/);
  assert.doesNotMatch(layout, /localStorage.getItem('theme')/, 'a saved light preference must be ignored');
  assert.match(context, /dataset.theme = 'dark'/);
  assert.doesNotMatch(context, /prefers-color-scheme/, 'the system setting must not change the theme');
  assert.doesNotMatch(header, /ThemeToggle/, 'there is no theme switch');
});

test('every light-mode surface has a component-scoped palette', () =>
{
  const sections = [
    'About', 'Brands', 'Services', 'ValueAddedServices', 'NexusControlTower',
    'Coverage', 'ShipmentJourney', 'Responsibility', 'Testimonials',
    'Team', 'Careers', 'QuoteCalculator', 'Contact', 'Footer'
  ];
  for (const section of sections)
  {
    const styles = read('components/' + section + '.module.css');
    assert.ok(styles.includes(":global(html[data-theme='light'])"), section + ' missing light palette');
  }
  const globals = read('app/globals.css');
  assert.match(globals, /--header-solid:/);
  assert.match(globals, /color-scheme:\s*light/);
});

test('original homepage composition and content remain intact', () =>
{
  const homepage = read('app/page.tsx');
  assert.match(homepage, /<Hero \/>/);
  assert.match(homepage, /<Services \/>/);
  assert.match(homepage, /<Coverage \/>/);
  assert.match(homepage, /<Team \/>/);
  assert.match(homepage, /<Contact \/>/);
  assert.doesNotMatch(homepage, /AtlasExperience/);
});
