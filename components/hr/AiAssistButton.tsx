"use client";

import { useState, useTransition } from "react";

export type AiAssistResult = {
  error?: string;
  ok?: string;
  text?: string;
  summary?: string;
  body?: string;
  goals?: string[];
  fit_summary?: string;
  suggested_stage?: string;
  screening_note?: string;
  briefing?: string;
};

type Props = {
  label?: string;
  title?: string;
  className?: string;
  /** Static context packed into FormData. */
  fields?: Record<string, string | number | boolean | null | undefined>;
  /** Live values from the surrounding form (called at click time). */
  getContext?: () => Record<string, string | number | boolean | null | undefined>;
  action: (formData: FormData) => Promise<AiAssistResult>;
  onResult: (result: AiAssistResult) => void;
};

function appendFields(form: FormData, fields: Record<string, string | number | boolean | null | undefined>) {
  for (const [key, value] of Object.entries(fields)) {
    if (value == null) continue;
    if (typeof value === "boolean") form.set(key, value ? "1" : "0");
    else form.set(key, String(value));
  }
}

export function AiAssistButton({
  label = "Draft with AI",
  title = "Generate a draft for this field. Review before saving.",
  className = "",
  fields,
  getContext,
  action,
  onResult,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok?: string; error?: string } | null>(null);

  function run() {
    setMessage(null);
    const formData = new FormData();
    if (fields) appendFields(formData, fields);
    if (getContext) appendFields(formData, getContext());
    startTransition(async () => {
      const result = await action(formData);
      if (result.error) {
        setMessage({ error: result.error });
        onResult(result);
        return;
      }
      setMessage({ ok: result.ok || "AI draft ready — review before saving." });
      onResult(result);
    });
  }

  return (
    <div className={`hr-ai-assist ${className}`.trim()}>
      <button
        type="button"
        className="hr-btn is-ghost is-compact hr-ai-btn"
        title={title}
        disabled={pending}
        onClick={run}
      >
        <i className={`fa-solid ${pending ? "fa-spinner fa-spin" : "fa-wand-magic-sparkles"}`} aria-hidden="true" />
        {pending ? "Drafting…" : label}
      </button>
      {message?.error ? (
        <span className="hr-ai-msg is-error" role="alert">
          {message.error}
        </span>
      ) : null}
      {message?.ok ? (
        <span className="hr-ai-msg is-ok" role="status">
          {message.ok}
        </span>
      ) : null}
    </div>
  );
}
