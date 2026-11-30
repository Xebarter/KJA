"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { importMarks, type MarksImportResult, type MarksPreview } from "@/app/academics_office/(desk)/assessments/marks-actions";
import { ProcessStatus } from "@/components/ProcessStatus";
import { filenameFromDisposition, saveClientDownload } from "@/lib/client-download";

export const MARKS_SHEET_EVENT = "kja-marks-sheet";

/** Assessment identity for <select> values and board → sheet events.
 *  Must not use U+0000 — HTML option values truncate at null bytes, which
 *  made the Marks workbook Assessment dropdown unable to change sitting. */
export function marksSittingKey(name: string, kindLabel: string, heldOn: string) {
  return `${name}\u001f${kindLabel}\u001f${heldOn}`;
}

type Paper = {
  id: string;
  name: string;
  kindLabel: string;
  heldOn: string;
  classLabel: string;
  classCode?: string;
  campus?: string;
  classOrder: number;
  stream: string;
  subject: string;
  maxScore: number;
  status: "open" | "submitted" | "approved";
  roll: number;
  nursery: boolean;
  subjectOrder: number;
  subjectKind: "core" | "cocurricular";
  skillCount: number;
};

export type TermWorkbookClass = {
  classCode: string;
  stream: string;
  campus: string;
  label: string;
  order: number;
  roll: number;
  otherCount: number;
};

type Sitting = {
  key: string;
  name: string;
  kindLabel: string;
  heldOn: string;
  classes: ClassGroup[];
};

type ClassGroup = {
  label: string;
  order: number;
  stream: string;
  roll: number;
  nursery: boolean;
  papers: Paper[];
};

const nf = (value: number) => value.toLocaleString("en-GB");

function sittingKey(paper: Paper) {
  return marksSittingKey(paper.name, paper.kindLabel, paper.heldOn);
}

function groupSittings(papers: Paper[]) {
  const sittings: Sitting[] = [];
  const byKey = new Map<string, Sitting>();
  for (const paper of papers) {
    const key = sittingKey(paper);
    let sitting = byKey.get(key);
    if (!sitting) {
      sitting = { key, name: paper.name, kindLabel: paper.kindLabel, heldOn: paper.heldOn, classes: [] };
      byKey.set(key, sitting);
      sittings.push(sitting);
    }
    let group = sitting.classes.find((entry) => entry.label === paper.classLabel);
    if (!group) {
      group = { label: paper.classLabel, order: paper.classOrder, stream: paper.stream, roll: paper.roll, nursery: paper.nursery, papers: [] };
      sitting.classes.push(group);
    }
    group.papers.push(paper);
  }
  for (const sitting of sittings) {
    sitting.classes.sort((a, b) => a.order - b.order || a.stream.localeCompare(b.stream) || a.label.localeCompare(b.label));
    for (const group of sitting.classes) group.papers.sort((a, b) => a.subjectOrder - b.subjectOrder || a.subject.localeCompare(b.subject));
  }
  return sittings;
}

function openAcademicPapers(sitting: Sitting | undefined) {
  if (!sitting) return [];
  return sitting.classes.flatMap((group) =>
    group.roll
      ? group.papers.filter((paper) => paper.status === "open" && (paper.nursery || paper.subjectKind !== "cocurricular"))
      : [],
  );
}

function errorMessage(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return "The workbook could not be prepared.";
  if (/^<!DOCTYPE html|<html[\s>]/i.test(trimmed) || trimmed.includes("Internal Server Error")) {
    return "The workbook could not be prepared. Try again, or ask the office if the problem continues.";
  }
  return trimmed.slice(0, 400);
}

type PreviewSheet = MarksPreview["sheets"][number];

/** One-line summary of what a sheet will save. The Discipline & Clubs sheet has no marks, so it lists only term entries. */
function sheetSummary(sheet: PreviewSheet, nursery: boolean) {
  if (nursery) return `${nf(sheet.scores)} ${sheet.scores === 1 ? "code" : "codes"}${sheet.cleared ? ` · ${nf(sheet.cleared)} cleared` : ""}`;
  const termOnly = sheet.subjects.length > 0 && sheet.subjects.every((subject) => subject === "Behavior" || subject === "Clubs");
  const parts: string[] = [];
  if (!termOnly) {
    parts.push(`${nf(sheet.scores)} ${sheet.scores === 1 ? "mark" : "marks"}`);
    if (sheet.missed) parts.push(`${nf(sheet.missed)} absent`);
    if (sheet.cleared) parts.push(`${nf(sheet.cleared)} cleared`);
  }
  if (sheet.comments) parts.push(`${nf(sheet.comments)} ${sheet.comments === 1 ? "comment" : "comments"}`);
  if (sheet.behavior) parts.push(`${nf(sheet.behavior)} behavior ${sheet.behavior === 1 ? "rating" : "ratings"}`);
  if (sheet.clubs) parts.push(`${nf(sheet.clubs)} clubs ${sheet.clubs === 1 ? "list" : "lists"}`);
  return parts.length ? parts.join(" · ") : "No changes";
}

