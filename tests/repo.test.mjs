import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { render } from '../tools/build-sw.mjs';

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n').filter(f => existsSync(f) && /\.(js|mjs|css|html|json|md|webmanifest|svg)$/.test(f));
test('sw.js matches the shipped files (run: npm run build:sw)', () => { assert.equal(readFileSync('sw.js', 'utf8'), render()); });
test('no e-mail addresses, secrets or home paths in the repository', () => {
  for (const f of files) {
    if (f === 'package-lock.json') continue;
    const text = readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /[\w.+-]+@(gmail|mail|yahoo|outlook|icloud|proton)\.\w+/i, f);
    assert.doesNotMatch(text, /\b\d{8,10}:AA[\w-]{30,}|gh[pousr]_\w{30,}|sk-[\w-]{20,}/, f);
    assert.doesNotMatch(text, /\/Users\/\w+|\/home\/\w+\//, f);
  }
});
test('the page loads nothing from third parties', () => { assert.doesNotMatch(readFileSync('index.html', 'utf8').replace(/<meta http-equiv[^>]+>/, ''), /https?:\/\//); });
test('every manifest icon exists', () => { for (const i of JSON.parse(readFileSync('manifest.webmanifest', 'utf8')).icons) assert.ok(existsSync(i.src)); });
test('every data-act used in markup has a handler', () => {
  const js = files.filter(f => f.startsWith('js/')).map(f => readFileSync(f, 'utf8')).join('\n') + readFileSync('index.html', 'utf8');
  const used = new Set([...js.matchAll(/data-act="([a-z-]+)"/g), ...js.matchAll(/\b(?:btn|iconBtn|b|dateNav|seg|subjectChips)\((?:s, )?'([a-z-]+)'/g)].map(m => m[1]));
  for (const name of used) assert.match(js, new RegExp(`(^|[\\s{,])'?${name}'?: (async )?(\\(|[a-zA-Z])`, 'm'), name);
});
test('every icon has a pixel version', async () => {
  const { PATHS } = await import('../js/ui/icons.js'), { PIXEL_PATHS } = await import('../js/ui/pixelIcons.js');
  assert.deepEqual(Object.keys(PIXEL_PATHS).sort(), Object.keys(PATHS).sort());
});
test('each theme has styles, a preview and a boot entry, and fonts are cached for offline use', async () => {
  const { THEMES } = await import('../js/core/state.js'), read = f => readFileSync(f, 'utf8');
  for (const { id } of THEMES) {
    assert.ok(read('css/themes.css').includes(`html[data-theme="${id}"]`), id);
    assert.ok(read('css/components.css').includes(`.pv-${id}`) || read('css/pixel.css').includes(`.pv-${id}`), id);
    assert.ok(read('js/boot-theme.js').includes(id), id);
  }
  for (const [, font] of read('css/pixel.css').matchAll(/url\("\.\.\/(fonts\/[^"]+)"\)/g)) { assert.ok(existsSync(font), font); assert.ok(read('sw.js').includes(font), font); }
});
