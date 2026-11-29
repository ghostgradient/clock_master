/* Auto-escaping templates: every interpolated value is escaped unless it came from html``. */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);

class Markup {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}
function stringify(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return '';
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(stringify).join('');
  return esc(value);
}
export function html(strings, ...values) {
  return new Markup(strings.reduce((out, part, i) => out + part + (i < values.length ? stringify(values[i]) : ''), ''));
}
