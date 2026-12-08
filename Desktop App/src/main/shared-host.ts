import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { app } from "electron";

type SharedHostSettings = {
  enabled: boolean;
};

/** Machine-wide folder for the shared offline cache (all RDP users). */
export function sharedHostDataDir(): string {
  // Prefer Windows ProgramData so every RDP user shares one cache.
  const programData =
    process.env.PROGRAMDATA ||
    process.env.ProgramData ||
    (process.platform === "win32" ? "C:\\ProgramData" : "");
  if (programData) return join(programData, "KJA Staff Desktop");
  return join(app.getPath("userData"), "shared-host");
}

export function sharedProxyDbPath(): string {
  return join(sharedHostDataDir(), "kja-proxy.sqlite");
}

function settingsPath() {
  // Per Windows user so each RDP profile can see the toggle; machine policy can force via env.
  return join(app.getPath("userData"), "shared-host.json");
}

function envForcesShared(): boolean | null {
  const raw = (process.env.KJA_DESKTOP_SHARED_HOST || "").trim().toLowerCase();
  if (!raw) return null;
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
  return null;
}

function readFileSettings(): SharedHostSettings {
  try {
    const path = settingsPath();
    if (!existsSync(path)) {
      // Migrate old LAN toggle off; do not treat it as shared host.
      return { enabled: false };
    }
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<SharedHostSettings>;
    return { enabled: Boolean(parsed.enabled) };
  } catch {
    return { enabled: false };
  }
}

/** Shared host PC: one Next/proxy + ProgramData cache for concurrent RDP users. */
export function isSharedHostEnabled(): boolean {
  const forced = envForcesShared();
  if (forced != null) return forced;
  return readFileSettings().enabled;
}

/** Persist the menu toggle (ignored when KJA_DESKTOP_SHARED_HOST is set in the environment). */
export function setSharedHostEnabled(enabled: boolean): void {
  const path = settingsPath();
  mkdirSync(dirname(path), { recursive: true });
  const next: SharedHostSettings = { enabled: Boolean(enabled) };
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

function lockPath() {
  return join(sharedHostDataDir(), "proxy-boot.lock");
}

/**
 * Best-effort exclusive lock so two RDP logins racing do not both spawn a proxy.
 * Returns a release function, or null if another process holds the lock.
 */
export function tryAcquireProxyBootLock(): (() => void) | null {
  const path = lockPath();
  mkdirSync(dirname(path), { recursive: true });
  try {
    const fd = openSync(path, "wx");
    writeFileSync(fd, `${process.pid}\n${Date.now()}\n`, "utf8");
    return () => {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
      try {
        unlinkSync(path);
      } catch {
        /* ignore */
      }
    };
  } catch {
    // Stale lock from a crashed boot - reclaim if older than 45s.
    try {
      const raw = readFileSync(path, "utf8");
      const stamped = Number((raw.split(/\r?\n/)[1] || "").trim());
      if (Number.isFinite(stamped) && Date.now() - stamped > 45_000) {
        unlinkSync(path);
        return tryAcquireProxyBootLock();
      }
    } catch {
      /* ignore */
    }
    return null;
  }
}
