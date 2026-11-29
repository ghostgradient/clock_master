/* Regenerates the asset list and version in sw.js. Run after changing any shipped file. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export function collect() {
  const walk = dir => readdirSync(root + dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
  return ['index.html', 'manifest.webmanifest', ...['css', 'fonts', 'icons', 'js'].flatMap(walk)].filter(f => !/\/\.|\.txt$/.test(f)).sort();
}
export function render() {
  const files = collect(), template = readFileSync(`${root}tools/sw.template.js`, 'utf8'), hash = createHash('sha256').update(template);
  files.forEach(f => hash.update(f).update(readFileSync(root + f)));
  return template.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__ASSETS__', JSON.stringify(['./', ...files.filter(f => f !== 'index.html')], null, 2));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { writeFileSync(`${root}sw.js`, render()); console.log('sw.js updated'); }
