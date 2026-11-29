import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../js/core/state.js';
import { readSaved, withoutCredentials } from '../js/core/saved.js';

const ok = raw => readSaved(raw).ok;
test('saved data that is missing, whole or from an older version is fine', () => {
  for (const raw of [null, '', '{}', JSON.stringify(defaults()), '{"v":1,"subjects":[],"settings":{"theme":"glassdark"},"running":{"sid":"deep","start":9}}']) assert.equal(ok(raw), true, raw);
});
test('anything normalize would silently lose is reported', () => {
  for (const raw of ['{broken', 'null', '[]', '5', '"x"', '{"sessions":{}}', '{"todos":"x"}', '{"settings":[]}', '{"sw":3}', '{"running":5}', '{"cities":{}}', '{"sessions":[{"id":"a","sid":"deep","start":9,"end":1}]}'])
    { assert.equal(ok(raw), false, raw); assert.equal(readSaved(raw).state.subjects.length, 5); }
});
test('an exported unreadable copy holds no Telegram details, even when it is cut short', () => {
  const text = withoutCredentials('{"todos":[{"text":"my \\"token\\": \\"x\\""}],"settings":{"tg":{"token": "123:SECRET","chat":-42,"chatName":"Me \\"q\\"","bot":"b_bot","time":"23:30"},"x":{"token":"cut SEC');
  assert.doesNotMatch(text, /SECRET|SEC$|-42|Me|b_bot/); assert.match(text, /my \\"token\\": \\"x\\""/); assert.match(text, /23:30/);
});
