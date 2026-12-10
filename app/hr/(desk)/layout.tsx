import { HrShell } from "@/components/hr/Shell";
import { shellPages } from "@/lib/dashboard-access";
import { schemaHint } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { ROLE_LABELS } from "@/lib/office-nav";
import { remember } from "@/lib/remember";

export const dynamic = "force-dynamic";

export default async function HrDeskLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireHr();
  const badges = { leave: 0, payroll: 0, openings: 0 };
  let person = { name: "HR", email: "", role: "HR officer" };
  let pages: string[] | null = null;
  let canSwitch = false;
  let home = "/hr";

  if (!("error" in auth)) {
    const email = auth.user.email ?? "";
    person = {
      name: auth.profile.full_name?.trim() || email || person.name,
      email,
      role: ROLE_LABELS[auth.profile.role ?? ""] ?? (auth.profile.role === "hr" ? "HR officer" : person.role),
    };
    const shell = shellPages(auth.grants, "hr");
    pages = shell.pages;
    canSwitch = shell.canSwitch;
    home = shell.home;

    const pack = await remember(`hr-layout-badges:${auth.user.id}`, 20_000, async () => {
      const [leave, payroll, openings] = await Promise.all([
        auth.supabase.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
        auth.supabase.from("hr_payroll_runs").select("id", { count: "exact", head: true }).eq("status", "draft"),
        auth.supabase.from("hr_job_openings").select("id", { count: "exact", head: true }).eq("status", "open"),
      ]);
      return {
        leave: schemaHint(leave.error?.message) ? 0 : leave.count ?? 0,
        payroll: schemaHint(payroll.error?.message) ? 0 : payroll.count ?? 0,
        openings: schemaHint(openings.error?.message) ? 0 : openings.count ?? 0,
      };
    });
    badges.leave = pack.leave;
    badges.payroll = pack.payroll;
    badges.openings = pack.openings;
  }

  return (
    <HrShell person={person} badges={badges} pages={pages} canSwitch={canSwitch} home={home}>
      {"error" in auth ? (
        <div className="app-page ofc-page hr-page">
          <div className="admin-card app-notice">
            <i className="fa-solid fa-lock" aria-hidden="true" />
            <div>
              <h2>HR Management</h2>
              <p>{auth.error}</p>
            </div>
          </div>
        </div>
      ) : (
        children
      )}
    </HrShell>
  );
}
