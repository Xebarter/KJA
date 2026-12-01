import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  applyOptimisticWrite,
  assignCompositeIds,
  ensureIds,
  isPlainTableWrite,
  localEntityId,
  parseRestTable,
  setBearerAuth,
  stripSyntheticIds,
} from "../src/proxy/outbox";
import { ProxyStore } from "../src/proxy/store";
import { isServiceRoleRequest, userIdFromAuthHeader } from "../src/proxy/jwt";
import { startProxy, type ProxyHandle } from "../src/proxy/server";

function makeJwt(sub: string, expSecondsFromNow = 3600): string {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + expSecondsFromNow }),
  ).toString("base64url");
  return `${header}.${payload}.sig`;
}

describe("jwt helpers", () => {
  it("reads user id from Bearer token", () => {
    const token = makeJwt("user-1");
    expect(userIdFromAuthHeader(`Bearer ${token}`)).toBe("user-1");
  });

  it("detects service role bearer", () => {
    expect(isServiceRoleRequest("Bearer secret-service", "secret-service")).toBe(true);
    expect(isServiceRoleRequest("Bearer other", "secret-service")).toBe(false);
  });
});

describe("outbox helpers", () => {
  it("sets a single Authorization header (dual casing breaks PostgREST JWTs)", () => {
    const token = makeJwt("user-1");
    const headers: Record<string, string> = {
      Authorization: "Bearer stale",
      apikey: "anon",
    };
    setBearerAuth(headers, token);
    const authKeys = Object.keys(headers).filter((key) => key.toLowerCase() === "authorization");
    expect(authKeys).toEqual(["authorization"]);
    expect(headers.authorization).toBe(`Bearer ${token}`);
    expect(headers.Authorization).toBeUndefined();
    // Joining both casings is exactly how upstream reported "got 5" JWT parts.
    expect(`${headers.authorization}, Bearer ${token}`.replace(/^Bearer\s+/i, "").split(".")).toHaveLength(5);
  });

  it("parses rest table paths", () => {
    expect(parseRestTable("/rest/v1/students")).toBe("students");
    expect(parseRestTable("/rest/v1/rpc/foo")).toBeNull();
  });

  it("flags plain table writes only", () => {
    expect(isPlainTableWrite("POST", "/rest/v1/students")).toBe(true);
    expect(isPlainTableWrite("POST", "/rest/v1/rpc/do")).toBe(false);
    expect(isPlainTableWrite("POST", "/storage/v1/object/bucket/x")).toBe(false);
  });

  it("assigns ids for offline inserts", () => {
    const { body, assigned } = ensureIds({ name: "Ada" });
    expect(assigned).toHaveLength(1);
    expect((body as { id: string }).id).toBe(assigned[0]);
  });

  it("stamps club_attendance composite ids and strips them for upstream", () => {
    const row = { session_id: "s1", student_id: "p1", status: "present" };
    const stamped = assignCompositeIds("club_attendance", row) as { id: string; session_id: string };
    expect(stamped.id).toBe(localEntityId("club_attendance", row));
    expect(stripSyntheticIds("club_attendance", stamped)).toEqual(row);
  });
});

