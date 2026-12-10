"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ActionForm } from "@/components/hr/ActionForm";
import { OpeningComposer, type OpeningComposerValues } from "@/components/hr/OpeningComposer";
import {
  importOnlineApplications,
  publishOpeningOnline,
  saveCandidate,
} from "@/app/hr/(desk)/actions";
import {
  CANDIDATE_STAGE_LABELS,
  EMPLOYMENT_LABELS,
  formatDay,
  initialsName,
  type CandidateStage,
  type OpeningStatus,
} from "@/lib/hr";
import { HR_BASE } from "@/lib/hr-nav";

export type RecruitmentOpening = {
  id: string;
  number: string;
  title: string;
  status: OpeningStatus | string;
  openings: number;
  campus: string;
  closes_on: string | null;
  department?: string | null;
  department_id?: string | null;
  vacancy_id?: string | null;
  vacancy_published?: boolean;
  summary?: string;
  body?: string;
  salary?: string;
  start_date?: string | null;
  apply_email?: string;
  employment_type?: string;
};

export type RecruitmentCandidate = {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  stage: CandidateStage | string;
  opening_id: string;
  notes: string;
  opening_title?: string | null;
  opening_number?: string | null;
  job_application_id?: string | null;
};

export type InboundApplicationRow = {
  id: string;
  vacancy_id: string | null;
  vacancy_title: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  status: string;
  created_at: string;
  opening_id: string | null;
  opening_title: string | null;
  document_count?: number;
};

const PIPELINE: CandidateStage[] = ["applied", "screen", "interview", "offer"];
const CLOSED: CandidateStage[] = ["hired", "rejected"];

type Compose = "none" | "opening" | "candidate";

