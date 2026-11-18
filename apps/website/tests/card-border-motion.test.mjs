import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');

test('registered rotating border angle is global and avoids content rotation', () =>
{
  const globalCss = read('app/globals.css');
  assert.match(globalCss, /@property --shl-border-angle/);
  assert.match(globalCss, /syntax:\s*'<angle>'/);
  assert.match(globalCss, /@keyframes shl-border-orbit/);
  assert.match(globalCss, /to\s*\{\s*--shl-border-angle:\s*360deg/);
});

test('tier-one leadership and quote accents remain gold-led, with dark/light support', () =>
{
  const team = read('components/Team.module.css');
  const quote = read('components/QuoteCalculator.module.css');
  for (const [name, styles, selector] of [
    ['leadership', team, '.executiveCard::after'],
    ['quote', quote, '.cardContainer::after']
  ])
  {
    assert.ok(styles.includes(selector), name + ' missing moving ring');
    assert.match(styles, /conic-gradient\(/);
    assert.match(styles, name === 'quote'
      ? /animation:\s*quote-card-orbit 6s linear infinite/
      : /animation:\s*shl-border-orbit/);
    assert.match(styles, /-webkit-mask-composite:\s*xor/);
    assert.match(styles, /mask-composite:\s*exclude/);
    assert.match(styles, /pointer-events:\s*none/);
    assert.match(styles, /@media \(prefers-reduced-motion:\s*reduce\)/);
    assert.match(styles, /:global\(html\[data-theme='light'\]\)/);
  }
  assert.match(team, /rgba\(241,\s*204,\s*105/);
  assert.match(quote, /rgba\(255,\s*218,\s*126/);
  assert.match(quote, /@keyframes quote-card-orbit/);
  assert.match(quote, /z-index:\s*3/);
});

test('testimonial content and person bar use the synchronized rotating carousel', () =>
{
  const styles = read('components/Testimonials.module.css');
  const jsx = read('components/Testimonials.tsx');
  assert.match(styles, /\.story,\.nowShowing/);
  assert.match(styles, /animation-name:var\(--testimonial-keyframes\)/);
  assert.match(styles, /animation-duration:calc\(var\(--testimonial-count\) \* 1s\)/);
  assert.match(styles, /\.nowShowingDeck/);
  assert.match(styles, /@media \(prefers-reduced-motion:\s*reduce\)/);
  assert.match(jsx, /const SLIDE_SECONDS = 1/);
  assert.match(jsx, /A new verified client story appears every second/);
});

test('tier-three network, services and hub lights are hover/focus only', () =>
{
  const variants = [
    ['components/Services.module.css', '.card'],
    ['components/NexusControlTower.module.css', '.tower'],
    ['components/Coverage.module.css', '.hubCard']
  ];
  for (const [path, selector] of variants)
  {
    const styles = read(path);
    assert.ok(styles.includes(selector + '::after'), path);
    assert.ok(styles.includes(selector + ':hover::after'), path);
    assert.ok(styles.includes(selector + ':focus-within::after'), path);
    assert.match(styles, /opacity:\s*0;/);
    assert.match(styles, /animation:\s*shl-border-orbit/);
    assert.match(styles, /@media \(prefers-reduced-motion:\s*reduce\)/);
    assert.match(styles, /:global\(html\[data-theme='light'\]\)/);
  }
});
