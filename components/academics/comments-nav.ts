import type { KeyboardEvent } from "react";

/**
 * Alt+Down / Alt+Up in a remark box jumps to the same box on the next / previous learner row.
 * Plain Tab, Enter and arrow keys keep their normal behaviour.
 */
export function jumpLearnerField(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const field = event.currentTarget;
  const row = field.closest<HTMLElement>(".ncm-row");
  if (!row) return;
  const fields = Array.from(row.querySelectorAll<HTMLTextAreaElement>("textarea"));
  const index = fields.indexOf(field);
  if (index < 0) return;
  const step = event.key === "ArrowDown" ? "nextElementSibling" : "previousElementSibling";
  let sibling = row[step] as HTMLElement | null;
  while (sibling) {
    const candidates = Array.from(sibling.querySelectorAll<HTMLTextAreaElement>("textarea"));
    const target = candidates[Math.min(index, candidates.length - 1)];
    if (target) {
      event.preventDefault();
      target.focus();
      target.scrollIntoView({ block: "nearest" });
      return;
    }
    sibling = sibling[step] as HTMLElement | null;
  }
}
