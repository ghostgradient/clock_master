/* Minimal DOM morph: updates `parent` to match markup while keeping nodes (so focus, scroll, running
   animations and pending native haptics survive re-renders). Skips [data-hx] nodes and [data-preserve] subtrees. */
const keyOf = n => n.nodeType === 1 ? n.getAttribute('data-key') || n.id || null : null;
const isHaptic = n => n.nodeType === 1 && n.hasAttribute('data-hx');
const matches = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

function syncAttributes(from, to) {
  for (const { name, value } of to.attributes) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
}
function syncFormState(el, next) {
  if (el.type === 'checkbox') { const on = next.hasAttribute('checked'); if (el.checked !== on) el.checked = on; return; }
  if (el === document.activeElement || !next.hasAttribute('value')) return;
  const value = next.getAttribute('value');
  if (el.value !== value) el.value = value;
}
function morphNode(from, to) {
  if (from.nodeType !== 1) { if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue; return; }
  if (from.nodeName === 'INPUT' && from.hasAttribute('data-preserve')) return;
  syncAttributes(from, to);
  if (from.nodeName === 'INPUT') return syncFormState(from, to);
  if (!from.hasAttribute('data-preserve')) morphChildren(from, to);
}
function morphChildren(parent, source) {
  const old = [...parent.childNodes].filter(n => !isHaptic(n));
  const keyed = new Map(old.map(n => [keyOf(n), n]).filter(([k]) => k));
  const used = new Set();
  let cursor = 0, anchor = old[0] || null;
  for (const next of [...source.childNodes]) {
    while (cursor < old.length && used.has(old[cursor])) cursor++;
    const key = keyOf(next), byKey = key && keyed.get(key);
    const candidate = byKey && !used.has(byKey) ? byKey : old[cursor];
    if (candidate && !used.has(candidate) && matches(candidate, next)) {
      used.add(candidate);
      if (candidate !== anchor) parent.insertBefore(candidate, anchor);
      else anchor = nextReal(candidate);
      morphNode(candidate, next);
    } else {
      parent.insertBefore(next, anchor && anchor.parentNode === parent ? anchor : parent.querySelector(':scope > [data-hx]'));
    }
  }
  for (const n of old) if (!used.has(n)) n.remove();
}
function nextReal(node) { let n = node.nextSibling; while (n && isHaptic(n)) n = n.nextSibling; return n; }

export function morph(parent, markup) {
  const template = document.createElement('template');
  template.innerHTML = String(markup);
  morphChildren(parent, template.content);
}