describe("ProxyStore + optimistic writes", () => {
  let dir: string;
  let store: ProxyStore;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "kja-proxy-"));
    store = await ProxyStore.open(join(dir, "test.sqlite"));
  });

  afterEach(() => {
    store?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves cached GETs and tracks get log", () => {
    store.putCache({
      user_id: "u1",
      url: "https://example.supabase.co/rest/v1/students",
      method: "GET",
      status: 200,
      headers: JSON.stringify({ "content-type": "application/json" }),
      body: Buffer.from("[]"),
      fetched_at: Date.now(),
      table_name: "students",
    });
    store.touchGetLog("u1", "https://example.supabase.co/rest/v1/students");
    const hit = store.getCache("u1", "https://example.supabase.co/rest/v1/students");
    expect(hit?.status).toBe(200);
    expect(store.recentGets("u1", 10)).toEqual([
      "https://example.supabase.co/rest/v1/students",
    ]);
  });

  it("ingests club_attendance rows without an id column", () => {
    store.ingestJsonArray("u1", "club_attendance", [
      { session_id: "s1", student_id: "p1", status: "present", note: "" },
    ]);
    const id = localEntityId("club_attendance", { session_id: "s1", student_id: "p1" });
    expect(id).toBeTruthy();
    expect(store.getEntity("u1", "club_attendance", id!)?.status).toBe("present");
  });

  it("ingests report assessment parts that have no id column", () => {
    const row = { report_card_id: "card", subject_id: "maths", set_key: "midterm", score: 70, label: "Midterm" };
    store.ingestJsonArray("u1", "report_line_parts", [row]);
    const id = localEntityId("report_line_parts", row);
    expect(id).toBe("card::maths::midterm");
    expect(store.getEntity("u1", "report_line_parts", id!)?.score).toBe(70);
    const stamped = assignCompositeIds("report_line_parts", row) as { id: string };
    expect(stripSyntheticIds("report_line_parts", stamped)).toEqual(row);
  });

  it("applies offline insert then keeps pending outbox", () => {
    const result = applyOptimisticWrite(
      store,
      "u1",
      "POST",
      "/rest/v1/class_notices",
      "?select=*",
      Buffer.from(JSON.stringify({ title: "Hello" })),
    );
    expect(result.status).toBe(201);
    const parsed = JSON.parse(result.body.toString("utf8")) as { id: string; title: string };
    expect(parsed.title).toBe("Hello");
    expect(parsed.id).toBeTruthy();
    expect(store.getEntity("u1", "class_notices", parsed.id)?.title).toBe("Hello");

    store.enqueueOutbox({
      user_id: "u1",
      method: "POST",
      url: "https://example.supabase.co/rest/v1/class_notices",
      headers: "{}",
      body: Buffer.from(JSON.stringify(parsed)),
    });
    expect(store.pendingCount()).toBe(1);
  });

  it("patches cached list bodies instead of wiping them on offline insert", () => {
    store.putCache({
      user_id: "u1",
      url: "https://example.supabase.co/rest/v1/class_notices?select=*",
      method: "GET",
      status: 200,
      headers: JSON.stringify({ "content-type": "application/json" }),
      body: Buffer.from(JSON.stringify([{ id: "n1", title: "Old" }])),
      fetched_at: Date.now(),
      table_name: "class_notices",
    });
    const result = applyOptimisticWrite(
      store,
      "u1",
      "POST",
      "/rest/v1/class_notices",
      "?select=*",
      Buffer.from(JSON.stringify({ title: "New note" })),
    );
    expect(result.status).toBe(201);
    const cached = store.getCache("u1", "https://example.supabase.co/rest/v1/class_notices?select=*");
    const rows = JSON.parse(String(cached?.body)) as { title: string }[];
    expect(rows.some((row) => row.title === "New note")).toBe(true);
    expect(rows.some((row) => row.title === "Old")).toBe(true);
  });

  it("caches auth user for offline reuse", () => {
    store.putAuthUser("u1", Math.floor(Date.now() / 1000) + 3600, '{"id":"u1"}', "{}");
    const row = store.getAuthUser("u1");
    expect(row?.body).toContain("u1");
  });
});

