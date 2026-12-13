/**
 * Google Form -> Telegram.
 *
 * Sends every new form response to a Telegram chat, group, channel or forum
 * topic. Each answer is shown under its question title.
 *
 * Setup (details in README.md):
 *   1. Open the form -> top-right menu (three dots) -> Apps Script, paste this file.
 *   2. Project settings -> Script properties: add TG_TOKEN and TG_CHAT_ID
 *      (and TG_THREAD_ID for a forum topic, optional).
 *   3. Run `sendTestMessage` once to check the config.
 *   4. Run `install` once to create the "on form submit" trigger.
 */

const TG_MAX_LENGTH = 4000; // Telegram limit is 4096; keep a safety margin
const TG_MAX_FIELD_LENGTH = 1500; // per answer, before HTML escaping

/** Trigger entry point. */
function onFormSubmit(e) {
  const form = (e && e.source) || FormApp.getActiveForm();
  const items = e.response.getItemResponses().map((r) => ({
    title: r.getItem().getTitle(),
    type: r.getItem().getType(),
    answer: r.getResponse(),
  }));
  buildMessages(form.getTitle(), items).forEach(sendMessage);
}

/** Creates the form-submit trigger. Run once; safe to run again. */
function install() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'onFormSubmit')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onFormSubmit')
    .forForm(FormApp.getActiveForm())
    .onFormSubmit()
    .create();
}

/** Sends a short message to check the token and chat id. */
function sendTestMessage() {
  sendMessage('✅ Google Form to Telegram is connected.');
}

/**
 * Builds one or more HTML messages (each within Telegram's length limit).
 * Pure function: no Apps Script services are used, so it is easy to test.
 */
function buildMessages(formTitle, items) {
  const header = '<b>New response: ' + escapeHtml(formTitle) + '</b>';
  const messages = [];
  let current = header;

  items.forEach((item) => {
    const block = renderItem(item);
    if (current.length + 2 + block.length > TG_MAX_LENGTH) {
      messages.push(current);
      current = block;
    } else {
      current += '\n\n' + block;
    }
  });
  messages.push(current);
  return messages;
}

function renderItem(item) {
  const title = '<b>' + escapeHtml(item.title) + '</b>';

  if (item.type === FormApp.ItemType.FILE_UPLOAD) {
    // Usually an array of Drive file ids; some responses arrive comma-separated.
    // Never JSON.parse this: ids like "17e1A..." break the number parser.
    const ids = flatten(item.answer)
      .join(',')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const links = ids.map(
      (id, i) =>
        '<a href="https://drive.google.com/file/d/' +
        encodeURIComponent(id) +
        '/view">File ' +
        (i + 1) +
        '</a>'
    );
    return title + '\n' + (links.join('\n') || '—');
  }

  const text = flatten(item.answer).join(', ');
  return title + '\n<blockquote>' + clipEscaped(text || '—', TG_MAX_FIELD_LENGTH) + '</blockquote>';
}

/** Answers can be a string, a string[] (checkboxes, grids) or string[][]. */
function flatten(answer) {
  if (answer === null || answer === undefined || answer === '') return [];
  if (!Array.isArray(answer)) return [String(answer)];
  return answer.reduce((all, a) => all.concat(flatten(a)), []);
}

/** Escapes, then shortens so the result never cuts an HTML entity in half. */
function clipEscaped(raw, maxLength) {
  let text = String(raw);
  let cut = false;
  while (escapeHtml(text).length + (cut ? 1 : 0) > maxLength) {
    text = text.slice(0, Math.floor(text.length * 0.9));
    cut = true;
  }
  return escapeHtml(text) + (cut ? '…' : '');
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sendMessage(text) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('TG_TOKEN');
  const chatId = props.getProperty('TG_CHAT_ID');
  const threadId = props.getProperty('TG_THREAD_ID');
  if (!token || !chatId) {
    throw new Error('Set TG_TOKEN and TG_CHAT_ID in Project settings -> Script properties.');
  }

  const payload = {
    chat_id: chatId,
    text: text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  };
  if (threadId) payload.message_thread_id = Number(threadId);

  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  if (res.getResponseCode() !== 200) {
    // Surfaces in Apps Script -> Executions. The token is not part of the error.
    throw new Error('Telegram error ' + res.getResponseCode() + ': ' + res.getContentText());
  }
}