function sizeLabel(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PaperChip({
  paper,
  names,
  on,
  locked,
  hasRoll,
  office,
  busy,
  onToggle,
}: {
  paper: Paper;
  names: Map<string, number>;
  on: boolean;
  locked: boolean;
  hasRoll: boolean;
  office: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  const isOther = paper.subjectKind === "cocurricular";
  const base = (names.get(paper.subject) || 0) > 1 ? `${paper.subject} · ${nf(paper.maxScore)}` : paper.subject;
  const text = isOther
    ? `${base}${paper.skillCount > 0 ? ` · ${nf(paper.skillCount)} skill${paper.skillCount === 1 ? "" : "s"}` : ""}`
    : base;
  const title = isOther
    ? paper.skillCount > 0
      ? `Other subject: workbook includes mark plus ${nf(paper.skillCount)} skill ${paper.skillCount === 1 ? "column" : "columns"}`
      : "Other subject: workbook includes a Major skills learnt column (up to 4 on the first pupil row)"
    : undefined;

  if (locked) {
    const reason = !hasRoll
      ? "No pupils on roll"
      : office
        ? "Unlock this markbook on the class marksheet before including it."
        : paper.status === "approved" ? "This markbook is locked." : "This markbook is submitted.";
    return (
      <span className={`asm-chip is-locked${isOther ? " is-other" : ""}`} title={reason}>
        {text}{paper.status === "approved" ? " · Locked" : paper.status === "submitted" ? " · Submitted" : ""}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={`asm-chip${on ? " is-on" : ""}${isOther ? " is-other" : ""}`}
      aria-pressed={on}
      title={title}
      disabled={busy}
      onClick={onToggle}
    >
      {text}
    </button>
  );
}

export function UploadMarks({
  papers,
  office,
  termId,
  termClasses,
  otherCatalogue = [],
  otherPaperCount = 0,
  otherFillNote = "",
  sheetPath = "/academics_office/assessments/sheet",
}: {
  papers: Paper[];
  office: boolean;
  termId?: string;
  termClasses?: TermWorkbookClass[];
  otherCatalogue?: { id: string; name: string; skillCount: number }[];
  otherPaperCount?: number;
  otherFillNote?: string;
  sheetPath?: string;
}) {
  const router = useRouter();
  const sittings = useMemo(() => groupSittings(papers), [papers]);
  const [sittingKeyValue, setSittingKeyValue] = useState(sittings[0]?.key ?? "");
  const [picked, setPicked] = useState<string[]>(() => openAcademicPapers(sittings[0]).map((paper) => paper.id));
  const [mode, setMode] = useState<"one" | "many" | "term">("one");
  const [manyClass, setManyClass] = useState("");
  const [manyPicked, setManyPicked] = useState<string[]>([]);
  const [manyIncludeTerm, setManyIncludeTerm] = useState(true);
  const [termPickedKeys, setTermPickedKeys] = useState<string[]>([]);
  const [termWantCoco, setTermWantCoco] = useState(true);
  const [termWantDiscipline, setTermWantDiscipline] = useState(true);
  const [termWantClubs, setTermWantClubs] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<MarksPreview | null>(null);
  const [askSubmit, setAskSubmit] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(otherFillNote);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<"download" | "read" | "save" | "">("");
  const submitRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const many = mode === "many";
  const termMode = mode === "term";

  const termClassKey = (entry: { classCode: string; stream: string; campus: string }) =>
    `${entry.classCode}|${entry.stream}|${entry.campus}`;

  const availableTermClasses = useMemo<TermWorkbookClass[]>(() => {
    if (termClasses && termClasses.length) {
      return [...termClasses]
        .filter((entry) => entry.roll > 0)
        .sort((a, b) => a.order - b.order || a.campus.localeCompare(b.campus) || a.stream.localeCompare(b.stream) || a.label.localeCompare(b.label));
    }
    const map = new Map<string, TermWorkbookClass & { otherSubjects: Set<string> }>();
    for (const paper of papers) {
      if (paper.nursery || !paper.roll || !paper.classCode) continue;
      const campus = paper.campus || "Kitante";
      const key = `${paper.classCode}|${paper.stream}|${campus}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          classCode: paper.classCode,
          stream: paper.stream,
          campus,
          label: paper.classLabel,
          order: paper.classOrder,
          roll: paper.roll,
          otherCount: 0,
          otherSubjects: new Set(),
        };
        map.set(key, entry);
      }
      if (paper.subjectKind === "cocurricular" && paper.status === "open") {
        entry.otherSubjects.add(paper.subject);
        entry.otherCount = entry.otherSubjects.size;
      }
    }
    return [...map.values()]
      .map(({ otherSubjects: _omit, ...entry }) => entry)
      .sort((a, b) => a.order - b.order || a.campus.localeCompare(b.campus) || a.stream.localeCompare(b.stream) || a.label.localeCompare(b.label));
  }, [termClasses, papers]);
  const canTerm = availableTermClasses.length > 0;
  const termSelected = availableTermClasses.filter((entry) => termPickedKeys.includes(termClassKey(entry)));
  const termAllOn = availableTermClasses.length > 0 && termSelected.length === availableTermClasses.length;
  const termPupilTotal = termSelected.reduce((sum, entry) => sum + entry.roll, 0);
  const termAnySection = termWantCoco || termWantDiscipline || termWantClubs;

  // Primary classes that have at least one open academic markbook, for the several-assessments workbook.
  const primaryClasses = useMemo(() => {
    const found = new Map<string, { label: string; order: number; stream: string }>();
    for (const entry of sittings) {
      for (const group of entry.classes) {
        if (!group.roll || group.nursery || group.papers.every((paper) => paper.nursery)) continue;
        if (!group.papers.some((paper) => paper.status === "open" && paper.subjectKind !== "cocurricular")) continue;
        if (!found.has(group.label)) found.set(group.label, { label: group.label, order: group.order, stream: group.stream });
      }
    }
    return [...found.values()].sort((a, b) => a.order - b.order || a.stream.localeCompare(b.stream) || a.label.localeCompare(b.label));
  }, [sittings]);
  const canMany = primaryClasses.length > 0 && sittings.length > 1;
  const activeManyClass = primaryClasses.find((entry) => entry.label === manyClass) ?? primaryClasses[0];

  function manyOptionsFor(label: string) {
    if (!label) return [];
    return sittings.flatMap((entry) => {
      const group = entry.classes.find((item) => item.label === label);
      if (!group || !group.roll) return [];
      const academic = group.papers.filter((paper) => paper.subjectKind !== "cocurricular");
      const open = academic.filter((paper) => paper.status === "open");
      if (!open.length) return [];
      return [{ sitting: entry, open, locked: academic.length - open.length, roll: group.roll }];
    });
  }
  const manyOptions = manyOptionsFor(activeManyClass?.label ?? "");
  const manySelected = manyOptions.filter((option) => manyPicked.includes(option.sitting.key));
  const manyPaperIds = manySelected.flatMap((option) => option.open.map((paper) => paper.id));
  const manyLocked = manySelected.reduce((sum, option) => sum + option.locked, 0);
  const manyAllOn = manyOptions.length > 0 && manySelected.length === manyOptions.length;

  function startMany() {
    const label = activeManyClass?.label ?? "";
    setMode("many");
    setManyClass(label);
    setManyPicked(manyOptionsFor(label).map((option) => option.sitting.key));
  }

  function startTerm() {
    setMode("term");
    setTermPickedKeys((current) =>
      current.length ? current : availableTermClasses.map(termClassKey),
    );
  }

  function toggleTermClass(key: string) {
    setTermPickedKeys((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  function chooseManyClass(label: string) {
    setManyClass(label);
    setManyPicked(manyOptionsFor(label).map((option) => option.sitting.key));
  }

  function toggleMany(key: string) {
    setManyPicked((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  const sitting = sittings.find((entry) => entry.key === sittingKeyValue) ?? sittings[0];
  const available = openAcademicPapers(sitting);
  const chosen = available.filter((paper) => picked.includes(paper.id));
  const chosenClasses = sitting
    ? sitting.classes
      .map((group) => ({ ...group, papers: group.papers.filter((paper) => chosen.some((item) => item.id === paper.id)) }))
      .filter((group) => group.papers.length)
    : [];
  const subjectCount = chosen.length;
  const pupilCount = chosenClasses.reduce((sum, group) => sum + group.roll, 0);
  const sittingNurseryOnly = !many && !termMode && Boolean(
    sitting?.classes.length && sitting.classes.every((group) => group.nursery || group.papers.every((paper) => paper.nursery)),
  );
  const chosenNurseryOnly = chosen.length > 0 && chosen.every((paper) => paper.nursery);
  const skillPlaces = chosenNurseryOnly
    ? chosen.reduce((sum, paper) => sum + paper.roll * (paper.skillCount || 0), 0)
    : 0;
  const catalogueNames = otherCatalogue.map((subject) => subject.name).slice(0, 6);

  useEffect(() => {
    if (otherFillNote) setOk(otherFillNote);
  }, [otherFillNote]);

  useEffect(() => {
    if (sittings.some((entry) => entry.key === sittingKeyValue)) return;
    setSittingKeyValue(sittings[0]?.key ?? "");
    setPicked(openAcademicPapers(sittings[0]).map((paper) => paper.id));
  }, [sittings, sittingKeyValue]);

  useEffect(() => {
    if (!askSubmit) return;
    submitRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && busyRef.current !== "save") setAskSubmit(false);
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [askSubmit]);

  useEffect(() => {
    function onPick(event: Event) {
      const key = (event as CustomEvent<string>).detail;
      const next = sittings.find((entry) => entry.key === key);
      if (!next) return;
      setMode("one");
      setSittingKeyValue(key);
      setPicked(openAcademicPapers(next).map((paper) => paper.id));
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("marks-sheet")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
    window.addEventListener(MARKS_SHEET_EVENT, onPick);
    return () => window.removeEventListener(MARKS_SHEET_EVENT, onPick);
  }, [sittings]);

  function chooseSitting(key: string) {
    const next = sittings.find((entry) => entry.key === key);
    setSittingKeyValue(key);
    setPicked(openAcademicPapers(next).map((paper) => paper.id));
  }

  function togglePaper(id: string) {
    setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function toggleClass(group: ClassGroup, on: boolean) {
    const ids = group.papers
      .filter((paper) => paper.status === "open" && group.roll && (paper.nursery || paper.subjectKind !== "cocurricular"))
      .map((paper) => paper.id);
    setPicked((current) => on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)));
  }

  function toggleAll(on: boolean) {
    const ids = available.map((paper) => paper.id);
    setPicked((current) => on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)));
  }

  let scope = sittingNurseryOnly
    ? "Choose one nursery class, or several streams in this sitting."
    : "Choose one subject, a whole stream, or several streams.";
  if (chosenNurseryOnly) {
    if (chosenClasses.length === 1) {
      const skills = chosenClasses[0].papers[0]?.skillCount || 0;
      scope = `${chosenClasses[0].label} · ${nf(skills)} ${skills === 1 ? "skill" : "skills"}`;
    } else if (chosenClasses.length) {
      scope = `${nf(chosenClasses.length)} nursery streams`;
    }
    if (subjectCount) scope += ` · ${nf(pupilCount)} ${pupilCount === 1 ? "pupil" : "pupils"}`;
    if (skillPlaces) scope += ` · ${nf(skillPlaces)} code ${skillPlaces === 1 ? "cell" : "cells"}`;
  } else {
    if (chosenClasses.length === 1 && subjectCount === 1) scope = `${chosenClasses[0].label} · ${chosenClasses[0].papers[0].subject}`;
    else if (chosenClasses.length === 1) scope = `${chosenClasses[0].label} · ${nf(subjectCount)} subjects`;
    else if (chosenClasses.length) scope = `${nf(chosenClasses.length)} streams · ${nf(subjectCount)} subjects`;
    if (subjectCount) scope += ` · ${nf(pupilCount)} ${pupilCount === 1 ? "pupil" : "pupils"}`;
  }
  const handed = preview?.sheets.reduce((sum, sheet) => sum + sheet.scores + sheet.missed, 0) ?? 0;
  const termSaves = (preview?.behavior || 0) + (preview?.clubs || 0);
  const actionCount = handed + termSaves || preview?.ready || 0;
  const termWhat = preview?.behavior && preview?.clubs ? "behavior and clubs" : preview?.clubs ? "clubs" : "behavior";
  const previewNursery = Boolean(preview?.nursery || (!many && !termMode && chosenNurseryOnly));
  const downloadIds = many ? manyPaperIds : chosen.map((paper) => paper.id);

  async function download() {
    if (busy) return;
    if (termMode ? !termSelected.length || !termAnySection : !downloadIds.length) return;
    setBusy("download");
    setError("");
    setOk("");
    try {
      const payload = termMode
        ? {
            mode: "term",
            termId,
            sections: {
              cocurricular: termWantCoco,
              discipline: termWantDiscipline,
              clubs: termWantClubs,
            },
            classes: termSelected.map((entry) => ({
              classCode: entry.classCode,
              stream: entry.stream,
              campus: entry.campus,
            })),
          }
        : many
          ? { papers: downloadIds, includeTermSheets: manyIncludeTerm }
          : { papers: downloadIds, includeTermSheets: false };
      const response = await fetch(sheetPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const type = (response.headers.get("content-type") || "").toLowerCase();
      if (!response.ok) {
        setError(errorMessage(await response.text()));
        return;
      }
      // Login redirects and Next HTML 500s must not be saved as .xlsx.
      if (type.includes("text/html")) {
        setError(errorMessage(await response.text()));
        return;
      }
      if (type.includes("text/plain") && !type.includes("sheet")) {
        setError(errorMessage(await response.text()));
        return;
      }
      const blob = await response.blob();
      if (!blob.size) {
        setError("The workbook came back empty. Try again.");
        return;
      }
      if ((blob.type || "").includes("text/html")) {
        setError("Your session may have expired. Sign in again, then download the workbook.");
        return;
      }
      const filename = filenameFromDisposition(
        response.headers.get("content-disposition"),
        !many && chosenNurseryOnly ? "KJA nursery skills.xlsx" : "KJA marks.xlsx",
      );
      const outcome = await saveClientDownload(blob, filename);
      if (outcome === "canceled") {
        setOk("Save cancelled — choose Download workbook again when you want the file.");
        return;
      }
      setOk(`Workbook saved as ${filename}.`);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : "";
      setError(message && !/^<!DOCTYPE html|<html[\s>]/i.test(message)
        ? message
        : "The workbook could not be downloaded. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function stage(next: File) {
    setOk("");
    setPreview(null);
    if (!next.name.toLowerCase().endsWith(".xlsx")) {
      setFile(null);
      setError("Upload the Excel workbook (.xlsx) downloaded from this page.");
      return;
    }
    setFile(next);
    setError("");
    setBusy("read");
    const data = new FormData();
    data.set("file", next);
    data.set("intent", "preview");
    const outcome: MarksImportResult = await importMarks(data).catch(() => ({ error: "That workbook could not be read. Try again." }));
    setBusy("");
    if (outcome.error && !outcome.preview) setError(outcome.error);
    if (outcome.preview) {
      setPreview(outcome.preview);
      setAskSubmit(Boolean(outcome.preview.ready && !outcome.preview.issueCount));
    }
  }

  async function save() {
    if (!file || !preview || preview.issueCount || !preview.ready || busy) return;
    setBusy("save");
    setError("");
    setOk("");
    const data = new FormData();
    data.set("file", file);
    data.set("intent", "commit");
    const outcome: MarksImportResult = await importMarks(data).catch(() => ({ error: "The marks could not be saved. Try again." }));
    setBusy("");
    if (outcome.preview) setPreview(outcome.preview);
    if (outcome.error) setError(outcome.error);
    if (outcome.ok) {
      setOk(outcome.ok);
      setFile(null);
      setPreview(null);
      setAskSubmit(false);
      router.refresh();
    }
  }

  const allOn = available.length > 0 && available.every((paper) => picked.includes(paper.id));
  const someOn = available.some((paper) => picked.includes(paper.id));
  const busyLabel =
    busy === "download"
      ? "Preparing the workbook"
      : busy === "read"
        ? "Reading the workbook"
        : busy === "save"
          ? previewNursery || sittingNurseryOnly
            ? "Submitting skill codes"
            : "Submitting marks"
          : "Working";

  return (
    <section className="asm-card asm-sheet-card" id="marks-sheet" aria-label={sittingNurseryOnly ? "Upload developmental skills" : "Upload marks"}>
      <header className="asm-card-head">
        <div className="asm-card-title">
          <span className="asm-card-icon" aria-hidden="true"><i className={`fa-solid ${sittingNurseryOnly ? "fa-seedling" : "fa-file-excel"}`} /></span>
          <div>
            <h2>{sittingNurseryOnly ? "Developmental skills workbook" : "Marks workbook"}</h2>
            <p>
              {sittingNurseryOnly
                ? "Download one sheet per nursery class with every skill, fill progress codes, then bring it back here."
                : "Download a sheet, fill the white cells, then bring it back here."}
            </p>
          </div>
        </div>
      </header>
      <div className="asm-upload">
        <div className="asm-upload-pick">
          <div className="asm-step">
            <span>1</span>
            <div>
              <h3>{sittingNurseryOnly ? "Choose the classes" : "Choose the papers"}</h3>
              <p>
                {sittingNurseryOnly
                  ? "Each nursery stream gets one developmental skills sheet for this sitting."
                  : "Academic marks and each Other subject (with skills) for the report card."}
              </p>
            </div>
          </div>
          {canMany || canTerm ? (
            <div className="asm-chips" role="group" aria-label="Workbook type">
              <button type="button" className={`asm-chip${mode === "one" ? " is-on" : ""}`} aria-pressed={mode === "one"} disabled={busy !== ""} onClick={() => setMode("one")}>
                One assessment
              </button>
              {canMany ? (
                <button type="button" className={`asm-chip${many ? " is-on" : ""}`} aria-pressed={many} disabled={busy !== ""} onClick={startMany}>
                  Several assessments, one class
                </button>
              ) : null}
              {canTerm ? (
                <button type="button" className={`asm-chip${termMode ? " is-on" : ""}`} aria-pressed={termMode} disabled={busy !== ""} onClick={startTerm}>
                  Co-curricular, Discipline &amp; Clubs
                </button>
              ) : null}
            </div>
          ) : null}
          {termMode ? (
            <>
              <div className="asm-chip-block">
                <p className="asm-chip-label">Sheets to include</p>
                <div className="asm-chips" role="group" aria-label="Term sheets to include">
                  <button
                    type="button"
                    className={`asm-chip${termWantCoco ? " is-on" : ""}`}
                    aria-pressed={termWantCoco}
                    disabled={busy !== ""}
                    onClick={() => setTermWantCoco((current) => !current)}
                  >
                    Co-curricular
                  </button>
                  <button
                    type="button"
                    className={`asm-chip${termWantDiscipline ? " is-on" : ""}`}
                    aria-pressed={termWantDiscipline}
                    disabled={busy !== ""}
                    onClick={() => setTermWantDiscipline((current) => !current)}
                  >
                    Discipline
                  </button>
                  <button
                    type="button"
                    className={`asm-chip${termWantClubs ? " is-on" : ""}`}
                    aria-pressed={termWantClubs}
                    disabled={busy !== ""}
                    onClick={() => setTermWantClubs((current) => !current)}
                  >
                    Clubs
                  </button>
                </div>
              </div>
              <div className="asm-streams">
                <label className="asm-master">
                  <input
                    type="checkbox"
                    checked={termAllOn}
                    ref={(node) => { if (node) node.indeterminate = termSelected.length > 0 && !termAllOn; }}
                    disabled={!availableTermClasses.length || busy !== ""}
                    onChange={(event) => setTermPickedKeys(event.target.checked ? availableTermClasses.map(termClassKey) : [])}
                  />
                  <span>All primary classes</span>
                </label>
                {availableTermClasses.map((entry) => {
                  const key = termClassKey(entry);
                  return (
                    <div key={key} className="asm-stream">
                      <label className="asm-master">
                        <input
                          type="checkbox"
                          checked={termPickedKeys.includes(key)}
                          disabled={busy !== ""}
                          onChange={() => toggleTermClass(key)}
                        />
                        <span>
                          <strong>{entry.label}</strong>
                          <small>
                            {nf(entry.roll)} {entry.roll === 1 ? "pupil" : "pupils"}
                            {termWantCoco && entry.otherCount ? ` · ${nf(entry.otherCount)} co-curricular` : ""}
                          </small>
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>
              <p className="asm-note">
                {!termAnySection
                  ? "Choose at least one sheet above: Co-curricular, Discipline, or Clubs."
                  : termSelected.length
                    ? `${nf(termSelected.length)} ${termSelected.length === 1 ? "class" : "classes"} · ${nf(termPupilTotal)} ${termPupilTotal === 1 ? "pupil" : "pupils"} · Saved once for the whole term.`
                    : "Choose the primary classes to include in this term workbook."}
              </p>
              {termAnySection ? (
                <p className="asm-note">
                  Each selected class gets{" "}
                  {[
                    termWantCoco ? "a Co-curricular sheet (marks, skills and comments)" : "",
                    termWantDiscipline && termWantClubs
                      ? "a Discipline & Clubs sheet"
                      : termWantDiscipline
                        ? "a Discipline sheet (behavior A–D)"
                        : termWantClubs
                          ? "a Clubs sheet"
                          : "",
                  ].filter(Boolean).join(" and ")}
                  , saved once for the term.
                  {termWantCoco && catalogueNames.length ? ` Co-curricular subjects: ${catalogueNames.join(", ")}${otherCatalogue.length > catalogueNames.length ? "…" : ""}.` : ""}
                </p>
              ) : null}
              <button type="button" className="asm-commit" disabled={!termSelected.length || !termAnySection || busy !== ""} onClick={download}>
                <i className={`fa-solid ${busy === "download" ? "fa-spinner fa-spin" : "fa-file-arrow-down"}`} aria-hidden="true" />
                {busy === "download" ? "Preparing the workbook" : "Download term workbook"}
              </button>
            </>
          ) : many ? (
            <>
              <label className="ofc-field">
                <span>Class</span>
                <select value={activeManyClass?.label ?? ""} disabled={busy !== ""} onChange={(event) => chooseManyClass(event.target.value)}>
                  {primaryClasses.map((entry) => (
                    <option key={entry.label} value={entry.label}>{entry.label}</option>
                  ))}
                </select>
              </label>
              <div className="asm-streams">
                <label className="asm-master">
                  <input
                    type="checkbox"
                    checked={manyAllOn}
                    ref={(node) => { if (node) node.indeterminate = manySelected.length > 0 && !manyAllOn; }}
                    disabled={!manyOptions.length || busy !== ""}
                    onChange={(event) => setManyPicked(event.target.checked ? manyOptions.map((option) => option.sitting.key) : [])}
                  />
                  <span>All assessments</span>
                </label>
                {manyOptions.map((option) => (
                  <div key={option.sitting.key} className="asm-stream">
                    <label className="asm-master">
                      <input
                        type="checkbox"
                        checked={manyPicked.includes(option.sitting.key)}
                        disabled={busy !== ""}
                        onChange={() => toggleMany(option.sitting.key)}
                      />
                      <span>
                        <strong>{option.sitting.name}</strong>
                        <small>
                          {[option.sitting.kindLabel, option.sitting.heldOn].filter(Boolean).join(" · ")}
                          {` · ${nf(option.open.length)} academic ${option.open.length === 1 ? "subject" : "subjects"}`}
                          {option.locked ? ` · ${nf(option.locked)} locked or submitted, skipped` : ""}
                        </small>
                      </span>
                    </label>
                  </div>
                ))}
              </div>
              <div className="asm-stream">
                <label className="asm-master">
                  <input
                    type="checkbox"
                    checked={manyIncludeTerm}
                    disabled={busy !== ""}
                    onChange={(event) => setManyIncludeTerm(event.target.checked)}
                  />
                  <span>
                    <strong>Include Co-curricular, Discipline &amp; Clubs</strong>
                    <small>Add once-per-term co-curricular marks, skills, comments, behavior and clubs sheets.</small>
                  </span>
                </label>
              </div>
              <p className="asm-note">
                {manySelected.length
                  ? `${activeManyClass?.label} · ${nf(manySelected.length)} ${manySelected.length === 1 ? "assessment" : "assessments"} · ${nf(manyPaperIds.length)} academic markbooks · ${nf(manyOptions[0]?.roll || 0)} pupils${manyLocked ? ` · ${nf(manyLocked)} locked or submitted markbooks skipped` : ""}`
                  : "Choose the assessments to put in the workbook."}
              </p>
              <p className="asm-note">
                {manyIncludeTerm
                  ? "Every assessment gets its own Academic sheet, followed by Co-curricular (marks, skills & comments) and Discipline & Clubs, saved once for the term."
                  : "Every selected assessment gets its own Academic sheet only. You can download Co-curricular, Discipline & Clubs separately from its tab above."}
              </p>
              <button type="button" className="asm-commit" disabled={!manyPaperIds.length || busy !== ""} onClick={download}>
                <i className={`fa-solid ${busy === "download" ? "fa-spinner fa-spin" : "fa-file-arrow-down"}`} aria-hidden="true" />
                {busy === "download" ? "Preparing the workbook" : "Download class workbook"}
              </button>
            </>
          ) : (
          <>
          <label className="ofc-field">
            <span>Assessment</span>
            <select value={sitting?.key ?? ""} onChange={(event) => chooseSitting(event.target.value)}>
              {sittings.map((entry) => (
                <option key={entry.key} value={entry.key}>{entry.name}{entry.heldOn ? ` · ${entry.heldOn}` : ""}</option>
              ))}
            </select>
          </label>
          {sitting ? (
            <div className="asm-streams">
              <label className="asm-master">
                <input
                  type="checkbox"
                  checked={allOn}
                  ref={(node) => { if (node) node.indeterminate = someOn && !allOn; }}
                  disabled={!available.length || busy !== ""}
                  onChange={(event) => toggleAll(event.target.checked)}
                />
                <span>{sittingNurseryOnly ? "All open nursery classes" : "All open markbooks"}</span>
              </label>
              {sitting.classes.map((group) => {
                const academic = group.papers.filter((paper) => paper.nursery || paper.subjectKind !== "cocurricular");
                const open = academic.filter((paper) => paper.status === "open" && group.roll);
                const selected = open.filter((paper) => picked.includes(paper.id)).length;
                const names = new Map<string, number>();
                for (const paper of academic) names.set(paper.subject, (names.get(paper.subject) || 0) + 1);
                const nurseryGroup = group.nursery || group.papers.every((paper) => paper.nursery);
                const skillCount = group.papers[0]?.skillCount || 0;
                if (!academic.length) return null;
                return (
                  <div key={group.label} className={`asm-stream${nurseryGroup ? " is-nursery" : ""}`}>
                    <label className="asm-master">
                      <input
                        type="checkbox"
                        checked={open.length > 0 && selected === open.length}
                        ref={(node) => { if (node) node.indeterminate = selected > 0 && selected < open.length; }}
                        disabled={!open.length || busy !== ""}
                        onChange={(event) => toggleClass(group, event.target.checked)}
                      />
                      <span>
                        <strong>{group.label}</strong>
                        <small>
                          {group.roll ? `${nf(group.roll)} ${group.roll === 1 ? "pupil" : "pupils"}` : "No pupils on roll"}
                          {nurseryGroup ? ` · ${skillCount ? `${nf(skillCount)} skills` : "Developmental skills"}` : ""}
                        </small>
                      </span>
                    </label>
                    {!nurseryGroup && academic.length ? (
                      <div className="asm-chip-block">
                        <p className="asm-chip-label">Academic</p>
                        <div className="asm-chips">
                          {academic.map((paper) => (
                            <PaperChip
                              key={paper.id}
                              paper={paper}
                              names={names}
                              on={picked.includes(paper.id)}
                              locked={paper.status !== "open" || !group.roll}
                              hasRoll={Boolean(group.roll)}
                              office={office}
                              busy={busy !== ""}
                              onToggle={() => togglePaper(paper.id)}
                            />
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          <p className="asm-note">
            {available.length
              ? scope
              : office
                ? sittingNurseryOnly
                  ? "Every developmental assessment in this sitting is locked. Unlock one before downloading a sheet."
                  : "Every academic markbook in this assessment is locked. Unlock one on the class marksheet before downloading a sheet."
                : "Every academic markbook in this assessment is locked."}
          </p>
          {!sittingNurseryOnly && canTerm ? (
            <p className="asm-note is-hint">
              Co-curricular marks, skills, comments, behavior and clubs are collected once per term — switch to <strong>Co-curricular, Discipline &amp; Clubs</strong> above to download that workbook separately.
            </p>
          ) : null}
          <button type="button" className="asm-commit" disabled={!chosen.length || busy !== ""} onClick={download}>
            <i className={`fa-solid ${busy === "download" ? "fa-spinner fa-spin" : "fa-file-arrow-down"}`} aria-hidden="true" />
            {busy === "download" ? "Preparing the workbook" : sittingNurseryOnly ? "Download skills workbook" : "Download workbook"}
          </button>
          </>
          )}
        </div>
        <div className="asm-upload-file">
          <div className="asm-step">
            <span>2</span>
            <div>
              <h3>Return the workbook</h3>
              <p>
                {sittingNurseryOnly
                  ? "Drop the completed skills workbook. A dialog asks you to submit the progress codes."
                  : "Drop the completed Excel file. A dialog asks you to submit it."}
              </p>
            </div>
          </div>
          <label
            className={`asm-drop${over ? " is-over" : ""}`}
            onDragEnter={(event) => { event.preventDefault(); setOver(true); }}
            onDragOver={(event) => { event.preventDefault(); setOver(true); }}
            onDragLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node)) return;
              setOver(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              const next = event.dataTransfer.files[0];
              if (next) void stage(next);
            }}
          >
            <i className="fa-solid fa-file-arrow-up" aria-hidden="true" />
            <strong>{file ? file.name : "Upload the completed workbook"}</strong>
            <span>{file ? sizeLabel(file.size) : "Excel workbook (.xlsx)"}</span>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => {
                const next = event.target.files?.[0];
                event.target.value = "";
                if (next) void stage(next);
              }}
            />
          </label>
          {busy === "read" ? <p className="asm-note">Reading the workbook…</p> : null}
          {preview ? (
            <div className="asm-preview" aria-live="polite">
              <header>
                <strong>{preview.name}</strong>
                <span>{preview.detail}</span>
              </header>
              <ul>
                {preview.sheets.map((sheet, index) => (
                  <li key={`${sheet.label}-${index}`}>
                    <strong>{sheet.label}</strong>
                    <small>{sheet.subjects.join(" · ")}</small>
                    <em>{sheetSummary(sheet, previewNursery)}</em>
                  </li>
                ))}
              </ul>
              <p className="asm-note">Blank cells are left unchanged.</p>
              {preview.warnings.map((warning) => <p key={warning} className="asm-warn">{warning}</p>)}
              {preview.issueCount ? (
                <>
                  <p className="asm-warn">
                    {nf(preview.issueCount)} {preview.issueCount === 1 ? "cell needs" : "cells need"} a correction before{" "}
                    {previewNursery ? "these skill codes" : "these marks"} can be submitted.
                  </p>
                  <ul className="asm-issues">
                    {preview.issues.map((issue) => (
                      <li key={`${issue.where}-${issue.message}`}>
                        <strong>{issue.where}</strong>
                        <span>{issue.message}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {preview.ready && !preview.issueCount ? (
                <button type="button" className="asm-commit" disabled={busy !== ""} onClick={() => setAskSubmit(true)}>
                  <i className="fa-solid fa-paper-plane" aria-hidden="true" />
                  {previewNursery ? "Submit skill codes" : preview.comments && !handed && !termSaves ? "Save comments" : termSaves ? `Submit marks & ${termWhat}` : "Submit marks"}
                </button>
              ) : null}
            </div>
          ) : null}
          {error ? <p className="acd-feedback is-error" role="alert"><i className="fa-solid fa-circle-exclamation" aria-hidden="true" /> {error}</p> : null}
          {ok ? <p className="acd-feedback" role="status"><i className="fa-solid fa-circle-check" aria-hidden="true" /> {ok}</p> : null}
        </div>
      </div>
      <ProcessStatus active={busy !== ""} label={busyLabel} />
      {askSubmit && preview ? (
        <div
          className="asm-modal"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && busy !== "save") setAskSubmit(false);
          }}
        >
          <div className="asm-dialog" role="dialog" aria-modal="true" aria-labelledby="marks-submit-title">
            <header>
              <p>Workbook</p>
              <h2 id="marks-submit-title">{previewNursery ? "Submit these skill codes" : preview.comments && !handed && !termSaves ? "Save these comments" : termSaves ? `Submit these marks and term ${termWhat}` : "Submit these marks"}</h2>
              <span>{preview.name}{preview.detail ? ` · ${preview.detail}` : ""}</span>
            </header>
            <ul>
              {preview.sheets.map((sheet, index) => (
                <li key={`${sheet.label}-${index}`}>
                  <strong>{sheet.label}</strong>
                  <small>{sheet.subjects.join(" · ")}</small>
                  <em>{sheetSummary(sheet, previewNursery)}</em>
                </li>
              ))}
            </ul>
            <p>
              {termSaves
                ? `${[
                    preview.behavior ? `${nf(preview.behavior)} term behavior ${preview.behavior === 1 ? "rating" : "ratings"}` : "",
                    preview.clubs ? `${nf(preview.clubs)} term clubs ${preview.clubs === 1 ? "list" : "lists"}` : "",
                  ].filter(Boolean).join(" and ")} will be saved to report cards.${handed ? " Marks are submitted and remain locked until the office unlocks them." : " No marks are being submitted."}`
                : handed
                ? previewNursery
                  ? "Every skill code in this workbook is handed in. The sitting shows as submitted until the office unlocks it."
                  : "Every mark in this workbook is handed in. It shows as submitted on the class marksheet, and it stays locked until the office unlocks it."
                : previewNursery
                  ? "This workbook only clears saved skill codes. Nothing new will be submitted."
                  : "This workbook only clears saved marks. Nothing new will be submitted."}
            </p>
            {preview.warnings.map((warning) => <p key={warning} className="asm-warn">{warning}</p>)}
            {error ? <p className="acd-feedback is-error" role="alert"><i className="fa-solid fa-circle-exclamation" aria-hidden="true" /> {error}</p> : null}
            <footer>
              <button type="button" className="asm-dialog-ghost" disabled={busy === "save"} onClick={() => setAskSubmit(false)}>Cancel</button>
              <button ref={submitRef} type="button" className="asm-commit" disabled={busy !== ""} onClick={save}>
                <i className={`fa-solid ${busy === "save" ? "fa-spinner fa-spin" : "fa-paper-plane"}`} aria-hidden="true" />
                {busy === "save" ? "Submitting" : `Submit ${nf(actionCount)}`}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </section>
  );
}
