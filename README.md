# cline-discord-presence

Show what [Cline](https://cline.bot) is doing as your Discord status: the model you're using, whether it's working or idle, and a session timer.

```
Playing Cline
claude-sonnet-4-5 • Working
01:12:09 elapsed
```

Works with the Cline desktop app, CLI and extensions, because they all share the same local session files. Runs on Windows, macOS and Linux with Node.js 20+.

> **Unofficial.** Not affiliated with or endorsed by Cline. It reads Cline's open-source session storage format; if a future Cline release changes it, this tool may need an update (issues and PRs welcome).

## Privacy first

By default the **only** things shown on your profile are the model name, a status (`Working` / `Idle` / `Waiting`) and a timer. Everything else is opt-in:

| Flag | Adds |
| --- | --- |
| `--show-project` | workspace folder name (e.g. `my-app`) |
| `--show-tokens` | total input + output tokens for the session |
| `--show-cost` | total session cost |

Use `--dry-run` to see exactly what would be published without connecting to Discord.

**What it reads:** Cline's per-session manifest files in `~/.cline/data/sessions/`. The transcript file is read only when you pass `--show-tokens` or `--show-cost`, and only to add up token counts. It never touches Cline's settings or API keys, and never writes to Cline's data.

**What it sends:** the activity above, to the Discord desktop app on your own machine over local IPC. No accounts, no OAuth, no telemetry, and no network requests of its own. The Discord RPC library it depends on has code for OAuth token exchange, but this tool never requests OAuth scopes, so that path is never used.

The source is small on purpose (~500 lines, one direct dependency). Please read it before you run it.

## Setup

You need a free Discord application so Discord knows what to call your activity:

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create a **New Application**. The name you give it (e.g. `Cline`) is what appears after "Playing".
2. Copy the **Application ID** from the General Information page.
3. *(Optional)* Under **Rich Presence → Art Assets**, upload an image with the key `cline` to get an icon on your status. Use your own artwork; this repo doesn't ship Cline's logo.

Then:

```bash
git clone https://github.com/mvllow1-commits/cline-discord-presence
cd cline-discord-presence
npm ci
node bin/cline-presence.js --app-id <your application id>
```

Keep the Discord **desktop** app open (not the browser version), and make sure *Settings → Activity Privacy → Share your detected activity* is on. Press `Ctrl+C` to stop; your status is cleared on exit.

Prefer an environment variable? Set `CLINE_DISCORD_APP_ID`.

### Options

```
--app-id <id>          Discord application ID (or CLINE_DISCORD_APP_ID)
--dry-run              Print what would be shown; don't connect to Discord
--show-project         Show workspace folder name
--show-tokens          Show token total
--show-cost            Show session cost
--large-image <key>    Art asset key (default: cline)
--poll <seconds>       Check interval (default: 5)
--max-idle-hours <h>   Hide sessions with no activity for this long (default: 12)
```

Cost only appears when it's above $0, so local models won't show one.
If you keep Cline's data somewhere custom, the usual `CLINE_DIR`, `CLINE_DATA_DIR` and `CLINE_SESSION_DATA_DIR` environment variables are respected.

### Running in the background

This is a plain foreground process, so use whatever you normally use to keep one running at login: a Startup-folder shortcut or Task Scheduler on Windows, a launchd agent on macOS, or a systemd user unit on Linux. If you automate it, review exactly which script path you're pointing at, since it will run with your user's permissions at every login.

## How it works

Cline writes one manifest per session (`<sessions dir>/<id>/<id>.json`) containing the model, provider, status, process ID and start time. A session is shown when:

- its status is `running`, `pending`, `starting` or `idle`,
- its process ID is still alive, and
- it has had activity within `--max-idle-hours`.

If several sessions qualify, a `running` one wins, then the most recently active. When none qualify, your status is cleared. Updates are rate-limited to one per 15 seconds, and the connection to Discord is retried automatically if Discord restarts.

### Known limitations

- Only one session is shown at a time, and sessions started from the CLI or editor extensions are included too.
- Token and cost totals add up the per-message `metrics` Cline records. If your Cline version doesn't record them, `--show-tokens` and `--show-cost` simply show nothing.
- The process-alive check can't tell a Cline process from an unrelated one that reused the same PID; the idle timeout limits how long that could ever show.

## Development

```bash
npm ci
npm test
node bin/cline-presence.js --dry-run
```

Tests use fake session directories; no Discord or Cline install is needed.

## License

MIT
