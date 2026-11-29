/* User-supplied sound files, kept in IndexedDB on this device only */
import { uid } from '../core/state.js';
import { idbStore } from './idb.js';

const MAX_BYTES = 6e6, db = idbStore('clockOfMaster.sounds', 'files');
const urls = new Map();

export async function customURL(id) {
  if (!urls.has(id)) {
    const record = await db.run('readonly', store => store.get(id));
    if (!record?.blob) return null;
    urls.set(id, URL.createObjectURL(record.blob));
  }
  return urls.get(id);
}
export async function addCustomSound(file) {
  if (file.size > MAX_BYTES) throw new Error('That file is too big (max 6 MB)');
  if (file.type && !file.type.startsWith('audio/')) throw new Error('That is not an audio file');
  const sound = { id: `custom:${uid()}`, name: file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Sound' };
  await db.run('readwrite', store => store.put({ ...sound, blob: file }));
  return sound;
}
export async function deleteCustomSound(id) {
  await db.run('readwrite', store => store.delete(id));
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
}
export const eraseCustomSounds = () => db.erase();
/* Replace every use of a deleted sound */
export function withoutSound(s, id) {
  const { sounds, customSounds } = s.settings, swap = v => v === id ? 'chime' : v, blank = x => x.sound === id ? { ...x, sound: '' } : x;
  return { ...s, timers: s.timers.map(blank), alarms: s.alarms.map(blank), settings: { ...s.settings, customSounds: customSounds.filter(c => c.id !== id), sounds: { ...sounds, timer: swap(sounds.timer), alarm: swap(sounds.alarm), pomo: swap(sounds.pomo) } } };
}
