/* Keeps a copy of each day's data on this device, without Telegram details */
import { toBackup } from '../core/backup.js';
import { todayKey } from '../core/sessions.js';
import { keepDaily } from './backups.js';
import { getState } from './store.js';

const EVERY = 30 * 6e4, FIRST = 8000;
let last = null;
export async function backUpDay(now = Date.now()) {
  const s = getState();
  if (s === last || !(s.sessions.some(x => !x.demo) || s.todos.length)) return;
  await keepDaily(todayKey(s, now), JSON.stringify(toBackup(s, now)), now);
  last = s;
}
export function initDailyBackup() {
  const run = () => backUpDay().catch(error => console.warn('No automatic copy', error));
  setTimeout(run, FIRST);
  setInterval(run, EVERY);
  document.addEventListener('visibilitychange', () => { if (document.hidden) run(); });
}
