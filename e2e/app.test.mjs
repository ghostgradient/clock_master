import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { serve } from '../tools/serve.mjs';
import { fakeTelegram, launchBrowsers, refusingProxy } from './harness.mjs';

const SHOTS = process.env.SHOTS, KEY = 'clockOfMaster.v1', H = 36e5;
const DEVICES = [
  { name: 'iphone', engine: 'webkit', viewport: { width: 393, height: 852 }, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1' },
  { name: 'iphone-se', engine: 'webkit', viewport: { width: 320, height: 568 } },
  { name: 'ipad', engine: 'webkit', viewport: { width: 1180, height: 820 } },
  { name: 'ipad-portrait', engine: 'webkit', viewport: { width: 820, height: 1180 } },
  { name: 'chrome-phone', engine: 'chromium', viewport: { width: 412, height: 915 } }
];
const TABS = ['today', 'timer', 'clock', 'plan', 'stats'];
let server, base, proxy, browsers;
before(async () => {
  server = await serve();
  base = `http://127.0.0.1:${server.address().port}/`;
  proxy = await refusingProxy();
  browsers = await launchBrowsers(proxy.options);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});
after(async () => { await Promise.all(Object.values(browsers).map(b => b.close())); server.close(); proxy.server.close(); assert.deepEqual(proxy.attempts.filter(a => !a.includes('.invalid')), [], 'no page tried to reach another host'); });

async function open(device, { state, ios = false, sw = false, theme, telegram = {} } = {}) {
  const context = await browsers[device.engine].newContext({ proxy: proxy.options, viewport: device.viewport, userAgent: device.ua, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: sw ? 'allow' : 'block' });
  await context.addInitScript(fakeTelegram, telegram);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(({ KEY, state, ios, theme }) => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      if (state) localStorage.setItem(KEY, JSON.stringify(state));
      if (theme) localStorage.setItem('clockOfMaster.look', theme);
    }
    if (ios) { const real = CSS.supports.bind(CSS); CSS.supports = (...a) => a[0] === '-webkit-touch-callout' || real(...a); }
  }, { KEY, state, ios, theme });
  await page.goto(base);
  await page.waitForSelector('.view.active .wrap');
  return { page, context, errors, stored: async () => { await page.waitForTimeout(350); return page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY); } };
}
/* Real coordinates: on iPhone the dock's drag cover takes the touch, not the tab button */
async function tab(page, id, how = 'mouse') {
  const b = await page.locator(`.tab[data-tab=${id}]`).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await (how === 'touch' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await page.waitForTimeout(330);
}
const settle = page => page.waitForTimeout(120);
/* Drags one wheel column by whole rows and lets it settle without a flick */
async function spin(page, unit, rows) {
  await page.locator('#wheel').evaluate(w => w.scrollIntoView({ block: 'center' }));
  const b = await page.locator(`.wcol[data-unit=${unit}]`).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2, dy = -(rows * 36 + Math.sign(rows) * 6);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + dy, { steps: 24 });
  await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(700);
}
const [PHONE] = DEVICES, IPAD = DEVICES[2], CHROME = DEVICES[4];

for (const engine of ['webkit', 'chromium']) test(`${engine}: no page or worker can reach another host`, async () => {
  const context = await browsers[engine].newContext({ proxy: proxy.options, serviceWorkers: 'block' }), page = await context.newPage(), host = `probe-${engine}.invalid`;
  await page.goto(`${base}nope`);
  assert.equal(await page.evaluate(() => fetch('/index.html').then(r => r.status)), 200, 'the local server is reachable');
  const before = proxy.attempts.length;
  for (const url of [`https://${host}/`, `http://${host}/`]) assert.equal(await page.evaluate(u => fetch(u, { mode: 'no-cors' }).then(() => 'reached', () => 'refused'), url), 'refused', url);
  assert.ok(proxy.attempts.slice(before).some(a => a.includes(host)), 'the request was stopped by the refusing proxy');
  const worker = await page.evaluate(u => new Promise(resolve => { const w = new Worker(URL.createObjectURL(new Blob([`fetch('${u}', { mode: 'no-cors' }).then(() => postMessage('reached'), () => postMessage('refused'))`]))); w.onmessage = e => resolve(e.data); }), `https://worker.${host}/`);
  assert.equal(worker, 'refused');
  await context.close();
});
for (const d of DEVICES) test(`${d.name}: every screen renders without errors or sideways overflow`, async () => {
  const { page, context, errors } = await open(d);
  await tab(page, 'stats');
  await page.click('[data-act=demo-load]');
  await tab(page, 'today');
  await page.click('[data-act=toggle-subject]');
  for (const id of TABS) {
    await tab(page, id);
    const modes = await page.$$eval('.view.active .view-seg button', bs => bs.length);
    for (let i = 0; i < Math.max(1, modes); i++) {
      if (modes) { await page.locator('.view.active .view-seg button').nth(i).click(); await settle(page); }
      const bad = await page.evaluate(() => {
        const v = document.querySelector('.view.active'), vw = innerWidth;
        return [v.scrollWidth > v.clientWidth ? 'view overflows' : '', ...[...v.querySelectorAll('.panel')].filter(p => p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX === 'visible' && [...p.querySelectorAll(':scope *:not(.chips *)')].some(e => e.getBoundingClientRect().right > vw + 1 && !e.closest('.chips,.wheel,[data-hx],svg'))).map(p => `panel overflow: ${p.innerText.slice(0, 30)}`)].filter(Boolean);
      });
      assert.deepEqual(bad, [], `${id}/${i}`);
      if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/${d.name}-${id}${modes ? i : ''}.png` }); }
    }
  }
  await page.click('#setBtn');
  await page.waitForTimeout(500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${d.name}-settings.png` });
  assert.deepEqual(errors, []);
  await context.close();
});

test('haptics: every button on iOS carries a native switch label, taps act exactly once, and targets are at least 38px', async () => {
  const { page, context, errors, stored } = await open(PHONE, { ios: true });
  const audit = () => page.evaluate(() => [...document.querySelectorAll('.view.active button, .topbar button, .tabbar button, .sheet-on .sheet button')].filter(b => !b.disabled && b.offsetParent).flatMap(b => {
    const h = b.querySelectorAll(':scope > [data-hx] > input[switch]').length, r = b.getBoundingClientRect(), name = b.getAttribute('aria-label') || b.innerText;
    return [h === 1 ? '' : `${name}: ${h} labels`, Math.min(r.width, r.height) < 38 && !b.matches('.bar') ? `${name}: ${Math.round(r.width)}x${Math.round(r.height)}` : ''].filter(Boolean);
  }));
  for (const id of TABS) {
    await tab(page, id);
    const n = await page.locator('.view.active .view-seg button').count();
    for (let i = 0; i < Math.max(1, n); i++) { if (n) await page.locator('.view.active .view-seg button').nth(i).click(); await settle(page); assert.deepEqual(await audit(), [], id); }
  }
  for (const act of ['settings-open', 'ddays-open']) { await page.click(`.topbar [data-act=${act}]`); await page.waitForTimeout(500); assert.deepEqual(await audit(), [], act); await page.click('[data-act=sheet-close].ibtn'); await page.waitForTimeout(350); }
  await tab(page, 'today');
  const toggled = await page.evaluate(() => { let n = 0; document.querySelectorAll('[data-hx] input').forEach(i => i.addEventListener('change', () => n++)); window.__n = () => n; return true; });
  assert.ok(toggled);
  await page.locator('[data-act=toggle-subject]').first().tap();
  await settle(page);
  assert.equal(await page.evaluate(() => window.__n()), 1, 'the tap reached the native switch once');
  assert.equal((await stored()).running.sid, 'deep', 'the action ran exactly once');
  await page.locator('#live .live-stop').tap();
  await settle(page);
  assert.equal((await stored()).running, null);
  await page.evaluate(() => document.querySelector('#setBtn').click());
  await page.waitForTimeout(450);
  await page.locator('#stHaptics').evaluate(e => e.click());
  await settle(page);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-hx]')).display), 'none');
  assert.deepEqual(errors, []);
  await context.close();
});

