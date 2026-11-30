/* Automatic copies: look, restore, export */
import { html } from '../lib/html.js';
import { clockHM, fmtKey, keyOf, plural } from '../lib/time.js';
import { backUpDay } from '../services/dailyBackup.js';
import { listCopies } from '../services/backups.js';
import { exportFile } from '../services/system.js';
import { onAct } from '../ui/actions.js';
import { btn } from '../ui/components.js';
import { openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { confirmRestore } from './restore.js';

const REASONS = { daily: 'Automatic', restore: 'Before a restore' };
let copies = [];
const count = text => { try { return plural(JSON.parse(text).sessions.length, 'session'); } catch { return 'unreadable'; } };
function show() {
  openSheet({
    title: 'Automatic copies',
    view: () => html`<p class="note">One copy a day for the last 7 days, and one before each restore. They stay on this device and are deleted if you erase everything or remove the app, so export a backup now and then.</p><div class="list">${copies.length ? copies.map(c => html`<div class="li" data-key="${c.id}"><span class="lt">${fmtKey(keyOf(c.at, 0))}, ${clockHM(c.at)}<small>${REASONS[c.reason] || 'Copy'} · ${c.count}</small></span><span class="row">${btn('copy-export', 'Export', { cls: 'sm', data: { id: c.id } })}${btn('copy-restore', 'Restore', { cls: 'sm', data: { id: c.id } })}</span></div>`) : html`<p class="note">None yet. The first one is made after you track something.</p>`}</div>`
  });
}
export async function openCopies() {
  try {
    await backUpDay();
    copies = (await listCopies()).map(c => ({ ...c, count: count(c.text) }));
    show();
  } catch (error) { console.warn(error); toast('Automatic copies are not available on this device', { ms: 4000 }); }
}
const find = id => copies.find(c => c.id === id);
onAct({
  'copies-open': openCopies,
  'copy-export': ({ id }) => exportFile(`clock-of-master-${keyOf(find(id).at, 0)}.json`, find(id).text).catch(error => toast(`Export failed: ${error.message}`)),
  'copy-restore': ({ id }) => { try { confirmRestore(find(id).text, openCopies); } catch (error) { console.warn(error); toast('That copy cannot be read', { ms: 4000 }); } }
});
