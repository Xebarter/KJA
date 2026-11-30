"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  clearReportGenerationDefault,
  prepareReports,
  saveReportGenerationDefault,
} from "@/app/academics_office/(desk)/actions";
import { DeskForm } from "@/components/academics/Form";
import { classSection } from "@/lib/academics";
import type { ReportSitting } from "@/lib/academics-reports";
import {
  applyDefaultToSittings,
  matchesSavedDefault,
  roundShare,
  type ReportGenerationDefault,
} from "@/lib/report-generation-defaults";
import { DEFAULT_REPORT_TITLE } from "@/lib/report-title";

const nf = (value: number) => value.toLocaleString("en-GB");

type PrepareAction = (formData: FormData) => Promise<{ error?: string; ok?: string; href?: string }>;

export function GenerateReportsDialog({
  termId,
  classCode,
  stream,
  campus,
  sittings,
  savedDefault = null,
  canSaveDefault = false,
  onDefaultChange,
  defaultTitle = DEFAULT_REPORT_TITLE,
  prepareAction = prepareReports,
}: {
  termId: string;
  classCode: string;
  stream: string;
  campus?: string;
  sittings: ReportSitting[];
  savedDefault?: ReportGenerationDefault | null;
  canSaveDefault?: boolean;
  onDefaultChange?: (campus: string, next: ReportGenerationDefault | null) => void;
  defaultTitle?: string;
  prepareAction?: PrepareAction;
}) {
  const dsba = sittings.some((row) => row.dsba);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() =>
    dsba ? new Set(sittings.map((row) => row.key)) : applyDefaultToSittings(sittings, savedDefault).picked,
  );
  const [order, setOrder] = useState<string[]>(() =>
    dsba ? sittings.map((row) => row.key) : applyDefaultToSittings(sittings, savedDefault).order,
  );
  const [shares, setShares] = useState<Record<string, string>>(() =>
    dsba
      ? Object.fromEntries(sittings.map((row) => [row.key, String(row.share)]))
      : applyDefaultToSittings(sittings, savedDefault).shares,
  );
  const [title, setTitle] = useState(
    () => defaultTitle || (!dsba && savedDefault?.reportTitle) || DEFAULT_REPORT_TITLE,
  );
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultNotice, setDefaultNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const savedDefaultRef = useRef(savedDefault);
  savedDefaultRef.current = savedDefault;

  useEffect(() => {
    if (dsba) {
      setPicked(new Set(sittings.map((row) => row.key)));
      setOrder(sittings.map((row) => row.key));
      setShares(Object.fromEntries(sittings.map((row) => [row.key, String(row.share)])));
    } else {
      const initial = applyDefaultToSittings(sittings, savedDefaultRef.current);
      setPicked(initial.picked);
      setOrder(initial.order);
      setShares(initial.shares);
    }
    setDefaultNotice(null);
  }, [sittings, dsba]);

  useEffect(() => {
    setTitle(defaultTitle || (!dsba && savedDefaultRef.current?.reportTitle) || DEFAULT_REPORT_TITLE);
  }, [defaultTitle, dsba]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const orderedSittings = useMemo(() => {
    const positions = new Map(order.map((key, index) => [key, index]));
    return [...sittings].sort((a, b) => (positions.get(a.key) ?? Infinity) - (positions.get(b.key) ?? Infinity));
  }, [sittings, order]);
  const chosen = useMemo(() => orderedSittings.filter((row) => picked.has(row.key)), [orderedSittings, picked]);
  const chosenShares = chosen.map((row) => {
    const raw = shares[row.key] ?? "";
    return raw.trim() ? Number(raw) : Number.NaN;
  });
  const total = roundShare(chosenShares.reduce((sum, share) => sum + (Number.isFinite(share) ? share : 0), 0));
  const validShares = chosenShares.every((share) => Number.isFinite(share) && share >= 0 && share <= 100);
  const ready = dsba
    ? chosen.length === 1
    : chosen.length > 0 && validShares && Math.abs(total - 100) <= 0.05;

  const isMatchingDefault = useMemo(() => {
    if (dsba || !savedDefault) return false;
    return matchesSavedDefault(
      {
        title,
        chosen: chosen.map((row, index) => ({ key: row.key, share: chosenShares[index] ?? Number.NaN })),
      },
      sittings,
      savedDefault,
    );
  }, [dsba, savedDefault, title, chosen, chosenShares, sittings]);

  function openDialog() {
    if (!dsba) {
      const initial = applyDefaultToSittings(sittings, savedDefault);
      setPicked(initial.picked);
      setOrder(initial.order);
      setShares(initial.shares);
      setTitle(defaultTitle || savedDefault?.reportTitle || DEFAULT_REPORT_TITLE);
    }
    setDefaultNotice(null);
    setOpen(true);
  }

  function applySavedDefault() {
    if (!savedDefault || dsba) return;
    const applied = applyDefaultToSittings(sittings, savedDefault);
    setPicked(applied.picked);
    setOrder(applied.order);
    setShares(applied.shares);
    setTitle(savedDefault.reportTitle || DEFAULT_REPORT_TITLE);
    setDefaultNotice(null);
  }

  async function handleSaveDefault() {
    if (!canSaveDefault || !campus || !ready || !title.trim() || savingDefault) return;
    setSavingDefault(true);
    setDefaultNotice(null);
    try {
      const result = await saveReportGenerationDefault({
        termId,
        campus,
        reportTitle: title,
        sets: chosen.map((row, index) => ({
          key: row.key,
          share: roundShare(chosenShares[index] ?? 0),
        })),
      });
      if (result.error) {
        setDefaultNotice({ tone: "error", text: result.error });
      } else {
        if (result.saved) onDefaultChange?.(result.saved.campus, result.saved);
        setDefaultNotice({ tone: "ok", text: result.ok || `Saved as default for ${campus}.` });
      }
    } catch (error) {
      setDefaultNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not save default arrangement.",
      });
    } finally {
      setSavingDefault(false);
    }
  }

  async function handleClearDefault() {
    const targetCampus = campus || savedDefault?.campus;
    if (!canSaveDefault || !targetCampus || savingDefault) return;
    setSavingDefault(true);
    setDefaultNotice(null);
    try {
      const result = await clearReportGenerationDefault({ termId, campus: targetCampus });
      if (result.error) {
        setDefaultNotice({ tone: "error", text: result.error });
      } else {
        onDefaultChange?.(targetCampus, null);
        setDefaultNotice({ tone: "ok", text: result.ok || `Cleared saved default for ${targetCampus}.` });
      }
    } catch (error) {
      setDefaultNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not clear saved default.",
      });
    } finally {
      setSavingDefault(false);
    }
  }

  function toggle(key: string, on: boolean) {
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
    setOrder((current) => on
      ? [...current.filter((item) => item !== key), key]
      : current.filter((item) => item !== key));
  }

  function toggleAll(on: boolean) {
    setPicked(on ? new Set(sittings.map((row) => row.key)) : new Set());
    setOrder(on ? sittings.map((row) => row.key) : []);
  }

  function move(key: string, direction: -1 | 1) {
    setOrder((current) => {
      const index = current.indexOf(key);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  function spreadEven() {
    if (!chosen.length) return;
    const base = Math.floor((1000 / chosen.length)) / 10;
    const next = { ...shares };
    let used = 0;
    chosen.forEach((row, index) => {
      const value = index === chosen.length - 1 ? roundShare(100 - used) : base;
      used = roundShare(used + value);
      next[row.key] = String(value);
    });
    setShares(next);
  }

  if (!sittings.length) {
    const nursery = classSection(classCode) === "nursery";
    return (
      <button
        className="rpt-btn"
        type="button"
        disabled
        title={
          nursery
            ? "Set a developmental assessment for this nursery class, enter skill codes, then lock it before generating report cards"
            : "Set assessments for this class before generating report cards"
        }
      >
        Generate
      </button>
    );
  }

  return (
    <>
      <button className="rpt-btn" type="button" onClick={openDialog} title="Choose which assessments go on the cards">
        Generate
      </button>
      {open ? (
        <div
          className="rpt-modal"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="rpt-dialog" role="dialog" aria-modal="true" aria-labelledby="rpt-generate-title">
            <header>
              <p>Report cards</p>
              <h2 id="rpt-generate-title">Prepare report cards</h2>
              <span>
                {dsba
                  ? "Set the title, then choose one developmental assessment whose progress codes go on the cards."
                  : "Set the title printed on each card, then choose which assessments count and their shares. Use 0% to show an assessment without including it in calculations."}
              </span>
            </header>
            <DeskForm
              action={prepareAction}
              className="rpt-generate-form"
              status="Generating reports"
            >
              <input type="hidden" name="term_id" value={termId} />
              <input type="hidden" name="class_code" value={classCode} />
              <input type="hidden" name="stream" value={stream} />
              {campus ? <input type="hidden" name="campus" value={campus} /> : null}
              <label className="rpt-generate-title">
                <span>Title on the card</span>
                <input
                  name="report_title"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={80}
                  required
                  placeholder={DEFAULT_REPORT_TITLE}
                  aria-describedby="rpt-generate-title-hint"
                />
                <small id="rpt-generate-title-hint">Printed under the school heading, for example End of Term Report.</small>
              </label>
              {!dsba && savedDefault ? (
                <div className="rpt-default-bar">
                  <span className="rpt-default-bar-copy">
                    <i className="fa-solid fa-bookmark" aria-hidden="true" />
                    <span>
                      Default saved for <strong>{savedDefault.campus}</strong>
                    </span>
                  </span>
                  <div className="rpt-default-bar-actions">
                    {!isMatchingDefault ? (
                      <button
                        type="button"
                        className="rpt-generate-even"
                        onClick={applySavedDefault}
                        disabled={savingDefault}
                      >
                        Apply default
                      </button>
                    ) : null}
                    {canSaveDefault ? (
                      <button
                        type="button"
                        className="rpt-default-clear"
                        onClick={handleClearDefault}
                        disabled={savingDefault}
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {!dsba ? (
                <div className="rpt-generate-tools">
                  <label className="rpt-generate-all">
                    <input
                      type="checkbox"
                      checked={picked.size === sittings.length}
                      ref={(node) => {
                        if (node) node.indeterminate = picked.size > 0 && picked.size < sittings.length;
                      }}
                      onChange={(event) => toggleAll(event.target.checked)}
                    />
                    <span>All assessments</span>
                  </label>
                  <div className="rpt-generate-tools-actions">
                    <button type="button" className="rpt-generate-even" onClick={spreadEven} disabled={!chosen.length}>
                      Split evenly
                    </button>
                    {canSaveDefault && campus ? (
                      <button
                        type="button"
                        className={`rpt-generate-even rpt-default-save${isMatchingDefault ? " is-saved" : ""}`}
                        onClick={handleSaveDefault}
                        disabled={!ready || !title.trim() || savingDefault || isMatchingDefault}
                        title={`Reuse this title, order, and percentages for other classes in ${campus}`}
                      >
                        <i className={`fa-solid ${isMatchingDefault ? "fa-check" : "fa-bookmark"}`} aria-hidden="true" />{" "}
                        {savingDefault ? "Saving…" : isMatchingDefault ? "Saved as default" : "Save as default"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {!dsba && defaultNotice ? (
                <p className={`rpt-default-notice is-${defaultNotice.tone}`} role="status">
                  {defaultNotice.text}
                </p>
              ) : null}
              <ul className="rpt-generate-list">
                {orderedSittings.map((row) => {
                  const on = picked.has(row.key);
                  const chosenIndex = chosen.findIndex((item) => item.key === row.key);
                  return (
                    <li key={row.key} className={on ? "is-on" : ""}>
                      <label className="rpt-generate-pick">
                        <input
                          type={dsba ? "radio" : "checkbox"}
                          name={dsba ? "set" : on ? "set" : undefined}
                          value={row.key}
                          checked={on}
                          onChange={() => {
                            if (dsba) {
                              setPicked(new Set([row.key]));
                              setOrder([row.key]);
                            } else toggle(row.key, !on);
                          }}
                        />
                        <span>
                          <strong>{row.label}</strong>
                          <small>
                            {row.kindLabel}
                            {dsba ? " · developmental skills" : ` · ${nf(row.papers)} ${row.papers === 1 ? "subject" : "subjects"}`}
                          </small>
                        </span>
                      </label>
                      <div className="rpt-generate-row-actions">
                        {dsba ? (
                          on ? <input type="hidden" name={`share:${row.key}`} value="100" /> : null
                        ) : (
                          <label className="rpt-generate-share">
                            <span>Share</span>
                            <input
                              name={on ? `share:${row.key}` : undefined}
                              type="number"
                              min={0}
                              max={100}
                              step={0.1}
                              value={shares[row.key] ?? ""}
                              disabled={!on}
                              onChange={(event) => setShares((current) => ({ ...current, [row.key]: event.target.value }))}
                              aria-label={`Share of the total for ${row.label}`}
                            />
                            <em>%</em>
                          </label>
                        )}
                        {!dsba && on ? (
                          <div className="rpt-generate-order" role="group" aria-label={`Order ${row.label} on the report card`}>
                            <button
                              type="button"
                              aria-label={`Move ${row.label} earlier`}
                              title={`Move ${row.label} earlier`}
                              disabled={chosenIndex === 0}
                              onClick={() => move(row.key, -1)}
                            >
                              <i className="fa-solid fa-arrow-up" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${row.label} later`}
                              title={`Move ${row.label} later`}
                              disabled={chosenIndex === chosen.length - 1}
                              onClick={() => move(row.key, 1)}
                            >
                              <i className="fa-solid fa-arrow-down" aria-hidden="true" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className={`rpt-generate-total${ready ? " is-ok" : ""}`}>
                {dsba
                  ? chosen.length === 1
                    ? "One developmental assessment selected."
                    : "Choose one developmental assessment."
                  : chosen.length
                    ? <>Chosen shares add up to <strong>{total}%</strong>{ready ? "" : ". They must total 100%"}.</>
                    : "Choose at least one assessment."}
              </p>
              <footer>
                <button ref={closeRef} type="button" className="rpt-btn is-ghost" onClick={() => setOpen(false)}>Cancel</button>
                <button className="rpt-btn" type="submit" disabled={!ready}>Generate cards</button>
              </footer>
            </DeskForm>
          </div>
        </div>
      ) : null}
    </>
  );
}
