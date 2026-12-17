# OpenCodeSchedule

Schedule text messages in OpenCode Rune (plugin contract 1.15). Install on Linux or macOS:

```sh
git clone https://github.com/dobrianskyi/OpenCodeSchedule.git
cd OpenCodeSchedule
./install-rune.sh
```

Enable OpenCodeSchedule in Settings → Extensions → Plugins. To update, run `git pull --ff-only` and `./install-rune.sh` again.

Type a message and click the calendar icon. The picker starts 15 minutes from now, rounded up to the next minute. Choose **Today**, **Tomorrow**, **Day after tomorrow**, or **Custom** to pick a day. Changing the date preserves the time. Scroll over hours and minutes or click a neighboring number. Check **Scheduled for** for the exact local date, time and UTC offset. Click **Schedule** to save the text locally and clear the composer. Attachments are not included.

Click the calendar icon with an empty composer to view the queue, or use **Queue** in the picker. Select an entry to cancel it. A red calendar or exclamation mark means a delivery failed. The plugin retries automatically after 5 seconds, increasing the delay up to 5 minutes.

Times are local when selected and stored as absolute timestamps. Overdue messages are sent when Rune runs again. The plugin remembers the server and session. For drafts it creates a new session in the original directory. It sets the saved model on the destination session before submitting the message. If the agent is busy, OpenCode queues the message. Changing the session model before processing may affect the response.

Tests: `node --test test.cjs` (Node 20+). Type checking: `tsc -p .` with Rune sources in `../opencode-rune-src`. No build required.
