/**
 * Dev server for LAN clients (other PCs on http://YOUR_IP:3001).
 * Disables webpack HMR to stop ws://.../webpack-hmr failed console spam.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.DISABLE_HMR = "1";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const child = spawn(
  "npx",
  ["next", "dev", "--webpack", "-H", "0.0.0.0", "-p", process.env.PORT || "3001"],
  {
    stdio: "inherit",
    shell: true,
    env: process.env,
    cwd: root,
  }
);

child.on("exit", (code) => process.exit(code ?? 0));