export function RecruitmentDesk({
  openings,
  candidates,
  inbound,
  departments,
  vacancies,
}: {
  openings: RecruitmentOpening[];
  candidates: RecruitmentCandidate[];
  inbound: InboundApplicationRow[];
  departments: { id: string; name: string }[];
  vacancies: { id: string; title: string; published: boolean }[];
}) {
  const [compose, setCompose] = useState<Compose>("none");
  const [editing, setEditing] = useState<OpeningComposerValues | null>(null);
  const [openingFilter, setOpeningFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [showClosed, setShowClosed] = useState(false);

  const openRoles = openings.filter((row) => row.status === "open");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates.filter((row) => {
      if (openingFilter !== "all" && row.opening_id !== openingFilter) return false;
      if (!q) return true;
      const hay = `${row.full_name} ${row.email} ${row.phone} ${row.opening_title || ""} ${row.notes || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [candidates, openingFilter, query]);

  const closedCount = filtered.filter((row) => CLOSED.includes(row.stage as CandidateStage)).length;
  const inboundFiltered =
    openingFilter === "all" ? inbound : inbound.filter((row) => row.opening_id === openingFilter);

  function toggleCompose(next: Compose) {
    setCompose((current) => {
      if (current === next) {
        setEditing(null);
        return "none";
      }
      if (next === "opening") setEditing(null);
      return next;
    });
  }

  function startEdit(row: RecruitmentOpening) {
    setEditing({
      id: row.id,
      number: row.number,
      title: row.title,
      department_id: row.department_id || "",
      status: row.status || "open",
      employment_type: row.employment_type || "full_time",
      openings: row.openings || 1,
      campus: row.campus || "",
      closes_on: row.closes_on || "",
      salary: row.salary || "",
      start_date: row.start_date || "",
      apply_email: row.apply_email || "",
      summary: row.summary || "",
      body: row.body || "",
      vacancy_id: row.vacancy_id || "",
      publish_online: Boolean(row.vacancy_published || row.vacancy_id),
    });
    setCompose("opening");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="hr-recruit">
      <div className="hr-recruit-toolbar">
        <div className="hr-recruit-filters">
          <label>
            Role
            <select value={openingFilter} onChange={(event) => setOpeningFilter(event.target.value)}>
              <option value="all">All openings</option>
              {openings.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title}
                  {row.vacancy_published ? " · live" : row.vacancy_id ? " · draft web" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Search
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Candidate name, email…"
            />
          </label>
        </div>
        <div className="hr-recruit-actions">
          <button
            type="button"
            className={`hr-btn is-soft is-compact${compose === "candidate" ? " is-active" : ""}`}
            onClick={() => toggleCompose("candidate")}
          >
            <i className="fa-solid fa-user-plus" aria-hidden="true" />
            Add candidate
          </button>
          <button
            type="button"
            className={`hr-btn is-gold is-compact${compose === "opening" && !editing ? " is-active" : ""}`}
            onClick={() => toggleCompose("opening")}
          >
            <i className="fa-solid fa-globe" aria-hidden="true" />
            Post / new opening
          </button>
        </div>
      </div>

      {compose === "opening" ? (
        <OpeningComposer
          key={editing?.id || "new"}
          departments={departments}
          vacancies={vacancies}
          initial={editing}
          onClose={() => {
            setCompose("none");
            setEditing(null);
          }}
          onSaved={() => {
            setCompose("none");
            setEditing(null);
          }}
        />
      ) : null}

      {compose === "candidate" ? (
        <section className="hr-recruit-compose is-candidate">
          <header>
            <div>
              <h2>Add candidate</h2>
              <p>Manual entry for walk-ins or referrals</p>
            </div>
            <button type="button" className="hr-btn is-ghost is-compact" onClick={() => setCompose("none")}>
              Close
            </button>
          </header>
          <ActionForm
            action={async (formData) => {
              const result = await saveCandidate(formData);
              if (result.ok) setCompose("none");
              return result;
            }}
          >
            <div className="hr-form-grid is-3">
              <label>
                Opening
                <select name="opening_id" required defaultValue={openingFilter !== "all" ? openingFilter : ""}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {(openRoles.length ? openRoles : openings).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Full name
                <input name="full_name" required />
              </label>
              <label>
                Stage
                <select name="stage" defaultValue="applied">
                  {Object.entries(CANDIDATE_STAGE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Email
                <input name="email" type="email" />
              </label>
              <label>
                Phone
                <input name="phone" />
              </label>
            </div>
            <label>
              Notes
              <textarea name="notes" placeholder="Optional screening notes" />
            </label>
            <div className="hr-form-actions">
              <button type="button" className="hr-btn is-ghost is-compact" onClick={() => setCompose("none")}>
                Cancel
              </button>
              <button type="submit" className="hr-btn is-navy is-compact">
                Add to pipeline
              </button>
            </div>
          </ActionForm>
        </section>
      ) : null}

      {inboundFiltered.length ? (
        <section className="hr-recruit-inbox">
          <header className="hr-recruit-section-head">
            <div>
              <h2>Online applications</h2>
              <p>
                {inboundFiltered.length} waiting from /vacancies
                {openingFilter !== "all" ? " for this role" : ""}
              </p>
            </div>
            <ActionForm action={importOnlineApplications}>
              {openingFilter !== "all" ? <input type="hidden" name="opening_id" value={openingFilter} /> : null}
              <button type="submit" className="hr-btn is-navy is-compact">
                Import all
              </button>
            </ActionForm>
          </header>
          <ul className="hr-recruit-inbox-list">
            {inboundFiltered.map((row) => (
              <li key={row.id}>
                <div className="hr-recruit-card-top">
                  <span className="hr-avatar" aria-hidden="true">
                    {initialsName(row.full_name)}
                  </span>
                  <div>
                    <strong>{row.full_name}</strong>
                    <span>
                      {row.opening_title || row.vacancy_title || "Role"} · {formatDay(row.created_at)}
                    </span>
                  </div>
                </div>
                <div className="hr-recruit-inbox-meta">
                  <span>{row.email}</span>
                  {row.phone ? <span>{row.phone}</span> : null}
                  <span className="hr-chip is-warn">{row.status}</span>
                  <span className="hr-chip is-info">
                    {row.document_count ?? 0} doc{(row.document_count ?? 0) === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="hr-inline-actions">
                  <Link
                    className="hr-btn is-navy is-compact"
                    href={`${HR_BASE}/recruitment/applications/${row.id}`}
                  >
                    Open
                  </Link>
                  <ActionForm action={importOnlineApplications}>
                    <input type="hidden" name="application_id" value={row.id} />
                    {row.opening_id ? <input type="hidden" name="opening_id" value={row.opening_id} /> : null}
                    <button type="submit" className="hr-btn is-soft is-compact">
                      Import
                    </button>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="hr-recruit-pipeline">
        <header className="hr-recruit-section-head">
          <div>
            <h2>Pipeline</h2>
            <p>
              {filtered.filter((row) => PIPELINE.includes(row.stage as CandidateStage)).length} active
              {openingFilter !== "all" ? " for this role" : ""}
            </p>
          </div>
          {closedCount ? (
            <button type="button" className="hr-btn is-ghost is-compact" onClick={() => setShowClosed((value) => !value)}>
              {showClosed ? "Hide" : "Show"} closed ({closedCount})
            </button>
          ) : null}
        </header>

        <div className="hr-recruit-board">
          {PIPELINE.map((stage, index) => {
            const tickets = filtered.filter((row) => row.stage === stage);
            return (
              <section key={stage} className={`hr-recruit-lane is-${stage}`} style={{ ["--i" as string]: index }}>
                <header className="hr-recruit-lane-head">
                  <span>{CANDIDATE_STAGE_LABELS[stage]}</span>
                  <em>{tickets.length}</em>
                </header>
                <div className="hr-recruit-lane-body">
                  {tickets.length ? (
                    tickets.map((row) => <CandidateCard key={row.id} row={row} />)
                  ) : (
                    <div className="hr-recruit-empty">No candidates</div>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {showClosed ? (
          <div className="hr-recruit-closed">
            {CLOSED.map((stage) => {
              const tickets = filtered.filter((row) => row.stage === stage);
              return (
                <section key={stage} className={`hr-recruit-lane is-${stage} is-closed`}>
                  <header className="hr-recruit-lane-head">
                    <span>{CANDIDATE_STAGE_LABELS[stage]}</span>
                    <em>{tickets.length}</em>
                  </header>
                  <div className="hr-recruit-lane-body is-row">
                    {tickets.length ? (
                      tickets.map((row) => <CandidateCard key={row.id} row={row} compact />)
                    ) : (
                      <div className="hr-recruit-empty">None</div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="hr-recruit-openings">
        <header className="hr-recruit-section-head">
          <div>
            <h2>Openings</h2>
            <p>
              {openRoles.length} open · {openings.filter((row) => row.vacancy_published).length} live online
            </p>
          </div>
        </header>

        <div className="hr-table-wrap hr-recruit-table">
          <table className="hr-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Department</th>
                <th>Package</th>
                <th>Slots</th>
                <th>Pipeline</th>
                <th>Careers</th>
                <th>Closes</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {openings.length ? (
                openings.map((row) => {
                  const inPipeline = candidates.filter(
                    (candidate) => candidate.opening_id === row.id && PIPELINE.includes(candidate.stage as CandidateStage),
                  ).length;
                  return (
                    <tr key={row.id} className={openingFilter === row.id ? "is-selected" : undefined}>
                      <td>
                        <strong>{row.title}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.78rem" }}>
                          {row.number}
                          {row.campus ? ` · ${row.campus}` : ""}
                          {row.employment_type
                            ? ` · ${EMPLOYMENT_LABELS[row.employment_type as keyof typeof EMPLOYMENT_LABELS] || row.employment_type}`
                            : ""}
                        </div>
                      </td>
                      <td>{row.department || "—"}</td>
                      <td>{row.salary || "—"}</td>
                      <td>{row.openings}</td>
                      <td>
                        <span className="hr-chip is-info">{inPipeline}</span>
                      </td>
                      <td>
                        {row.vacancy_published ? (
                          <span className="hr-chip is-ok">Live</span>
                        ) : row.vacancy_id ? (
                          <span className="hr-chip is-warn">Draft</span>
                        ) : (
                          <span className="hr-chip">Internal</span>
                        )}
                      </td>
                      <td>{formatDay(row.closes_on)}</td>
                      <td>
                        <div className="hr-inline-actions">
                          <button type="button" className="hr-btn is-soft is-compact" onClick={() => startEdit(row)}>
                            Edit
                          </button>
                          <button
                            type="button"
                            className="hr-btn is-ghost is-compact"
                            onClick={() => {
                              setOpeningFilter(row.id);
                              setCompose("none");
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                          >
                            View
                          </button>
                          <ActionForm action={publishOpeningOnline}>
                            <input type="hidden" name="id" value={row.id} />
                            <input type="hidden" name="publish" value={row.vacancy_published ? "0" : "1"} />
                            <button type="submit" className={`hr-btn is-compact ${row.vacancy_published ? "is-ghost" : "is-gold"}`}>
                              {row.vacancy_published ? "Unpublish" : "Publish"}
                            </button>
                          </ActionForm>
                          {row.vacancy_id && row.vacancy_published ? (
                            <Link className="hr-btn is-ghost is-compact" href={`/vacancies/${row.vacancy_id}`} target="_blank">
                              Listing
                            </Link>
                          ) : null}
                          {row.vacancy_id ? (
                            <Link className="hr-btn is-ghost is-compact" href={`/vacancies/apply?role=${row.vacancy_id}`} target="_blank">
                              Apply link
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8}>
                    <div className="hr-empty">No openings yet. Post one to start hiring online.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CandidateCard({ row, compact = false }: { row: RecruitmentCandidate; compact?: boolean }) {
  return (
    <article className={`hr-recruit-card${compact ? " is-compact" : ""}`}>
      <div className="hr-recruit-card-top">
        <span className="hr-avatar" aria-hidden="true">
          {initialsName(row.full_name)}
        </span>
        <div>
          <strong>{row.full_name}</strong>
          <span>{row.opening_title || "Opening"}</span>
        </div>
      </div>
      {!compact ? (
        <p className="hr-recruit-card-meta">
          {row.email || row.phone || "No contact on file"}
          {row.job_application_id ? " · Online apply" : ""}
        </p>
      ) : null}
      {row.job_application_id && !compact ? (
        <Link className="hr-recruit-app-link" href={`${HR_BASE}/recruitment/applications/${row.job_application_id}`}>
          View application &amp; CV
        </Link>
      ) : null}
      <ActionForm action={saveCandidate} className="hr-form hr-recruit-move">
        <input type="hidden" name="id" value={row.id} />
        <input type="hidden" name="opening_id" value={row.opening_id} />
        <input type="hidden" name="full_name" value={row.full_name} />
        <input type="hidden" name="email" value={row.email || ""} />
        <input type="hidden" name="phone" value={row.phone || ""} />
        <input type="hidden" name="notes" value={row.notes || ""} />
        {row.job_application_id ? <input type="hidden" name="job_application_id" value={row.job_application_id} /> : null}
        <select name="stage" defaultValue={row.stage} aria-label={`Move ${row.full_name}`}>
          {Object.entries(CANDIDATE_STAGE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" className="hr-btn is-soft is-compact">
          Move
        </button>
      </ActionForm>
    </article>
  );
}
