import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InfoCrumbs } from "@/components/site/InfoParts";
import { Prose } from "@/components/site/Views";
import { composeCareers } from "@/lib/contact-pages";
import { findBySlug, getContent } from "@/lib/content";
import { kampalaClock } from "@/lib/events-calendar";
import { formatEventDate } from "@/lib/format";
import { plainText, SITE_URL } from "@/lib/newsroom";
import { renderOnFirstVisit } from "@/lib/site-cache";
import "../../contact.css";

const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);

function mailto(email: string, subject: string) {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}

export function generateStaticParams() {
  return renderOnFirstVisit();
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isId(id)) return { title: "Vacancy" };
  const content = await getContent();
  const role = content.vacancies.find((row) => row.id === id && row.published !== false);
  if (!role) return { title: "Vacancy" };
  const description = role.summary || plainText(role.body || "").slice(0, 160) || "Careers at Kampala Junior Academy.";
  return {
    title: role.title,
    description,
    alternates: { canonical: `${SITE_URL}/vacancies/${id}` },
    openGraph: {
      title: `${role.title} | Kampala Junior Academy`,
      description,
      type: "website",
    },
  };
}

export default async function VacancyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();

  const content = await getContent();
  const page = findBySlug(content.pages, "vacancies");
  if (!page) notFound();

  const today = kampalaClock().today;
  const data = composeCareers(page, content, today);
  const role = data.openings.find((item) => item.id === id);
  if (!role) notFound();

  const email = role.apply_email || data.email;
  const applyHref = `/vacancies/apply?role=${role.id}`;
  const meta = [
    role.employment_type ? { icon: "far fa-clock", text: role.employment_type } : null,
    role.location ? { icon: "fas fa-location-dot", text: role.location } : null,
    role.department ? { icon: "fas fa-sitemap", text: role.department } : null,
    role.positions && role.positions > 1 ? { icon: "fas fa-users", text: `${role.positions} positions` } : null,
    role.start_date ? { icon: "fas fa-flag-checkered", text: `Starts ${formatEventDate(role.start_date)}` } : null,
    role.salary ? { icon: "fas fa-money-bill-wave", text: role.salary } : null,
    role.closes_on ? { icon: "far fa-calendar", text: `Apply by ${formatEventDate(role.closes_on)}` } : null,
  ].filter(Boolean) as { icon: string; text: string }[];

  return (
    <main id="main" className="kja-ip kja-ct kja-ct--careers kja-ct--vacancy">
      <header className="kja-ab-hero kja-ip-hero kja-ct-hero">
        <div className="container">
          <InfoCrumbs trail={[["Contact us", "/contact-us"], ["Staff vacancies", "/vacancies"]]} current={role.title} />
          <div className="kja-ip-hero-grid">
            <div className="kja-ip-hero-copy">
              <span className="kja-nr-kicker kja-nr-kicker--light">
                <i className="fas fa-briefcase" aria-hidden="true" /> Open role
              </span>
              <h1 className="kja-nr-hero-title kja-ip-title">
                <span>{role.title}</span>
              </h1>
              {role.summary ? <p className="kja-nr-hero-lede">{role.summary}</p> : null}
              {meta.length ? (
                <ul className="kja-ab-hero-levels" aria-label="Role details">
                  {meta.map((item) => (
                    <li key={item.text}>
                      <i className={item.icon} aria-hidden="true" /> {item.text}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="kja-nr-hero-actions">
                <Link href={applyHref} className="kja-nr-btn kja-nr-btn--gold">
                  Apply online <i className="fas fa-file-arrow-up" aria-hidden="true" />
                </Link>
                <Link href="/vacancies" className="kja-nr-btn kja-nr-btn--ghost">
                  All vacancies
                </Link>
              </div>
            </div>
            <aside className="kja-ip-glass kja-ct-glass" aria-label="How to apply">
              <span className="kja-ip-glass-label">How to apply</span>
              <ul className="kja-ip-glass-list">
                <li>
                  <span>
                    <i className="fas fa-file-lines" aria-hidden="true" /> Upload CV (PDF, Word or image)
                  </span>
                </li>
                <li>
                  <span>
                    <i className="fas fa-paperclip" aria-hidden="true" /> Add certificates if you have them
                  </span>
                </li>
                <li>
                  <span>
                    <i className="fas fa-clock" aria-hidden="true" /> Takes about 5 minutes
                  </span>
                </li>
              </ul>
              <div className="kja-ip-glass-foot">
                <Link href={applyHref} className="kja-ct-submit">
                  Start application <i className="fas fa-arrow-right" aria-hidden="true" />
                </Link>
              </div>
            </aside>
          </div>
        </div>
      </header>

      <section className="container kja-ip-section kja-ct-vacancy-detail">
        <div className="kja-ct-vacancy-main">
          <div className="kja-ab-head">
            <span className="kja-nr-kicker">Job description</span>
            <h2 className="kja-ab-title">
              About this <span>role</span>
            </h2>
          </div>
          {role.body ? (
            <div className="kja-ct-role-body kja-ct-vacancy-body">
              <Prose html={role.body} />
            </div>
          ) : (
            <p className="kja-ct-role-summary">
              Full details are available from our HR team. Apply online and we&apos;ll share more during screening.
            </p>
          )}
        </div>

        <aside className="kja-ct-vacancy-aside" aria-label="Apply for this role">
          <div className="kja-ct-vacancy-cta">
            <h2>Ready to apply?</h2>
            <p>Submit your CV and supporting documents online. Our HR team reviews every application.</p>
            <Link href={applyHref} className="kja-ct-submit">
              Apply for this role <i className="fas fa-arrow-right" aria-hidden="true" />
            </Link>
            <p className="kja-ct-vacancy-email">
              Questions?{" "}
              <a href={mailto(email, `Careers question: ${role.title}`)}>{email}</a>
            </p>
          </div>
        </aside>
      </section>
    </main>
  );
}
