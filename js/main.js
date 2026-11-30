import { $, getIn, setIn } from './lib/dom.js';
import { DAY, clamp, clockHM, durLabel, fmtKey, keyOf } from './lib/time.js';
import { nameOf, noteTime, stopForgotten } from './core/sessions.js';
import { advanceCycle, armAlarms, dueAlarms, finishTimers, forgetRing, openRings, snoozeAlarm, swAction, timerAction } from './core/timers.js';
import { flush, getState, keepSaving, load, setSaveHandlers, subscribe, sync, update, watchOtherTabs } from './services/store.js';
import { initDailyBackup } from './services/dailyBackup.js';
import { initHaptics } from './services/haptics.js';
import { BUSY, inOneWindow } from './services/oneWindow.js';
import { playSound, unlockAudio } from './services/sound.js';
import { initSystem, notify } from './services/system.js';
import { autoReport } from './services/telegram.js';
import { initActions, onAct, onChange } from './ui/actions.js';
import { initDock } from './ui/dock.js';
import { closeFocus, drawFocus, focusOpen, initFocus, openFocus } from './ui/focus.js';
import { dismissRing, initRing, ring, ringing } from './ui/ring.js';
import { closeSheet, initSheet, sheetOpen } from './ui/sheet.js';
import { TABS, currentTab, initShell, refresh, renderChrome, renderView, showTab } from './ui/shell.js';
import { initSwipe } from './ui/swipe.js';
import { applyAppearance, cycleTheme } from './ui/theme.js';
import { initTips } from './ui/tips.js';
import { clearSticky, hasSticky, toast, toastWhenQuiet } from './ui/toast.js';
import { clockView } from './views/clock.js';
import { planView } from './views/plan.js';
import { statsView } from './views/stats.js';
import { timerView } from './views/timer.js';
import { todayView } from './views/today.js';
import './sheets/copies.js';
import './sheets/lists.js';
import './sheets/session.js';
import { exportBackup, exportUnreadable } from './sheets/settings.js';

const VIEWS = { today: todayView, timer: timerView, clock: clockView, plan: planView, stats: statsView };
const TICK = 250, REPORT_EVERY = 60e3, BACKUP_EVERY = 21 * DAY, BACKUP_MIN = 40;
const TURN = 500, HIDDEN_WAIT = 1500, GIVE_UP = 3000;
let lastSecond = 0, lastMinute = 0, lastReport = 0, queued = false, alerting = false, refusedAt = 0;

/* ── generic setters used by toggles, segments and steppers ── */
function setPath(path, value) {
  const [root, index, field] = path.split('.');
  if (root === 'subjects') { update(s => ({ ...s, subjects: s.subjects.map((x, i) => i === Number(index) ? { ...x, [field]: value } : x) })); return; }
  update(s => setIn(s, path, value));
}
onAct({
  set: ({ path, value }) => setPath(path, JSON.parse(value)),
  step: ({ path, dir, step, min, max }) => {
    const size = Number(step), value = getIn(getState(), path), snapped = Number(dir) > 0 ? Math.floor(value / size) * size + size : Math.ceil(value / size) * size - size;
    setPath(path, clamp(snapped, Number(min), Number(max)));
  }
});
onChange({ 'toggle-path': (value, { path }) => setPath(path, value) });

