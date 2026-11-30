import { html } from '../lib/html.js';
import { SOUNDS } from '../services/tones.js';
import { addCustomSound, deleteCustomSound, withoutSound } from '../services/customSounds.js';
import { decodeSound, playSound, stopPreview } from '../services/sound.js';
import { update } from '../services/store.js';
import { onAct, onChange } from '../ui/actions.js';
import { btn, iconBtn, seg } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { closeSheet, drawSheet, openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

export const VOLUMES = [[.25, '25%'], [.5, '50%'], [.8, '80%'], [1, '100%']];
let picker = null;
const row = (x, custom) => html`<div class="li snd ${picker.current === x.id ? 'on' : ''}" data-key="${x.id}">${iconBtn('snd-play', 'play', `Preview ${x.name}`, { data: { id: x.id } })}<button type="button" class="snd-pick" data-act="snd-pick" data-id="${x.id}" aria-pressed="${picker.current === x.id ? 'true' : 'false'}"><span>${x.name}</span>${picker.current === x.id ? icon('check') : ''}</button>${custom ? iconBtn('snd-del', 'trash', `Delete ${x.name}`, { data: { id: x.id } }) : ''}</div>`;
export function openSoundPicker({ title, current, onPick, back }) {
  picker = { current, onPick, back };
  openSheet({
    title,
    onClose: stopPreview,
    view: s => html`<div class="list">${SOUNDS.filter(x => x.id !== 'blip').map(x => row(x))}</div><h3 class="list-h">My sounds</h3><div class="list">${s.settings.customSounds.length ? s.settings.customSounds.map(x => row(x, true)) : html`<p class="note">No files added yet.</p>`}</div>
      ${btn('snd-add', 'Add sound file', { ic: 'plus', cls: 'sm' })}<input type="file" id="sndFile" accept="audio/*" hidden data-change="snd-file"><p class="note">MP3, M4A or WAV up to 6 MB. Files stay on this device.</p>
      <h3 class="list-h">Volume</h3>${seg('set', VOLUMES, s.settings.sounds.volume, { data: { path: 'settings.sounds.volume' }, label: 'Volume' })}`
  });
}
function choose(id) {
  const { onPick, back } = picker;
  onPick(id);
  closeSheet();
  back?.();
}
onChange({
  'snd-file': async file => {
    if (!file) return;
    try {
      const sound = await addCustomSound(file, decodeSound);
      update(s => ({ ...s, settings: { ...s.settings, customSounds: [...s.settings.customSounds, sound] } }));
      choose(sound.id);
      toast(`Added ${sound.name}`);
    } catch (error) { toast(error.message || 'Could not save that file', { ms: 4000 }); }
  }
});
onAct({
  'snd-play': ({ id }) => { stopPreview(); playSound(id); },
  'snd-pick': ({ id }) => choose(id),
  'snd-add': () => document.getElementById('sndFile')?.click(),
  'snd-del': async ({ id }) => {
    try { await deleteCustomSound(id); } catch (error) { console.warn(error); toast('Could not delete that file'); return; }
    if (picker.current === id) picker = { ...picker, current: 'chime' };
    update(s => withoutSound(s, id));
    drawSheet();
  }
});
