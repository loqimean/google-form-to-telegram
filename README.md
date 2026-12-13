# google-form-to-telegram

A small Google Apps Script that sends every new Google Form response to a Telegram chat, group, channel or forum topic.

```
Form submit ──trigger──▶ Apps Script ──sendMessage──▶ Telegram
```

No server, no hosting, no deploy step. It runs inside Google, attached to your form.

Each answer is shown under its question title:

> **New response: Contact**
>
> **Name**
> ▎Jane
>
> **Message**
> ▎Hello!

## Setup

### 1. Create a bot

Open [@BotFather](https://t.me/BotFather), send `/newbot`, copy the token (`123456789:AA...`).
Then open your bot and press **Start**. A bot can't message you before that.

### 2. Find the chat id

- **Your own chat:** message [@userinfobot](https://t.me/userinfobot) and copy the `Id`.
- **Group:** add the bot, send any message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and read `result[0].message.chat.id`. Supergroup ids start with `-100`.
- **Channel:** add the bot as an admin with permission to post. Use the `-100…` id or `@channelname`.

### 3. Forum topic id (optional)

If the group has Topics enabled: open the topic, right-click a message, **Copy Message Link**. In `https://t.me/c/1234567890/42/108` the middle number (`42`) is the topic id.

### 4. Install the script

1. Open the form → **⋮** (top right) → **Apps Script**. Older versions of Forms call it **Script editor**.
2. Replace the default file with [`Code.gs`](./Code.gs).
3. **Project settings → Script properties**, add:

   | Property | Value |
   | --- | --- |
   | `TG_TOKEN` | bot token |
   | `TG_CHAT_ID` | chat id |
   | `TG_THREAD_ID` | topic id (optional) |

   The token lives in Script properties, not in the code, so you can share or commit the script safely.
4. Select `sendTestMessage` in the toolbar and press **Run**. Allow the permissions. For your own script Google shows an "unverified app" warning: **Advanced → Go to project**. A test message should arrive in Telegram.
5. Select `install` and press **Run**. This creates the "on form submit" trigger. It's safe to run again.
6. Submit the form once to check.

## What it handles

- **Skipped optional questions.** Labels come from the question titles, not from their position, so a skipped answer never shifts the others.
- **Special characters.** `<`, `>` and `&` in answers are escaped, so Telegram never rejects the message.
- **Long answers.** Answers are shortened, and long responses are split into several messages (Telegram's limit is 4096 characters).
- **Checkboxes and grids.** Selected options are joined with commas.
- **File uploads.** Shown as Drive links. The script builds the link from the file id and never uses `DriveApp`, so it doesn't ask for access to your whole Drive. Only people with access to the file can open it.
- **Errors.** If Telegram rejects a message, the run fails and the reason shows up under **Executions** in Apps Script. The token never appears in the error.

## Troubleshooting

- **Nothing arrives.** Open **Executions** in Apps Script and read the error of the last `onFormSubmit` run. Check that the trigger exists under **Triggers**.
- **`chat not found`.** You haven't pressed Start in a DM, the bot isn't in the group, or the id is missing the `-100` prefix.
- **`message thread not found`.** `TG_THREAD_ID` is wrong, or the group has no Topics. Remove the property to confirm the rest works.
- **`Set TG_TOKEN and TG_CHAT_ID…`.** The script properties are missing or misspelled.
- **Edited responses.** If you allow response editing, an edit does not trigger the script, so Telegram keeps the first version.

## Development

The message building is plain JavaScript, tested in Node with fake Apps Script services:

```sh
node --test
```

## License

[MIT](./LICENSE)