/* ── time-driven work ── */
function ringTimer(t) {
  ring({ key: `timer:${t.id}`, alive: s => s.timers.some(x => x.id === t.id && x.state === 'done'), icon: 'timer', title: t.label || 'Timer', big: durLabel(t.dur), body: `${t.label || durLabel(t.dur)} finished`, sound: t.sound || getState().settings.sounds.timer, actions: [{ label: 'Stop', cls: 'pri', run: () => update(s => timerAction(s, t.id, 'cancel', Date.now())) }, { label: 'Repeat', run: () => update(s => timerAction(s, t.id, 'repeat', Date.now())) }] });
}
function ringAlarm(a) {
  ring({ key: `alarm:${a.id}`, alive: s => s.alarms.some(x => x.id === a.id && x.rang), icon: 'bell', title: a.label || 'Alarm', big: a.time, body: a.label || a.time, sound: a.sound || getState().settings.sounds.alarm, actions: [{ label: 'Stop', cls: 'pri', run: () => update(s => forgetRing(s, a.id)) }, { label: 'Snooze 9 min', run: () => update(s => snoozeAlarm(s, a.id, Date.now())) }] });
}
/* For alerts whose time is long past: ringing now would only confuse */
const whenText = t => { const key = keyOf(t, 0), hm = clockHM(t); return key === keyOf(Date.now(), 0) ? hm : `${fmtKey(key, { weekday: 'short' })} ${hm}`; };
function tellMissed(items) {
  items.forEach(x => toast(x.text, { ms: 0, label: 'OK', key: `missed:${x.text}` }));
}
const missedAlarm = x => ({ text: `Missed ${x.label === 'Alarm' ? 'alarm' : `alarm “${x.label}”`}, ${whenText(x.at)}` });
const lateTimer = t => ({ text: `${t.label || `${durLabel(t.dur)} timer`} finished ${whenText(t.endAt)}` });
/* What rang and was not answered before the app was closed or reloaded */
function ringAgain() {
  const open = openRings(getState(), Date.now());
  update(() => open.state);
  open.timers.forEach(ringTimer);
  open.alarms.forEach(ringAlarm);
  tellMissed(open.missed.map(missedAlarm));
}
function cycleEvent(event) {
  const { pomo, settings } = getState();
  if (event === 'expired') { toast('Focus cycle ended while the app was asleep', { ms: 5000 }); return; }
  const title = event === 'work' ? 'Back to focus' : 'Break time', minutes = event === 'work' ? pomo.work : pomo.phase === 'long' ? pomo.long : pomo.short;
  playSound(settings.sounds.pomo);
  notify(title, `${minutes} min`);
  toast(`${title}: ${minutes} min`);
}
function advance(now) {
  const timers = finishTimers(getState(), now);
  if (timers.state !== getState()) { update(() => timers.state); timers.done.filter(t => !timers.late.includes(t)).forEach(ringTimer); tellMissed(timers.late.map(lateTimer)); }
  const cycle = advanceCycle(getState(), now);
  if (cycle.event) { update(() => cycle.state); cycleEvent(cycle.event); }
  const alarms = dueAlarms(getState(), now);
  if (alarms.state !== getState()) { update(() => alarms.state); alarms.ring.forEach(ringAlarm); tellMissed(alarms.missed.map(missedAlarm)); }
  const before = getState(), kept = stopForgotten(before, now);
  if (kept !== before) {
    update(() => kept);
    const name = nameOf(before, before.running.sid);
    notify('Session stopped', `${name} ran for ${before.settings.maxSessionH} hours`);
    toast(`${name} ran ${before.settings.maxSessionH}h, so it was stopped. Adjust it in Plan → Planner.`, { ms: 6000 });
  }
}
function isDue(now) {
  const s = getState();
  return finishTimers(s, now).state !== s || !!advanceCycle(s, now).event || dueAlarms(s, now).state !== s || stopForgotten(s, now) !== s;
}
/* One window acts on what is due and saves it; the others hear of it through storage. A hidden window lets a visible
   one go first, and a window that keeps being refused acts anyway, so nothing stays silent. */
