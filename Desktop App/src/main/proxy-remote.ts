import http from "node:http";
import { PROXY_PORT, PROXY_URL } from "../shared/ports";
import type { SyncStatus } from "../shared/status";
import { EMPTY_SYNC, syncPhaseOf } from "../shared/status";
import { portOpen } from "./next-host";

function getJson<T>(path: string, timeoutMs = 2_000): Promise<T | null> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: "127.0.0.1",
        port: PROXY_PORT,
        path,
        timeout: timeoutMs,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as T);
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.on("error", () => resolve(null));
  });
}

function postJson<T>(path: string, timeoutMs = 30_000): Promise<T | null> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: PROXY_PORT,
        path,
        method: "POST",
        timeout: timeoutMs,
        agent: false,
        headers: { "content-length": "0" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as T);
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.on("error", () => resolve(null));
    req.end();
  });
}

/** True when the keep-warm / first-session proxy answers on the fixed port. */
export async function isProxyHealthy(): Promise<boolean> {
  if (!(await portOpen(PROXY_PORT))) return false;
  const health = await getJson<{ ok?: boolean }>("/__kja/health", 800);
  return Boolean(health?.ok);
}

export async function fetchProxyStatus(): Promise<SyncStatus> {
  const status = await getJson<Partial<SyncStatus>>("/__kja/status", 1_500);
  if (!status) {
    return {
      ...EMPTY_SYNC,
      online: false,
      phase: "offline",
      lastError: "Local data proxy is not running.",
    };
  }
  const online = Boolean(status.online);
  const flushing = Boolean(status.flushing);
  const hydrating = Boolean(status.hydrating);
  return {
    online,
    pending: Number(status.pending) || 0,
    flushing,
    lastError: status.lastError ?? null,
    hydrating,
    hydrateDone: Number(status.hydrateDone) || 0,
    hydrateTotal: Number(status.hydrateTotal) || 0,
    phase: status.phase || syncPhaseOf({ online, flushing, hydrating }),
  };
}

export async function flushProxyRemote(): Promise<SyncStatus> {
  const status = await postJson<Partial<SyncStatus>>("/__kja/flush");
  if (!status) return fetchProxyStatus();
  const online = Boolean(status.online);
  const flushing = Boolean(status.flushing);
  const hydrating = Boolean(status.hydrating);
  return {
    online,
    pending: Number(status.pending) || 0,
    flushing,
    lastError: status.lastError ?? null,
    hydrating,
    hydrateDone: Number(status.hydrateDone) || 0,
    hydrateTotal: Number(status.hydrateTotal) || 0,
    phase: status.phase || syncPhaseOf({ online, flushing, hydrating }),
  };
}

export function proxyBaseUrl() {
  return PROXY_URL;
}
