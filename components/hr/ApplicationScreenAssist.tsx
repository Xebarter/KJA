"use client";

import { useState } from "react";
import { AiAssistButton } from "@/components/hr/AiAssistButton";
import { ActionForm } from "@/components/hr/ActionForm";
import { aiScreenApplicant } from "@/app/hr/(desk)/ai-actions";
import { saveCandidate } from "@/app/hr/(desk)/actions";
import { CANDIDATE_STAGE_LABELS, type CandidateStage } from "@/lib/hr";

export function ApplicationScreenAssist({
  roleTitle,
  roleSummary,
  roleBodyExcerpt,
  applicantName,
  qualification,
  experience,
  campus,
  coverLetter,
  currentPosition,
  openingId,
  jobApplicationId,
  email,
  phone,
  inPipeline,
  currentStage,
}: {
  roleTitle: string;
  roleSummary?: string;
  roleBodyExcerpt?: string;
  applicantName: string;
  qualification?: string;
  experience?: string;
  campus?: string;
  coverLetter?: string;
  currentPosition?: string;
  openingId?: string | null;
  jobApplicationId: string;
  email?: string;
  phone?: string;
  inPipeline: boolean;
  currentStage?: string | null;
}) {
  const [fit, setFit] = useState("");
  const [note, setNote] = useState("");
  const [stage, setStage] = useState<string>(currentStage || "screen");

  return (
    <section className="hr-panel">
      <header className="hr-panel-head">
        <div>
          <h2>AI screening</h2>
          <p>Draft a fit summary and pipeline note — review before using</p>
        </div>
        <AiAssistButton
          label="Screen with AI"
          action={aiScreenApplicant}
          fields={{
            role_title: roleTitle,
            role_summary: roleSummary || "",
            role_body_excerpt: roleBodyExcerpt || "",
            applicant_name: applicantName,
            qualification: qualification || "",
            experience: experience || "",
            campus: campus || "",
            cover_letter: coverLetter || "",
            current_position: currentPosition || "",
          }}
          onResult={(result) => {
            if (result.fit_summary) setFit(result.fit_summary);
            if (result.screening_note || result.text) setNote(result.screening_note || result.text || "");
            if (result.suggested_stage) setStage(result.suggested_stage);
          }}
        />
      </header>
      <div className="hr-panel-body">
        {fit || note ? (
          <div className="hr-ai-panel">
            {fit ? (
              <div>
                <strong>Fit summary</strong>
                <p className="hr-ai-briefing">{fit}</p>
              </div>
            ) : null}
            <label>
              Suggested stage
              <select value={stage} onChange={(event) => setStage(event.target.value)}>
                {Object.entries(CANDIDATE_STAGE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Screening note
              <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={4} />
            </label>
            <p className="hr-ai-hint">AI draft — review before saving to the pipeline.</p>
            {openingId && !inPipeline ? (
              <ActionForm action={saveCandidate}>
                <input type="hidden" name="opening_id" value={openingId} />
                <input type="hidden" name="full_name" value={applicantName} />
                <input type="hidden" name="email" value={email || ""} />
                <input type="hidden" name="phone" value={phone || ""} />
                <input type="hidden" name="stage" value={stage} />
                <input type="hidden" name="notes" value={note} />
                <input type="hidden" name="job_application_id" value={jobApplicationId} />
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-gold is-compact">
                    Save note &amp; add to pipeline
                  </button>
                </div>
              </ActionForm>
            ) : null}
            {inPipeline ? (
              <p className="hr-muted" style={{ fontSize: "0.85rem", margin: 0 }}>
                Already in pipeline
                {currentStage
                  ? ` (${CANDIDATE_STAGE_LABELS[currentStage as CandidateStage] || currentStage})`
                  : ""}
                . Copy the note into the candidate card if needed.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="hr-empty">
            <p>Run AI screening to draft a fit summary against this role.</p>
          </div>
        )}
      </div>
    </section>
  );
}
