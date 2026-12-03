/** Live save state for a full-screen desk: Saving / Unsaved / Saved. Announced to screen readers. */
export function DeskStatusChip({
  dirty,
  saving = false,
  unsavedCount,
  savedLabel = "All saved",
}: {
  dirty: boolean;
  saving?: boolean;
  unsavedCount?: number;
  savedLabel?: string;
}) {
  const state = saving ? "saving" : dirty ? "dirty" : "saved";
  const label = saving
    ? "Saving…"
    : dirty
      ? unsavedCount
        ? `${unsavedCount.toLocaleString("en-GB")} unsaved`
        : "Unsaved changes"
      : savedLabel;
  return (
    <span className={`msh-chip is-${state}`} role="status" aria-live="polite">
      <i
        className={`fa-solid ${state === "saving" ? "fa-spinner fa-spin" : state === "dirty" ? "fa-circle" : "fa-circle-check"}`}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
