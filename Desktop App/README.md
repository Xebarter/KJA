# KJA Staff Desktop

Windows Electron shell that runs the **same** Next.js staff desks as the website (Admin, Admissions, Accounts, Academics, Teacher). Pages, CSS, and server actions are not reimplemented — they load from a local Next process. A loopback Supabase proxy (SQLite via `sql.js`, so the `Desktop App` folder name with spaces is fine) adds instant reads, offline cache, and a write outbox.

## Architecture

```
Electron splash → local Next (127.0.0.1:47322)
                      ↓
              Supabase proxy (127.0.0.1:47321)
                      ↓
              SQLite cache + outbox  →  real Supabase
```

- `NEXT_PUBLIC_SUPABASE_URL` inside the desktop Next process is the proxy URL.
- The real project URL is `KJA_UPSTREAM_SUPABASE_URL` (falls back to `NEXT_PUBLIC_SUPABASE_URL` from the website `.env` / `.env.local` when that value is not already the proxy).

## Setup

1. Install Node 20+ and npm.
2. From the **website** repo root, ensure `.env` or `.env.local` has:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=…
SUPABASE_SERVICE_ROLE_KEY=…   # optional; used by Next server routes only
```

Optionally set an explicit upstream for the desktop proxy:

```env
KJA_UPSTREAM_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
```

3. From this folder:

```bash
npm install
npm run dev
```

`npm run dev` starts Electron, the proxy, and `next dev` on the fixed ports above.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Electron + proxy + Next (development) |
| `npm test` | Proxy / outbox unit and integration tests |
| `npm run pack` | Production Windows installer (`KJA-Staff-Desktop-Setup-<version>.exe` under `release/`) |
| `npm run typecheck` | Typecheck Electron main / preload / renderer |

## Behaviour

- Sign in with a staff / officer / admin / teacher account (same as the website).
- Stay signed in for at least **5 days** across reopen: auth cookies persist in the `persist:kja` partition, desktop hint cookies last 5 days, and the shell refreshes the session on launch and after idle. Offline auth grace remains 14 days.
- **Ops (required for a hard guarantee):** in the Supabase Dashboard → Authentication → Sessions, keep **Time-box user sessions** and **Inactivity timeout** unset, or set each to at least **120 hours** (5 days). Defaults last indefinitely; a shorter project setting will force re-login for desktop and web alike.
- Sidebar pages prefetch inside the desktop cookie (`kja-desktop=1`) so switches feel instant.
- After login the proxy warms critical desk data (register, subjects, fee setup, calendar, clubs + expenses/attendance, store catalogue/stock/issues/supply, CMS lists, and recently visited URLs) into SQLite.
- Offline for a long stretch: cached REST reads keep working; the last auth user is reused for up to 14 days without renewing the JWT; plain table writes go to a local outbox and flush when the network returns. Offline edits patch cached list bodies so pages do not go blank.
- Online-only (not queued): RPCs, storage uploads, service-role calls, mail, payment gateways, PDF generation that needs live data, and `/api/desktop/team`.
- Collaborative Applications / admission-payments prefer live Supabase while online, and still keep a last snapshot for offline reading.
- Public-site links open in the system browser. Only `127.0.0.1:47322` stays in the desk window.

## Shared host PC (RDP) vs independent installs

**Independent PC** (default): install Staff Desktop on a strong machine. That PC keeps its own offline cache under the Windows user `AppData` folder. Works offline alone.

**Shared host PC** (weak client terminals): install once on a capable host. Enable **Network → Shared host PC** (or set `KJA_DESKTOP_SHARED_HOST=1`). Concurrent staff use MSTSC into that host (or a desktop shortcut to Staff Desktop on the host) and each signs in with their own account.

- One machine-wide offline cache: `C:\ProgramData\KJA Staff Desktop\kja-proxy.sqlite`
- One keep-warm Next (`127.0.0.1:47322`) and one detached proxy (`127.0.0.1:47321`) shared by every RDP session
- Quitting one Electron window does **not** stop the shared proxy/Next for other users
- No extra firewall ports — everything stays on loopback on the host
- Keep the host powered; put a Staff Desktop shortcut on each RDP user’s desktop

Stronger PCs on the network should keep a normal independent install (shared host off) so they are not tied to the host PC.

## Packaging notes

1. `npm run pack` builds the website with `KJA_DESKTOP=1` and `KJA_DESKTOP_PACK=1` (`distDir: .next-desktop`, `output: 'standalone'`, router `staleTimes.dynamic` ≈ 1 hour).
2. The pack build bakes `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:47321` into the client so login uses the loopback proxy; `KJA_UPSTREAM_SUPABASE_URL` keeps the real project URL for the proxy.
3. `pack:next` also writes `resources/desktop.env` (upstream URL + anon key) so the installed app can start without a developer `.env` on the machine.
4. electron-builder copies `.next-desktop/standalone`, `public`, and `desktop.env` into the app resources.
5. An `afterPack` hook copies `standalone/node_modules` (electron-builder drops root `node_modules`) and CSS/JS into `.next-desktop/static` (custom `distDir`).
6. Cold start shows an instant native splash; the first open after install still waits on Next.js, then later clicks reuse the warm desks process.
7. Do **not** run website `next dev` and Desktop App at the same time against a shared cache — they use separate folders (`.next` vs `.next-desktop`).
8. Installer output is under `Desktop App/release/` (`KJA-Staff-Desktop-Setup-<version>.exe`).
9. Close any running Staff Desktop (and free `release/win-unpacked`) before packing — Windows locks `app.asar` otherwise.
10. Apply pending Supabase SQL (through `0101_hr_careers_bridge.sql`) on the live project before relying on Logs / club expenses / consent offline snapshots / the HR Management desk and careers bridge.
11. `pack:next` deletes `.next-desktop` before building so a prior Desktop `next dev` cannot leave a truncated App Router manifest (that showed as a black desk after install).

## Website hooks (desktop-gated)

These only activate when `KJA_DESKTOP=1` and/or the `kja-desktop=1` cookie is present:

- [`next.config.ts`](../next.config.ts) — standalone + long dynamic stale time for offline soft-nav
- [`components/DeskWarmup.tsx`](../components/DeskWarmup.tsx) — eager nav prefetch into the client router + proxy cache
- [`components/DesktopSyncBar.tsx`](../components/DesktopSyncBar.tsx) — offline / outbox / hydrate strip
- Desk shells under `components/admin`, `office`, `accounts`, `academics`, `teacher`, `library`, `store`
