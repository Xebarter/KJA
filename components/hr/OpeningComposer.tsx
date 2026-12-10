"use client";

import { useCallback, useMemo, useState } from "react";
import { RichTextEditor } from "@/components/admin/RichTextEditor";
import { ActionForm } from "@/components/hr/ActionForm";
import { saveOpening, uploadRecruitmentMedia } from "@/app/hr/(desk)/actions";
import { megabytes, shrinkImage, UPLOAD_LIMIT } from "@/lib/image-upload";
import { hasComplexMarkup } from "@/lib/story-admin";
import {
  EMPLOYMENT_LABELS,
  HR_CAMPUSES,
  OPENING_STATUS_LABELS,
  type OpeningStatus,
} from "@/lib/hr";
import { VACANCY_LIMITS, VACANCY_TEMPLATE } from "@/lib/vacancy-admin";

export type OpeningComposerValues = {
  id?: string;
  number?: string;
  title: string;
  department_id: string;
  status: string;
  employment_type: string;
  openings: number;
  campus: string;
  closes_on: string;
  salary: string;
  start_date: string;
  apply_email: string;
  summary: string;
  body: string;
  vacancy_id: string;
  publish_online: boolean;
};

const blankOpening = (): OpeningComposerValues => ({
  title: "",
  department_id: "",
  status: "open",
  employment_type: "full_time",
  openings: 1,
  campus: "",
  closes_on: "",
  salary: "",
  start_date: "",
  apply_email: "",
  summary: "",
  body: VACANCY_TEMPLATE,
  vacancy_id: "",
  publish_online: true,
});

export function OpeningComposer({
  departments,
  vacancies,
  initial,
  onClose,
  onSaved,
}: {
  departments: { id: string; name: string }[];
  vacancies: { id: string; title: string; published: boolean }[];
  initial?: OpeningComposerValues | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const seed = useMemo(() => initial || blankOpening(), [initial]);
  const [body, setBody] = useState(seed.body || (seed.id ? "" : VACANCY_TEMPLATE));
  const [editorKey, setEditorKey] = useState(0);
  const [summary, setSummary] = useState(seed.summary || "");
  const complex = useMemo(() => hasComplexMarkup(seed.body || ""), [seed.body]);
  const isEdit = Boolean(seed.id);

  const upload = useCallback(async (file: File) => {
    const ready = await shrinkImage(file);
    if (ready.size > UPLOAD_LIMIT) {
      throw new Error(
        `This image is ${megabytes(ready.size)} and could not be made smaller than 1 MB. Compress it first or use a link.`,
      );
    }
    const data = new FormData();
    data.set("file", ready);
    return uploadRecruitmentMedia(data);
  }, []);

  return (
    <section className="hr-recruit-compose is-opening">
      <header>
        <div>
          <h2>{isEdit ? "Edit opening" : "New opening"}</h2>
          <p>
            Write the full job advert with TipTap. Publishing updates the public careers listing on /vacancies.
          </p>
        </div>
        <button type="button" className="hr-btn is-ghost is-compact" onClick={onClose}>
          Close
        </button>
      </header>
      <ActionForm
        action={async (formData) => {
          formData.set("body", body);
          formData.set("summary", summary.slice(0, VACANCY_LIMITS.summary));
          const result = await saveOpening(formData);
          if (result.ok) onSaved();
          return result;
        }}
      >
        {seed.id ? <input type="hidden" name="id" value={seed.id} /> : null}
        {seed.number ? <input type="hidden" name="number" value={seed.number} /> : null}
        <div className="hr-form-grid is-3">
          <label>
            Title
            <input name="title" required defaultValue={seed.title} placeholder="e.g. Class teacher" maxLength={160} />
          </label>
          <label>
            Department
            <select name="department_id" defaultValue={seed.department_id || ""}>
              <option value="">—</option>
              {departments.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select name="status" defaultValue={(seed.status as OpeningStatus) || "open"}>
              {Object.entries(OPENING_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Employment
            <select name="employment_type" defaultValue={seed.employment_type || "full_time"}>
              {Object.entries(EMPLOYMENT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Slots
            <input name="openings" type="number" min="1" max="99" defaultValue={seed.openings || 1} />
          </label>
          <label>
            Campus / location
            <select name="campus" defaultValue={seed.campus || ""}>
              <option value="">—</option>
              {HR_CAMPUSES.map((campus) => (
                <option key={campus} value={campus}>
                  {campus}
                </option>
              ))}
            </select>
          </label>
          <label>
            Closes on
            <input type="date" name="closes_on" defaultValue={seed.closes_on || ""} />
          </label>
          <label>
            Start date
            <input type="date" name="start_date" defaultValue={seed.start_date || ""} />
          </label>
          <label>
            Salary / package
            <input name="salary" defaultValue={seed.salary || ""} placeholder="e.g. Competitive · negotiable" />
          </label>
          <label>
            Apply email (optional)
            <input
              name="apply_email"
              type="email"
              defaultValue={seed.apply_email || ""}
              placeholder="Fallback if online apply is unavailable"
            />
          </label>
          <label>
            Link existing vacancy
            <select name="vacancy_id" defaultValue={seed.vacancy_id || ""}>
              <option value="">{seed.vacancy_id ? "Unlink / create new listing" : "Create new careers listing"}</option>
              {vacancies.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title}
                  {row.published ? "" : " (draft)"}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label>
          Short summary ({summary.length}/{VACANCY_LIMITS.summary})
          <textarea
            name="summary_display"
            value={summary}
            onChange={(event) => setSummary(event.target.value.slice(0, VACANCY_LIMITS.summary))}
            rows={2}
            placeholder="One or two lines shown on the careers card grid"
          />
        </label>

        <div className="hr-recruit-editor">
          <div className="hr-recruit-editor-head">
            <div>
              <strong>Job description</strong>
              <p className="hr-muted" style={{ margin: 0, fontSize: "0.82rem" }}>
                About the role, responsibilities, requirements, and what KJA offers
              </p>
            </div>
            <button
              type="button"
              className="hr-btn is-ghost is-compact"
              onClick={() => {
                setBody(VACANCY_TEMPLATE);
                setEditorKey((value) => value + 1);
              }}
            >
              Insert template
            </button>
          </div>
          <RichTextEditor
            key={editorKey}
            initialHtml={body}
            complex={complex}
            placeholder="Describe the role, key responsibilities, and what you are looking for…"
            onUpload={upload}
            onChange={setBody}
          />
        </div>

        <label className="hr-recruit-check">
          <input type="checkbox" name="publish_online" value="1" defaultChecked={seed.publish_online} />
          <span>
            <strong>Publish on /vacancies</strong>
            <em>Applicants can apply online; their CV and documents arrive in this Recruitment inbox</em>
          </span>
        </label>

        <div className="hr-form-actions">
          <button type="button" className="hr-btn is-ghost is-compact" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="hr-btn is-gold is-compact">
            {isEdit ? "Save changes" : "Save opening"}
          </button>
        </div>
      </ActionForm>
    </section>
  );
}
