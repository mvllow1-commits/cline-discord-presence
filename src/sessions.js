// Reads Cline's local session files. Read-only: this module never writes to
// Cline's data directory and never opens a network connection.
//
// Layout (Cline SDK / desktop app):
//   <sessionsDir>/<sessionId>/<sessionId>.json           manifest
//   <sessionsDir>/<sessionId>/<sessionId>.messages.json  transcript (+ token metrics)

import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Statuses that mean "this session's process may still be around". */
const LIVE_STATUSES = new Set(["running", "pending", "starting", "idle"]);

const MAX_MESSAGES_BYTES = 64 * 1024 * 1024;

/**
 * Same resolution order Cline itself uses (see sdk/packages/shared/src/storage/paths.ts).
 */
export function resolveSessionsDir(env = process.env, home = homedir()) {
  const pick = (name) => env[name]?.trim() || "";
  if (pick("CLINE_SESSION_DATA_DIR")) return pick("CLINE_SESSION_DATA_DIR");
  if (pick("CLINE_DATA_DIR")) return join(pick("CLINE_DATA_DIR"), "sessions");
  if (pick("CLINE_DIR")) return join(pick("CLINE_DIR"), "data", "sessions");
  return join(home, ".cline", "data", "sessions");
}

/** Minimal validation of the fields we rely on. Returns null if unusable. */
export function parseManifest(raw) {
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  if (typeof m.session_id !== "string" || !m.session_id) return null;
  if (typeof m.status !== "string") return null;
  if (typeof m.started_at !== "string" || Number.isNaN(Date.parse(m.started_at))) return null;
  return {
    sessionId: m.session_id,
    status: m.status,
    pid: Number.isInteger(m.pid) ? m.pid : null,
    startedAt: Date.parse(m.started_at),
    provider: typeof m.provider === "string" ? m.provider : "",
    model: typeof m.model === "string" ? m.model : "",
    workspaceRoot:
      typeof m.workspace_root === "string" ? m.workspace_root : typeof m.cwd === "string" ? m.cwd : "",
    totalCost: Number.isFinite(m.metadata?.totalCost) ? m.metadata.totalCost : undefined,
  };
}

/**
 * Scans the sessions directory. Manifests are cached by (mtime,size) so polling
 * thousands of old sessions stays cheap: only changed files are re-read.
 */
export class SessionScanner {
  constructor(dir) {
    this.dir = dir;
    this.cache = new Map(); // manifestPath -> { mtimeMs, size, session }
  }

  scan() {
    let names;
    try {
      names = readdirSync(this.dir, { withFileTypes: true });
    } catch {
      this.cache.clear();
      return [];
    }
    const seen = new Set();
    const out = [];
    for (const entry of names) {
      if (!entry.isDirectory()) continue;
      const id = entry.name.trim();
      if (!id) continue;
      const manifestPath = join(this.dir, id, `${id}.json`);
      let st;
      try {
        st = statSync(manifestPath);
      } catch {
        continue;
      }
      seen.add(manifestPath);
      let hit = this.cache.get(manifestPath);
      if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
        let session = null;
        try {
          session = parseManifest(readFileSync(manifestPath, "utf8"));
        } catch {
          // file mid-write or unreadable; try again next poll
        }
        hit = { mtimeMs: st.mtimeMs, size: st.size, session };
        this.cache.set(manifestPath, hit);
      }
      if (!hit.session) continue;
      const messagesPath = join(this.dir, id, `${id}.messages.json`);
      let messagesMtime = 0;
      try {
        messagesMtime = statSync(messagesPath).mtimeMs;
      } catch {
        // no transcript yet
      }
      out.push({
        ...hit.session,
        messagesPath,
        lastActivityMs: Math.max(hit.mtimeMs, messagesMtime),
      });
    }
    for (const key of this.cache.keys()) if (!seen.has(key)) this.cache.delete(key);
    return out;
  }
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0); // signal 0 = existence check, sends nothing
    return true;
  } catch (err) {
    return err?.code === "EPERM"; // exists, but owned by someone else
  }
}

/**
 * Picks the session to display, or null. A session counts as live when its
 * status is non-terminal, its process still exists, and it saw activity within
 * maxIdleMs (this also guards against stale manifests from crashed sessions
 * whose pid was later reused).
 */
export function findLiveSession(sessions, { now = Date.now(), maxIdleMs, isAlive = isPidAlive }) {
  const live = sessions.filter(
    (s) =>
      LIVE_STATUSES.has(s.status) &&
      now - s.lastActivityMs <= maxIdleMs &&
      isAlive(s.pid),
  );
  if (live.length === 0) return null;
  live.sort((a, b) => {
    const ar = a.status === "running" ? 1 : 0;
    const br = b.status === "running" ? 1 : 0;
    return br - ar || b.lastActivityMs - a.lastActivityMs;
  });
  return live[0];
}

/**
 * Sums per-message token metrics from a transcript. Cached by mtime/size.
 * Accepts either a bare array or { messages: [...] }.
 */
const usageCache = new Map();
export function readUsage(messagesPath) {
  let st;
  try {
    st = statSync(messagesPath);
  } catch {
    return null;
  }
  if (st.size > MAX_MESSAGES_BYTES) return null;
  const cached = usageCache.get(messagesPath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.usage;

  let usage = null;
  try {
    const data = JSON.parse(readFileSync(messagesPath, "utf8"));
    const list = Array.isArray(data) ? data : Array.isArray(data?.messages) ? data.messages : [];
    usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 0 };
    for (const msg of list) {
      const m = msg?.metrics;
      if (!m || typeof m !== "object") continue;
      for (const key of Object.keys(usage)) {
        if (Number.isFinite(m[key])) usage[key] += m[key];
      }
    }
  } catch {
    usage = null;
  }
  usageCache.set(messagesPath, { mtimeMs: st.mtimeMs, size: st.size, usage });
  return usage;
}
