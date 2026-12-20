import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig } from "../src/config.js";
import { buildActivity, formatTokens } from "../src/presence.js";

const session = {
  sessionId: "s",
  status: "running",
  startedAt: Date.parse("2026-12-20T10:00:00Z"),
  provider: "anthropic",
  model: "claude-sonnet-4-5",
  workspaceRoot: "C:\\Users\\me\\code\\secret-app",
  totalCost: undefined,
};
const usage = { inputTokens: 1_200_000, outputTokens: 300_000, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 1.234 };
const cfg = (argv = []) => parseConfig(["--dry-run", ...argv], {});

test("default presence leaks no project, token or cost info", () => {
  const a = buildActivity(session, usage, cfg());
  assert.equal(a.details, "claude-sonnet-4-5 • Working");
  assert.equal(a.state, undefined);
  assert.ok(!JSON.stringify(a).includes("secret-app"));
  assert.equal(a.startTimestamp.toISOString(), "2026-12-20T10:00:00.000Z");
});

test("opt-in flags add project, tokens and cost", () => {
  const a = buildActivity(session, usage, cfg(["--show-project", "--show-tokens", "--show-cost"]));
  assert.equal(a.state, "secret-app • 1.5M tokens • $1.23");
});

test("status labels and long text are handled", () => {
  assert.match(buildActivity({ ...session, status: "idle" }, null, cfg()).details, /Idle$/);
  assert.match(buildActivity({ ...session, status: "pending" }, null, cfg()).details, /Waiting$/);
  const long = buildActivity({ ...session, model: "m".repeat(400) }, null, cfg());
  assert.ok(long.details.length <= 128);
});

test("formatTokens", () => {
  assert.equal(formatTokens(999), "999");
  assert.equal(formatTokens(1500), "1.5K");
  assert.equal(formatTokens(2_000_000), "2M");
});

test("config validation", () => {
  assert.throws(() => parseConfig([], {}), /application ID is required/);
  assert.throws(() => parseConfig(["--app-id", "abc"], {}), /application ID is required/);
  assert.equal(parseConfig([], { CLINE_DISCORD_APP_ID: "123456789012345678" }).appId, "123456789012345678");
  assert.throws(() => parseConfig(["--dry-run", "--bogus"], {}), /Unknown option/);
  assert.throws(() => parseConfig(["--dry-run", "--poll"], {}), /requires a value/);
  assert.equal(parseConfig(["--dry-run", "--poll", "1"], {}).pollMs, 2000); // clamped
});
