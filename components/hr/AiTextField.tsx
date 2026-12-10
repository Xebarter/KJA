"use client";

import { useRef, useState } from "react";
import { AiAssistButton, type AiAssistResult } from "@/components/hr/AiAssistButton";

type Props = {
  name: string;
  label: string;
  rows?: number;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  action: (formData: FormData) => Promise<AiAssistResult>;
  /** Extra static fields for the AI action. */
  fields?: Record<string, string | number | boolean | null | undefined>;
  /** Read live values from the nearest form (by input name). */
  contextNames?: string[];
  /** Map form field names → AI FormData keys when they differ. */
  contextMap?: Record<string, string>;
  /** Resolve select value → label using option text. */
  resolveSelectLabels?: string[];
  assistLabel?: string;
  onText?: (text: string) => void;
};

export function AiTextField({
  name,
  label,
  rows = 3,
  placeholder,
  defaultValue = "",
  required,
  action,
  fields,
  contextNames = [],
  contextMap,
  resolveSelectLabels = [],
  assistLabel = "Draft with AI",
  onText,
}: Props) {
  const [value, setValue] = useState(defaultValue);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  function readContext() {
    const form = areaRef.current?.form;
    const out: Record<string, string> = {};
    if (!form) return out;
    for (const fieldName of contextNames) {
      const el = form.elements.namedItem(fieldName);
      if (!el) continue;
      const key = contextMap?.[fieldName] || fieldName;
      let val = "";
      if (el instanceof HTMLSelectElement) {
        val = resolveSelectLabels.includes(fieldName)
          ? el.selectedOptions[0]?.text?.trim() || el.value
          : el.value;
      } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        val = el.value;
      } else if ("value" in el) {
        // RadioNodeList and other named collections expose `.value`
        val = String((el as { value: string }).value || "");
      } else {
        continue;
      }
      out[key] = val;
    }
    return out;
  }

  return (
    <div>
      <div className="hr-field-head">
        <label htmlFor={`hr-ai-${name}`} style={{ margin: 0 }}>
          {label}
        </label>
        <AiAssistButton
          label={assistLabel}
          action={action}
          fields={fields}
          getContext={readContext}
          onResult={(result) => {
            const text = result.text || result.summary || result.briefing || "";
            if (!text) return;
            setValue(text);
            onText?.(text);
          }}
        />
      </div>
      <textarea
        ref={areaRef}
        id={`hr-ai-${name}`}
        name={name}
        rows={rows}
        placeholder={placeholder}
        required={required}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          onText?.(event.target.value);
        }}
      />
      <p className="hr-ai-hint">AI draft — review before saving.</p>
    </div>
  );
}
