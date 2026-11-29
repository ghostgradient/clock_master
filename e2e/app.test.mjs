import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { serve } from '../tools/serve.mjs';

const SHOTS = process.env.SHOTS, KEY = 'clockOfMaster.v1', H = 36e5;
const DEVICES = [
  { name: 'iphone', engine: 'webkit', viewport: { width: 393, height: 852 }, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1' },
  { name: 'iphone-se', engine: 'webkit', viewport: { width: 320, height: 568 } },
  { name: 'ipad', engine: 'webkit', viewport: { width: 1180, height: 820 } },
  { name: 'ipad-portrait', engine: 'webkit', viewport: { width: 820, height: 1180 } },
  { name: 'chrome-phone', engine: 'chromium', viewport: { width: 412, height: 915 } }
];
const TABS = ['today', 'timer', 'clock', 'plan', 'stats'];
let server, base;
const browsers = {};
before(async () => {
  server = await serve();
  base = `http://127.0.0.1:${server.address().port}/`;
  browsers.webkit = await webkit.launch();
  browsers.chromium = await chromium.launch();
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});
after(async () => { await Promise.all(Object.values(browsers).map(b => b.close())); server.close(); });

async function open(device, { state, ios = false, sw = false, theme } = {}) {
  const context = await browsers[device.engine].newContext({ viewport: device.viewport, userAgent: device.ua, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: sw ? 'allow' : 'block' });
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
const tab = (page, id) => page.click(`.tab[data-tab=${id}]`).then(() => page.waitForTimeout(330));
const settle = page => page.waitForTimeout(120);
const [PHONE] = DEVICES, IPAD = DEVICES[2], CHROME = DEVICES[4];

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
test('unreadable storage is kept aside instead of being destroyed', async () => {
  const { page, context } = await open(PHONE);
  await page.evaluate(k => { window.dispatchEvent(new Event('pagehide')); localStorage.setItem(k, '{broken'); }, KEY);
  await page.reload();
  await page.waitForSelector('.view.active .wrap');
  assert.equal(await page.evaluate(k => localStorage.getItem(`${k}.corrupt`), KEY), '{broken');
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
test('timers: pickers, start, pause, ring queue, repeat and stop', async () => {
  const { page, context, errors, stored } = await open(PHONE);
  await tab(page, 'timer');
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
  await page.locator('.wcol[data-unit=m]').evaluate(c => { c.scrollTop = 44 * 42; });
  await page.waitForTimeout(350);
  assert.equal(await page.textContent('#pickOut'), '42:30');
  assert.deepEqual(errors, []);
  await context.close();
});
test('re-renders while a timer runs do not fight the pickers, the date field or the update notice', async () => {
  const { page, context, errors } = await open(PHONE);
  await tab(page, 'timer');
  await page.click('[data-act=set][data-value=\'"wheel"\']');
  await page.waitForTimeout(200);
  await page.click('[data-act=timer-preset][data-dur="600000"]');
  await page.evaluate(() => { const c = document.querySelector('.wcol[data-unit=h]'), add = c.addEventListener; window.__adds = 0; c.addEventListener = function (...a) { window.__adds++; return add.apply(this, a); }; });
  await page.locator('.wcol[data-unit=h]').evaluate(c => { c.scrollTop = 44 * 3; });
  await page.waitForTimeout(2600);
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
  await page.click('[data-act=erase]'); await page.waitForTimeout(200);
  await Promise.all([page.waitForNavigation(), page.click('[data-act=confirm-yes]')]);
  await page.waitForSelector('.view.active .wrap');
  const s = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{"sessions":[]}'), KEY);
  assert.equal(s.sessions.length, 0);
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
  const { page, context, stored } = await open(IPAD, { state: { sessions: [{ id: 's', sid: 'deep', start: now - 2 * H, end: now - H }], settings: { dayStart: 0, tg: { token, chat: '42', time: '00:00', auto: false, photo: true } } } });
  const hits = [];
  await page.route('https://api.telegram.org/**', route => { const m = route.request().url().split('/').pop(); hits.push(m); route.fulfill({ status: m === 'sendPhoto' ? 500 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(m === 'sendPhoto' ? { ok: false, description: 'boom' } : { ok: true, result: {} }) }); });
  const others = [];
  page.on('request', r => { if (!r.url().startsWith(base) && !r.url().startsWith('https://api.telegram.org') && !/^(data|blob):/.test(r.url())) others.push(r.url()); });
  await page.click('#setBtn'); await page.waitForTimeout(400);
  await page.click('[data-act=send-report] >> nth=-1'); await page.waitForTimeout(1200);
  assert.deepEqual(hits, ['sendMessage', 'sendPhoto']);
  assert.equal(Object.keys((await stored()).settings.sent).length, 1);
  assert.match(await page.textContent('#toast'), /image failed/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')]);
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(await download.path(), 'utf8');
  assert.ok(!text.includes(token) && !text.includes('"42"'));
  assert.deepEqual(others, []);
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
