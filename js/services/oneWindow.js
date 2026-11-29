/* Lets one window at a time do something all of them would do, such as ring. A window that is put in the background
   gives its turn up, because a suspended one would otherwise block the window in front. */
const PREFIX = 'clockOfMaster.', CLAIM_MS = 1500;
export const BUSY = Symbol('busy');
const me = `${Math.random()}`;

function hold(ms) {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', done); removeEventListener('pagehide', done); resolve(); };
    const timer = setTimeout(done, ms);
    document.addEventListener('visibilitychange', done);
    addEventListener('pagehide', done);
  });
}
/* Without Web Locks a short note in storage marks whose turn it is. Better two rings than none if that fails too. */
function claim(name) {
  const key = `${PREFIX}claim.${name}`, now = Date.now();
  try {
    const [who, at] = (localStorage.getItem(key) || '').split(' ');
    if (who && who !== me && Math.abs(now - Number(at)) < CLAIM_MS) return false;
    localStorage.setItem(key, `${me} ${now}`);
  } catch (error) { console.warn('Could not claim a turn', error); }
  return true;
}
/* Resolves to the result of work(), or BUSY if another window has the turn. The turn lasts `ms` longer than the work. */
export async function inOneWindow(name, work, ms = 0) {
  if (!navigator.locks) return claim(name) ? work() : BUSY;
  return navigator.locks.request(PREFIX + name, { ifAvailable: true }, async lock => {
    if (!lock) return BUSY;
    const result = await work();
    if (ms) await hold(ms);
    return result;
  });
}
