/* Keeps every test on this computer. Browsers get a proxy that refuses all hosts (127.0.0.1 skips it), Chromium
   also resolves no other name, and each page gets a fake Telegram before any app code runs. */
import { createServer } from 'node:net';
import { chromium, webkit } from 'playwright';

const LOOPBACK = '127.0.0.1';
/* Closes every connection and remembers which host it was for */
export function refusingProxy() {
  const attempts = [];
  const server = createServer(socket => {
    socket.on('error', () => { /* the browser hung up first */ });
    socket.once('data', data => { attempts.push(String(data).split('\r\n')[0].split(' ')[1] || '?'); socket.destroy(); });
  });
  return new Promise(resolve => server.listen(0, LOOPBACK, () => resolve({ server, attempts, options: { server: `http://${LOOPBACK}:${server.address().port}`, bypass: LOOPBACK } })));
}
export async function launchBrowsers(proxy) {
  const [w, c] = await Promise.all([webkit.launch({ proxy }), chromium.launch({ proxy, args: [`--host-resolver-rules=MAP * ${LOOPBACK}:9, EXCLUDE ${LOOPBACK}`] })]);
  return { webkit: w, chromium: c };
}
/* Runs in the page. Telegram calls never reach the real fetch; they land in window.__tg */
export function fakeTelegram(replies) {
  const real = window.fetch.bind(window);
  window.__tg = [];
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url || String(input), location.href);
    if (url.hostname !== 'api.telegram.org') return real(input, init);
    const method = url.pathname.split('/').pop(), reply = replies[method] || { ok: true, result: {} };
    window.__tg.push(method);
    await new Promise(r => setTimeout(r, replies.delay || 0));
    return new Response(JSON.stringify(reply), { status: reply.ok ? 200 : reply.error_code || 500, headers: { 'content-type': 'application/json' } });
  };
}
