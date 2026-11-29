/* Restoring a backup: confirm, keep a safety copy, replace, offer Undo */
import { fromBackup, toBackup } from '../core/backup.js';
import { keepCopy } from '../services/backups.js';
import { getState, replace } from '../services/store.js';
import { confirmSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

const UNDO_MS = 15000, plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function swap(next, done, options) {
  try { replace(next); toast(done, options); }
  catch (error) { console.error(error); toast('There is no room for that backup on this device. Nothing was changed.', { ms: 6000 }); }
}
function put(next, before) {
  swap(next, 'Backup restored', { ms: UNDO_MS, label: 'Undo restore', run: () => swap(fromBackup(before, getState(), Date.now()).state, 'Your data is back') });
}
async function restore(next) {
  const now = Date.now(), before = JSON.stringify(toBackup(getState(), now));
  try { await keepCopy('restore', before, now); }
  catch (error) {
    console.warn('No safety copy', error);
    confirmSheet({ title: 'Restore without a copy?', body: 'A safety copy of the current data could not be kept on this device. Export a backup first if you may want it back.', ok: 'Restore anyway', danger: true, run: () => put(next, before) });
    return;
  }
  put(next, before);
}
export function confirmRestore(text, back) {
  const { state, kept, skipped } = fromBackup(text, getState(), Date.now());
  const lost = skipped ? `${plural(skipped, 'unreadable entry is', 'unreadable entries are')} skipped.` : 'Nothing is skipped.';
  confirmSheet({ title: 'Restore this backup?', body: `It replaces what is on this device with ${plural(state.sessions.length, 'session', 'sessions')} (${plural(kept, 'entry', 'entries')} in all) from the file. ${lost} A safety copy of your current data is kept first. Your Telegram setup stays.`, ok: 'Restore', back, run: () => restore(state) });
}
