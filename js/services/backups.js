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
export const eraseCopies = () => db.erase();
