import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCampusScope } from "@/lib/campus-access";
import type { CampusId } from "@/lib/campuses";
import { loadGrants } from "@/lib/dashboard-access";
import { dashboardAllowed } from "@/lib/dashboard-guard";
import { DESK_SESSION_MS, deskAuthUser } from "@/lib/desk-auth";
import { forgetPrefix, remember } from "@/lib/remember";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { HR_BASE } from "@/lib/hr-nav";

export type HrAuth = {
  supabase: SupabaseClient;
  user: { id: string; email?: string | null };
  profile: { id: string; role: string | null; full_name: string | null; email: string | null };
  grants: Awaited<ReturnType<typeof loadGrants>>;
  campuses: CampusId[];
};

export async function requireHr(...pages: string[]): Promise<HrAuth | { error: string }> {
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not connected yet." };
  const user = await deskAuthUser(supabase);
  if (!user) return { error: "Your session has expired. Sign in again." };
  let session: {
    profile: { id: string; role: string | null; full_name: string | null; email: string | null };
    grants: Awaited<ReturnType<typeof loadGrants>>;
    campuses: CampusId[];
  };
  try {
    session = await remember(`hr-session:${user.id}`, DESK_SESSION_MS, async () => {
      const { data: profile } = await supabase.from("profiles").select("id, role, full_name, email").eq("id", user.id).maybeSingle();
      if (!profile) throw new Error("no-hr-access");
      const grants = await loadGrants(supabase, user.id, profile.role);
      const campuses = await loadCampusScope(supabase, user.id, profile.role, "hr");
      return { profile, grants, campuses };
    });
  } catch {
    return { error: "This account doesn't have access to the HR desk." };
  }
  if (!(await dashboardAllowed(session.grants, "hr", pages))) {
    return {
      error: pages.length
        ? "This account doesn't have access to that page."
        : "This account doesn't have access to the HR desk.",
    };
  }
  return { supabase, user, profile: session.profile, grants: session.grants, campuses: session.campuses };
}

export function refreshHr(...paths: string[]) {
  forgetPrefix("hr-session:");
  forgetPrefix("hr-layout-badges:");
  revalidatePath(HR_BASE, "layout");
  for (const path of paths) revalidatePath(path);
}
