// Command-line / environment configuration. No config files, nothing persisted.

export const HELP = `cline-presence - Discord Rich Presence for Cline

Usage: cline-presence [options]

Options:
  --app-id <id>          Your Discord application ID (or CLINE_DISCORD_APP_ID)
  --dry-run              Print what would be shown on Discord; do not connect
  --show-project         Show the workspace folder name (hidden by default)
  --show-tokens          Show total token count for the session
  --show-cost            Show total cost for the session
  --large-image <key>    Discord asset key for the large image (default: cline)
  --poll <seconds>       How often to check Cline's session files (default: 5)
  --max-idle-hours <h>   Hide sessions with no activity for this long (default: 12)
  --help                 Show this help
  --version              Show version

By default only the model, a status (Working / Idle / Waiting) and a timer are
shown. Project names, token counts and cost are opt-in.`;

function num(value, fallback, { min, max }) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * @param {string[]} argv  arguments after the script name
 * @param {NodeJS.ProcessEnv} env
 */
export function parseConfig(argv, env = process.env) {
  const cfg = {
    appId: env.CLINE_DISCORD_APP_ID?.trim() || "",
    dryRun: false,
    showProject: false,
    showTokens: false,
    showCost: false,
    largeImage: "cline",
    pollMs: 5000,
    maxIdleMs: 12 * 3600 * 1000,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) {
        throw new Error(`${flag} requires a value`);
      }
      return v;
    };
    switch (flag) {
      case "--app-id":
        cfg.appId = value().trim();
        break;
      case "--dry-run":
        cfg.dryRun = true;
        break;
      case "--show-project":
        cfg.showProject = true;
        break;
      case "--show-tokens":
        cfg.showTokens = true;
        break;
      case "--show-cost":
        cfg.showCost = true;
        break;
      case "--large-image":
        cfg.largeImage = value().trim();
        break;
      case "--poll":
        cfg.pollMs = num(value(), 5, { min: 2, max: 300 }) * 1000;
        break;
      case "--max-idle-hours":
        cfg.maxIdleMs = num(value(), 12, { min: 0.1, max: 24 * 14 }) * 3600 * 1000;
        break;
      case "--help":
      case "-h":
        cfg.help = true;
        break;
      case "--version":
      case "-v":
        cfg.version = true;
        break;
      default:
        throw new Error(`Unknown option: ${flag}`);
    }
  }

  if (!cfg.dryRun && !cfg.help && !cfg.version && !/^\d{15,25}$/.test(cfg.appId)) {
    throw new Error(
      "A Discord application ID is required (a long number). " +
        "Pass --app-id <id> or set CLINE_DISCORD_APP_ID. See the README for setup.",
    );
  }
  return cfg;
}
