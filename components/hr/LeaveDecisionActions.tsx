"use client";

import { useState } from "react";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiAssistButton } from "@/components/hr/AiAssistButton";
import { decideLeaveRequest } from "@/app/hr/(desk)/actions";
import { aiDraftLeaveDecision } from "@/app/hr/(desk)/ai-actions";

export function LeaveDecisionActions({
  id,
  employeeName,
  leaveType,
  startDate,
  endDate,
  days,
  reason,
}: {
  id: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
}) {
  const [note, setNote] = useState("");
  const baseFields = {
    employee_name: employeeName,
    leave_type: leaveType,
    start_date: startDate,
    end_date: endDate,
    days,
    reason,
  };

  return (
    <div className="hr-leave-decision">
      <label className="hr-leave-decision-note">
        Decision note
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          placeholder="Optional note for the record"
        />
      </label>
      <div className="hr-inline-actions">
        <AiAssistButton
          label="Draft approve note"
          action={aiDraftLeaveDecision}
          fields={{ ...baseFields, decision: "approved" }}
          onResult={(result) => {
            if (result.text) setNote(result.text);
          }}
        />
        <AiAssistButton
          label="Draft reject note"
          action={aiDraftLeaveDecision}
          fields={{ ...baseFields, decision: "rejected" }}
          onResult={(result) => {
            if (result.text) setNote(result.text);
          }}
        />
      </div>
      <div className="hr-inline-actions">
        <ActionForm
          action={async (formData) => {
            formData.set("decision_note", note);
            return decideLeaveRequest(formData);
          }}
        >
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value="approved" />
          <button type="submit" className="hr-btn is-primary">
            Approve
          </button>
        </ActionForm>
        <ActionForm
          action={async (formData) => {
            formData.set("decision_note", note);
            return decideLeaveRequest(formData);
          }}
        >
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value="rejected" />
          <button type="submit" className="hr-btn is-danger">
            Reject
          </button>
        </ActionForm>
      </div>
    </div>
  );
}
