#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { HELP, parseConfig } from "../src/config.js";
import { run } from "../src/index.js";

try {
  const cfg = parseConfig(process.argv.slice(2));
  if (cfg.help) {
    console.log(HELP);
  } else if (cfg.version) {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    console.log(pkg.version);
  } else {
    await run(cfg);
  }
} catch (err) {
  console.error(`cline-presence: ${err.message}`);
  process.exit(1);
}
