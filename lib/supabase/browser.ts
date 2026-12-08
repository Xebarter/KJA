import { createBrowserClient } from "@supabase/ssr";

function isLoopbackHost(hostname: string) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
}

/**
 * Desktop packs the client with the loopback proxy URL. LAN browsers open the
 * host by IP/hostname, so they must talk to cloud Supabase directly instead of
 * their own machine's 127.0.0.1:47321.
 */
function browserSupabaseUrl() {
  const proxyOrDefault = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const upstream = (process.env.NEXT_PUBLIC_KJA_UPSTREAM_SUPABASE_URL || "").replace(/\/$/, "");
  if (typeof window === "undefined") return proxyOrDefault;
  const host = window.location.hostname;
  if (host && !isLoopbackHost(host) && upstream && !upstream.includes("127.0.0.1")) {
    return upstream;
  }
  return proxyOrDefault;
}

export function createBrowserSupabase() {
  const url = browserSupabaseUrl();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createBrowserClient(url, key);
}