test('drag haptics: the iPhone switch covers each surface, flips once per detent and leaves taps working', async () => {
  const { page, context, errors, stored } = await open(PHONE, { ios: true });
  await tab(page, 'clock', 'touch');
  assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'clock', 'a dock tap reaches its tab through the cover');
  await tab(page, 'timer', 'touch');
  const run = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), wheel = document.querySelector('#wheel'), input = wheel.querySelector('.hx-drag input'), box = wheel.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2, sides = [];
    const fire = (type, dy) => {
      const t = { identifier: 7, clientX: x, clientY: y + dy }, up = type === 'touchend', e = new Event(type, { bubbles: true });
      Object.assign(e, { touches: up ? [] : [t], targetTouches: up ? [] : [t], changedTouches: [t] });
      const p = { touchstart: 'pointerdown', touchmove: 'pointermove', touchend: 'pointerup' }[type];
      input.dispatchEvent(new PointerEvent(p, { pointerId: 1, pointerType: 'touch', clientX: x, clientY: y + dy, bubbles: true }));
      input.dispatchEvent(e);
      sides.push(Math.sign(parseFloat(input.style.transform.slice(11)) || 0));
    };
    wheel.setPointerCapture = () => {};
    const top = document.elementFromPoint(x, y) === input, minute = () => Number(document.querySelector('.wcol[data-unit=m]').getAttribute('aria-valuenow'));
    fire('touchstart', 0);
    await wait(300);
    fire('touchmove', -1);
    const from = minute();
    for (let i = 1; i <= 4; i++) { fire('touchmove', -6 - i * 36); await wait(40); fire('touchmove', -6 - i * 36 - 1); await wait(40); }
    const moved = minute() - from;
    fire('touchend', -151);
    const hidden = input.style.display;
    await wait(400);
    return { top, sides: sides.filter((v, i) => v && v !== sides[i - 1]), moved, hidden, restored: input.style.display, wide: document.documentElement.scrollWidth <= innerWidth };
  });
  assert.deepEqual(run, { top: true, sides: [1, -1, 1, -1, 1], moved: 4, hidden: 'none', restored: '', wide: true });
  await page.click('[data-value=\'"stopwatch"\']'); await settle(page);
  assert.equal(await page.locator('.sw-face > .hx-drag input[switch]').count(), 1);
  await page.locator('[data-act=sw][data-move=start]').tap(); await settle(page);
  assert.equal((await stored()).sw.state, 'run');
  await page.evaluate(() => document.documentElement.classList.add('no-haptics'));
  await tab(page, 'today');
  assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'today', 'the dock works with haptics off');
  assert.deepEqual(errors, []);
  await context.close();
});
test('dock lens slides between tabs and the stopwatch face swipes, both with ticks', async () => {
  const { page, context, errors, stored } = await open(CHROME);
  await page.evaluate(() => { window.__buzz = 0; navigator.vibrate = () => { window.__buzz++; return true; }; });
  const centre = async sel => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 30 }); await page.waitForTimeout(60); };
  await drag(await centre('.tab[data-tab=today]'), await centre('.tab[data-tab=stats]'));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dock-sliding.png` });
  assert.equal(await page.locator('.tab.hot').getAttribute('data-tab'), 'stats');
  await page.mouse.up(); await settle(page);
  assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'stats');
  assert.equal(await page.locator('.tab.hot').count(), 0);
  assert.ok(await page.evaluate(() => window.__buzz) >= 1);
  await drag(await centre('.tab[data-tab=stats]'), await centre('.tab[data-tab=timer]')); await page.mouse.up(); await settle(page);
  assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'timer');
  await page.waitForTimeout(450); await page.locator('.tab[data-tab=plan]').focus(); await page.keyboard.press('Enter'); await settle(page);
  assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'plan', 'the keyboard works after a slide');
  await tab(page, 'clock'); assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'clock', 'a tap still works after a slide');
  await tab(page, 'timer');
  await page.click('[data-value=\'"stopwatch"\']'); await settle(page);
  const [x, y] = await centre('.sw-face');
  await drag([x, y], [x - 120, y]); await page.mouse.up(); await settle(page);
  assert.equal((await stored()).settings.swMode, 'analog');
  await drag([x, y], [x - 120, y]); await page.mouse.up(); await settle(page);
  assert.equal((await stored()).settings.swMode, 'analog', 'nothing past the last face');
  await drag([x, y], [x + 30, y]); await page.mouse.up(); await settle(page);
  assert.equal((await stored()).settings.swMode, 'analog', 'a short drag springs back');
  await drag([x, y], [x + 120, y]); await page.mouse.up(); await settle(page);
  assert.equal((await stored()).settings.swMode, 'digital');
  assert.deepEqual(errors, []);
  await context.close();
});
test('upgrade keeps all data written by the old version', async () => {
  const now = Date.now();
  const state = { v: 1, subjects: [{ id: 'cp', name: 'My subject', color: '#2f3aa8', kind: 'study', goal: 240 }, { id: 'b', name: 'Rest', color: '#e6ee9c', kind: 'break', goal: 0 }], sessions: [{ id: 's1', sid: 'cp', start: now - 3 * H, end: now - 2 * H }], todos: [{ id: 't1', day: '2026-01-01', text: 'old task', sid: '', done: false }], ddays: [{ id: 'd1', name: 'Exam', date: '2099-01-01' }], cities: ['Asia/Tokyo'], alarms: [{ id: 'a1', time: '07:00', label: 'x', days: [1], on: true, last: '', sound: 'radar' }], settings: { theme: 'graphite', look: 3, tab: 'todo', goalMin: 300, sound: true, tg: { token: 'abc', chat: '5' } } };
  const { page, context, errors, stored } = await open(PHONE, { state });
  assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'plan');
  const s = await stored();
  assert.deepEqual([s.sessions.length, s.subjects[0].name, s.todos.length, s.ddays[0].name, s.cities[0], s.alarms[0].time, s.settings.theme, s.settings.goalMin, s.settings.tg.token], [1, 'My subject', 1, 'Exam', 'Asia/Tokyo', '07:00', 'graphite', 300, 'abc']);
  assert.ok(s.alarms[0].since > 0);
  assert.deepEqual(errors, []);
  await context.close();
});
const copies = page => page.evaluate(k => Object.keys(localStorage).filter(x => x.startsWith(`${k}.corrupt.`)).sort().map(x => localStorage.getItem(x)), KEY);
const reloadWith = async (page, raw) => { await page.evaluate(([k, v]) => { window.dispatchEvent(new Event('pagehide')); localStorage.setItem(k, v); }, [KEY, raw]); await page.reload(); await page.waitForSelector('.view.active .wrap'); };
test('unreadable storage is kept aside, announced and can be exported without credentials', async () => {
  const { page, context, errors, stored } = await open(PHONE), raws = ['{broken', 'null', '{"sessions":{},"settings":{"tg":{"token":"123:SECRET"}}}', '{"sessions":[{"id":"x"}]}'];
  for (const raw of raws) {
    await reloadWith(page, raw);
    assert.equal((await copies(page)).at(-1), raw);
    assert.match(await page.textContent('#toast.on'), /could not be read.*Export copy/);
  }
  assert.deepEqual(await copies(page), raws.slice(1), 'the three newest copies stay');
  await page.waitForTimeout(6500);
  assert.match(await page.textContent('#toast.on'), /could not be read/, 'the message stays');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=toast-run]')]);
  const { readFileSync } = await import('node:fs');
  assert.equal(readFileSync(await download.path(), 'utf8'), raws[3]);
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#toast.on >> text=could not be read').count(), 0);
  await page.click('#setBtn'); await page.waitForSelector('[data-act=export-unreadable]');
  assert.equal((await stored()).sessions.length, 0);
  assert.deepEqual(errors.filter(e => !/could not be read/.test(e)), []);
  await context.close();
});
test('an unreadable save is never overwritten while there is no room for a copy', async () => {
  const { page, context, stored } = await open(PHONE);
  await page.addInitScript(() => { const real = Storage.prototype.setItem; window.__full = true; Storage.prototype.setItem = function (k, v) { if (window.__full && k !== 'seeded') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await reloadWith(page, '{broken');
  await page.click('[data-act=toggle-subject]'); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(k => localStorage.getItem(k), KEY), '{broken');
  assert.match(await page.evaluate(async () => { const s = await import('./js/services/store.js'); return s.unreadableCopies().join(); }), /\{broken/, 'it can still be exported');
  await page.evaluate(() => { window.__full = false; });
  await page.click('[data-act=toggle-subject] >> nth=1');
  assert.equal((await stored()).running.sid, 'practice');
  assert.deepEqual(await copies(page), ['{broken']);
  await context.close();
});
test('a failed save stays on screen with Export and is retried until it succeeds', async () => {
  const { page, context, stored } = await open(PHONE, { state: { sessions: [], settings: { hintSwipe: 1 } } });
  await page.evaluate(() => { const real = Storage.prototype.setItem; window.__full = true; Storage.prototype.setItem = function (k, v) { if (window.__full) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await page.click('[data-act=toggle-subject]'); await page.waitForTimeout(300);
  assert.match(await page.textContent('#toast.on'), /not saved.*Export/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=toast-run]')]);
  assert.ok(download);
  await page.waitForTimeout(8500);
  assert.match(await page.textContent('#toast.on'), /not saved/, 'still there');
  assert.equal((await stored()).running, undefined);
  await page.evaluate(() => { window.__full = false; });
  await page.waitForFunction(() => !document.querySelector('#toast.on'), null, { timeout: 11000 });
  assert.equal((await stored()).running.sid, 'deep');
  await context.close();
});
test('blocked storage runs in memory with a warning instead of failing to start', async () => {
  const { page, context } = await open(PHONE);
  await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }); });
  await page.reload(); await page.waitForSelector('.view.active .wrap');
  assert.match(await page.textContent('#toast.on'), /not saved.*Export/);
  await page.click('[data-act=toggle-subject]');
  await page.waitForSelector('.subj.on');
  await page.waitForTimeout(7500);
  assert.match(await page.textContent('#toast.on'), /blocked|not saved/);
  await context.close();
});
test('a hostile backup cannot inject markup', async () => {
  const { page, context, stored } = await open(PHONE);
  await page.click('#setBtn');
  const evil = '"><img src=x onerror="window.__pwned=1">';
  await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ sessions: [], subjects: [{ id: 'x', name: evil, color: evil, kind: 'study', goal: 1 }], cities: [evil], alarms: [{ id: 'q', time: evil, label: evil }], todos: [{ id: 'w', day: '2026-01-01', text: evil }], settings: { theme: evil, customSounds: [{ id: 'custom:a', name: evil }] } })) });
  await page.click('[data-act=confirm-yes]');
  for (const id of TABS) await tab(page, id);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal((await stored()).subjects[0].color, '#9aa9a0');
  assert.equal(await page.locator('img').count(), 0);
  await context.close();
});
const importFile = (page, data) => page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
const oldBackup = () => ({ sessions: [{ id: 'old', sid: 'deep', start: 1e12, end: 1e12 + H }, { id: 'bad', sid: 'deep', start: 5, end: 1 }], running: { sid: 'deep', start: 1e12 + H }, timers: [{ id: 'ot', dur: 6e4, state: 'run', endAt: 1e12, remain: 6e4 }], sw: { state: 'run', startAt: 1e12, acc: 0, laps: [] } });
test('restoring keeps a safety copy first, shows what is skipped, invents nothing, and can be undone', async () => {
  const now = Date.now(), { page, context, errors, stored } = await open(IPAD, { state: { sessions: [{ id: 'mine', sid: 'deep', start: now - 3 * H, end: now - 2 * H }], running: { sid: 'reading', start: now - 45 * 6e4 }, todos: [{ id: 't', day: '2026-01-01', text: 'keep me' }] } });
  await page.click('#setBtn'); await importFile(page, oldBackup());
  await page.waitForSelector('[data-act=confirm-yes]');
  assert.match(await page.textContent('#sheetBody'), /1 session.*2 entries in all.*1 unreadable entry is skipped/s);
  await page.click('[data-act=confirm-yes]'); await page.waitForSelector('#toast.on >> text=Backup restored');
  await page.waitForTimeout(600);
  const r = await stored();
  assert.deepEqual([r.sessions.map(x => x.id), r.running, r.timers[0].state, r.sw.state], [['old'], null, 'pause', 'pause']);
  assert.equal(await page.locator('#ring.on').count(), 0);
  const copies = await page.evaluate(async () => (await (await import('./js/services/backups.js')).listCopies()).map(c => [c.reason, JSON.parse(c.text).sessions.length]));
  assert.deepEqual(copies, [['restore', 2]]);
  await page.click('[data-act=toast-run]');
  const back = await stored();
  assert.deepEqual([back.sessions.map(x => x.sid), back.todos[0].text, back.running], [['deep', 'reading'], 'keep me', null]);
  assert.ok(back.sessions[1].end - back.sessions[1].start >= 45 * 6e4, 'the running session was committed');
  assert.deepEqual(errors, []);
  await context.close();
});
test('a restore that does not fit, or cannot be copied first, changes nothing', async () => {
  const { page, context, stored } = await open(IPAD, { state: { sessions: [{ id: 'mine', sid: 'deep', start: 1e12, end: 1e12 + H }], running: { sid: 'deep', start: Date.now() } } });
  await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (v.includes('"old"')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await page.click('#setBtn'); await importFile(page, oldBackup()); await page.click('[data-act=confirm-yes]');
  await page.waitForSelector('#toast.on >> text=Nothing was changed');
  assert.deepEqual([(await stored()).sessions.map(x => x.id), (await stored()).running.sid], [['mine'], 'deep']);
  assert.match(await page.textContent('.view.active'), /Subjects/);
  assert.equal(await page.evaluate(async () => (await import('./js/services/store.js')).getState().running.sid), 'deep', 'memory was rolled back too');
  await page.evaluate(() => { IDBFactory.prototype.open = () => { throw new Error('blocked'); }; });
  await page.click('#setBtn'); await importFile(page, oldBackup()); await page.click('[data-act=confirm-yes]');
  await page.waitForSelector('text=Restore without a copy?');
  assert.deepEqual((await stored()).sessions.map(x => x.id), ['mine']);
  await context.close();
});
async function secondWindow(context) { const other = await context.newPage(); await other.goto(base); await other.waitForSelector('.view.active .wrap'); return other; }
const inStore = (page, change, arg) => page.evaluate(`import('./js/services/store.js').then(m => { m.update(s => (${change})(s, ${JSON.stringify(arg)})); })`);
const addTodoIn = (page, id) => inStore(page, '(s, id) => ({ ...s, todos: [...s.todos, { id, day: "2026-01-01", text: id, sid: "", done: false, doneAt: 0 }] })', id);
for (const d of [IPAD, CHROME]) test(`${d.engine}: two windows keep each other’s changes`, async () => {
  const { page, context, errors, stored } = await open(d), other = await secondWindow(context);
  for (let i = 0; i < 4; i++) { await Promise.all([addTodoIn(page, `a${i}`), addTodoIn(other, `b${i}`)]); await page.waitForTimeout(i * 70); }
  await page.waitForTimeout(700);
  const want = ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'], ids = p => p.evaluate(async () => (await import('./js/services/store.js')).getState().todos.map(t => t.id).sort());
  for (const have of [await ids(page), await ids(other), (await stored()).todos.map(t => t.id).sort()]) assert.deepEqual(have, want);
  await page.click('[data-act=toggle-subject] >> nth=0'); await other.click('[data-act=toggle-subject] >> nth=1'); await page.waitForTimeout(1300);
  await other.click('[data-act=toggle-subject] >> nth=2'); await page.waitForTimeout(500);
  assert.equal((await stored()).running.sid, 'reading');
  assert.ok((await stored()).sessions.some(x => x.sid === 'practice' && x.end - x.start > 1000));
  await page.click('#setBtn'); await page.waitForTimeout(400); await page.click('[data-act=erase]'); await page.waitForTimeout(200);
  await Promise.all([page.waitForNavigation(), other.waitForNavigation(), page.click('[data-act=confirm-yes]')]);
  await page.waitForTimeout(800);
  assert.deepEqual([(await stored())?.sessions.length ?? 0, await ids(page), await ids(other)], [0, [], []]);
  assert.deepEqual(errors, []);
  await context.close();
});
const later = (page, ms) => page.evaluate(ms => { const real = Date.now; Date.now = () => real() + ms; }, ms);
const ringsIn = pages => Promise.all(pages.map(p => p.locator('#ring.on').count()));
for (const [d, locks] of [[IPAD, true], [CHROME, true], [CHROME, false]]) test(`${d.engine}${locks ? '' : ' without locks'}: one window rings, and stopping it stops it everywhere`, async () => {
  const now = Date.now(), { page, context, errors, stored } = await open(d, { state: { sessions: [], timers: [{ id: 't', label: 'Tea', dur: 6e4, state: 'run', endAt: now + 6e4, remain: 6e4 }, { id: 'u', dur: 9e4, state: 'run', endAt: now + 9e4, remain: 9e4 }] } });
  if (!locks) { await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined })); await page.reload(); await page.waitForSelector('.view.active .wrap'); }
  const other = await secondWindow(context), pages = [page, other];
  await Promise.all(pages.map(p => later(p, 61e3)));
  await page.waitForTimeout(1500);
  assert.deepEqual((await ringsIn(pages)).sort(), [0, 1], 'one window rings');
  assert.equal((await stored()).timerLog.length, 1);
  const [loud, quiet] = (await ringsIn(pages))[0] ? pages : [other, page];
  await inStore(quiet, 's => ({ ...s, timers: s.timers.filter(t => t.id !== "t") })'); await page.waitForTimeout(500);
  assert.deepEqual(await ringsIn(pages), [0, 0], 'removing the timer elsewhere ends the ring');
  await Promise.all(pages.map(p => later(p, 31e3))); await page.waitForTimeout(1500);
  assert.deepEqual((await ringsIn(pages)).sort(), [0, 1]);
  await ((await ringsIn(pages))[0] ? page : other).click('#ring .btn.pri'); await page.waitForTimeout(700);
  assert.deepEqual([await ringsIn(pages), (await stored()).timers], [[0, 0], []]);
  for (const p of pages) await p.evaluate(async () => (await import('./js/ui/ring.js')).ring({ key: 'alarm:z', icon: 'bell', title: 'Z', big: '07:00', body: 'Z', sound: 'none', actions: [{ label: 'Stop', cls: 'pri' }] }));
  assert.deepEqual(await ringsIn(pages), [1, 1]);
  await loud.click('#ring .btn.pri'); await page.waitForTimeout(300);
  assert.deepEqual(await ringsIn(pages), [0, 0], 'dismissing in one window dismisses the other');
  assert.deepEqual(errors, []);
  await context.close();
});
test('two windows send the daily report once', async () => {
  const token = `12345678:${'A'.repeat(35)}`, { page, context } = await open(IPAD, { state: { sessions: [], settings: { dayStart: 0, hintSwipe: 1, tg: { token, chat: '42', time: '00:00', auto: false, photo: false, weekly: false, catchup: false } } }, telegram: { delay: 900 } }), other = await secondWindow(context), pages = [page, other];
  await inStore(page, 's => ({ ...s, settings: { ...s.settings, tg: { ...s.settings.tg, auto: true } } })'); await page.waitForTimeout(500);
  await Promise.all(pages.map(p => p.evaluate(() => dispatchEvent(new Event('online')))));
  await page.waitForTimeout(1500);
  assert.deepEqual((await Promise.all(pages.map(p => p.evaluate(() => window.__tg)))).flat(), ['sendMessage']);
  await context.close();
});
test('a double tap deletes one thing, and every deletion can be undone, one after another', async () => {
  const now = Date.now(), day = new Date(now), key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const { page, context, errors, stored } = await open(PHONE, { state: { sessions: [], todos: ['1', '2', '3'].map(id => ({ id, day: key, text: `task ${id}`, sid: '', done: false })), ddays: [{ id: 'd', name: 'Exam', date: '2099-01-01' }, { id: 'e', name: 'Trip', date: '2099-02-01' }], alarms: [{ id: 'a', time: '07:00', label: 'Up', days: [], on: false, since: now }], timers: [{ id: 't', dur: 9e5, state: 'run', endAt: now + 9e5, remain: 9e5 }], cities: ['UTC', 'Asia/Tokyo'], settings: { dayStart: 0, hintSwipe: 1 } } });
  const ids = async f => (await stored())[f].map(x => x.id ?? x), undo = () => page.click('#toast.on [data-act=toast-run]');
  const twice = async sel => { const b = await page.locator(sel).first().boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.click(x, y); await page.waitForTimeout(90); await page.mouse.click(x, y); await page.waitForTimeout(450); };
  await tab(page, 'plan');
  await twice('.view.active [data-act=todo-del]'); assert.deepEqual(await ids('todos'), ['2', '3']);
  await twice('.view.active [data-act=todo-del]'); assert.deepEqual(await ids('todos'), ['3']);
  await undo(); assert.deepEqual(await ids('todos'), ['2', '3']);
  await undo(); assert.deepEqual(await ids('todos'), ['1', '2', '3']);
  await tab(page, 'timer');
  await page.click('.tcard [data-move=cancel]'); assert.deepEqual(await ids('timers'), []); await undo(); assert.equal((await stored()).timers[0].endAt, now + 9e5);
  await tab(page, 'clock');
  await page.click('[data-act=city-del]'); assert.deepEqual(await ids('cities'), ['UTC']); await undo(); assert.deepEqual(await ids('cities'), ['UTC', 'Asia/Tokyo']);
  await page.click('[data-act=alarm-edit]'); await page.waitForTimeout(400); await page.fill('#alarmLabel', 'Later'); await page.click('[data-act=alarm-save]');
  assert.deepEqual((({ label, on }) => [label, on])((await stored()).alarms[0]), ['Later', false], 'editing keeps an alarm switched off');
  await page.waitForTimeout(400); await page.click('[data-act=alarm-edit]'); await page.waitForTimeout(400); await page.click('[data-act=alarm-remove]'); assert.deepEqual(await ids('alarms'), []); await undo(); assert.deepEqual(await ids('alarms'), ['a']);
  await page.waitForTimeout(400); await page.click('#ddChip'); await page.waitForTimeout(500);
  await twice('[data-act=dday-del]'); assert.deepEqual(await ids('ddays'), ['e']); await undo(); assert.deepEqual(await ids('ddays'), ['d', 'e']);
  assert.deepEqual(errors, []);
  await context.close();
});
test('the first-run swipe tip waits for Undo instead of replacing it, then still appears', async () => {
  const { page, context, stored } = await open(PHONE, { state: { sessions: [], timers: [{ id: 't', dur: 9e5, state: 'pause', endAt: 0, remain: 9e5 }] } });
  await page.waitForTimeout(700);
  await tab(page, 'timer');
  await page.click('.tcard [data-move=cancel]');
  await page.waitForTimeout(2600);
  assert.match(await page.textContent('#toast.on'), /Undo/);
  await page.click('#toast.on [data-act=toast-run]');
  assert.equal((await stored()).timers.length, 1);
  await page.waitForSelector('#toast.on >> text=Tip: swipe', { timeout: 9000 });
  assert.equal((await stored()).settings.hintSwipe, 1);
  await context.close();
});
test('timers: pickers, start, pause, ring queue, repeat and stop', async () => {
  const { page, context, errors, stored } = await open(PHONE);
  await tab(page, 'timer');
  await page.click('[data-act=set][data-value=\'"slider"\']');
  await settle(page);
  await page.click('[data-act=pick-nudge][data-min="5"]');
  await settle(page);
  assert.equal(await page.textContent('#pickOut'), '20:00');
  const box = await page.locator('#ruler').boundingBox();
  await page.mouse.move(box.x + box.width * .5, box.y + 36); await page.mouse.down(); await page.mouse.move(box.x + box.width * .25, box.y + 36, { steps: 6 }); await page.mouse.up();
  assert.equal(await page.textContent('#pickOut'), '7:30');
  await page.fill('#timerLabel', 'Tea <b>');
  await page.click('[data-act=timer-start]');
  await settle(page);
  assert.match(await page.textContent('.tcard'), /Tea <b>/);
  await page.click('.tcard [data-move=pause]');
  assert.equal((await stored()).timers[0].state, 'pause');
  await page.click('.tcard [data-move=resume]');
  await page.click('[data-act=timer-preset][data-dur="60000"]');
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 10 * 6e4; });
  await page.waitForSelector('#ring.on');
  assert.match(await page.textContent('#ring'), /\+1 more/);
  await page.click('#ring .btn >> nth=1');
  await settle(page);
  await page.click('#ring .btn >> nth=0');
  await settle(page);
  assert.equal(await page.locator('#ring.on').count(), 0);
  assert.deepEqual((await stored()).timers.map(t => t.state), ['run']);
  await page.click('[data-act=set][data-value=\'"wheel"\']');
  await page.waitForTimeout(200);
  await spin(page, 'm', 3);
  assert.equal(await page.textContent('#pickOut'), '10:30');
  await spin(page, 'm', -11);
  assert.equal(await page.textContent('#pickOut'), '59:30', 'minutes loop past zero');
  const m = await page.locator('.wcol[data-unit=m]').boundingBox();
  await page.mouse.click(m.x + 20, m.y + m.height / 2 + 36);
  await page.waitForTimeout(900);
  assert.equal(await page.textContent('#pickOut'), '0:30', 'a tap moves to the tapped row');
  await page.locator('.wcol[data-unit=h]').focus();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(700);
  assert.equal(await page.textContent('#pickOut'), '1:00:30');
  assert.equal(await page.getAttribute('.wcol[data-unit=h]', 'aria-valuenow'), '1');
  await page.click('[data-act=pick-clear]');
  await page.waitForTimeout(1000);
  assert.deepEqual([await page.textContent('#pickOut'), await page.getAttribute('.wcol[data-unit=s]', 'aria-valuenow')], ['0:00', '0']);
  assert.deepEqual(errors, []);
  await context.close();
});
test('re-renders while a timer runs do not fight the pickers, the date field or the update notice', async () => {
  const { page, context, errors } = await open(PHONE);
  await tab(page, 'timer');
  await page.click('[data-act=timer-preset][data-dur="600000"]');
  await page.evaluate(() => { const c = document.querySelector('#wheel'), add = c.addEventListener; window.__adds = 0; c.addEventListener = function (...a) { window.__adds++; return add.apply(this, a); }; });
  await spin(page, 'h', 3);
  await page.waitForTimeout(2300);
  assert.equal(await page.evaluate(() => window.__adds), 0, 'listeners are attached once');
  assert.equal(await page.textContent('#pickOut'), '3:15:00');
  await page.click('#ddChip');
  await page.fill('#ddDate', '2099-12-31'); await page.locator('#ddDate').blur();
  await page.evaluate(() => document.querySelector('.tcard [data-move=plus]').click());
  await settle(page);
  assert.equal(await page.inputValue('#ddDate'), '2099-12-31');
  await page.evaluate(async () => { const { toast } = await import('./js/ui/toast.js'); toast('An update is ready', { ms: 0, label: 'Reload', run: () => { window.__reload = 1; } }); toast('Something else', { ms: 200 }); });
  await page.waitForTimeout(700);
  assert.match(await page.textContent('#toast'), /update is ready/);
  await page.click('[data-act=toast-run]'); await settle(page);
  assert.equal(await page.evaluate(() => window.__reload), 1);
  assert.deepEqual(errors, []);
  await context.close();
});
test('erasing really erases', async () => {
  const { page, context } = await open(PHONE, { state: { sessions: [{ id: 's', sid: 'deep', start: 1e12, end: 1e12 + H }], settings: { theme: 'oled' } } });
  await page.click('#setBtn'); await page.waitForTimeout(400);
  await page.evaluate(async () => (await import('./js/services/backups.js')).keepCopy('restore', '{}', 1));
  await page.click('[data-act=erase]'); await page.waitForTimeout(200);
  assert.match(await page.textContent('#sheetBody'), /automatic copies/);
  await Promise.all([page.waitForNavigation(), page.click('[data-act=confirm-yes]')]);
  await page.waitForSelector('.view.active .wrap');
  const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{"sessions":[]}'), KEY);
  assert.equal(s.sessions.length, 0);
  assert.equal(await page.evaluate(async () => (await (await import('./js/services/backups.js')).listCopies()).length), 0);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'pixel');
  await context.close();
});
test('focus cycle and stopwatch', async () => {
  const { page, context, errors, stored } = await open(CHROME);
  await tab(page, 'timer');
  await page.click('[data-value=\'"cycle"\']');
  await page.click('[data-act=step][data-path="pomo.work"][data-dir="1"]');
  await page.click('[data-act=cycle-start]');
  await settle(page);
  assert.equal((await stored()).pomo.work, 30);
  await page.click('[data-act=cycle-skip]');
  assert.equal((await stored()).pomo.phase, 'short');
  await page.click('[data-act=cycle-stop]');
  await page.click('[data-value=\'"stopwatch"\']');
  await page.click('[data-move=start]');
  await page.waitForTimeout(300);
  await page.click('[data-move=lap]');
  await page.waitForTimeout(150);
  await page.click('[data-move=stop]');
  await settle(page);
  const s = await stored();
  assert.equal(s.sw.laps.length, 1);
  assert.notEqual(await page.textContent('.sw-digits'), '00:00.00');
  await page.click('[data-move=reset]');
  await settle(page);
  assert.equal(await page.textContent('.sw-digits'), '00:00.00');
  await page.keyboard.press('Space');
  await settle(page);
  assert.equal((await stored()).sw.state, 'run');
  assert.deepEqual(errors, []);
  await context.close();
});
test('to-do, planner, subjects, countdowns, alarms and cities', async () => {
  const { page, context, errors, stored } = await open(PHONE);
  await tab(page, 'plan');
  await page.fill('#todoText', 'Read chapter 3');
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal(await page.inputValue('#todoText'), '');
  await page.click('[data-act=todo-toggle]');
  assert.equal((await stored()).todos[0].done, true);
  await page.click('[data-act=todo-del]');
  await page.click('[data-act=toast-run]');
  assert.equal((await stored()).todos.length, 1);
  await page.click('[data-value=\'"planner"\']');
  await page.click('[data-act=plan-nav][data-dir="-1"]');
  await page.fill('#mFrom', '09:00'); await page.locator('#mFrom').blur();
  await page.fill('#mTo', '10:30'); await page.locator('#mTo').blur();
  await settle(page);
  await page.click('[data-act=missed-add]');
  const added = (await stored()).sessions[0];
  assert.equal(added.end - added.start, 1.5 * H);
  await tab(page, 'today');
  await page.click('[data-act=subjects-open]');
  await page.fill('#newSubject', 'Chess');
  await page.click('[data-act=subject-add]');
  await settle(page);
  await page.click('.sheet .li.tap >> text=Chess');
  await settle(page);
  await page.click('[data-act=step][data-dir="1"]');
  await page.click('.swatches button >> nth=4');
  await page.click('[data-act=subject-kind][data-value=\'"other"\']');
  const chess = (await stored()).subjects.at(-1);
  assert.deepEqual([chess.name, chess.goal, chess.kind, chess.color], ['Chess', 75, 'other', '#42a5f5']);
  await page.click('[data-act=subject-del]'); await page.click('[data-act=confirm-yes]'); await settle(page);
  assert.equal((await stored()).subjects.length, 5);
  await page.click('[data-act=sheet-close].ibtn'); await page.waitForTimeout(400);
  await page.click('#ddChip'); await page.fill('#ddName', 'Finals'); await page.fill('#ddDate', '2099-05-01'); await page.click('[data-act=dday-add]'); await settle(page);
  assert.equal((await stored()).ddays[0].date, '2099-05-01');
  await page.click('[data-act=sheet-close].ibtn'); await page.waitForTimeout(400);
  assert.match(await page.textContent('#ddChip'), /Finals/);
  await tab(page, 'clock');
  await page.click('[data-act=alarm-add]'); await page.fill('#alarmTime', '06:15'); await page.locator('#alarmTime').blur(); await page.fill('#alarmLabel', 'Up'); await page.click('[data-act=alarm-day][data-day="1"]'); await page.click('[data-act=alarm-sound]'); await page.waitForTimeout(300); await page.click('[data-act=snd-pick][data-id=harp]'); await page.waitForTimeout(400);
  assert.equal(await page.inputValue('#alarmTime'), '06:15');
  await page.click('[data-act=alarm-save]');
  const alarm = (await stored()).alarms[0];
  assert.deepEqual([alarm.time, alarm.label, alarm.days, alarm.sound, alarm.on], ['06:15', 'Up', [1], 'harp', true]);
  await page.locator(`[id="al-${alarm.id}"]`).click();
  assert.equal((await stored()).alarms[0].on, false);
  await page.click('[data-act=city-add]'); await page.fill('#cityQuery', 'seoul'); await settle(page); await page.click('[data-act=city-pick]');
  assert.ok((await stored()).cities.includes('Asia/Seoul'));
  await tab(page, 'stats'); await page.waitForTimeout(200); await page.click('.bar >> nth=0'); await settle(page);
  assert.equal(await page.locator('.seg .on >> text=Day').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});
test('alarm that rings twice in the same minute shows both', async () => {
  const d = new Date(Date.now() + 6e4), time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, since = Date.now();
  const { page, context, stored } = await open(PHONE, { state: { sessions: [], alarms: ['a', 'b'].map(id => ({ id, time, label: id.toUpperCase(), days: [], on: true, since })) } });
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 65e3; });
  await page.waitForSelector('#ring.on');
  await page.click('#ring .btn.pri'); await settle(page);
  assert.match(await page.textContent('#ring'), /B/);
  await page.click('#ring .btn >> nth=1'); await settle(page);
  const s = await stored();
  assert.deepEqual(s.alarms.map(a => a.on), [false, true]);
  await context.close();
});
test('focus mode, themes, swipe and keyboard', async () => {
  const { page, context, errors, stored } = await open(CHROME);
  await page.click('#focusBtn');
  await page.click('[data-act=focus-go] >> nth=1');
  await settle(page);
  assert.equal((await stored()).running.sid, 'practice');
  await page.click('[data-act=focus-break]'); assert.equal((await stored()).running.sid, 'brk');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/focus.png` });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const client = await context.newCDPSession(page), touch = (type, x) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 120 }] });
  const drag = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 6; i++) await touch('touchMove', from + (to - from) * i / 6); await touch('touchEnd'); await page.waitForTimeout(450); };
  await drag(340, 60); assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'timer');
  await drag(60, 340); assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'today');
  await drag(60, 340); assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'today');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.view')].some(v => v.style.transform || v.classList.contains('peek'))), false);
  await page.keyboard.press('5'); assert.equal(await page.locator('.tab.active').getAttribute('data-tab'), 'stats');
  for (const id of ['oled', 'daylight', 'porcelain', 'pixel']) { await page.click('#setBtn'); await page.waitForTimeout(450); await page.click(`[data-act=theme-set][data-id=${id}]`); await page.waitForTimeout(700); assert.equal((await stored()).settings.theme, id); await page.keyboard.press('Escape'); await page.waitForTimeout(400); for (const t of ['today', 'timer']) { await tab(page, t); if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-${id}-${t}.png` }); } }
  assert.deepEqual(errors, []);
  await context.close();
});
test('telegram: a failed photo never causes a second text, and the token goes nowhere else', async () => {
  const token = `12345678:${'A'.repeat(35)}`, now = Date.now();
  const { page, context, stored } = await open(IPAD, { state: { sessions: [{ id: 's', sid: 'deep', start: now - 2 * H, end: now - H }], settings: { dayStart: 0, tg: { token, chat: '42', time: '00:00', auto: false, photo: true } } }, telegram: { sendPhoto: { ok: false, description: 'boom' } } });
  const others = [];
  page.on('request', r => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) others.push(r.url()); });
  await page.click('#setBtn'); await page.waitForTimeout(400);
  await page.click('[data-act=send-report] >> nth=-1'); await page.waitForTimeout(1200);
  assert.deepEqual(await page.evaluate(() => window.__tg), ['sendMessage', 'sendPhoto']);
  assert.equal(Object.keys((await stored()).settings.sent).length, 1);
  assert.match(await page.textContent('#toast'), /image failed/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')]);
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(await download.path(), 'utf8');
  assert.ok(!text.includes(token) && !text.includes('"42"'));
  assert.deepEqual(others, []);
  await context.close();
});
/* iOS makes the page of a Home Screen app shorter than the screen by the status bar. The transform and height on <html>
   stand in for that short page; 100vh is still the whole screen. Browsers here cannot emulate display-mode, so its rule is switched on. */
const shortPage = async (page, inset, gap) => {
  await page.route('**/css/base.css', async route => {
    const response = await route.fetch(), body = await response.text();
    assert.ok(body.includes('(display-mode:standalone)'));
    await route.fulfill({ response, body: body.replaceAll('(display-mode:standalone)', 'all') });
  });
  await page.reload();
  await page.waitForSelector('.view.active .wrap');
  await page.addStyleTag({ content: `:root{--top:${inset}px!important}html{transform:translateZ(0);height:calc(100vh - ${gap}px)!important}` });
  await page.waitForTimeout(150);
};
for (const device of [PHONE, CHROME, DEVICES[3]]) test(`home screen app: every full-screen layer reaches the bottom of the screen (${device.name})`, async () => {
  const { page, context } = await open(device), { height } = device.viewport;
  const bottom = sel => page.evaluate(s => Math.round(document.querySelector(s).getBoundingClientRect().bottom), sel);
  await shortPage(page, 48, 48);
  for (const sel of ['#shell', '.bg', '#scrim', '#focus', '#ring', 'main', '.view.active']) assert.equal(await bottom(sel), height, sel);
  assert.equal(await bottom('.tabbar'), height - 10);
  await page.click('#setBtn'); await page.waitForTimeout(600);
  const sheet = await page.locator('#sheet').boundingBox();
  if (device !== DEVICES[3]) assert.equal(Math.round(sheet.y + sheet.height), height);
  else assert.ok(Math.abs(sheet.y + sheet.height / 2 - height / 2) <= 1, 'sheet is centred on the screen');
  assert.ok(sheet.y >= 48);
  await context.close();
});
test('home screen app: without a status bar inset the page never grows past its own height', async () => {
  const { page, context } = await open(CHROME);
  await shortPage(page, 0, 62);
  assert.equal(await page.evaluate(() => Math.round(document.querySelector('#shell').getBoundingClientRect().bottom)), CHROME.viewport.height - 62);
  await context.close();
});
test('an unanswered timer rings again after a reload, and stays quiet once it is stopped', async () => {
  const { page, context } = await open(CHROME, { state: { timers: [{ id: 't', label: 'Tea', dur: 6e4, state: 'run', endAt: Date.now() + 1200, remain: 6e4 }], settings: { hintSwipe: 1 } } });
  await page.waitForSelector('#ring.on');
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('#ring.on');
  assert.match(await page.locator('#ring').innerText(), /Tea/);
  await page.locator('#ring .btn.pri').click();
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#ring.on').count(), 0);
  await context.close();
});
test('a missed alarm and a long-finished timer are announced instead of staying silent', async () => {
  const past = new Date(Date.now() - 20 * 6e4), time = `${String(past.getHours()).padStart(2, '0')}:${String(past.getMinutes()).padStart(2, '0')}`;
  const { page, context } = await open(CHROME, { state: { alarms: [{ id: 'a', time, label: 'Wake up', days: [], on: true, since: Date.now() - 3 * H }], timers: [{ id: 't', label: 'Tea', dur: 6e4, state: 'run', endAt: Date.now() - H, remain: 6e4 }], settings: { hintSwipe: 1 } } });
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('#ring.on').count(), 0);
  const seen = [];
  for (let i = 0; i < 2; i++) { seen.push(await page.locator('#toast').innerText()); await page.locator('#toast button').click(); await page.waitForTimeout(400); }
  assert.match(seen.join(' '), /Missed alarm “Wake up”/);
  assert.match(seen.join(' '), /Tea finished/);
  await context.close();
});
test('telegram: a report sent by hand before its time does not replace the evening one', async () => {
  const now = Date.now(), { page, context, stored } = await open(IPAD, { state: { sessions: [{ id: 's', sid: 'deep', start: now - 2 * H, end: now - H }], settings: { dayStart: 0, hintSwipe: 1, tg: { token: `12345678:${'A'.repeat(35)}`, chat: '42', time: '23:59', auto: false, photo: false } } } });
  await page.locator('[data-act=send-report]').first().click();
  await page.waitForTimeout(700);
  assert.match(await page.locator('#toast').innerText(), /sent/i);
  assert.deepEqual((await stored()).settings.sent, {});
  await context.close();
});
test('stopwatch digits stay inside their panel in every theme, width and length', async () => {
  for (const width of [320, 375, 820, 834, 1024, 1180]) {
    const { page, context } = await open({ engine: 'webkit', viewport: { width, height: 1100 } }, { state: { sw: { state: 'pause', startAt: 0, acc: 754320, laps: [6e4] }, settings: { tab: 'timer', timerMode: 'stopwatch', hintSwipe: 1 } } });
    for (const theme of ['pixel', 'oled', 'midnight', 'daylight']) for (const text of ['12:34.32', '1:12:34.32', '10:44:44.44']) {
      const spill = await page.evaluate(({ theme, text }) => {
        document.documentElement.dataset.theme = theme;
        const d = document.querySelector('.sw-digits'), r = document.createRange(), panel = d.closest('.panel').getBoundingClientRect();
        d.textContent = text; d.style.setProperty('--n', text.length); r.selectNodeContents(d);
        const b = r.getBoundingClientRect();
        return Math.round(Math.max(b.right - panel.right, panel.left - b.left) + 10);
      }, { theme, text });
      assert.ok(spill <= 0, `${width} ${theme} ${text}: ${spill}`);
    }
    await context.close();
  }
});
test('pixel digits share one width, so a running clock does not jump', async () => {
  const { page, context } = await open(IPAD);
  await page.evaluate(() => document.fonts.load('40px "Clock Digits"', '0123'));
  const widths = await page.evaluate(() => { const e = document.createElement('span'); e.className = 'num sw-digits'; e.style.cssText = 'position:absolute;font-size:40px'; document.body.append(e); return [...'0123456789'].map(c => { e.textContent = c.repeat(10); return Math.round(e.getBoundingClientRect().width * 10); }); });
  assert.equal(new Set(widths).size, 1, widths.join());
  await context.close();
});
test('names are typed exactly as written: autocorrect is off', async () => {
  const { page, context } = await open(IPAD);
  await page.click('[data-act=subjects-open]'); await page.waitForTimeout(450);
  assert.equal(await page.getAttribute('#newSubject', 'autocorrect'), 'off');
  await context.close();
});
test('stats: the goal label is visible above the bars, and the flow has an arrow for every step', async () => {
  const now = new Date(); now.setHours(12, 0, 0, 0);
  const at = h => now.getTime() - 12 * H + h * H, sessions = [['deep', 6, 9], ['brk', 9, 9.5], ['reading', 9.5, 11.5]].map(([sid, a, b], i) => ({ id: `s${i}`, sid, start: at(a) - 24 * H, end: at(b) - 24 * H }));
  const { page, context, errors } = await open(IPAD, { state: { sessions, settings: { tab: 'stats', goalMin: 60, dayStart: 0, hintSwipe: 1 } } });
  assert.ok(await page.evaluate(() => { const e = document.querySelector('.bars-grid em'), r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return document.querySelector('.bars-grid em').textContent === 'goal' && b.width > 10 && Number(getComputedStyle(e).zIndex) > 0; }));
  await page.click('[data-act=stat-mode][data-value=\'"day"\']'); await page.waitForTimeout(300);
  await page.click('[data-act=stat-nav][data-dir="-1"]'); await page.waitForTimeout(300);
  assert.equal(await page.locator('svg .arrow').count(), 2);
  assert.deepEqual(errors, []);
  await context.close();
});
test('a custom sound that is missing falls back to the chime', async () => {
  const { page, context } = await open(CHROME, { state: { timers: [{ id: 't', label: 'x', dur: 6e4, sound: 'custom:gone', state: 'run', endAt: Date.now() + 2500, remain: 6e4 }], settings: { hintSwipe: 1 } } });
  await page.evaluate(() => { window.tones = 0; const real = BaseAudioContext.prototype.createOscillator; BaseAudioContext.prototype.createOscillator = function () { window.tones++; return real.call(this); }; });
  await page.mouse.click(5, 300);
  await page.waitForSelector('#ring.on'); await page.waitForTimeout(700);
  assert.ok(await page.evaluate(() => window.tones) > 0);
  await context.close();
});
test('a quick second tap on Start cycle or Start does not undo or repeat it', async () => {
  const { page, context, stored } = await open(CHROME, { state: { settings: { tab: 'timer', timerMode: 'cycle', hintSwipe: 1 } } });
  const at = async sel => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x, y] = await at('[data-act=cycle-start]');
  await page.mouse.click(x, y); await page.waitForTimeout(120); await page.mouse.click(x, y); await page.waitForTimeout(300);
  assert.equal((await stored()).pomo.on, true);
  await page.click('[data-act=cycle-stop]'); await page.waitForTimeout(300);
  await page.click('[data-act=set][data-value=\'"timer"\']'); await page.waitForTimeout(300);
  const [a, b] = await at('[data-act=timer-start]');
  await page.mouse.click(a, b); await page.waitForTimeout(100); await page.mouse.click(a, b);
  assert.equal((await stored()).timers.length, 1);
  await context.close();
});
test('a module that cannot load shows a message with Reload instead of a blank page', async () => {
  const context = await browsers.webkit.newContext({ proxy: proxy.options, serviceWorkers: 'block' }), page = await context.newPage();
  await page.route('**/js/main.js', route => route.fulfill({ status: 404, body: '' }));
  await page.goto(base);
  await page.waitForSelector('#bootReload');
  assert.match(await page.locator('#splash').innerText(), /Your data is safe/);
  await context.close();
});
test('an alert blocks everything behind it, then gives focus back', async () => {
  const { page, context } = await open(CHROME, { state: { timers: [{ id: 't', label: 'Tea', dur: 6e4, state: 'run', endAt: Date.now() + 2500, remain: 6e4 }], settings: { hintSwipe: 1 } } });
  await page.focus('#setBtn');
  await page.waitForSelector('#ring.on');
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#shell').inert, document.querySelector('#scrim').inert, document.querySelector('#ring').getAttribute('aria-modal')]), [true, true, 'true']);
  await page.locator('#ring .btn.pri').click(); await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#shell').inert, document.activeElement.id]), [false, 'setBtn']);
  await context.close();
});
test('focus mode takes the keyboard and returns it', async () => {
  const { page, context } = await open(IPAD, { state: { settings: { hintSwipe: 1 } } });
  await page.focus('#focusBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(350);
  assert.ok(await page.evaluate(() => document.querySelector('#focus').contains(document.activeElement)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'focusBtn');
  await context.close();
});
test('a closing sheet keeps its content until it has slid away', async () => {
  const { page, context } = await open(PHONE, { state: { settings: { hintSwipe: 1 } } });
  await page.click('#setBtn'); await page.waitForTimeout(600);
  await page.locator('#sheet [data-act=sheet-close]').click();
  const early = await page.evaluate(() => new Promise(done => setTimeout(() => done(document.querySelector('#sheetBody').childElementCount), 320)));
  assert.ok(early > 0);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.querySelector('#sheetBody').childElementCount), 0);
  await context.close();
});
test('the timer remembers the last duration, blocks zero, and two fingers turn two columns', async () => {
  const { page, context, stored } = await open(IPAD, { state: { settings: { tab: 'timer', timerMode: 'timer', hintSwipe: 1 } } });
  await spin(page, 'm', 5);
  await page.click('[data-act=timer-start]');
  const { lastPick } = (await stored()).settings;
  assert.equal(lastPick, 20 * 6e4);
  await page.reload(); await page.waitForSelector('#pickOut');
  assert.equal(await page.locator('#pickOut').innerText(), '20:00');
  await page.click('[data-act=pick-clear]'); await page.waitForTimeout(700);
  assert.equal(await page.locator('[data-act=timer-start]').isDisabled(), true);
  const values = await page.evaluate(async () => {
    const root = document.querySelector('#wheel'); root.setPointerCapture = () => { };
    const at = unit => { const b = document.querySelector(`.wcol[data-unit=${unit}]`).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const fire = (type, id, [x, y]) => root.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
    const h = at('h'), m = at('m');
    fire('pointerdown', 11, h); fire('pointerdown', 12, m);
    for (let i = 1; i <= 6; i++) { fire('pointermove', 11, [h[0], h[1] - i * 8]); fire('pointermove', 12, [m[0], m[1] - i * 8]); await new Promise(r => setTimeout(r, 40)); }
    await new Promise(r => setTimeout(r, 150));
    fire('pointerup', 11, [h[0], h[1] - 48]); fire('pointerup', 12, [m[0], m[1] - 48]);
    await new Promise(r => setTimeout(r, 900));
    return ['h', 'm'].map(u => { const e = document.querySelector(`.wcol[data-unit=${u}]`); return [e.getAttribute('aria-valuenow'), e.getAttribute('aria-valuetext')]; });
  });
  assert.deepEqual(values, [['1', '1 hour'], ['1', '1 min']]);
  await context.close();
});
test('touch targets are at least 44 points, and messages never cover the header', async () => {
  const { page, context } = await open(PHONE, { state: { alarms: [{ id: 'a', time: '07:00', days: [], on: true, since: Date.now() }], settings: { tab: 'clock', hintSwipe: 1 } } });
  const small = await page.evaluate(() => [...document.querySelectorAll('.view.active .dots,.view.active .sw-hit,.view.active .chip')].map(e => e.getBoundingClientRect()).filter(b => b.width < 44 || b.height < 44).length);
  assert.equal(small, 0);
  await page.locator('[data-act=city-del]').first().click(); await page.waitForTimeout(500);
  const boxes = await page.evaluate(() => ['#toast', '[data-act=city-add]', '.topbar', '.tabbar'].map(q => document.querySelector(q).getBoundingClientRect()).map(b => [b.top, b.bottom]));
  const [toast, ...others] = boxes;
  for (const o of others) assert.ok(toast[1] <= o[0] || toast[0] >= o[1], JSON.stringify(boxes));
  await context.close();
});
test('oled panels are true black, and reduced transparency removes every blur', async () => {
  const { page, context } = await open(CHROME, { state: { settings: { theme: 'oled', look: 3, hintSwipe: 1 } } });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.panel')).backgroundColor), 'rgb(0, 0, 0)');
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'midnight'; });
  assert.deepEqual(await page.evaluate(() => ['.panel', '#sheet', '#ring'].map(q => getComputedStyle(document.querySelector(q)).backdropFilter)), ['none', 'none', 'none']);
  await context.close();
});
test('a recorded session can be edited and the edit undone', async () => {
  const now = new Date(), at = (h, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, h, m).getTime();
  const { page, context, stored, errors } = await open(IPAD, { state: { sessions: [{ id: 's', sid: 'deep', start: at(9), end: at(10) }], settings: { dayStart: 0, tab: 'plan', planMode: 'planner', hintSwipe: 1 } } });
  await page.click('[data-act=plan-nav][data-dir="-1"]'); await page.waitForTimeout(250);
  await page.click('[data-act=sess-edit]'); await page.waitForTimeout(500);
  await page.fill('#sTo', '10:30'); await page.locator('#sTo').dispatchEvent('change'); await page.click('[data-act=sess-sid][data-sid=reading]'); await page.waitForTimeout(150);
  await page.click('[data-act=sess-save]'); await page.waitForTimeout(500);
  assert.deepEqual((await stored()).sessions.map(x => [x.sid, x.end]), [['reading', at(10, 30)]]);
  await page.click('[data-act=toast-run]');
  assert.deepEqual((await stored()).sessions.map(x => [x.sid, x.end]), [['deep', at(10)]]);
  assert.deepEqual(errors, []);
  await context.close();
});
test('a copy is made each day without Telegram details, can be restored, and is erased with everything else', async () => {
  const now = Date.now(), { page, context, stored } = await open(CHROME, { state: { sessions: [{ id: 's', sid: 'deep', start: now - 2 * H, end: now - H }], settings: { hintSwipe: 1, tg: { token: `12345678:${'A'.repeat(35)}`, chat: '42', auto: false } } } });
  const copies = () => page.evaluate(async () => (await (await import('/js/services/backups.js')).listCopies()).map(c => [c.reason, c.text]));
  await page.click('#setBtn'); await page.waitForTimeout(500);
  await page.click('[data-act=copies-open]'); await page.waitForSelector('[data-act=copy-restore]');
  const [[reason, text]] = await copies();
  assert.equal(reason, 'daily');
  assert.ok(!text.includes('AAAAA') && !text.includes('"42"'));
  await page.evaluate(async () => { const s = await import('/js/services/store.js'); s.update(x => ({ ...x, sessions: [] })); });
  await page.click('[data-act=copy-restore]'); await page.waitForTimeout(400);
  await page.click('[data-act=confirm-yes]'); await page.waitForTimeout(700);
  const after = await stored();
  assert.deepEqual([after.sessions.length, after.settings.tg.chat], [1, '42']);
  await page.click('#setBtn'); await page.waitForTimeout(500);
  await page.click('[data-act=erase]'); await page.waitForTimeout(400);
  await page.click('[data-act=confirm-yes]'); await page.waitForTimeout(1500);
  assert.equal((await copies()).length, 0);
  await context.close();
});
test('works offline after the first visit', async () => {
  const { page, context } = await open(CHROME, { sw: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => (await caches.keys()).length === 1 && !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.view.active .wrap');
  await tab(page, 'stats');
  assert.equal(await page.locator('.view.active .panel').count() > 3, true);
  await context.close();
});
