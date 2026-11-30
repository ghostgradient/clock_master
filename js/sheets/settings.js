import { html } from '../lib/html.js';
import { MIN, hm, pad } from '../lib/time.js';
import { toBackup } from '../core/backup.js';
import { withoutCredentials } from '../core/saved.js';
import { THEMES, isChat, isToken } from '../core/state.js';
import { todayKey } from '../core/sessions.js';
import { eraseCopies } from '../services/backups.js';
import { eraseCustomSounds } from '../services/customSounds.js';
import { isIOS, isIPad, isIPhone } from '../services/haptics.js';
import { soundName, tapSoundsOn } from '../services/sound.js';
import { checkToken, findChat, sendReport, sendText, telegramReady } from '../services/telegram.js';
import { dailyReport } from '../services/report.js';
import { eraseAll, getState, releaseUnreadable, unreadableCopies, update } from '../services/store.js';
import { exportFile, isStandalone } from '../services/system.js';
import { onAct, onChange } from '../ui/actions.js';
import { btn, seg, stepper, toggle } from '../ui/components.js';
import { confirmSheet, drawSheet, openSheet } from '../ui/sheet.js';
import { setTheme } from '../ui/theme.js';
import { toast } from '../ui/toast.js';
import { confirmRestore } from './restore.js';
import { VOLUMES, openSoundPicker } from './sounds.js';

const GLASS = [[.2, 'Clear'], [.42, 'Glass'], [.62, 'Frosted'], [.85, 'Solid']], LIMITS = [[0, 'Off'], [3, '3h'], [6, '6h'], [12, '12h']];
const SOUND_TITLES = { timer: 'Timer', alarm: 'Alarm', pomo: 'Focus cycle' };
let preview = false, busy = false;
const path = p => ({ data: { path: p } });
const row = (label, control, small) => html`<div class="li"><span class="lt">${label}${small ? html`<small>${small}</small>` : ''}</span>${control}</div>`;
const block = (title, body, note) => html`<h3 class="list-h">${title}</h3><div class="list">${body}</div>${note ? html`<p class="note">${note}</p>` : ''}`;

