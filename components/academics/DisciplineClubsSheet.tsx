"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveDisciplineClubs } from "@/app/academics_office/(desk)/assessments/marks-actions";
import { askConfirm } from "@/components/AppConfirm";
import { DeskForm } from "@/components/academics/Form";
import { StudentFace } from "@/components/StudentFace";
import { BEHAVIOR_RATINGS } from "@/lib/academics";

export type DisciplinePupil = {
  id: string;
  name: string;
  number: string;
  photoPath: string | null;
  code: string;
  clubs: string;
};

const RATING_TONE: Record<string, string> = {
  A: "is-a",
  B: "is-b",
  C: "is-c",
  D: "is-d",
};

function nf(value: number) {
  return value.toLocaleString("en-GB");
}

export function DisciplineClubsSheet({
  pupils,
  office,
  storeMissing,
  closeHref,
  classLabel,
  termLabel,
  termId,
  classCode,
  stream,
  campus,
}: {
  pupils: DisciplinePupil[];
  office: boolean;
  storeMissing: boolean;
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
  const canEdit = office && !storeMissing;
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [codes, setCodes] = useState<Record<string, string>>(() =>
    Object.fromEntries(pupils.map((pupil) => [pupil.id, pupil.code || ""])),
  );
  const [clubs, setClubs] = useState<Record<string, string>>(() =>
    Object.fromEntries(pupils.map((pupil) => [pupil.id, pupil.clubs || ""])),
  );
  const saved = useRef(JSON.stringify({ codes, clubs }));
  const dirty = JSON.stringify({ codes, clubs }) !== saved.current;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = useMemo(() => pupils.map((pupil, index) => ({ pupil, no: index + 1 })), [pupils]);
  const visible = rows.filter(({ pupil }) => {
    const hay = `${pupil.name} ${pupil.number}`.toLowerCase();
    const matches = !words.length || words.every((word) => hay.includes(word));
    const stillOpen = !codes[pupil.id];
    return matches && (!openOnly || stillOpen);
  });
  const behaviorSet = pupils.filter((pupil) => codes[pupil.id]).length;
  const clubsSet = pupils.filter((pupil) => clubs[pupil.id]?.trim()).length;
  const stillOpen = pupils.length - behaviorSet;

  async function close() {
    if (canEdit && dirty && !(await askConfirm("Leave without saving discipline and clubs?"))) return;
    router.push(closeHref);
  }

  function choose(pupilId: string, code: string) {
    if (!canEdit) return;
    setCodes((current) => ({ ...current, [pupilId]: current[pupilId] === code ? "" : code }));
  }

  return (
    <dialog
      ref={dialogRef}
      className="msh-screen msh-discipline"
      aria-labelledby="msh-discipline-title"
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
    >
      <header className="msh-discipline-head">
        <div className="msh-discipline-head-copy">
          <p>Discipline and clubs</p>
          <h1 id="msh-discipline-title">{classLabel}</h1>
          <p>{termLabel} · Once for the whole term</p>
        </div>
        <dl className="msh-discipline-stats">
          <div><dt>On roll</dt><dd>{nf(pupils.length)}</dd></div>
          <div><dt>Behavior</dt><dd>{nf(behaviorSet)}<small> / {nf(pupils.length)}</small></dd></div>
          <div><dt>Clubs</dt><dd>{nf(clubsSet)}</dd></div>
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
        <div className="asm-statuses" role="group" aria-label="Show pupils">
          <button type="button" className={openOnly ? "is-on" : ""} aria-pressed={openOnly} onClick={() => setOpenOnly((current) => !current)}>
            Still open<em>{nf(stillOpen)}</em>
          </button>
        </div>
        <ul className="msh-discipline-scale" aria-label="Behavior scale">
          {BEHAVIOR_RATINGS.map((rating) => (
            <li key={rating.code} className={RATING_TONE[rating.code] || ""}>
              <b>{rating.code}</b>
              <span>{rating.conduct}</span>
            </li>
          ))}
        </ul>
      </div>

      {storeMissing ? (
        <p className="msh-discipline-note" role="status">
          Run supabase/0100_primary_term_discipline.sql before saving. Values already on a report card are shown here.
        </p>
      ) : null}

      <DeskForm action={saveDisciplineClubs} className="msh-discipline-form" status="Saving discipline and clubs">
        <input type="hidden" name="term_id" value={termId} />
        <input type="hidden" name="class_code" value={classCode} />
        <input type="hidden" name="stream" value={stream} />
        <input type="hidden" name="campus" value={campus} />
        <div className="msh-scroll">
          <table className="msh-table msh-discipline-table">
            <thead>
              <tr>
                <th className="msh-pupil" scope="col">Pupil</th>
                <th scope="col">Behavior</th>
                <th scope="col">Clubs</th>
              </tr>
            </thead>
            <tbody>
              {pupils.length ? rows.map(({ pupil, no }) => {
                const code = codes[pupil.id] || "";
                const rating = BEHAVIOR_RATINGS.find((entry) => entry.code === code);
                const clubList = clubs[pupil.id] || "";
                const shown = visible.some((row) => row.pupil.id === pupil.id);
                const behaviorLabel = rating ? `${rating.code} · ${rating.conduct}` : "—";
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
                    <td className="msh-discipline-behavior">
                      <input type="hidden" name={`code:${pupil.id}`} value={code} />
                      <span className="msh-discipline-read">{behaviorLabel}</span>
                      {canEdit ? (
                        <div className="msh-discipline-picks" role="radiogroup" aria-label={`Behavior for ${pupil.name}`}>
                          {BEHAVIOR_RATINGS.map((entry) => {
                            const on = code === entry.code;
                            return (
                              <button
                                key={entry.code}
                                type="button"
                                className={`msh-discipline-pick ${RATING_TONE[entry.code] || ""}${on ? " is-on" : ""}`}
                                aria-pressed={on}
                                title={`${entry.code} · ${entry.conduct}`}
                                aria-label={`${entry.code}, ${entry.conduct}`}
                                onClick={() => choose(pupil.id, entry.code)}
                              >
                                {entry.code}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="msh-discipline-value">{behaviorLabel}</span>
                      )}
                    </td>
                    <td className="msh-discipline-clubs-cell">
                      <span className="msh-discipline-read">{clubList.trim() || "—"}</span>
                      {canEdit ? (
                        <input
                          className="msh-discipline-clubs"
                          name={`clubs:${pupil.id}`}
                          value={clubList}
                          aria-label={`Clubs for ${pupil.name}`}
                          placeholder="Choir, Football"
                          onChange={(event) => setClubs((current) => ({ ...current, [pupil.id]: event.target.value }))}
                        />
                      ) : (
                        <>
                          <span className="msh-discipline-value">{clubList.trim() || "—"}</span>
                          <input type="hidden" name={`clubs:${pupil.id}`} value={clubList} />
                        </>
                      )}
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td className="msh-empty" colSpan={3}>No pupils on this class roll.</td>
                </tr>
              )}
              {pupils.length && !visible.length ? (
                <tr>
                  <td className="msh-empty" colSpan={3}>
                    {search.trim() ? "No pupil matches that search." : "Every pupil on this roll has a behavior code."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <footer className="msh-foot">
          <p>
            {dirty
              ? "Unsaved changes. Tap the same letter again to clear a behavior code."
              : "Tap a letter for behavior, then list the clubs for this term."}
          </p>
          {canEdit && pupils.length ? (
            <button type="submit" className="msh-go">Save</button>
          ) : null}
        </footer>
      </DeskForm>
    </dialog>
  );
}
