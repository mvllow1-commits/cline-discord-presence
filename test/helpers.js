import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function manifest(overrides = {}) {
  return {
    version: 1,
    session_id: "sess-1",
    source: "desktop",
    pid: process.pid,
    started_at: new Date(Date.now() - 600_000).toISOString(),
    status: "running",
    interactive: true,
    provider: "anthropic",
    model: "claude-sonnet-4-5",
    cwd: "/home/me/projects/secret-app",
    workspace_root: "/home/me/projects/secret-app",
    enable_tools: true,
    enable_spawn: false,
    enable_teams: false,
    ...overrides,
  };
}

/** Creates a fake sessions dir. Each entry: { manifest, messages?, ageMs? } */
export function makeSessionsDir(entries) {
  const dir = mkdtempSync(join(tmpdir(), "cline-presence-"));
  for (const { manifest: m, messages, ageMs = 0 } of entries) {
    const id = m.session_id;
    mkdirSync(join(dir, id), { recursive: true });
    const manifestPath = join(dir, id, `${id}.json`);
    writeFileSync(manifestPath, JSON.stringify(m));
    const when = new Date(Date.now() - ageMs);
    utimesSync(manifestPath, when, when);
    if (messages) {
      const messagesPath = join(dir, id, `${id}.messages.json`);
      writeFileSync(messagesPath, JSON.stringify(messages));
      utimesSync(messagesPath, when, when);
    }
  }
  return dir;
}
