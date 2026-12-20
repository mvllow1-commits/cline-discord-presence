// Turns a Cline session into a Discord activity payload.
// Privacy-first: only model, status and a timer unless the user opts in.

const STATUS_LABELS = {
  running: "Working",
  pending: "Waiting",
  starting: "Starting",
  idle: "Idle",
};

/** Discord requires 2..128 characters for text fields. */
function clamp(text, max = 128) {
  const t = String(text).replace(/\s+/g, " ").trim();
  if (t.length <= max) return t.length >= 2 ? t : `${t} `.padEnd(2, ".");
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

export function formatTokens(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(n));
}

function folderName(path) {
  const parts = String(path).split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

/**
 * @param {object} session  from findLiveSession()
 * @param {object|null} usage  from readUsage() (only read when opted in)
 * @param {object} cfg  from parseConfig()
 */
export function buildActivity(session, usage, cfg) {
  const status = STATUS_LABELS[session.status] ?? "Active";
  const parts = [];

  if (cfg.showProject) {
    const name = folderName(session.workspaceRoot);
    if (name) parts.push(name);
  }
  if (cfg.showTokens && usage) {
    const total = usage.inputTokens + usage.outputTokens;
    if (total > 0) parts.push(`${formatTokens(total)} tokens`);
  }
  if (cfg.showCost) {
    const cost = usage && usage.cost > 0 ? usage.cost : session.totalCost;
    if (cost > 0) parts.push(`$${cost.toFixed(2)}`);
  }

  const activity = {
    details: clamp(session.model ? `${session.model} • ${status}` : status),
    startTimestamp: new Date(session.startedAt),
    largeImageKey: cfg.largeImage,
    largeImageText: clamp(session.provider ? `Cline • ${session.provider}` : "Cline"),
    instance: false,
  };
  if (parts.length) activity.state = clamp(parts.join(" • "));
  return activity;
}
