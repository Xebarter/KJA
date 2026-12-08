import { spawn } from "node:child_process";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { app } from "electron";
import { PROXY_PORT } from "../shared/ports";
import type { DesktopEnv } from "./env";
import { isProxyHealthy } from "./proxy-remote";
import { sharedHostDataDir, tryAcquireProxyBootLock } from "./shared-host";

function standaloneScriptPath(): string {
  // electron-vite emits main bundle next to index.js
  return join(__dirname, "proxy-standalone.js");
}

function pidPath() {
  return join(sharedHostDataDir(), "proxy.pid");
}

/** Start the detached shared-host proxy if it is not already healthy. */
export async function ensureSharedProxyDaemon(
  env: DesktopEnv,
  dbPath: string,
): Promise<void> {
  if (await isProxyHealthy()) return;

  const release = tryAcquireProxyBootLock();
  if (!release) {
    // Another session is starting it - wait for health.
    for (let i = 0; i < 40; i++) {
      if (await isProxyHealthy()) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("Shared data proxy did not become ready.");
  }

  try {
    if (await isProxyHealthy()) return;

    const script = standaloneScriptPath();
    if (!existsSync(script)) {
      throw new Error(`Shared proxy worker missing at ${script}. Rebuild the Desktop App.`);
    }

    mkdirSync(dirname(pidPath()), { recursive: true });
    const child = spawn(process.execPath, [script], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        KJA_UPSTREAM_SUPABASE_URL: env.upstreamSupabaseUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: env.anonKey,
        SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey || "",
        KJA_PROXY_DB_PATH: dbPath,
        KJA_PROXY_PORT: String(PROXY_PORT),
      },
      cwd: app.isPackaged ? process.resourcesPath : join(__dirname, "../.."),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: true,
    });

    child.stdout?.on("data", (buf: Buffer) => {
      const line = buf.toString().trim();
      if (line) console.log("[proxy-daemon]", line);
    });
    child.stderr?.on("data", (buf: Buffer) => {
      const line = buf.toString().trim();
      if (line) console.warn("[proxy-daemon]", line);
    });
    child.unref();

    if (child.pid) {
      try {
        writeFileSync(pidPath(), `${child.pid}\n`, "utf8");
      } catch {
        /* ignore */
      }
    }

    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (await isProxyHealthy()) return;
      if (child.exitCode != null) {
        throw new Error(`Shared data proxy exited early (code ${child.exitCode}).`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("Shared data proxy did not become ready.");
  } finally {
    release();
  }
}