describe("startProxy integration", () => {
  let dir: string;
  let upstream: ReturnType<typeof createServer>;
  let upstreamPort: number;
  let proxy: ProxyHandle | null = null;

  let applicationsHits = 0;

  beforeEach(async () => {
    applicationsHits = 0;
    dir = mkdtempSync(join(tmpdir(), "kja-proxy-int-"));
    upstream = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = req.url || "/";
      if (url.startsWith("/auth/v1/health")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
        return;
      }
      if (url.startsWith("/rest/v1/students") && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify([
            { id: "1", name: "Ada", full_name: "Ada", status: "active", sex: "M" },
            { id: "2", name: "Bea", full_name: "Bea", status: "active", sex: "F" },
          ]),
        );
        return;
      }
      if (url.startsWith("/rest/v1/students") && req.method === "HEAD") {
        res.writeHead(200, {
          "content-type": "application/json",
          "content-range": "*/2",
          "preference-applied": "count=exact",
        });
        res.end();
        return;
      }
      if (url.startsWith("/rest/v1/students") && req.method === "POST") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify([{ id: "3", name: "New", status: "active" }]));
        return;
      }
      if (url.startsWith("/rest/v1/applications") && req.method === "GET") {
        applicationsHits += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify([{ id: "app-1", status: "received" }]));
        return;
      }
      if (url.startsWith("/rest/v1/applications") && req.method === "PATCH") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify([{ id: "app-1", status: "offered" }]));
        return;
      }
      if (url.startsWith("/rest/v1/point_awards") && req.method === "GET") {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (!url.includes("missing-range=1")) headers["content-range"] = "0-0/1";
        res.writeHead(206, headers);
        res.end(JSON.stringify([{ id: "a1", points: 2 }]));
        return;
      }
      res.writeHead(404);
      res.end("no");
    });
    await new Promise<void>((resolve) => {
      upstream.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = upstream.address();
    upstreamPort = typeof addr === "object" && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await proxy?.close();
    proxy = null;
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  });

  it("cache hit on second GET; RPC and service-role refuse offline; table writes queue", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      serviceRoleKey: "service-secret",
      dbPath: join(dir, "p.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;

    const token = makeJwt("user-a");
    const first = await fetch(`${base}/rest/v1/students`, {
      headers: {
        apikey: "anon",
        Authorization: `Bearer ${token}`,
      },
    });
    expect(first.status).toBe(200);
    expect(first.headers.get("x-kja-cache")).toBeNull();

    const second = await fetch(`${base}/rest/v1/students`, {
      headers: {
        apikey: "anon",
        Authorization: `Bearer ${token}`,
      },
    });
    expect(second.status).toBe(200);
    expect(second.headers.get("x-kja-cache")).toBe("fresh");

    proxy.setOnline(false);
    const offlineWrite = await fetch(`${base}/rest/v1/rpc/do_thing`, {
      method: "POST",
      headers: {
        apikey: "anon",
        Authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(offlineWrite.status).toBe(503);

    const serviceOffline = await fetch(`${base}/rest/v1/students`, {
      method: "POST",
      headers: {
        apikey: "service-secret",
        Authorization: `Bearer service-secret`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Nope" }),
    });
    expect(serviceOffline.status).toBe(503);
    expect(proxy.store.pendingCount()).toBe(0);

    const queued = await fetch(`${base}/rest/v1/students`, {
      method: "POST",
      headers: {
        apikey: "anon",
        Authorization: `Bearer ${token}`,
        "content-type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({ name: "Offline kid" }),
    });
    expect(queued.status).toBe(201);
    expect(proxy.store.pendingCount()).toBe(1);
  });

  it("answers CORS preflight from the local Next origin", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "cors.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const preflight = await fetch(`${base}/auth/v1/token?grant_type=password`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:47322",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,apikey,content-type,x-client-info",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("http://localhost:47322");
    expect(preflight.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it("always round-trips applications GETs when online so desks CRUD Supabase", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "apps.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const token = makeJwt("user-a");
    const headers = { apikey: "anon", Authorization: `Bearer ${token}` };

    const first = await fetch(`${base}/rest/v1/applications?select=id,status`, { headers });
    expect(first.status).toBe(200);
    expect(first.headers.get("x-kja-cache")).toBeNull();
    expect(applicationsHits).toBe(1);

    const second = await fetch(`${base}/rest/v1/applications?select=id,status`, { headers });
    expect(second.status).toBe(200);
    expect(second.headers.get("x-kja-cache")).toBeNull();
    expect(applicationsHits).toBe(2);

    const patch = await fetch(`${base}/rest/v1/applications?id=eq.app-1`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ status: "offered" }),
    });
    expect(patch.status).toBe(200);

    const third = await fetch(`${base}/rest/v1/applications?select=id,status`, { headers });
    expect(third.status).toBe(200);
    expect(applicationsHits).toBe(3);

    // Offline still has the last snapshot from online visits.
    proxy.setOnline(false);
    const offline = await fetch(`${base}/rest/v1/applications?select=id,status`, { headers });
    expect(offline.status).toBe(200);
    expect(offline.headers.get("x-kja-cache")).toBe("offline");
    expect(applicationsHits).toBe(3);
  });

  it("keeps list caches after an offline insert", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "patch-cache.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const token = makeJwt("user-a");
    const headers = { apikey: "anon", Authorization: `Bearer ${token}` };

    const warm = await fetch(`${base}/rest/v1/students?status=eq.active`, { headers });
    expect(warm.status).toBe(200);

    proxy.setOnline(false);
    const created = await fetch(`${base}/rest/v1/students`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ full_name: "Offline Ada", status: "active" }),
    });
    expect(created.status).toBe(201);

    const list = await fetch(`${base}/rest/v1/students?status=eq.active`, { headers });
    expect(list.status).toBe(200);
    const rows = (await list.json()) as { full_name?: string }[];
    expect(rows.some((row) => row.full_name === "Offline Ada")).toBe(true);
  });

  it("serves auth user offline after JWT expiry within grace", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "auth-grace.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    proxy.store.putAuthUser("user-a", Math.floor(Date.now() / 1000) + 3600, JSON.stringify({ id: "user-a" }), "{}");

    proxy.setOnline(false);
    const expired = makeJwt("user-a", -60);
    const res = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: "anon", Authorization: `Bearer ${expired}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-kja-cache")).toBe("offline-grace");
    expect(await res.json()).toEqual({ id: "user-a" });
  });

  it("answers offline list filters with in() and ilike or-groups from entities", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "filter-synth.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const token = makeJwt("user-a");
    const headers = { apikey: "anon", Authorization: `Bearer ${token}` };

    const warm = await fetch(`${base}/rest/v1/students?select=*`, { headers });
    expect(warm.status).toBe(200);

    proxy.setOnline(false);
    const filtered = await fetch(
      `${base}/rest/v1/students?select=id,full_name,status&status=in.(active)&or=(full_name.ilike.%25Ada%25,name.ilike.%25Ada%25)&order=full_name.asc`,
      { headers },
    );
    expect(filtered.status).toBe(200);
    expect(filtered.headers.get("x-kja-cache")).toBe("entities");
    const rows = (await filtered.json()) as { full_name?: string; name?: string }[];
    expect(rows.some((row) => (row.full_name || row.name) === "Ada")).toBe(true);
  });

  it("answers offline HEAD Prefer count=exact from entities", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "head-count.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const token = makeJwt("user-a");
    const headers = {
      apikey: "anon",
      Authorization: `Bearer ${token}`,
      Prefer: "count=exact",
    };

    // Warm the table cache + entities via a normal GET (hydrate-style).
    const warm = await fetch(`${base}/rest/v1/students?select=id,status,sex&status=eq.active`, {
      headers: { apikey: "anon", Authorization: `Bearer ${token}` },
    });
    expect(warm.status).toBe(200);

    proxy.setOnline(false);

    const head = await fetch(`${base}/rest/v1/students?select=id&status=eq.active`, {
      method: "HEAD",
      headers,
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("x-kja-cache")).toMatch(/offline|entities/);
    expect(head.headers.get("content-range")).toMatch(/\/\d+$/);

    const boys = await fetch(`${base}/rest/v1/students?select=id&status=eq.active&sex=eq.M`, {
      method: "HEAD",
      headers,
    });
    expect(boys.status).toBe(200);
    expect(boys.headers.get("content-range")).toBeTruthy();
  });

  it("caches online HEAD counts and replays them offline", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "head-cache.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const token = makeJwt("user-a");
    const headers = {
      apikey: "anon",
      Authorization: `Bearer ${token}`,
      Prefer: "count=exact",
    };

    const online = await fetch(`${base}/rest/v1/students?select=id&status=eq.active`, {
      method: "HEAD",
      headers,
    });
    expect(online.status).toBe(200);
    expect(online.headers.get("content-range")).toBeTruthy();

    proxy.setOnline(false);
    const offline = await fetch(`${base}/rest/v1/students?select=id&status=eq.active`, {
      method: "HEAD",
      headers,
    });
    expect(offline.status).toBe(200);
    expect(offline.headers.get("x-kja-cache")).toBe("offline");
    expect(offline.headers.get("content-range")).toBe(online.headers.get("content-range"));
  });

  it("replays Content-Range on a cached 206 so the awards query can be read", async () => {
    proxy = await startProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      anonKey: "anon",
      dbPath: join(dir, "awards.sqlite"),
      port: 0,
    });
    const base = `http://127.0.0.1:${proxy.port}`;
    const token = makeJwt("user-a");
    const headers = { apikey: "anon", Authorization: `Bearer ${token}` };

    const first = await fetch(`${base}/rest/v1/point_awards?term_id=eq.1`, { headers });
    expect(first.status).toBe(206);
    expect(first.headers.get("content-range")).toBe("0-0/1");

    const second = await fetch(`${base}/rest/v1/point_awards?term_id=eq.1`, { headers });
    expect(second.status).toBe(206);
    expect(second.headers.get("content-range")).toBe("0-0/1");
    expect(second.headers.get("x-kja-cache")).toBe("fresh");
    expect(await second.json()).toEqual([{ id: "a1", points: 2 }]);

    const bare = await fetch(`${base}/rest/v1/point_awards?missing-range=1`, { headers });
    expect(bare.status).toBe(206);
    const replay = await fetch(`${base}/rest/v1/point_awards?missing-range=1`, { headers });
    expect(replay.status).toBe(200);
    expect(replay.headers.get("content-range")).toBeNull();
    expect(await replay.json()).toEqual([{ id: "a1", points: 2 }]);
  });
});