async function alertOnce(now) {
  if (!isDue(now - (document.hidden ? HIDDEN_WAIT : 0))) { refusedAt = 0; return; }
  const act = () => { sync(); advance(Date.now()); flush(); };
  alerting = true;
  try {
    const result = await inOneWindow('alerts', act, TURN);
    if (result !== BUSY) refusedAt = 0;
    else if (!refusedAt) refusedAt = now;
    else if (Math.abs(now - refusedAt) > GIVE_UP) act();
  } catch (error) { console.error(error); act(); }
  finally { alerting = false; }
}
async function maybeReport(now) {
  if (now - lastReport < REPORT_EVERY) return;
  lastReport = now;
  const result = await autoReport();
  if (result) toast(result.message, { ms: 4200 });
}
function tick() {
  const now = Date.now();
  if (!alerting) alertOnce(now).catch(error => console.error(error));
  try {
    maybeReport(now).catch(error => console.error(error));
    update(s => noteTime(s, now));
    if (document.hidden) return;
    const second = Math.floor(now / 1000), minute = Math.floor(now / 60e3), newMinute = minute !== lastMinute;
    if (second !== lastSecond) {
      renderChrome();
      drawFocus();
      if (newMinute || VIEWS[currentTab()].needsTick?.(getState())) renderView();
    }
    lastSecond = second;
    lastMinute = minute;
  } catch (error) { console.error(error); }
}
function scheduleRefresh() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; applyAppearance(); refresh(); });
}
/* ── keyboard ── */
function onKey(e) {
  if (e.key === 'Escape') {
    if (ringing()) dismissRing();
    else if (sheetOpen()) closeSheet();
    else if (focusOpen()) closeFocus();
    return;
  }
  if (e.target.matches('input,textarea') || e.metaKey || e.ctrlKey || e.altKey || sheetOpen() || ringing()) return;
  const key = e.key.toLowerCase(), tab = TABS[Number(e.key) - 1];
  if (key === 'f') { if (focusOpen()) closeFocus(); else openFocus(); return; }
  if (focusOpen()) return;
  if (tab) { showTab(tab[0]); return; }
  if (key === 't') { toast(cycleTheme()); return; }
  const { settings, sw } = getState(), move = { ' ': sw.state === 'run' ? 'stop' : 'start', l: 'lap', r: sw.state === 'pause' ? 'reset' : '' }[key];
  if (move && currentTab() === 'timer' && settings.timerMode === 'stopwatch' && !(key === ' ' && e.target.closest('button'))) { e.preventDefault(); update(s => swAction(s, move, Date.now())); }
}
/* ── boot ── */
function nudges() {
  const { settings, sessions } = getState();
  if (!settings.hintSwipe && 'ontouchstart' in window) {
    toastWhenQuiet('Tip: swipe left or right to change tabs', { ms: 4200, onShow: () => update(s => setIn(s, 'settings.hintSwipe', 1)) }, 2200);
  }
  if (sessions.filter(x => !x.demo).length > BACKUP_MIN && Date.now() - Math.max(settings.lastBackup, settings.installed) > BACKUP_EVERY)
    toastWhenQuiet('It has been a while since your last backup', { ms: 8000, label: 'Export', run: exportBackup }, 6000);
}
function unsaved() {
  if (!hasSticky('save')) toast('Changes are not saved: storage is full or blocked. Export a backup.', { ms: 0, key: 'save', label: 'Export', run: () => exportBackup().catch(error => console.error(error)), stay: true });
}
function warn(problem) {
  if (problem === 'blocked') unsaved();
  if (problem === 'unreadable') toast('Some saved data could not be read. A copy was kept.', { ms: 0, label: 'Export copy', run: exportUnreadable });
  if (problem === 'uncopied') toast('Saved data could not be read and there is no room for a copy. Nothing is saved until you export it.', { ms: 0, label: 'Export copy', run: exportUnreadable });
}
function boot() {
  const problem = load();
  update(s => armAlarms(s.settings.installed ? s : setIn(s, 'settings.installed', Date.now()), Date.now()));
  setSaveHandlers({ failed: unsaved, saved: () => clearSticky('save'), erased: () => location.reload() });
  keepSaving();
  applyAppearance();
  initShell(VIEWS);
  initActions();
  initSheet();
  initFocus();
  initRing();
  initTips();
  initSwipe();
  initDock();
  initHaptics();
  subscribe(scheduleRefresh);
  watchOtherTabs();
  initDailyBackup();
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else { lastSecond = 0; tick(); refresh(); } });
  addEventListener('pagehide', flush);
  addEventListener('online', () => { lastReport = 0; });
  initSystem(run => toast('An update is ready', { ms: 0, label: 'Reload', run: () => { flush(); run(); } }));
  showTab(getState().settings.tab, { animate: false });
  renderChrome();
  $('#splash').remove();
  setInterval(tick, TICK);
  ringAgain();
  tick();
  nudges();
  warn(problem);
}
try { boot(); }
catch (error) {
  console.error(error);
  $('#splash').textContent = `Clock of Master could not start: ${error.message}`;
}
