import { type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { StudentFace } from "@/components/StudentFace";
import { ReportQr } from "@/components/academics/ReportQr";
import { classLabel, DEFAULT_GRADE_SCALE, formatShare, gradeBandSection, roundReportMark, type ReportPart, type ReportSet, type ScaleBand } from "@/lib/academics";
import {
  nurseryAgeLabel,
  nurseryDomainImagePath,
  nurseryReportClassLabel,
  nurseryReportPageForDomainSort,
} from "@/lib/nursery-dsba";
import { planColumnTitles, setColumnRem } from "@/lib/report-column-titles";
import { normaliseReportTitle, nurseryReportTitle } from "@/lib/report-title";
import type { ReportFeeLine } from "@/lib/report-closing";
import { formatReportDate, formatReportMoney } from "@/lib/report-format";
import {
  nurseryHeadSignatureSrc,
  PRINCIPAL_SIGNATURE_SRC,
} from "@/lib/teacher-signatures";
import "./report-sheet.css";

export type SheetLine = {
  subject_id: string;
  subject_name: string;
  score: number | null;
  grade: string | null;
  position: number | null;
  teacher_comment: string | null;
  teacher_initials?: string | null;
  parts?: ReportPart[];
};

export type SheetActivitySkill = { label: string; acquired: boolean };

export type SheetActivity = {
  slot: number;
  activity_name: string | null;
  level: string | null;
  score?: number | null;
  max_score?: number | null;
  skills?: SheetActivitySkill[];
  comment?: string | null;
};

export type SheetSkillLine = {
  skill_id: string;
  domain_id: string | null;
  domain_name: string;
  skill_description: string;
  progress_code: string | null;
  progress_label: string | null;
  domain_sort: number;
  skill_sort: number;
};

export type SheetProgressLegend = { code: string; label: string };

export type SheetCard = {
  id: string;
  pupil_name: string;
  student_number: string | null;
  term_label: string;
  /** Calendar year of the fee term (nursery card identity). */
  term_year?: number | null;
  report_title?: string | null;
  class_code: string | null;
  stream: string;
  campus?: string | null;
  class_teacher_name: string | null;
  /** Resolved URL or data URI for the lead class teacher's uploaded signature. */
  class_teacher_signature_src?: string | null;
  class_teacher_comment: string | null;
  head_comment: string | null;
  cocurricular_comment?: string | null;
  conduct: string | null;
  days_present: number | null;
  days_opened: number | null;
  overall_score: number | null;
  overall_aggregate?: number | null;
  overall_grade?: string | null;
  /** Mean aggregate for this term, class, and stream. */
  class_aggregate_average?: number | null;
  overall_position: number | null;
  status: string;
  student_id?: string | null;
  photo_path?: string | null;
  date_of_birth?: string | null;
  lines: SheetLine[];
  /** Nursery Developmental Skills-Based Assessment rows. */
  skillLines?: SheetSkillLine[];
  progressLegend?: SheetProgressLegend[];
  activities?: SheetActivity[];
  sets?: ReportSet[];
  scale?: ScaleBand[];
  href?: string;
  fees?: ReportFeeLine[];
  next_starts_on?: string | null;
  next_ends_on?: string | null;
};

const ACTIVITY_SLOTS = [1, 2, 3, 4];

function activityFor(card: SheetCard, slot: number): SheetActivity | undefined {
  return (card.activities || []).find((row) => row.slot === slot);
}

/** Mean of one assessment across the subjects that have a mark for it. */
function assessmentAverage(lines: SheetLine[], key: string): number | null {
  const scores: number[] = [];
  for (const line of lines) {
    const score = line.parts?.find((part) => part.key === key)?.score;
    if (score == null || Number.isNaN(score)) continue;
    scores.push(score);
  }
  if (!scores.length) return null;
  return scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

/** Size the subject column to its longest name and the set columns to their count. */
function setColumnVars(sets: ReportSet[], lines: SheetLine[]): CSSProperties | undefined {
  if (!sets.length) return undefined;

  const longestSubject = lines.reduce(
    (longest, line) => Math.max(longest, line.subject_name.trim().length),
    0,
  );
  // Long names wrap to two lines, so cap the column harder as assessments multiply.
  const subjectCap = sets.length >= 7 ? 8.5 : sets.length >= 5 ? 10 : 12.5;
  const subjectCol = Math.min(subjectCap, Math.max(7.5, longestSubject * 0.5 + 0.8));

  return {
    "--set-col": `${setColumnRem(sets.length)}rem`,
    "--subject-col": `${subjectCol.toFixed(2)}rem`,
    "--set-count": sets.length,
  } as CSSProperties;
}

function groupSkillLines(lines: SheetSkillLine[]) {
  const groups: {
    domain: string;
    domainSort: number;
    image: string | null;
    skills: SheetSkillLine[];
  }[] = [];
  const seen = new Set<string>();
  for (const line of [...lines].sort((a, b) => a.domain_sort - b.domain_sort || a.skill_sort - b.skill_sort)) {
    if (seen.has(line.skill_id)) continue;
    seen.add(line.skill_id);
    const last = groups[groups.length - 1];
    if (last && last.domain === line.domain_name) {
      last.skills.push(line);
      continue;
    }
    groups.push({
      domain: line.domain_name,
      domainSort: line.domain_sort,
      image: nurseryDomainImagePath({
        domain_name: line.domain_name,
        domain_sort: line.domain_sort,
      }),
      skills: [line],
    });
  }
  return groups;
}

/** Same column packing the printed/PDF nursery sheet uses. */
function chunkLegend(entries: SheetProgressLegend[], columns: number) {
  if (!entries.length) return [] as SheetProgressLegend[][];
  const size = Math.ceil(entries.length / Math.max(1, columns));
  const chunks: SheetProgressLegend[][] = [];
  for (let index = 0; index < entries.length; index += size) {
    chunks.push(entries.slice(index, index + size));
  }
  return chunks;
}

/**
 * Shrink nursery pupil name so it stays on one line in the identity column.
 * Length-based (no client measure) so Playwright PDF matches the screen.
 */
function nurseryPupilNameStyle(name: string): CSSProperties {
  const text = name.trim().toUpperCase();
  const maxRem = 1.05;
  const minRem = 0.52;
  // Pupil column on A4 ≈ 270px; Cinzel caps + tracking ≈ 0.78em per character.
  const availPx = 270;
  const tracking = 0.045;
  const charFactor = 0.78;
  let sizePx = maxRem * 16;
  const minPx = minRem * 16;
  while (sizePx > minPx) {
    const width = text.length * sizePx * charFactor * (1 + tracking);
    if (width <= availPx) break;
    sizePx -= 0.25;
  }
  return {
    fontSize: `${Math.max(minPx, sizePx) / 16}rem`,
    whiteSpace: "nowrap",
  };
}

function ProgressCodesTable({ entries }: { entries: SheetProgressLegend[] }) {
  if (!entries.length) return null;
  return (
    <table className="acd-nur-legend-table">
      <thead>
        <tr>
          <th scope="col">Code</th>
          <th scope="col">Meaning</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.code}>
            <th scope="row">{entry.code}</th>
            <td>{entry.label}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Pack domain cards into columns by always appending to the currently shortest stack. */
function packDomainColumns<T extends { skills: unknown[] }>(groups: T[], columnCount = 2) {
  const columns = Array.from({ length: columnCount }, () => [] as { group: T; tone: number }[]);
  const heights = Array.from({ length: columnCount }, () => 0);
  groups.forEach((group, index) => {
    let best = 0;
    for (let col = 1; col < columnCount; col += 1) {
      if (heights[col] < heights[best]) best = col;
    }
    columns[best].push({ group, tone: index });
    // Header costs a little more than one skill row.
    heights[best] += 3 + group.skills.length;
  });
  return columns;
}

function DomainPanels({
  groups,
  toneOffset = 0,
}: {
  groups: ReturnType<typeof groupSkillLines>;
  toneOffset?: number;
}) {
  const columns = packDomainColumns(groups, 2);
  return (
    <div className="acd-nur-domains">
      {columns.map((column, colIndex) => (
        <div key={colIndex} className="acd-nur-domain-col">
          {column.map(({ group, tone }) => (
            <section
              key={group.domain}
              className={`acd-nur-domain is-tone-${(tone + toneOffset) % 8}${group.image ? " has-art" : ""}`}
              aria-label={group.domain}
            >
              {group.image ? (
                <img className="acd-nur-domain-bg" src={group.image} alt="" aria-hidden="true" />
              ) : null}
              <header className="acd-nur-domain-head">
                {group.image ? (
                  <img className="acd-nur-domain-art" src={group.image} alt="" />
                ) : (
                  <span className="acd-nur-domain-art is-fallback" aria-hidden="true" />
                )}
                <h3>{group.domain}</h3>
              </header>
              <ul className="acd-nur-skills">
                {group.skills.map((line) => (
                  <li key={line.skill_id}>
                    <span className="acd-nur-skill-copy">{line.skill_description}</span>
                    <span className="acd-nur-skill-code" title={line.progress_label || undefined}>
                      {line.progress_code || "—"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

function SheetMasthead({
  card,
  sheetTitle,
  portrait,
  nursery = false,
}: {
  card: SheetCard;
  sheetTitle: string;
  portrait?: ReactNode;
  nursery?: boolean;
}) {
  return (
    <header className="acd-sheet-mast">
      <div className="acd-sheet-banner">
        <img className="acd-sheet-crest" src="/images/icon.png" alt="" />
        <div className="acd-sheet-brand">
          <p className="acd-sheet-school">
            <span className="acd-sheet-kampala">Kampala</span>
            <span className="acd-sheet-academy">Junior Academy</span>
          </p>
          <p className="acd-sheet-contact">
            <span>P.O. Box 6202</span>
            <span>info@kja.com</span>
            <span>+256 392 700 370</span>
            <span>www.kja.ug</span>
          </p>
        </div>
        <div className="acd-sheet-portrait">
          {portrait ?? (
            card.student_id ? (
              <StudentFace id={card.student_id} name={card.pupil_name} photoPath={card.photo_path} className="acd-sheet-face" />
            ) : (
              <span className="acd-sheet-seal" aria-hidden="true">{monogram(card.pupil_name)}</span>
            )
          )}
        </div>
      </div>
      <div className="acd-sheet-rules" aria-hidden="true" />
      <div className="acd-sheet-title">
        <h2><span>{sheetTitle}</span></h2>
        <p className="acd-sheet-term">{card.term_label}</p>
      </div>
    </header>
  );
}

export function ReportSheet({ card, nursery, portrait, qr }: { card: SheetCard; nursery: boolean; portrait?: ReactNode; qr?: ReactNode }) {
  const place = classLabel(card.class_code, card.stream);
  const section = nursery ? "nursery" : gradeBandSection(card.class_code);
  const lowerPrimary = section === "lower";
  const upperPrimary = section === "upper";
  const headSignatureSrc = nursery ? nurseryHeadSignatureSrc(card.campus) : null;
  const sheetTitle = nursery ? nurseryReportTitle() : normaliseReportTitle(card.report_title);
  const sets = (card.sets ?? []).length > 1 ? card.sets ?? [] : [];
  const dsba = nursery && (card.skillLines?.length || 0) > 0;
  const scored = !dsba && card.lines.some((line) => line.score !== null);
  const columns = 1 + (sets.length || 1) + (nursery ? 0 : 1) + 2;
  const scale = card.scale?.length ? card.scale : DEFAULT_GRADE_SCALE[nursery ? "nursery" : "primary"];
  const setVars = setColumnVars(sets, card.lines);
  const columnTitles = planColumnTitles(sets);
  const keyed = columnTitles.filter((title) => title.abbreviated);
  const skillGroups = groupSkillLines(card.skillLines || []);

  if (dsba) {
    const page1Groups = skillGroups.filter((group) => nurseryReportPageForDomainSort(group.domainSort) === 1);
    const page2Groups = skillGroups.filter((group) => nurseryReportPageForDomainSort(group.domainSort) === 2);
    const legend = card.progressLegend?.length ? card.progressLegend : [];
    const legendChunks = chunkLegend(legend, Math.min(5, Math.max(2, legend.length)));
    const classCodeLabel = nurseryReportClassLabel(card.class_code, card.stream);
    const age = nurseryAgeLabel(card.date_of_birth) || "—";
    const year = card.term_year != null ? String(card.term_year) : (card.term_label.match(/\b(20\d{2})\b/)?.[1] || "—");

    return (
      <article className="acd-sheet is-nursery-dsba" aria-label={`${card.pupil_name}, ${sheetTitle}`}>
        <div className="acd-sheet-page acd-sheet-page-1">
          <div className="acd-sheet-edge">
            <div className="acd-sheet-watermark" aria-hidden="true">
              <img src="/images/icon.png" alt="" />
            </div>
            <SheetMasthead card={card} sheetTitle={sheetTitle} portrait={portrait} nursery />

            <section className="acd-sheet-identity acd-nur-identity" aria-label="Pupil details">
              <div className="acd-sheet-pupil">
                <p className="acd-sheet-kicker">Pupil</p>
                <h3 style={nurseryPupilNameStyle(card.pupil_name)}>
                  {card.href ? <Link href={card.href}>{card.pupil_name}</Link> : card.pupil_name}
                </h3>
                {card.student_number ? <p className="acd-sheet-place">{card.student_number}</p> : null}
              </div>
              <dl className="acd-nur-meta">
                <div>
                  <dt>Class</dt>
                  <dd>{classCodeLabel || "—"}</dd>
                </div>
                <div>
                  <dt>Age</dt>
                  <dd>{age}</dd>
                </div>
                <div>
                  <dt>Class teacher</dt>
                  <dd>{card.class_teacher_name || "—"}</dd>
                </div>
                <div>
                  <dt>Year</dt>
                  <dd>{year}</dd>
                </div>
              </dl>
            </section>

            <section className="acd-nur-record" aria-label="Developmental skills page 1">
              <DomainPanels groups={page1Groups} />
            </section>

            <section className="acd-nur-legend" aria-label="Progress codes">
              <p className="acd-sheet-kicker">Progress codes</p>
              <div className="acd-nur-legend-grid">
                {legendChunks.map((column, index) => (
                  <ProgressCodesTable key={index} entries={column} />
                ))}
              </div>
            </section>
          </div>
        </div>

        <div className="acd-sheet-page acd-sheet-page-2">
          <div className="acd-sheet-edge">
            <div className="acd-sheet-watermark" aria-hidden="true">
              <img src="/images/icon.png" alt="" />
            </div>
            <p className="acd-nur-continued">
              {card.pupil_name}
              {classCodeLabel ? ` · ${classCodeLabel}` : ""}
              {" · continued"}
            </p>

            <section className="acd-nur-record" aria-label="Developmental skills page 2">
              <DomainPanels groups={page2Groups} toneOffset={page1Groups.length} />
            </section>

            <section className="acd-sheet-report acd-nur-comment">
              <h3>
                <span>Class teacher&apos;s comment</span>
                {card.class_teacher_name ? <em>{card.class_teacher_name}</em> : null}
              </h3>
              <p className={card.class_teacher_comment ? "has-copy" : "is-blank"}>{card.class_teacher_comment || ""}</p>
            </section>

            <section className="acd-nur-signs" aria-label="Signatures">
              <div>
                <p className="acd-nur-sign-label">Class teacher</p>
                {card.class_teacher_signature_src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="acd-nur-sign-img" src={card.class_teacher_signature_src} alt="" />
                ) : (
                  <div className="acd-nur-sign-line" aria-hidden="true" />
                )}
                <p className="acd-nur-sign-hint">{card.class_teacher_name || "Signature"}</p>
              </div>
              <div>
                <p className="acd-nur-sign-label">Head of section</p>
                {headSignatureSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="acd-nur-sign-img" src={headSignatureSrc} alt="" />
                ) : (
                  <div className="acd-nur-sign-line" aria-hidden="true" />
                )}
                <p className="acd-nur-sign-hint">Signature</p>
              </div>
              <div>
                <p className="acd-nur-sign-label">Principal</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="acd-nur-sign-img is-principal-signature" src={PRINCIPAL_SIGNATURE_SRC} alt="" />
                <p className="acd-nur-sign-hint">Signature</p>
              </div>
            </section>

            <section className="acd-nur-closing" aria-label="Next term and fees">
              <div className="acd-nur-dates">
                <div>
                  <h3>Next term begins on</h3>
                  <p className="acd-sheet-next">{formatReportDate(card.next_starts_on) || "—"}</p>
                </div>
                <div>
                  <h3>End on</h3>
                  <p className="acd-sheet-next">{formatReportDate(card.next_ends_on) || "—"}</p>
                </div>
              </div>
              <section className="acd-sheet-fees acd-nur-fees" aria-label="School fees for next term">
                <div>
                  <h3>School fees for next term</h3>
                  <FeeLines lines={card.fees ?? []} />
                </div>
              </section>
            </section>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className={`acd-sheet${nursery ? "" : " is-primary"}${lowerPrimary ? " is-lower-primary" : ""}${upperPrimary ? " is-upper-primary" : ""}`} aria-label={`${card.pupil_name}, ${sheetTitle}`}>
      <div className="acd-sheet-edge">
        {lowerPrimary || upperPrimary ? (
          <div className="acd-sheet-edge-watermarks" aria-hidden="true">
            {lowerPrimary ? <img className="is-left" src="/lower_primary_report/left.png" alt="" /> : null}
            {lowerPrimary ? <img className="is-right" src="/lower_primary_report/right.png" alt="" /> : null}
            <img className="is-bottom" src={lowerPrimary ? "/lower_primary_report/bottom.png" : "/upper_primary_report/bottom.png"} alt="" />
          </div>
        ) : null}
        <div className="acd-sheet-watermark" aria-hidden="true">
          <img src="/images/icon.png" alt="" />
        </div>
        <SheetMasthead card={card} sheetTitle={sheetTitle} portrait={portrait} nursery={nursery} />

        <section className="acd-sheet-identity">
          <div className="acd-sheet-pupil">
            <p className="acd-sheet-kicker">Pupil</p>
            <h3>{card.href ? <Link href={card.href}>{card.pupil_name}</Link> : card.pupil_name}</h3>
            <p className="acd-sheet-place">{[place, card.student_number].filter(Boolean).join("  ·  ")}</p>
          </div>
          <dl className={`acd-sheet-figures${nursery ? "" : " is-primary"}`}>
            {nursery ? (
              <>
                <div className={figureTone(card.overall_grade, card.overall_score)}>
                  <dt>Overall</dt>
                  <dd>{formatScore(card.overall_score, true)}</dd>
                </div>
                <div>
                  <dt>Progress</dt>
                  <dd>Bands</dd>
                </div>
                <div className="is-attendance">
                  <dt>Attendance</dt>
                  <dd className="acd-sheet-tick" aria-label="Attendance recorded">
                    <svg viewBox="0 0 24 24" width="1.1em" height="1.1em" aria-hidden="true" focusable="false">
                      <path fill="currentColor" d="M9.2 16.6 4.8 12.2l1.4-1.4 3 3 8-8 1.4 1.4z" />
                    </svg>
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div className="is-metric is-aggregate">
                  <dt>Aggregate</dt>
                  <dd>{card.overall_aggregate != null ? String(card.overall_aggregate) : "-"}</dd>
                </div>
                <div className={`is-metric is-grade ${figureTone(card.overall_grade, card.overall_score) || ""}`.trim()}>
                  <dt>Division</dt>
                  <dd>{card.overall_grade || "-"}</dd>
                </div>
                <div className="is-metric is-average">
                  <dt>Class Average</dt>
                  <dd>{formatMark(card.class_aggregate_average ?? null)}</dd>
                </div>
              </>
            )}
          </dl>
        </section>

        <section className="acd-sheet-record" aria-label="Academic record">
          <p className="acd-sheet-kicker">Academic record</p>
          <div className="acd-sheet-table-wrap">
            <table
              className={[
                "acd-sheet-table",
                sets.length ? "has-sets" : "",
                sets.length >= 7 ? "is-dense" : sets.length >= 5 ? "is-compact" : "",
              ].filter(Boolean).join(" ")}
              style={setVars}
            >
              {sets.length ? (
                <colgroup>
                  <col className="c-subject" />
                  {sets.map((set) => <col key={set.key} className="c-set" />)}
                  <col className="c-score" />
                  {!nursery ? <col className="c-grade" /> : null}
                  <col className="c-note" />
                  <col className="c-sign" />
                </colgroup>
              ) : null}
              <thead>
                <tr>
                  <th scope="col" className="is-subject-head" rowSpan={sets.length ? 2 : 1}>Subject</th>
                  {sets.length ? (
                    <th scope="colgroup" colSpan={sets.length} className="is-group">Assessments</th>
                  ) : null}
                  <th scope="col" className="is-num is-score" rowSpan={sets.length ? 2 : 1}>
                    {sets.length ? "Total" : nursery ? "Progress" : "Score"}
                  </th>
                  {!nursery ? (
                    <th scope="col" className="is-num is-grade" rowSpan={sets.length ? 2 : 1}>Grade</th>
                  ) : null}
                  <th scope="col" className="is-note" rowSpan={sets.length ? 2 : 1}>Teacher&apos;s comment</th>
                  <th scope="col" className="is-sign" rowSpan={sets.length ? 2 : 1}>Initials</th>
                </tr>
                {sets.length ? (
                  <tr className="is-set-row">
                    {sets.map((set, index) => {
                      const title = columnTitles[index];
                      return (
                        <th
                          key={set.key}
                          scope="col"
                          className="is-num is-set"
                          title={title.abbreviated ? title.full : undefined}
                        >
                          <span className="acd-sheet-col-title">{title.short}</span>
                          {set.share > 0 ? <small className="acd-sheet-col-weight">{formatShare(set.share)}</small> : null}
                        </th>
                      );
                    })}
                  </tr>
                ) : null}
              </thead>
              <tbody>
                {card.lines.length ? card.lines.map((line) => {
                  const tone = gradeTone(line.grade) || scoreTone(line.score);
                  const toneClass = tone ? ` is-${tone}` : "";
                  return (
                    <tr key={line.subject_id} className={tone ? `is-tone-${tone}` : undefined}>
                      <td className="acd-sheet-subject">
                        <strong>{line.subject_name}</strong>
                      </td>
                      {sets.map((set) => {
                        const part = line.parts?.find((entry) => entry.key === set.key);
                        return (
                          <td key={set.key} className={`is-num is-set${toneClass}`}>
                            {nursery ? formatScore(part?.score ?? null, true) : formatMark(part?.score ?? null)}
                          </td>
                        );
                      })}
                      <td className={`is-num is-score${toneClass}`}>
                        <span className={`acd-sheet-figure${toneClass}`}>
                          {nursery ? line.grade || "-" : formatMark(line.score)}
                        </span>
                      </td>
                      {!nursery ? (
                        <td className="is-num is-grade">
                          {line.grade ? <span className={`acd-grade is-${tone}`}>{line.grade}</span> : <span className="acd-sheet-empty">-</span>}
                        </td>
                      ) : null}
                      <td className="is-note" title={line.teacher_comment || undefined}>{line.teacher_comment || ""}</td>
                      <td className="is-sign">{line.teacher_initials || ""}</td>
                    </tr>
                  );
                }) : (
                  <tr>
                    <td className="acd-sheet-empty" colSpan={columns}>No subjects on this card yet.</td>
                  </tr>
                )}
              </tbody>
              {scored && card.overall_score !== null ? (
                <tfoot>
                  <tr>
                    {sets.length && !nursery ? (
                      <>
                        <th scope="row">Average</th>
                        {sets.map((set) => (
                          <td key={set.key} className="is-num is-set">
                            {formatMark(assessmentAverage(card.lines, set.key))}
                          </td>
                        ))}
                      </>
                    ) : (
                      <th scope="row" colSpan={1 + sets.length}>{nursery ? "Overall" : "Average"}</th>
                    )}
                    <td className="is-num is-score">
                      {nursery ? formatScore(card.overall_score, true) : formatMark(card.overall_score)}
                    </td>
                    {!nursery ? <td className="is-num is-grade" /> : null}
                    <td className="is-note" />
                    <td className="is-sign" />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          {keyed.length ? (
            <p className="acd-sheet-colkey" aria-label="Assessment column key">
              {keyed.map((title) => (
                <span key={title.key}><b>{title.short}</b> {title.full}</span>
              ))}
            </p>
          ) : null}
        </section>

        <div className="acd-sheet-lower">
          <section className="acd-sheet-scale" aria-label="Grading scale">
            <p className="acd-sheet-kicker">Grading scale</p>
            <ol>
              {scale.map((band) => {
                const tone = gradeTone(band.label) || scoreTone((band.min + band.max) / 2);
                return (
                  <li key={band.label} className={tone ? `is-${tone}` : undefined}>
                    <strong>{band.label}</strong>
                    <span>{markRange(band.min)}–{markRange(band.max)}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="acd-sheet-activities" aria-label="Co-curricular activities">
            <p className="acd-sheet-kicker">Co-curricular</p>
            <table className="acd-sheet-coco-table">
              <thead>
                <tr>
                  <th scope="col">Activity</th>
                  <th scope="col">Comment</th>
                </tr>
              </thead>
              <tbody>
                {[...(card.activities || [])]
                  .filter((row): row is SheetActivity => Boolean(row?.activity_name?.trim()))
                  .sort((a, b) => a.slot - b.slot)
                  .map((row) => (
                    <tr key={row.slot}>
                      <td className="is-activity">{row.activity_name}</td>
                      <td className="is-coco-note">{row.comment || ""}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>

          <section className="acd-sheet-report">
            <h3>
              <span>{nursery ? "Class teacher\u2019s report" : "Class teacher\u2019s comment"}</span>
              {card.class_teacher_name ? <em>{card.class_teacher_name}</em> : null}
            </h3>
            <p className={card.class_teacher_comment ? "has-copy" : "is-blank"}>{card.class_teacher_comment || ""}</p>
          </section>

          <section className="acd-sheet-closing" aria-label={nursery ? "Headteacher comment and next-term fees" : "Principal comment and next-term fees"}>
            <div className="acd-sheet-principal">
              <h3><span>{nursery ? "Headteacher\u2019s comment" : "Principal\u2019s comment"}</span></h3>
              <p className={card.head_comment ? "has-copy" : "is-blank"}>{card.head_comment || ""}</p>
            </div>
            {nursery ? qr ?? <ReportQr id={card.id} /> : null}
          </section>

          {!nursery ? (
            <section className="acd-sheet-signs" aria-label="Signatures">
              <div>
                <p className="acd-sheet-sign-label">Class teacher</p>
                {card.class_teacher_signature_src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="acd-sheet-sign-img" src={card.class_teacher_signature_src} alt="" />
                ) : (
                  <div className="acd-sheet-sign-line" aria-hidden="true" />
                )}
                <p className="acd-sheet-sign-hint">{card.class_teacher_name || "Signature"}</p>
              </div>
              <div>
                <p className="acd-sheet-sign-label">Principal</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="acd-sheet-sign-img is-principal-signature" src={PRINCIPAL_SIGNATURE_SRC} alt="" />
                <p className="acd-sheet-sign-hint">Signature</p>
              </div>
            </section>
          ) : null}

          <section className="acd-sheet-fees" aria-label="Fees and the next term">
            <div>
              <h3>School fees for next term</h3>
              <FeeLines lines={card.fees ?? []} />
            </div>
            <div>
              <h3>Next term starts on</h3>
              <p className="acd-sheet-next">{formatReportDate(card.next_starts_on) || "-"}</p>
            </div>
          </section>
        </div>

      </div>
    </article>
  );
}

function FeeLines({ lines }: { lines: ReportFeeLine[] }) {
  if (!lines.length) return <p className="acd-sheet-next">-</p>;
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  return (
    <dl className="acd-sheet-fee-list">
      {lines.map((line) => (
        <div key={line.name}>
          <dt>{line.name}</dt>
          <dd>{formatReportMoney(line.amount)}</dd>
        </div>
      ))}
      {lines.length > 1 ? (
        <div className="is-total">
          <dt>Total</dt>
          <dd>{formatReportMoney(total)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function markRange(value: number) {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}

function monogram(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "K";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function reportPortraitFromBytes(bytes: Uint8Array | undefined, name: string): ReactNode {
  if (bytes?.length) {
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const type = png ? "image/png" : "image/jpeg";
    const src = `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
    return (
      <span className="acd-sheet-face" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" />
      </span>
    );
  }
  return <span className="acd-sheet-seal" aria-hidden="true">{monogram(name)}</span>;
}

export function formatScore(score: number | null, nursery: boolean) {
  if (score === null || Number.isNaN(score)) return "-";
  if (nursery) return score >= 75 ? "Exceeding" : score >= 50 ? "Secure" : score >= 25 ? "Developing" : "Beginning";
  const value = roundReportMark(score);
  return value == null ? "-" : `${value}%`;
}

/** Primary table marks without a % suffix. */
export function formatMark(score: number | null) {
  if (score === null || Number.isNaN(score)) return "-";
  const value = roundReportMark(score);
  return value == null ? "-" : String(value);
}

export function ordinal(value: number) {
  const mod = value % 100;
  const suffix = mod >= 11 && mod <= 13 ? "th" : value % 10 === 1 ? "st" : value % 10 === 2 ? "nd" : value % 10 === 3 ? "rd" : "th";
  return `${value}${suffix}`;
}

export function gradeTone(grade: string | null | undefined) {
  if (!grade) return "";
  const value = grade.trim().toLowerCase();
  if (value === "exceeding" || value === "a" || value === "a+") return "high";
  if (value === "secure" || value === "b" || value === "developing") return "mid";
  if (value === "beginning" || value === "c" || value === "d" || value === "e" || value === "f") return "low";
  const code = value.match(/^([dcpf])(\d)$/);
  if (!code) return "";
  const rank = Number(code[2]);
  if (code[1] === "d" && rank <= 2) return "high";
  if (code[1] === "d" || code[1] === "c") return "mid";
  return "low";
}

function scoreTone(score: number | null) {
  const value = roundReportMark(score);
  if (value === null) return "";
  if (value >= 75) return "high";
  if (value >= 50) return "mid";
  return "low";
}

function figureTone(grade: string | null | undefined, score: number | null | undefined) {
  const tone = gradeTone(grade) || scoreTone(score ?? null);
  return tone ? `is-${tone}` : undefined;
}
