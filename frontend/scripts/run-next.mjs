import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const wasmPkgDir = path.dirname(require.resolve("@next/swc-wasm-nodejs/package.json"));

const args = process.argv.slice(2);
const env = {
  ...process.env,
  NEXT_TEST_WASM_DIR: process.env.NEXT_TEST_WASM_DIR ?? wasmPkgDir,
};

const child = spawn(process.execPath, [nextBin, ...args], {
  stdio: "inherit",
  env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
