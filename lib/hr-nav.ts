export const HR_BASE = "/hr";

export type HrBadge = "leave" | "payroll" | "openings";

export type HrNavItem = {
  href: string;
  label: string;
  icon: string;
  group: string;
  badge?: HrBadge;
};

export const hrNav: HrNavItem[] = [
  { href: HR_BASE, label: "Overview", icon: "fa-gauge-high", group: "Desk" },
  { href: `${HR_BASE}/employees`, label: "Employees", icon: "fa-id-badge", group: "People" },
  { href: `${HR_BASE}/attendance`, label: "Attendance", icon: "fa-user-check", group: "People" },
  { href: `${HR_BASE}/leave`, label: "Leave", icon: "fa-calendar-days", group: "People", badge: "leave" },
  { href: `${HR_BASE}/payroll`, label: "Payroll", icon: "fa-money-check-dollar", group: "Pay", badge: "payroll" },
  { href: `${HR_BASE}/recruitment`, label: "Recruitment", icon: "fa-user-plus", group: "Talent", badge: "openings" },
  { href: `${HR_BASE}/performance`, label: "Performance", icon: "fa-chart-line", group: "Talent" },
  { href: `${HR_BASE}/training`, label: "Training", icon: "fa-chalkboard", group: "Talent" },
  { href: `${HR_BASE}/reports`, label: "Reports", icon: "fa-chart-column", group: "Insights" },
  { href: `${HR_BASE}/settings`, label: "Settings", icon: "fa-gear", group: "Setup" },
];
