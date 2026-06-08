/**
 * Production server for LAN — no HMR, stable for other computers.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const child = spawn("npx", ["next", "start", "-H", "0.0.0.0", "-p", process.env.PORT || "3001"], {
  stdio: "inherit",
  shell: true,
  env: process.env,
  cwd: root,
});

child.on("exit", (code) => process.exit(code ?? 0));
