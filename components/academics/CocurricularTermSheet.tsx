"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveCocurricularTermSheet } from "@/app/academics_office/(desk)/assessments/marks-actions";
import { askConfirm } from "@/components/AppConfirm";
import { DeskForm } from "@/components/academics/Form";
import { StudentFace } from "@/components/StudentFace";

export type CocurricularSubjectColumn = {
  subjectId: string;
  name: string;
  maxScore: number;
  slot: number | null;
  skills: string[];
  openPaperIds: string[];
  locked: boolean;
};

export type CocurricularPupilRow = {
  id: string;
  name: string;
  number: string;
  photoPath: string | null;
  entries: Record<
    string,
    {
      score: string;
      missed: boolean;
      skills: string[];
      freeSkills: string;
      comment: string;
    }
  >;
};

function nf(value: number) {
  return value.toLocaleString("en-GB");
}

export function CocurricularTermSheet({
  subjects,
  pupils,
  office,
  closeHref,
  classLabel,
  termLabel,
  termId,
  classCode,
  stream,
  campus,
}: {
  subjects: CocurricularSubjectColumn[];
  pupils: CocurricularPupilRow[];
  office: boolean;
  closeHref: string;
  classLabel: string;
  termLabel: string;
  termId: string;
  classCode: string;
  stream: string;
  campus: string;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeSubjectId, setActiveSubjectId] = useState(subjects[0]?.subjectId ?? "");
  const [search, setSearch] = useState("");
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      pupils.map((pupil) => [
        pupil.id,
        Object.fromEntries(
          subjects.map((subject) => {
            const entry = pupil.entries[subject.subjectId];
            return [
              subject.subjectId,
              {
                score: entry?.score ?? "",
                missed: Boolean(entry?.missed),
                skills: entry?.skills ?? [],
                freeSkills: entry?.freeSkills ?? "",
                comment: entry?.comment ?? "",
              },
            ];
          }),
        ),
      ]),
    ),
  );
  const saved = useRef(JSON.stringify(values));
  const dirty = JSON.stringify(values) !== saved.current;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const activeSubject = subjects.find((subject) => subject.subjectId === activeSubjectId) ?? subjects[0] ?? null;
  const canEdit = Boolean(office && activeSubject && !activeSubject.locked && activeSubject.openPaperIds.length > 0);
  const anyEditable = office && subjects.some((subject) => !subject.locked && subject.openPaperIds.length > 0);

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = useMemo(() => pupils.map((pupil, index) => ({ pupil, no: index + 1 })), [pupils]);
  const visible = rows.filter(({ pupil }) => {
    const hay = `${pupil.name} ${pupil.number}`.toLowerCase();
    return !words.length || words.every((word) => hay.includes(word));
  });

  const activeEntered = activeSubject
    ? pupils.filter((pupil) => {
        const cell = values[pupil.id]?.[activeSubject.subjectId];
        return Boolean(cell && (cell.score.trim() || cell.missed || cell.comment.trim()));
      }).length
    : 0;

  async function close() {
    if (anyEditable && dirty && !(await askConfirm("Leave without saving co-curricular marks, skills and comments?"))) return;
    router.push(closeHref);
  }

  function updateCell(
    pupilId: string,
    subjectId: string,
    patch: Partial<{ score: string; missed: boolean; skills: string[]; freeSkills: string; comment: string }>,
  ) {
    setValues((current) => ({
      ...current,
      [pupilId]: {
        ...current[pupilId],
        [subjectId]: {
          ...current[pupilId]?.[subjectId],
          ...patch,
        },
      },
    }));
  }

  function toggleSkill(pupilId: string, subjectId: string, skill: string) {
    const currentSkills = values[pupilId]?.[subjectId]?.skills || [];
    const next = currentSkills.includes(skill)
      ? currentSkills.filter((item) => item !== skill)
      : [...currentSkills, skill];
    updateCell(pupilId, subjectId, { skills: next });
  }

  const serializedPayload = useMemo(
    () =>
      JSON.stringify(
        subjects.map((subject) => ({
          subjectId: subject.subjectId,
          rows: pupils.map((pupil) => {
            const cell = values[pupil.id]?.[subject.subjectId];
            return {
              studentId: pupil.id,
              score: cell?.score ?? "",
              missed: Boolean(cell?.missed),
              skills: cell?.skills ?? [],
              freeSkills: cell?.freeSkills ?? "",
              comment: cell?.comment ?? "",
            };
          }),
        })),
      ),
    [subjects, pupils, values],
  );

  return (
    <dialog
      ref={dialogRef}
      className="msh-screen msh-discipline"
      aria-labelledby="msh-coco-title"
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
    >
      <header className="msh-discipline-head">
        <div className="msh-discipline-head-copy">
          <p>Co-curricular subjects</p>
          <h1 id="msh-coco-title">{classLabel}</h1>
          <p>{termLabel} · Marks, skills and comments saved once for the whole term</p>
        </div>
        <dl className="msh-discipline-stats">
          <div><dt>On roll</dt><dd>{nf(pupils.length)}</dd></div>
          <div><dt>Subjects</dt><dd>{nf(subjects.length)}</dd></div>
          {activeSubject ? (
            <div><dt>{activeSubject.name}</dt><dd>{nf(activeEntered)}<small> / {nf(pupils.length)}</small></dd></div>
          ) : null}
        </dl>
        <button type="button" className="msh-discipline-close" onClick={() => void close()}>
          <i className="fa-solid fa-xmark" aria-hidden="true" /> Close
        </button>
      </header>

      <div className="msh-tools">
        <label className="asm-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <span className="msh-sr">Search this class</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search this class"
            aria-label="Search this class"
          />
        </label>
        {subjects.length > 0 ? (
          <div className="asm-statuses" role="tablist" aria-label="Co-curricular subjects">
            {subjects.map((subject) => {
              const on = activeSubject?.subjectId === subject.subjectId;
              return (
                <button
                  key={subject.subjectId}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={on ? "is-on" : ""}
                  onClick={() => setActiveSubjectId(subject.subjectId)}
                >
                  {subject.name}
                  {subject.locked ? <em>Locked</em> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {!subjects.length ? (
        <p className="msh-discipline-note" role="status">
          No co-curricular (Other) subjects are configured for this class yet. Add them on the Subjects page.
        </p>
      ) : null}

      <DeskForm action={saveCocurricularTermSheet} className="msh-discipline-form" status="Saving co-curricular records">
        <input type="hidden" name="term_id" value={termId} />
        <input type="hidden" name="class_code" value={classCode} />
        <input type="hidden" name="stream" value={stream} />
        <input type="hidden" name="campus" value={campus} />
        <input type="hidden" name="payload" value={serializedPayload} />

        {activeSubject ? (
          <div className="msh-scroll">
            <table className="msh-table msh-discipline-table">
              <thead>
                <tr>
                  <th className="msh-pupil" scope="col">Pupil</th>
                  <th scope="col">Mark (/{nf(activeSubject.maxScore)})</th>
                  <th scope="col">{activeSubject.skills.length ? "Skills acquired" : "Major skills learnt"}</th>
                  <th scope="col">Report comment</th>
                </tr>
              </thead>
              <tbody>
                {pupils.length ? (
                  rows.map(({ pupil, no }) => {
                    const cell = values[pupil.id]?.[activeSubject.subjectId] ?? {
                      score: "",
                      missed: false,
                      skills: [],
                      freeSkills: "",
                      comment: "",
                    };
                    const shown = visible.some((row) => row.pupil.id === pupil.id);
                    return (
                      <tr key={pupil.id} hidden={!shown}>
                        <th className="msh-pupil" scope="row">
                          <span className="msh-who">
                            <StudentFace id={pupil.id} name={pupil.name} photoPath={pupil.photoPath} className="msh-face" />
                            <span>
                              <strong>{pupil.name}</strong>
                              <small>{String(no).padStart(2, "0")}{pupil.number ? ` · ${pupil.number}` : ""}</small>
                            </span>
                          </span>
                        </th>
                        <td>
                          {canEdit ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                              <input
                                className="msh-discipline-clubs"
                                style={{ width: "5.2rem", textAlign: "center" }}
                                type="number"
                                min={0}
                                max={activeSubject.maxScore}
                                step="any"
                                disabled={cell.missed}
                                value={cell.missed ? "" : cell.score}
                                placeholder={cell.missed ? "ABS" : "—"}
                                aria-label={`${activeSubject.name} mark for ${pupil.name}`}
                                onChange={(event) => updateCell(pupil.id, activeSubject.subjectId, { score: event.target.value })}
                              />
                              <button
                                type="button"
                                className={`msh-discipline-pick${cell.missed ? " is-on is-d" : ""}`}
                                aria-pressed={cell.missed}
                                title="Mark absent"
                                onClick={() =>
                                  updateCell(pupil.id, activeSubject.subjectId, {
                                    missed: !cell.missed,
                                    score: !cell.missed ? "" : cell.score,
                                  })
                                }
                              >
                                ABS
                              </button>
                            </div>
                          ) : (
                            <span className="msh-discipline-value">{cell.missed ? "ABS" : cell.score || "—"}</span>
                          )}
                        </td>
                        <td>
                          {activeSubject.skills.length ? (
                            canEdit ? (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                                {activeSubject.skills.map((skill) => {
                                  const on = cell.skills.includes(skill);
                                  return (
                                    <button
                                      key={skill}
                                      type="button"
                                      className={`asm-chip${on ? " is-on" : ""}`}
                                      aria-pressed={on}
                                      onClick={() => toggleSkill(pupil.id, activeSubject.subjectId, skill)}
                                    >
                                      {skill}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="msh-discipline-value">{cell.skills.join(", ") || "—"}</span>
                            )
                          ) : canEdit ? (
                            <input
                              className="msh-discipline-clubs"
                              value={cell.freeSkills}
                              placeholder="Up to 4 skills, comma-separated"
                              aria-label={`${activeSubject.name} major skills for ${pupil.name}`}
                              onChange={(event) => updateCell(pupil.id, activeSubject.subjectId, { freeSkills: event.target.value })}
                            />
                          ) : (
                            <span className="msh-discipline-value">{cell.freeSkills || "—"}</span>
                          )}
                        </td>
                        <td className="msh-discipline-clubs-cell">
                          {canEdit && activeSubject.slot ? (
                            <input
                              className="msh-discipline-clubs"
                              value={cell.comment}
                              maxLength={500}
                              placeholder="Optional report comment"
                              aria-label={`${activeSubject.name} comment for ${pupil.name}`}
                              onChange={(event) => updateCell(pupil.id, activeSubject.subjectId, { comment: event.target.value })}
                            />
                          ) : (
                            <span className="msh-discipline-value">{cell.comment || "—"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td className="msh-empty" colSpan={4}>No pupils on this class roll.</td>
                  </tr>
                )}
                {pupils.length && !visible.length ? (
                  <tr>
                    <td className="msh-empty" colSpan={4}>No pupil matches that search.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : null}

        <footer className="msh-discipline-foot">
          <p>
            {anyEditable
              ? "Marks, acquired skills and comments are saved once for the whole term across all report cards."
              : office
                ? "All co-curricular markbooks for this class are locked."
                : "Only the academics office can edit co-curricular records here."}
          </p>
          <div className="msh-discipline-foot-actions">
            <button type="button" className="msh-discipline-close" onClick={() => void close()}>
              Close
            </button>
            {anyEditable ? (
              <button
                type="submit"
                className="asm-commit"
                onClick={() => {
                  saved.current = JSON.stringify(values);
                }}
              >
                Save co-curricular
              </button>
            ) : null}
          </div>
        </footer>
      </DeskForm>
    </dialog>
  );
}
