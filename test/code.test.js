// Run with: node --test
// Loads Code.gs in a sandbox with fake Apps Script services.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');

function load({ props = {}, status = 200, body = '{"ok":true}' } = {}) {
  const calls = [];
  const sandbox = {
    FormApp: { ItemType: { FILE_UPLOAD: 'FILE_UPLOAD', TEXT: 'TEXT' }, getActiveForm: () => ({ getTitle: () => 'Contact' }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) },
    UrlFetchApp: {
      fetch: (url, opts) => {
        calls.push({ url, opts, payload: JSON.parse(opts.payload) });
        return { getResponseCode: () => status, getContentText: () => body };
      },
    },
    JSON, Array, String, Number, Error, Math,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { sandbox, calls };
}

const item = (title, answer, type = 'TEXT') => ({
  getItem: () => ({ getTitle: () => title, getType: () => type }),
  getResponse: () => answer,
});

const event = (...items) => ({ source: { getTitle: () => 'Contact' }, response: { getItemResponses: () => items } });

test('renders title and answer, escapes HTML', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1' } });
  sandbox.onFormSubmit(event(item('Name <b>', 'A & B <script>')));
  assert.equal(calls.length, 1);
  const text = calls[0].payload.text;
  assert.match(text, /<b>New response: Contact<\/b>/);
  assert.match(text, /<b>Name &lt;b&gt;<\/b>\n<blockquote>A &amp; B &lt;script&gt;<\/blockquote>/);
  assert.equal(calls[0].payload.parse_mode, 'HTML');
  assert.equal(calls[0].url, 'https://api.telegram.org/bott/sendMessage');
});

test('labels follow question titles when an earlier optional answer is skipped', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1' } });
  sandbox.onFormSubmit(event(item('Message', 'hi')));
  assert.match(calls[0].payload.text, /<b>Message<\/b>\n<blockquote>hi<\/blockquote>/);
});

test('checkbox and grid answers are joined', () => {
  const { sandbox } = load();
  const [msg] = sandbox.buildMessages('F', [{ title: 'T', type: 'TEXT', answer: ['a', ['b', 'c']] }]);
  assert.match(msg, /<blockquote>a, b, c<\/blockquote>/);
});

test('file uploads become Drive links, ids with "e" are untouched', () => {
  const { sandbox } = load();
  const [msg] = sandbox.buildMessages('F', [{ title: 'Files', type: 'FILE_UPLOAD', answer: ['17e1Abc', '2x'] }]);
  assert.match(msg, /<a href="https:\/\/drive\.google\.com\/file\/d\/17e1Abc\/view">File 1<\/a>\n<a href="https:\/\/drive\.google\.com\/file\/d\/2x\/view">File 2<\/a>/);
  const [csv] = sandbox.buildMessages('F', [{ title: 'Files', type: 'FILE_UPLOAD', answer: '17e1Abc, 2x' }]);
  assert.equal(csv, msg);
});

test('long answers are clipped without splitting an HTML entity', () => {
  const { sandbox } = load();
  const [msg] = sandbox.buildMessages('F', [{ title: 'T', type: 'TEXT', answer: '<'.repeat(5000) }]);
  assert.ok(msg.length < 4096);
  assert.doesNotMatch(msg.replace(/&lt;/g, ''), /&/);
  assert.match(msg, /…<\/blockquote>/);
});

test('many fields are split into several messages under the limit', () => {
  const { sandbox } = load();
  const items = Array.from({ length: 12 }, (_, i) => ({ title: 'Q' + i, type: 'TEXT', answer: 'x'.repeat(1400) }));
  const msgs = sandbox.buildMessages('F', items);
  assert.ok(msgs.length > 1);
  msgs.forEach((m) => assert.ok(m.length <= 4096));
});

test('thread id is sent as a number when set', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '-100', TG_THREAD_ID: '42' } });
  sandbox.sendTestMessage();
  assert.equal(calls[0].payload.message_thread_id, 42);
});

test('missing config throws a clear error', () => {
  const { sandbox } = load();
  assert.throws(() => sandbox.sendTestMessage(), /Set TG_TOKEN and TG_CHAT_ID/);
});

test('Telegram error throws without leaking the token', () => {
  const { sandbox } = load({ props: { TG_TOKEN: 'SECRET', TG_CHAT_ID: '1' }, status: 400, body: '{"description":"chat not found"}' });
  assert.throws(() => sandbox.sendTestMessage(), (err) => /Telegram error 400/.test(err.message) && !err.message.includes('SECRET'));
});

const fullEvent = ({ email = '', respondentEmail, items }) => ({
  source: { getTitle: () => 'Contact', getId: () => 'FORM_ID' },
  response: {
    getId: () => 'RESP_ID',
    getRespondentEmail: () => respondentEmail ?? email,
    getItemResponses: () => items,
  },
});

test('hides questions whose title contains a word from TG_HIDE_TITLES', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1', TG_HIDE_TITLES: ' Consent , privacy' } });
  sandbox.onFormSubmit(fullEvent({ items: [item('Name', 'Jane'), item('Data processing CONSENT', 'Yes'), item('Privacy policy', 'Yes')] }));
  const text = calls[0].payload.text;
  assert.match(text, /<b>Name<\/b>/);
  assert.doesNotMatch(text, /consent|Privacy/i);
});

test('footer has response link, email and Gmail compose link', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1' } });
  sandbox.onFormSubmit(fullEvent({ items: [item('Email', 'jane+x@example.com'), item('Message', 'hi')] }));
  const text = calls[0].payload.text;
  assert.match(text, /✉️ jane\+x@example\.com/);
  assert.match(text, /<a href="https:\/\/mail\.google\.com\/mail\/\?view=cm&amp;fs=1&amp;to=jane%2Bx%40example\.com&amp;su=Re%3A%20Contact">Reply in Gmail<\/a>/);
  assert.match(text, /<a href="https:\/\/docs\.google\.com\/forms\/d\/FORM_ID\/edit#response=RESP_ID">Open response<\/a>$/);
});

test('collected respondent email wins over answers', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1' } });
  sandbox.onFormSubmit(fullEvent({ respondentEmail: 'verified@example.com', items: [item('Email', 'other@example.com')] }));
  assert.match(calls[0].payload.text, /✉️ verified@example\.com/);
});

test('no email anywhere: only the response link, no mail lines', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1' } });
  sandbox.onFormSubmit(fullEvent({ items: [item('Message', 'not an email')] }));
  const text = calls[0].payload.text;
  assert.doesNotMatch(text, /✉️|Gmail/);
  assert.match(text, /Open response/);
});

test('getRespondentEmail throwing does not break the run', () => {
  const { sandbox, calls } = load({ props: { TG_TOKEN: 't', TG_CHAT_ID: '1' } });
  const e = fullEvent({ items: [item('Message', 'hi')] });
  e.response.getRespondentEmail = () => { throw new Error('no scope'); };
  sandbox.onFormSubmit(e);
  assert.equal(calls.length, 1);
});
