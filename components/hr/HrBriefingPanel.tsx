"use client";

import { useState } from "react";
import { AiAssistButton } from "@/components/hr/AiAssistButton";
import { aiDraftHrBriefing } from "@/app/hr/(desk)/ai-actions";

export function HrBriefingPanel({
  metrics,
}: {
  metrics: {
    headcount: number;
    on_leave: number;
    open_roles: number;
    live_vacancies: number;
    pending_leave: number;
    draft_payroll: number;
    leave_days_used: number;
    departments: Array<{ name: string; count: number }>;
    campuses: Array<{ name: string; count: number }>;
  };
}) {
  const [briefing, setBriefing] = useState("");

  return (
    <section className="hr-panel">
      <header className="hr-panel-head">
        <div>
          <h2>AI briefing</h2>
          <p>Narrative stand-up summary from current HR metrics</p>
        </div>
        <AiAssistButton
          label="Generate briefing"
          action={aiDraftHrBriefing}
          fields={{
            headcount: metrics.headcount,
            on_leave: metrics.on_leave,
            open_roles: metrics.open_roles,
            live_vacancies: metrics.live_vacancies,
            pending_leave: metrics.pending_leave,
            draft_payroll: metrics.draft_payroll,
            leave_days_used: metrics.leave_days_used,
            departments_json: JSON.stringify(metrics.departments.slice(0, 12)),
            campuses_json: JSON.stringify(metrics.campuses.slice(0, 12)),
          }}
          onResult={(result) => {
            if (result.briefing || result.text) setBriefing(result.briefing || result.text || "");
          }}
        />
      </header>
      <div className="hr-panel-body">
        {briefing ? (
          <div className="hr-ai-panel">
            <pre className="hr-ai-briefing">{briefing}</pre>
            <div className="hr-inline-actions">
              <button
                type="button"
                className="hr-btn is-soft is-compact"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(briefing);
                  } catch {
                    /* ignore */
                  }
                }}
              >
                Copy
              </button>
            </div>
            <p className="hr-ai-hint">AI draft — for discussion only; numbers come from the desk metrics above.</p>
          </div>
        ) : (
          <div className="hr-empty">
            <p>Generate a short briefing for stand-ups from the KPIs on this page.</p>
          </div>
        )}
      </div>
    </section>
  );
}
