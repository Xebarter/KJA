"use client";

import { useRef, useState } from "react";
import { AiAssistButton } from "@/components/hr/AiAssistButton";
import { aiSuggestGoals } from "@/app/hr/(desk)/ai-actions";

export function GoalSuggestField({
  reviews,
  defaultReviewId = "",
  hideReviewSelect = false,
}: {
  reviews: Array<{ id: string; label: string; employeeName: string }>;
  defaultReviewId?: string;
  hideReviewSelect?: boolean;
}) {
  const [title, setTitle] = useState("");
  const [ideas, setIdeas] = useState<string[]>([]);
  const selectRef = useRef<HTMLSelectElement>(null);
  const lockedReview = hideReviewSelect ? defaultReviewId : "";

  return (
    <>
      {lockedReview ? (
        <input type="hidden" name="review_id" value={lockedReview} />
      ) : (
        <label>
          Review
          <select name="review_id" required defaultValue={defaultReviewId || ""} ref={selectRef}>
            <option value="" disabled>
              Choose…
            </option>
            {reviews.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="hr-field-head">
        <label htmlFor="hr-goal-title" style={{ margin: 0 }}>
          Goal
        </label>
        <AiAssistButton
          label="Suggest goals"
          action={aiSuggestGoals}
          getContext={() => {
            const id = lockedReview || selectRef.current?.value || "";
            const match = reviews.find((row) => row.id === id);
            return {
              employee_name: match?.employeeName || "",
            };
          }}
          onResult={(result) => {
            if (result.goals?.length) {
              setIdeas(result.goals);
              setTitle(result.goals[0] || "");
            } else if (result.text) {
              setTitle(result.text);
              setIdeas([result.text]);
            }
          }}
        />
      </div>
      <input
        id="hr-goal-title"
        name="title"
        required
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      {ideas.length > 1 ? (
        <ul className="hr-list-compact" style={{ marginTop: "0.55rem" }}>
          {ideas.map((idea) => (
            <li key={idea}>
              <button type="button" className="hr-btn is-ghost is-compact" onClick={() => setTitle(idea)}>
                Use
              </button>
              <span style={{ fontSize: "0.85rem" }}>{idea}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="hr-ai-hint">AI draft — review before saving.</p>
    </>
  );
}
