export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/* Sets one value deep inside an object, returning a new object */
export function setIn(object, path, value) {
  const [head, ...rest] = path.split('.');
  return { ...object, [head]: rest.length ? setIn(object[head], rest.join('.'), value) : value };
}
export const getIn = (object, path) => path.split('.').reduce((o, k) => o[k], object);
