import { isChat, isToken } from '../core/state.js';
import { todayKey } from '../core/sessions.js';
import { rangeOf } from '../core/ranges.js';
import { MIN, fmtKey } from '../lib/time.js';
import { dailyReport, dueReport, reportTime, weeklyReport } from './report.js';
import { reportImage } from './reportImage.js';
import { BUSY, inOneWindow } from './oneWindow.js';
import { getState, saveNow, sync, update } from './store.js';

const TIMEOUT = 20000, RETRY = 5 * MIN;
let busy = false, retryAt = 0, refused = '';
export const telegramReady = s => isToken(s.settings.tg.token) && isChat(s.settings.tg.chat);

async function call(token, method, body) {
  if (!isToken(token)) throw new Error('That bot token does not look right');
  let response;
  try { response = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT), referrerPolicy: 'no-referrer', credentials: 'omit' }); }
  catch { throw new Error(navigator.onLine ? 'Telegram did not answer' : 'No internet connection'); }
  const data = await response.json().catch(() => null);
  if (response.status === 401) { refused = token; throw new Error('Telegram refused the bot token. Check it in Settings'); }
  if (!data?.ok) throw new Error(data?.description || `HTTP ${response.status}`);
  refused = '';
  return data.result;
}
export const sendText = (tg, text) => call(tg.token, 'sendMessage', new URLSearchParams({ chat_id: tg.chat, text, parse_mode: 'HTML', disable_web_page_preview: 'true' }));
export const checkToken = async token => (await call(token, 'getMe')).username;
export async function findChat(token) {
  const updates = await call(token, 'getUpdates', new URLSearchParams({ limit: '50', timeout: '0' }));
  for (const u of updates.reverse()) {
    const chat = (u.message || u.edited_message || u.channel_post || u.my_chat_member || u.callback_query?.message)?.chat;
    if (chat) return { id: String(chat.id), name: String(chat.first_name || chat.title || chat.username || 'chat') };
  }
  return null;
}
function mark(field, key) {
  update(s => ({ ...s, settings: { ...s.settings, [field]: { ...s.settings[field], [key]: Date.now() } } }));
  saveNow();
}
async function sendPhoto(s, key) {
  const blob = await reportImage(s, key);
  if (!blob) return;
  const form = new FormData();
  form.append('chat_id', s.settings.tg.chat);
  form.append('photo', blob, `report-${key}.png`);
  form.append('caption', `Day dial · ${fmtKey(key)}`);
  await call(s.settings.tg.token, 'sendPhoto', form);
}
/* The report counts as sent once the text lands, so a failing photo can never cause duplicates. */
async function deliver(job) {
  const s = getState();
  if (job.kind === 'week') {
    await sendText(s.settings.tg, weeklyReport(s, job.key));
    const week = rangeOf('week', job.key);
    if (Date.now() >= reportTime(s, week.to)) mark('sentW', week.from);
    return 'Week summary sent';
  }
  await sendText(s.settings.tg, dailyReport(s, job.key, { late: job.late }));
  /* A report sent by hand before its time is only a preview: the one in the evening still goes out */
  if (Date.now() >= reportTime(s, job.key)) mark('sent', job.key);
  if (!s.settings.tg.photo) return 'Report sent to Telegram';
  try { await sendPhoto(s, job.key); return 'Report sent to Telegram'; }
  catch (error) { return `Report sent, but the image failed: ${error.message}`; }
}
const OCCUPIED = { ok: false, message: 'A report is already being sent' };
/* `choose` runs once this window has the turn and knows what the others sent */
async function sendInTurn(choose) {
  if (busy) return OCCUPIED;
  busy = true;
  try {
    const result = await inOneWindow('report', async () => { sync(); const job = choose(getState()); return job ? { ok: true, message: await deliver(job) } : null; });
    return result === BUSY ? OCCUPIED : result;
  } catch (error) { retryAt = Date.now() + RETRY; return { ok: false, message: refused ? error.message : `Telegram: ${error.message}` }; }
  finally { busy = false; }
}
export async function sendReport(job) {
  return telegramReady(getState()) ? sendInTurn(() => job) : { ok: false, message: 'Add your bot token and chat ID in Settings' };
}
export async function autoReport() {
  const s = getState(), now = Date.now();
  if (busy || now < retryAt || refused === s.settings.tg.token || !navigator.onLine || !telegramReady(s) || !dueReport(s, now)) return null;
  const result = await sendInTurn(x => dueReport(x, Date.now()));
  return result === OCCUPIED ? null : result;
}
export const today = () => todayKey(getState());
