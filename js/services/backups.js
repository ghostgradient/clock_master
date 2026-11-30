/* Copies of the data kept on this device only, as backup files without Telegram details */
import { uid } from '../core/state.js';
import { idbStore } from './idb.js';

const KEEP = 3, db = idbStore('clockOfMaster.backups', 'copies');
export const listCopies = async () => (await db.run('readonly', store => store.getAll())).sort((a, b) => b.at - a.at);
/* Keeps the newest `keep` copies made for the same reason */
export async function keepCopy(reason, text, at, keep = KEEP) {
  const copy = { id: uid(), reason, text, at };
  await db.run('readwrite', store => store.put(copy));
  const old = (await listCopies()).filter(c => c.reason === reason).slice(keep);
  for (const { id } of old) await db.run('readwrite', store => store.delete(id));
  return copy;
}
const DAYS = 7;
/* One copy per day, replaced as the day goes on; the last seven days are kept */
export async function keepDaily(key, text, at) {
  await db.run('readwrite', store => store.put({ id: `daily-${key}`, reason: 'daily', text, at }));
  for (const { id } of (await listCopies()).filter(c => c.reason === 'daily').slice(DAYS)) await db.run('readwrite', store => store.delete(id));
}
export const eraseCopies = () => db.erase();
