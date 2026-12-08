import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET_USER_MS = 3_500;

/**
 * Desktop resume probe: refresh the Supabase session after idle without hanging.
 * Called from DesktopChrome when the window becomes visible again.
 */
export async function GET() {
  const jar = await cookies();
  if (jar.get("kja-desktop")?.value !== "1") {
    return NextResponse.json({ ok: false, error: "desktop-only" }, { status: 403 });
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "unconfigured" }, { status: 503 });
  }

  const userData = await Promise.race([
    supabase.auth.getUser().then((result) => result.data),
    new Promise<{ user: null }>((resolve) => {
      setTimeout(() => resolve({ user: null }), GET_USER_MS);
    }),
  ]);

  if (!userData.user) {
    return new NextResponse(null, { status: 401 });
  }
  return new NextResponse(null, { status: 204 });
}