function install() {
  if (isStandalone()) return '';
  return html`<div class="banner col"><b>Put it on your Home Screen</b><span>${isIOS() ? 'In Safari tap Share, then “Add to Home Screen”. Drag the icon into the dock. It opens full screen and works offline.' : 'Use your browser’s install button, or on iPhone and iPad open this page in Safari and choose Share → Add to Home Screen.'}</span></div>`;
}
const themeRow = (st, list) => html`<div class="themes">${list.map(t => html`<button type="button" class="theme-card ${st.theme === t.id ? 'on' : ''}" data-act="theme-set" data-id="${t.id}" aria-pressed="${st.theme === t.id ? 'true' : 'false'}"><span class="pv pv-${t.id}"><i></i></span>${t.name}</button>`)}</div>`;
function appearance(st) {
  return html`<h3 class="list-h">Dark</h3>${themeRow(st, THEMES.filter(t => t.flat))}<h3 class="list-h">Liquid Glass</h3>${themeRow(st, THEMES.filter(t => !t.flat))}<div class="list">${THEMES.find(t => t.id === st.theme).flat ? '' : html`<div class="li col"><span class="lt">Glass</span>${seg('set', GLASS, GLASS.map(g => g[0]).reduce((a, b) => Math.abs(b - st.ga) < Math.abs(a - st.ga) ? b : a), { ...path('settings.ga'), label: 'Glass' })}</div>`}${toggle('stSwipe', st.swipe, 'Swipe between tabs', path('settings.swipe'))}</div>`;
}
function touch(st) {
  const note = isIPad() ? 'iPad has no haptic motor, so nothing can vibrate. Tap sounds stand in for it.' : isIPhone() ? 'Haptics play on taps and while your finger moves the time wheel, the slider, the stopwatch face or the dock. They follow Settings → Sounds & Haptics → System Haptics. Apple does not allow them after your finger lifts or for ringing alarms in web apps.' : '';
  return block('Touch', html`${isIPad() ? '' : toggle('stHaptics', st.haptics, 'Haptics', path('settings.haptics'))}${toggle('stTap', tapSoundsOn(), 'Tap sounds', path('settings.tapSounds'))}${toggle('stWheel', st.wheelClicks, 'Time wheel clicks', path('settings.wheelClicks'))}`, note);
}
function day(st) {
  const notif = 'Notification' in window ? Notification.permission : 'unsupported';
  return block('Your day', html`${row('Day starts at', stepper('settings.dayStart', st.dayStart, `${pad(st.dayStart)}:00`, { max: 12, label: 'Day starts at' }), 'Late work counts for the day before')}${row('Daily goal', stepper('settings.goalMin', st.goalMin, st.goalMin ? hm(st.goalMin * MIN) : 'None', { step: 15, max: 960, label: 'Daily goal' }))}<div class="li col"><span class="lt">Stop a forgotten session after</span>${seg('set', LIMITS, st.maxSessionH, { ...path('settings.maxSessionH'), label: 'Session limit' })}</div>${row('Notifications', notif === 'default' ? btn('notif', 'Allow', { cls: 'sm' }) : html`<span class="dim">${{ granted: 'On', denied: 'Blocked' }[notif] || 'Needs Home Screen install'}</span>`)}`);
}
function sounds(st) {
  const x = st.sounds;
  return block('Sounds', html`${toggle('sndOn', x.on, 'Sound', path('settings.sounds.on'))}${Object.entries(SOUND_TITLES).map(([k, t]) => row(t, btn('settings-sound', soundName(x[k]), { ic: 'music', cls: 'sm', data: { kind: k } })))}<div class="li col"><span class="lt">Volume</span>${seg('set', VOLUMES, x.volume, { ...path('settings.sounds.volume'), label: 'Volume' })}</div>${toggle('sndRep', x.repeat, 'Ring until stopped', path('settings.sounds.repeat'))}${isIOS() ? '' : toggle('sndVib', x.vibrate, 'Vibrate when ringing', path('settings.sounds.vibrate'))}`);
}
function telegram(s) {
  const t = s.settings.tg, ready = telegramReady(s), b = (act, label, opt) => btn(act, label, { cls: 'sm', disabled: busy, ...opt });
  return html`${block('Telegram daily report', html`<div class="li col"><label class="lt" for="tgTok">Bot token<small>From @BotFather. Stored only on this device.</small></label><div class="add-row"><input class="inp" id="tgTok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" data-change="tg-field" data-field="token" value="${t.token}" placeholder="123456789:AA…">${b('tg-check', 'Check')}</div></div>
    <div class="li col"><label class="lt" for="tgChat">Chat ID${t.bot ? html`<small>@${t.bot}${t.chatName ? ` → ${t.chatName}` : ''}</small>` : ''}</label><div class="add-row"><input class="inp" id="tgChat" autocomplete="off" autocapitalize="off" data-change="tg-field" data-field="chat" value="${t.chat}" placeholder="e.g. 123456789">${b('tg-find', 'Find')}</div></div>
    ${ready ? html`${toggle('tgAuto', t.auto, 'Send automatically', { ...path('settings.tg.auto'), small: 'While the app is open' })}${row('Send at', html`<input class="inp num short" type="time" id="tgTime" data-change="tg-field" data-field="time" value="${t.time}" aria-label="Send at">`)}${toggle('tgCatch', t.catchup, 'Catch up missed days', { ...path('settings.tg.catchup'), small: 'Up to 3 days back' })}${toggle('tgWeek', t.weekly, 'Week summary on Sunday', path('settings.tg.weekly'))}${toggle('tgPhoto', t.photo, 'Attach day image', path('settings.tg.photo'))}<div class="li wrapf">${b('tg-test', 'Test')}${b('send-report', 'Send today', { cls: 'sm pri' })}${b('send-week', 'Send week')}${b('tg-preview', preview ? 'Hide' : 'Preview')}</div>` : ''}`, 'Open your bot in Telegram and press Start, paste the token, then tap Find. If the bot already runs on a server, paste your ID from @userinfobot instead.')}${preview && ready ? html`<pre class="tg-prev">${dailyReport(s, todayKey(s)).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '’').replace(/&amp;/g, '&')}</pre>` : ''}`;
}
function data(s) {
  return block('Data', html`${row('Backup', html`<span class="row">${btn('export', 'Export', { cls: 'sm' })}${btn('import', 'Import', { cls: 'sm' })}</span><input type="file" id="importFile" accept="application/json,.json" hidden data-change="import-file">`, `${s.sessions.length} sessions · ${s.todos.length} tasks`)}${unreadableCopies().length ? row('Unreadable data', btn('export-unreadable', 'Export copy', { cls: 'sm' }), 'A copy of saved data that could not be opened') : ''}${row('Automatic copies', btn('copies-open', 'Show', { cls: 'sm' }), 'One a day, last 7 days')}${row('Demo data', s.sessions.some(x => x.demo) ? btn('demo-clear', 'Clear', { cls: 'sm' }) : btn('demo-load', 'Load', { cls: 'sm' }))}${row('Erase everything', btn('erase', 'Erase', { cls: 'sm bad', buzz: 'warning' }))}`, 'Everything stays on this device. No accounts, no analytics, no third-party scripts. The only outside connection is Telegram, if you set it up. Backups and copies do not include your own sound files or Telegram details.');
}
export function openSettings() {
  preview = false;
  openSheet({ title: 'Settings', view: s => html`${install()}${appearance(s.settings)}${touch(s.settings)}${day(s.settings)}${sounds(s.settings)}${telegram(s)}${data(s)}<p class="note">Keyboard: 1–5 tabs · F focus · T theme · Space, L, R stopwatch.</p>` });
}
/* ── telegram actions ── */
const setTg = change => update(s => ({ ...s, settings: { ...s.settings, tg: { ...s.settings.tg, ...change } } }));
async function guarded(work) {
  if (busy) return;
  busy = true;
  drawSheet();
  try { toast(await work(getState().settings.tg), { ms: 4200 }); }
  catch (error) { toast(error.message, { ms: 4800 }); }
  finally { busy = false; drawSheet(); }
}
function readFields() {
  const value = id => document.getElementById(id)?.value.trim();
  const token = value('tgTok'), chat = value('tgChat'), t = getState().settings.tg;
  if (token === undefined || (token === t.token && chat === t.chat)) return;
  setTg({ token, chat, since: todayKey(getState()), ...(token === t.token ? {} : { bot: '' }), ...(chat === t.chat ? {} : { chatName: '' }) });
}
function needToken() { readFields(); if (!isToken(getState().settings.tg.token)) throw new Error('Paste the full bot token first'); }
async function send(job) { readFields(); const r = await sendReport(job); if (!r.ok) throw new Error(r.message); return r.message; }
onChange({
  'tg-field': (value, { field }) => { if (field === 'time') { if (value) setTg({ time: value }); } else readFields(); },
  'import-file': async file => {
    if (!file) return;
    try { confirmRestore(await file.text(), openSettings); }
    catch (error) { toast(error instanceof SyntaxError ? 'That file is not a backup' : error.message, { ms: 4000 }); }
  }
});
export async function exportUnreadable() {
  const raw = unreadableCopies().at(-1);
  if (raw === undefined || !await exportFile(`clock-of-master-unreadable-${todayKey(getState())}.json`, withoutCredentials(raw))) return;
  releaseUnreadable();
  toast('Copy exported without your Telegram details');
}
export async function exportBackup() {
  const s = getState(), done = await exportFile(`clock-of-master-${todayKey(s)}.json`, JSON.stringify(toBackup(s, Date.now()), null, 1));
  if (!done) return;
  update(x => ({ ...x, settings: { ...x.settings, lastBackup: Date.now() } }));
  toast('Backup exported without your Telegram details');
}
onAct({
  'settings-open': openSettings,
  'theme-set': ({ id }, point) => setTheme(id, point),
  'settings-sound': ({ kind }) => openSoundPicker({ title: `${SOUND_TITLES[kind]} sound`, current: getState().settings.sounds[kind], back: openSettings, onPick: id => update(s => ({ ...s, settings: { ...s.settings, sounds: { ...s.settings.sounds, [kind]: id } } })) }),
  notif: async () => { const p = await Notification.requestPermission(); toast(p === 'granted' ? 'Notifications are on' : 'Notifications are off'); drawSheet(); },
  'tg-check': () => guarded(async () => { needToken(); const bot = await checkToken(getState().settings.tg.token); setTg({ bot }); return `Token works: @${bot}`; }),
  'tg-find': () => guarded(async () => {
    needToken();
    const chat = await findChat(getState().settings.tg.token).catch(error => { throw /webhook|conflict/i.test(error.message) ? new Error('Your bot runs elsewhere. Paste your ID from @userinfobot') : error; });
    if (!chat) return 'No messages yet. Send /start to your bot, then try again';
    setTg({ chat: chat.id, chatName: chat.name, since: todayKey(getState()) });
    return `Found ${chat.name}`;
  }),
  'tg-test': () => guarded(async () => { readFields(); const t = getState().settings.tg; if (!isChat(t.chat)) throw new Error('Add a chat ID first'); await sendText(t, `✅ Clock of Master is connected. Reports arrive at ${t.time}.`); return 'Test message sent'; }),
  'tg-preview': () => { preview = !preview; drawSheet(); },
  'send-report': () => guarded(() => send({ kind: 'day', key: todayKey(getState()), late: false })),
  'send-week': () => guarded(() => send({ kind: 'week', key: todayKey(getState()) })),
  export: () => exportBackup().catch(error => toast(`Export failed: ${error.message}`)),
  'export-unreadable': () => exportUnreadable().catch(error => toast(`Export failed: ${error.message}`)),
  import: () => document.getElementById('importFile')?.click(),
  erase: () => confirmSheet({ title: 'Erase everything?', body: 'All sessions, tasks, timers, sounds, settings and automatic copies on this device are deleted. Export a backup first if you want to keep them.', ok: 'Erase', danger: true, back: openSettings, run: async () => { eraseAll(); await Promise.all([eraseCustomSounds(), eraseCopies()]); location.reload(); } })
});
