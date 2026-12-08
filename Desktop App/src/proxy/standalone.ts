/**
 * Detached shared-host proxy process.
 * Started with Electron as Node (`ELECTRON_RUN_AS_NODE=1`) so RDP sessions can
 * quit without tearing down the machine-wide offline cache.
 */
import { startProxy } from "./server";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`[proxy-standalone] Missing ${name}`);
    process.exit(1);
  }
  return value;
}

async function main() {
  const upstreamUrl = required("KJA_UPSTREAM_SUPABASE_URL");
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const dbPath = required("KJA_PROXY_DB_PATH");
  const port = Number(process.env.KJA_PROXY_PORT || "47321");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || undefined;

  const handle = await startProxy({
    upstreamUrl,
    anonKey,
    serviceRoleKey,
    dbPath,
    port,
    onStatus: (status) => {
      if (status.lastError) console.warn("[proxy-standalone]", status.phase, status.lastError);
    },
  });

  console.log(`[proxy-standalone] listening on 127.0.0.1:${handle.port}`);

  const shutdown = async () => {
    try {
      await handle.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

void main().catch((error) => {
  console.error("[proxy-standalone] failed", error);
  process.exit(1);
});
