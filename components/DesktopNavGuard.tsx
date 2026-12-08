"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const IDLE_RESUME_MS = 5 * 60_000;
const NAV_STUCK_MS = 20_000;
const READY_TIMEOUT_MS = 2_500;

type DesktopApi = {
  retryBoot?: () => Promise<boolean>;
};

function desktopApi(): DesktopApi | undefined {
  return (window as Window & { kjaDesktop?: DesktopApi }).kjaDesktop;
}

function sameOriginDeskPath(href: string) {
  try {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return false;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return false;
    // Soft-nav only — skip downloads / explicit new tabs.
    return true;
  } catch {
    return false;
  }
}

async function probeReady() {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), READY_TIMEOUT_MS);
  try {
    const response = await fetch("/api/desktop/ready", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function touchSession() {
  try {
    await fetch("/api/desktop/session-touch", {
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    // Best-effort cookie refresh after idle.
  }
}

/**
 * Desktop-only: refresh the session after idle, and auto-recover stuck soft-navs
 * when the keep-warm Next host answers /ready but never finishes RSC.
 */
export function DesktopNavGuard() {
  const pathname = usePathname();
  const lastActiveRef = useRef(Date.now());
  const pendingPathRef = useRef<string | null>(null);
  const stuckTimerRef = useRef<number | null>(null);
  const recoveringRef = useRef(false);

  useEffect(() => {
    // Path changed — clear any stuck-nav timer.
    pendingPathRef.current = null;
    if (stuckTimerRef.current !== null) {
      window.clearTimeout(stuckTimerRef.current);
      stuckTimerRef.current = null;
    }
  }, [pathname]);

  useEffect(() => {
    const clearStuckTimer = () => {
      if (stuckTimerRef.current !== null) {
        window.clearTimeout(stuckTimerRef.current);
        stuckTimerRef.current = null;
      }
    };

    const recover = async () => {
      if (recoveringRef.current) return;
      recoveringRef.current = true;
      clearStuckTimer();
      pendingPathRef.current = null;
      try {
        const ready = await probeReady();
        if (!ready) {
          const retried = await desktopApi()?.retryBoot?.();
          if (retried) return;
        }
        window.location.reload();
      } finally {
        // Allow another attempt if reload somehow fails to tear us down.
        window.setTimeout(() => {
          recoveringRef.current = false;
        }, 5_000);
      }
    };

    const refreshIfReady = async () => {
      const ready = await probeReady();
      if (!ready) {
        await desktopApi()?.retryBoot?.();
        return;
      }
      await touchSession();
    };

    // Rotate refresh tokens as soon as the desk shell mounts.
    void refreshIfReady();

    const onResume = () => {
      const now = Date.now();
      const idleFor = now - lastActiveRef.current;
      lastActiveRef.current = now;
      if (document.visibilityState === "hidden") return;
      if (idleFor < IDLE_RESUME_MS) return;
      void refreshIfReady();
    };

    const onActivity = () => {
      lastActiveRef.current = Date.now();
    };

    const onClickCapture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      if (!sameOriginDeskPath(href)) return;

      let nextPath = href;
      try {
        nextPath = new URL(href, window.location.href).pathname;
      } catch {
        return;
      }

      pendingPathRef.current = nextPath;
      clearStuckTimer();
      stuckTimerRef.current = window.setTimeout(() => {
        if (pendingPathRef.current && window.location.pathname !== pendingPathRef.current) {
          void recover();
        }
      }, NAV_STUCK_MS);
    };

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    document.addEventListener("click", onClickCapture, true);

    return () => {
      clearStuckTimer();
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      document.removeEventListener("click", onClickCapture, true);
    };
  }, []);

  return null;
}
