import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

let wasmPkgDir;
try {
  wasmPkgDir = path.dirname(
    require.resolve("@next/swc-wasm-nodejs/package.json")
  );
} catch {
  wasmPkgDir = undefined;
}

const args = process.argv.slice(2);
const env = {
  ...process.env,
  ...(process.env.NEXT_TEST_WASM_DIR || wasmPkgDir
    ? { NEXT_TEST_WASM_DIR: process.env.NEXT_TEST_WASM_DIR ?? wasmPkgDir }
    : {}),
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
