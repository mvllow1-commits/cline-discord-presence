import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import {
  SessionScanner,
  findLiveSession,
  parseManifest,
  readUsage,
  resolveSessionsDir,
} from "../src/sessions.js";
import { makeSessionsDir, manifest } from "./helpers.js";

const alive = () => true;
const HOUR = 3600_000;

test("resolveSessionsDir follows Cline's env precedence", () => {
  const home = "/home/x";
  assert.equal(resolveSessionsDir({}, home), join(home, ".cline", "data", "sessions"));
  assert.equal(resolveSessionsDir({ CLINE_DIR: "/c" }, home), join("/c", "data", "sessions"));
  assert.equal(resolveSessionsDir({ CLINE_DIR: "/c", CLINE_DATA_DIR: "/d" }, home), join("/d", "sessions"));
  assert.equal(
    resolveSessionsDir({ CLINE_DATA_DIR: "/d", CLINE_SESSION_DATA_DIR: "/s" }, home),
    "/s",
  );
});

test("parseManifest rejects garbage and keeps only what it needs", () => {
  assert.equal(parseManifest("not json"), null);
  assert.equal(parseManifest("{}"), null);
  assert.equal(parseManifest(JSON.stringify(manifest({ started_at: "nope" }))), null);
  const s = parseManifest(JSON.stringify(manifest()));
  assert.equal(s.model, "claude-sonnet-4-5");
  assert.equal(s.status, "running");
});

test("scanner reads sessions and ignores broken ones", () => {
  const dir = makeSessionsDir([
    { manifest: manifest({ session_id: "a" }) },
    { manifest: manifest({ session_id: "b", status: "completed" }) },
  ]);
  const found = new SessionScanner(dir).scan();
  assert.deepEqual(found.map((s) => s.sessionId).sort(), ["a", "b"]);
  assert.deepEqual(new SessionScanner(join(dir, "missing")).scan(), []);
});

test("only live, recently active sessions are picked", () => {
  const dir = makeSessionsDir([
    { manifest: manifest({ session_id: "done", status: "completed" }) },
    { manifest: manifest({ session_id: "dead", pid: 999999 }) },
    { manifest: manifest({ session_id: "stale" }), ageMs: 30 * HOUR },
    { manifest: manifest({ session_id: "idle", status: "idle" }), ageMs: 60_000 },
    { manifest: manifest({ session_id: "busy", status: "running" }), ageMs: 120_000 },
  ]);
  const sessions = new SessionScanner(dir).scan();
  const pick = findLiveSession(sessions, {
    maxIdleMs: 12 * HOUR,
    isAlive: (pid) => pid === process.pid,
  });
  // running beats a more recently touched idle session
  assert.equal(pick.sessionId, "busy");
  assert.equal(findLiveSession([], { maxIdleMs: HOUR, isAlive: alive }), null);
  const onlyOld = sessions.filter((s) => s.sessionId === "stale");
  assert.equal(findLiveSession(onlyOld, { maxIdleMs: 12 * HOUR, isAlive: alive }), null);
  const onlyDead = sessions.filter((s) => s.sessionId === "dead");
  assert.equal(findLiveSession(onlyDead, { maxIdleMs: 12 * HOUR }), null); // real pid check
});

test("readUsage sums metrics from array and wrapped transcripts", () => {
  const msgs = [
    { role: "user", content: "hi" },
    { role: "assistant", metrics: { inputTokens: 100, outputTokens: 40, cost: 0.01 } },
    { role: "assistant", metrics: { inputTokens: 200, outputTokens: 60, cacheReadTokens: 50, cost: 0.02 } },
  ];
  const dir = makeSessionsDir([
    { manifest: manifest({ session_id: "arr" }), messages: msgs },
    { manifest: manifest({ session_id: "obj" }), messages: { messages: msgs } },
  ]);
  for (const id of ["arr", "obj"]) {
    const u = readUsage(join(dir, id, `${id}.messages.json`));
    assert.equal(u.inputTokens, 300);
    assert.equal(u.outputTokens, 100);
    assert.equal(u.cacheReadTokens, 50);
    assert.ok(Math.abs(u.cost - 0.03) < 1e-9);
  }
  assert.equal(readUsage(join(dir, "nope.json")), null);
});
