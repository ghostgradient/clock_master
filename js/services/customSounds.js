/* User-supplied sound files, kept in IndexedDB on this device only */
import { uid } from '../core/state.js';
import { idbStore } from './idb.js';

const MAX_BYTES = 6e6, db = idbStore('clockOfMaster.sounds', 'files');

export async function customBytes(id) {
  const record = await db.run('readonly', store => store.get(id));
  return record?.blob ? record.blob.arrayBuffer() : null;
}
/* `decode` must succeed, so a file that cannot be played is refused now and not when it should ring */
export async function addCustomSound(file, decode) {
  if (file.size > MAX_BYTES) throw new Error('That file is too big (max 6 MB)');
  if (file.type && !file.type.startsWith('audio/')) throw new Error('That is not an audio file');
  try { await decode(await file.arrayBuffer()); } catch (error) { console.warn(error); throw new Error('That file can’t be played here'); }
  const sound = { id: `custom:${uid()}`, name: file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Sound' };
  await db.run('readwrite', store => store.put({ ...sound, blob: file }));
  return sound;
}
export async function deleteCustomSound(id) {
  await db.run('readwrite', store => store.delete(id));
}
export const eraseCustomSounds = () => db.erase();
/* Replace every use of a deleted sound */
export function withoutSound(s, id) {
  const { sounds, customSounds } = s.settings, swap = v => v === id ? 'chime' : v, blank = x => x.sound === id ? { ...x, sound: '' } : x;
  return { ...s, timers: s.timers.map(blank), alarms: s.alarms.map(blank), settings: { ...s.settings, customSounds: customSounds.filter(c => c.id !== id), sounds: { ...sounds, timer: swap(sounds.timer), alarm: swap(sounds.alarm), pomo: swap(sounds.pomo) } } };
}
