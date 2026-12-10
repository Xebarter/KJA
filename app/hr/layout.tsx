import type { Metadata } from "next";
import "../admin/admin.css";
import "../admin/(panel)/applications/applications.css";
import "../admissions_office/office.css";
import "./hr.css";

export const metadata: Metadata = {
  title: { default: "HR Management", template: "%s | KJA HR" },
  robots: { index: false, follow: false },
};

export default function HrRootLayout({ children }: { children: React.ReactNode }) {
  return <div className="kja-admin kja-office kja-hr">{children}</div>;
}
