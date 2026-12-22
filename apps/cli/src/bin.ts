#!/usr/bin/env bun
import { run } from "./cli";

process.exitCode = await run(process.argv.slice(2), {
  fetch,
  env: process.env,
  stdin: () => (process.stdin.isTTY ? null : Bun.stdin.text()),
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
});
