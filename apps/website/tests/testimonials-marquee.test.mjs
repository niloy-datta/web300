import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');

test('testimonials rotate automatically every second with a CSS-only carousel', () =>
{
  const component = read('components/Testimonials.tsx');
  const styles = read('components/Testimonials.module.css');
  assert.match(component, /What Customers Said/);
  assert.match(component, /const SLIDE_SECONDS = 1/);
  assert.match(component, /const FADE_SECONDS = 0\.2/);
  assert.match(component, /testimonials\.map\(\(item, index\)/);
  assert.match(component, /keyframesName/);
  assert.match(component, /slideDelay/);
  assert.match(component, /dangerouslySetInnerHTML/);
  assert.match(styles, /\.story,\.nowShowing/);
  assert.match(styles, /animation-name:var\(--testimonial-keyframes\)/);
  assert.match(styles, /animation-duration:calc\(var\(--testimonial-count\) \* 1s\)/);
});

test('the person bar stays synchronized with the rotating testimonial', () =>
{
  const component = read('components/Testimonials.tsx');
  const styles = read('components/Testimonials.module.css');
  assert.match(component, /className=\{styles\.person\}/);
  assert.match(component, /className=\{styles\.nowShowing\}/);
  assert.match(component, /A new verified client story appears every second/);
  assert.match(component, /Verified client/);
  assert.match(styles, /\.nowShowingDeck/);
  assert.match(styles, /\.nowShowing\s*\{/);
});

test('original customer content and light theme rules remain', () =>
{
  const component = read('components/Testimonials.tsx');
  const styles = read('components/Testimonials.module.css');
  const content = read('content/site-content.json');
  assert.match(component, /const testimonials = cms\.testimonials\.filter/);
  assert.match(content, /"id": "mr-sam"/);
  assert.match(component, /basePath/);
  assert.match(styles, /:global\(html\[data-theme='light'\]\) \.section/);
  assert.match(styles, /:global\(html\[data-theme='light'\]\) \.quote/);
});
