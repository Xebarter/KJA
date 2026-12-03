"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { unlockSittings } from "@/app/academics_office/(desk)/actions";
import { askConfirm } from "@/components/AppConfirm";
import { combinedMarksheetHref, type CombinedSitting } from "@/lib/marksheet";

export type MarksheetSittingChoice = {
  key: string;
  name: string;
  kind: string;
  heldOn: string;
  kindLabel: string;
  heldLabel: string;
  subjects: number;
  open: number;
  href: string;
};

function nf(value: number) {
  return value.toLocaleString("en-GB");
}

export function MarksheetSittingCombine({
  sittings,
  classCode,
  stream,
  campus,
  basePath,
  office = false,
  termId,
}: {
  sittings: MarksheetSittingChoice[];
  classCode: string;
  stream: string;
  campus: string;
  basePath: string;
  /** Office users can unlock locked assessments from this list. */
  office?: boolean;
  termId?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"combine" | "unlock" | null>(null);
  const combining = mode === "combine";
  const unlocking = mode === "unlock";
  const selecting = combining || unlocking;
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const lockedOf = (sitting: MarksheetSittingChoice) => Math.max(0, sitting.subjects - sitting.open);
  const canUnlock = office && Boolean(termId) && sittings.some((sitting) => lockedOf(sitting) > 0);
  const lockedSittings = sittings.filter((sitting) => lockedOf(sitting) > 0);
  const lockedSubjects = sittings.reduce((sum, sitting) => sum + lockedOf(sitting), 0);
  const selectedLocked = selected.reduce((sum, key) => {
    const sitting = sittings.find((entry) => entry.key === key);
    return sum + (sitting ? lockedOf(sitting) : 0);
  }, 0);

  const byKey = useMemo(() => new Map(sittings.map((sitting) => [sitting.key, sitting])), [sittings]);
  const canCombine = sittings.length >= 2;
  const selectedCount = selected.length;
  const openHref =
    selectedCount >= 2
      ? combinedMarksheetHref({
          classCode,
          stream,
          campus,
          basePath,
          sittings: selected
            .map((key) => byKey.get(key))
            .filter(Boolean)
            .map(
              (sitting): CombinedSitting => ({
                name: sitting!.name,
                kind: sitting!.kind,
                held: sitting!.heldOn,
              }),
            ),
        })
      : "";

  function toggle(key: string) {
    setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  function leaveCombine() {
    setMode(null);
    setSelected([]);
  }

  function startMode(next: "combine" | "unlock") {
    setSelected([]);
    setMessage(null);
    setMode(next);
  }

  async function runUnlock(all: boolean) {
    if (!termId || busy) return;
    const keys = all ? [] : selected;
    const count = all ? lockedSubjects : selectedLocked;
    const sittingCount = all ? lockedSittings.length : selected.length;
    if (!all && !keys.length) return;
    const ok = await askConfirm(
      all
        ? `Unlock all ${count} locked ${count === 1 ? "subject" : "subjects"} across ${sittingCount} ${sittingCount === 1 ? "assessment" : "assessments"}? Marks can be edited again.`
        : `Unlock ${count} locked ${count === 1 ? "subject" : "subjects"} in ${sittingCount} ${sittingCount === 1 ? "assessment" : "assessments"}? Marks can be edited again.`,
    );
    if (!ok) return;
    const data = new FormData();
    data.set("term_id", termId);
    data.set("class_code", classCode);
    data.set("stream", stream);
    if (campus && campus !== "—") data.set("campus", campus);
    if (all) data.set("all", "1");
    else for (const key of keys) data.append("sitting", key);
    setBusy(true);
    setMessage(null);
    const outcome = await unlockSittings(data).catch(() => ({ error: "Something went wrong. Try again." }) as { error?: string; ok?: string });
    setBusy(false);
    if (outcome.error) {
      setMessage({ tone: "bad", text: outcome.error });
      return;
    }
    setMessage({ tone: "ok", text: outcome.ok || "Unlocked." });
    setMode(null);
    setSelected([]);
    router.refresh();
  }

  return (
    <>
      <div className="tch-msh-panel-head">
        <div>
          <h2>Assessments</h2>
          <p>
            {combining
              ? "Select two or more sittings to open on one worksheet."
              : unlocking
                ? "Tick the assessments to unlock. Only assessments with locked subjects can be ticked."
                : "Pick one sitting to open the full class marksheet."}
          </p>
        </div>
        {canCombine || canUnlock ? (
          <div className="tch-msh-combine-tools">
            {selecting ? (
              <button type="button" className="tch-msh-combine-btn" onClick={leaveCombine} disabled={busy}>
                Cancel
              </button>
            ) : (
              <>
                {canUnlock ? (
                  <>
                    <button type="button" className="tch-msh-combine-btn" onClick={() => startMode("unlock")}>
                      <i className="fa-solid fa-lock-open" aria-hidden="true" />
                      Unlock assessments
                    </button>
                    <button type="button" className="tch-msh-combine-btn" disabled={busy} onClick={() => void runUnlock(true)}>
                      Unlock all
                    </button>
                  </>
                ) : null}
                {canCombine ? (
                  <button type="button" className="tch-msh-combine-btn is-accent" onClick={() => startMode("combine")}>
                    <i className="fa-solid fa-layer-group" aria-hidden="true" />
                    Combine assessments
                  </button>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      {message ? (
        <p className={`tch-msh-unlock-note is-${message.tone}`} role={message.tone === "bad" ? "alert" : "status"}>
          {message.text}
        </p>
      ) : null}

      <ul className={`tch-msh-grid${selecting ? " is-combining" : ""}`}>
        {sittings.map((sitting, index) => {
          const locked = lockedOf(sitting);
          const ready = sitting.open > 0;
          const checked = selected.includes(sitting.key);

          if (selecting) {
            const nothingToUnlock = unlocking && locked === 0;
            return (
              <li key={sitting.key}>
                <button
                  type="button"
                  className={`tch-msh-card is-select${checked ? " is-selected" : ""}${nothingToUnlock ? " is-disabled" : ""}`}
                  data-tone={String(index % 8)}
                  aria-pressed={checked}
                  disabled={nothingToUnlock}
                  onClick={() => toggle(sitting.key)}
                >
                  <div className="tch-msh-card-top">
                    <span className="tch-msh-card-icon" aria-hidden="true">
                      <i className="fa-solid fa-clipboard-list" />
                    </span>
                    <span className={`tch-msh-check${checked ? " is-on" : ""}`} aria-hidden="true">
                      <i className="fa-solid fa-check" />
                    </span>
                  </div>
                  <div>
                    <h3>{sitting.name}</h3>
                    <p>
                      {sitting.kindLabel} · {sitting.heldLabel}
                    </p>
                  </div>
                  <ul className="tch-msh-meta">
                    <li>
                      <i className="fa-solid fa-book" aria-hidden="true" />
                      {nf(sitting.subjects)} {sitting.subjects === 1 ? "subject" : "subjects"}
                    </li>
                    {sitting.open ? (
                      <li>
                        <i className="fa-solid fa-pen" aria-hidden="true" />
                        {nf(sitting.open)} editable
                      </li>
                    ) : null}
                    {locked ? (
                      <li>
                        <i className="fa-solid fa-lock" aria-hidden="true" />
                        {nf(locked)} locked
                      </li>
                    ) : null}
                  </ul>
                  <div className="tch-msh-card-foot">
                    <span className="tch-msh-go">
                      {nothingToUnlock ? "Nothing locked" : checked ? "Selected" : "Tap to select"}
                    </span>
                  </div>
                </button>
              </li>
            );
          }

          return (
            <li key={sitting.key}>
              <Link className="tch-msh-card" href={sitting.href} data-tone={String(index % 8)}>
                <div className="tch-msh-card-top">
                  <span className="tch-msh-card-icon" aria-hidden="true">
                    <i className="fa-solid fa-clipboard-list" />
                  </span>
                  <span className={`tch-msh-badge ${ready ? "is-open" : "is-locked"}`}>
                    {ready ? "Open" : "Locked"}
                  </span>
                </div>
                <div>
                  <h3>{sitting.name}</h3>
                  <p>
                    {sitting.kindLabel} · {sitting.heldLabel}
                  </p>
                </div>
                <ul className="tch-msh-meta">
                  <li>
                    <i className="fa-solid fa-book" aria-hidden="true" />
                    {nf(sitting.subjects)} {sitting.subjects === 1 ? "subject" : "subjects"}
                  </li>
                  {sitting.open ? (
                    <li>
                      <i className="fa-solid fa-pen" aria-hidden="true" />
                      {nf(sitting.open)} editable
                    </li>
                  ) : null}
                  {locked ? (
                    <li>
                      <i className="fa-solid fa-lock" aria-hidden="true" />
                      {nf(locked)} locked
                    </li>
                  ) : null}
                </ul>
                <div className="tch-msh-card-foot">
                  <span className="tch-msh-go">
                    Open marksheet <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      {combining ? (
        <div className="tch-msh-combine-bar" role="status">
          <p>
            {selectedCount === 0
              ? "Choose at least two assessments."
              : selectedCount === 1
                ? "Select one more assessment."
                : `${selectedCount} assessments selected.`}
          </p>
          {openHref ? (
            <Link className="tch-msh-combine-open" href={openHref}>
              Open combined marksheet ({selectedCount})
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
          ) : (
            <span className="tch-msh-combine-open is-disabled" aria-disabled="true">
              Open combined marksheet
            </span>
          )}
        </div>
      ) : null}

      {unlocking ? (
        <div className="tch-msh-combine-bar" role="status">
          <p>
            {selectedCount === 0
              ? `Choose the assessments to unlock (${lockedSittings.length} with locked subjects).`
              : `${selectedCount} ${selectedCount === 1 ? "assessment" : "assessments"} selected · ${selectedLocked} locked ${selectedLocked === 1 ? "subject" : "subjects"}.`}
          </p>
          <div className="tch-msh-unlock-actions">
            <button
              type="button"
              className="tch-msh-combine-open"
              disabled={busy || selectedCount === 0}
              onClick={() => void runUnlock(false)}
            >
              <i className="fa-solid fa-lock-open" aria-hidden="true" />
              Unlock selected ({selectedCount})
            </button>
            <button type="button" className="tch-msh-combine-open is-outline" disabled={busy} onClick={() => void runUnlock(true)}>
              Unlock all ({lockedSubjects})
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
