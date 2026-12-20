import { buildActivity } from "./presence.js";
import { SessionScanner, findLiveSession, readUsage, resolveSessionsDir } from "./sessions.js";

const MIN_UPDATE_GAP_MS = 15_000; // Discord rate-limits presence updates
const BACKOFF_MS = [5_000, 15_000, 60_000];

const log = (msg) => console.log(`[cline-presence] ${msg}`);

/** Prints instead of talking to Discord, so you can see exactly what would be shared. */
class DryRunSender {
  async apply(activity) {
    log(activity ? `would show: ${JSON.stringify(activity)}` : "would clear presence (no live Cline session)");
    return true;
  }
  async close() {}
}

/** Talks to the local Discord desktop client over IPC (no OAuth, no network). */
class DiscordSender {
  constructor(clientId, onReconnect) {
    this.clientId = clientId;
    this.onReconnect = onReconnect;
    this.client = null;
    this.failures = 0;
    this.nextAttemptAt = 0;
  }

  async #connect() {
    if (this.client?.isConnected) return true;
    if (Date.now() < this.nextAttemptAt) return false;
    const { Client } = await import("@xhayper/discord-rpc");
    const client = new Client({ clientId: this.clientId });
    try {
      client.on("disconnected", () => {
        log("lost connection to Discord, will retry");
        if (this.client === client) this.client = null;
      });
      await client.login(); // no scopes: plain local IPC handshake
      this.client = client;
      this.failures = 0;
      log("connected to Discord");
      this.onReconnect();
      return true;
    } catch (err) {
      await client.destroy().catch(() => {});
      this.nextAttemptAt = Date.now() + BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)];
      this.failures++;
      if (this.failures === 1) log(`Discord not reachable (${err?.message ?? err}); is the desktop app running?`);
      return false;
    }
  }

  async apply(activity) {
    if (!(await this.#connect())) return false;
    try {
      if (activity) await this.client.user?.setActivity(activity);
      else await this.client.user?.clearActivity();
      return true;
    } catch (err) {
      log(`update failed: ${err?.message ?? err}`);
      return false;
    }
  }

  async close() {
    if (!this.client) return;
    try {
      await this.client.user?.clearActivity();
    } catch {}
    await this.client.destroy().catch(() => {});
    this.client = null;
  }
}

export async function run(cfg, env = process.env) {
  const dir = resolveSessionsDir(env);
  const scanner = new SessionScanner(dir);
  log(`watching ${dir}`);
  if (cfg.dryRun) log("dry run: nothing will be sent to Discord");

  let lastKey = null;
  let lastSentAt = 0;
  const sender = cfg.dryRun
    ? new DryRunSender()
    : new DiscordSender(cfg.appId, () => {
        lastKey = null; // Discord forgot our activity; resend current state
      });

  function snapshot() {
    const session = findLiveSession(scanner.scan(), { maxIdleMs: cfg.maxIdleMs });
    if (!session) return null;
    const usage = cfg.showTokens || cfg.showCost ? readUsage(session.messagesPath) : null;
    return buildActivity(session, usage, cfg);
  }

  let stopping = false;
  let timer = null;

  async function tick() {
    try {
      const desired = snapshot();
      const key = desired ? JSON.stringify(desired) : "none";
      const now = Date.now();
      if (key !== lastKey && now - lastSentAt >= MIN_UPDATE_GAP_MS) {
        if (await sender.apply(desired)) {
          lastKey = key;
          lastSentAt = now;
        }
      }
    } catch (err) {
      log(`error: ${err?.message ?? err}`);
    } finally {
      if (!stopping) timer = setTimeout(tick, cfg.pollMs);
    }
  }

  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    await sender.close();
    process.exit(0);
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await tick();
}
