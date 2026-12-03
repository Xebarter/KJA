"use client";
import { askConfirm } from "@/components/AppConfirm";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveMarksheet, saveMarksheetScores } from "@/app/academics_office/(desk)/actions";
import { DeskStatusChip } from "@/components/academics/DeskStatusChip";
import { DeskForm } from "@/components/academics/Form";
import { MarksheetBar } from "@/components/academics/MarksheetBar";
import { MarksheetArrange } from "@/components/academics/MarksheetArrange";
import { StudentFace } from "@/components/StudentFace";
import { ACADEMICS_BASE, ranks, weightedPercent } from "@/lib/academics";
import { marksheetExportHref, marksheetHref } from "@/lib/marksheet";
import { marksheetSubjectGroups } from "@/lib/marksheet-groups";
import {
  arrangeMarksheet,
  markPercent,
  marksheetDisplayAverage,
  marksheetVisibleSubjects,
  markTone,
  type MarksheetSort,
  type MarksheetTone,
} from "@/lib/marksheet-order";
import { filenameFromDisposition, saveClientDownload } from "@/lib/client-download";

type MarksheetExportFormat = "pdf" | "xlsx";

type MarksheetSaveResult = { error?: string; ok?: string; href?: string };
type MarksheetSaveAction = (formData: FormData) => Promise<MarksheetSaveResult>;

export type MarksheetStatus = "open" | "submitted" | "approved";

export type MarksheetBand = { id: string; label: string; midpoint: number };

export type MarksheetPaper = {
  id: string;
  status: MarksheetStatus;
  locked: boolean;
  editable: boolean;
  maxScore: number;
  weight: number;
};

export type MarksheetSubject = {
  id: string;
  subjectId: string;
  name: string;
  href: string;
  status: MarksheetStatus;
  maxScore: number;
  weight: number;
  locked: boolean;
  editable: boolean;
  /** Catalogue kind: core = Academic, cocurricular = Other. */
  kind?: "core" | "cocurricular";
  /** Combined marksheet: stable sitting key for spanning assessment headers. */
  groupKey?: string;
  /** Combined marksheet: thin spanning assessment label above subject columns. */
  groupLabel?: string;
  /** @deprecated Prefer groupKey/groupLabel; kept for older callers. */
  sittingLabel?: string;
};

export type MarksheetMark = {
  score: number | null;
  missed: boolean;
  bandId: string;
  /** Acquired co-curricular skill labels uploaded with this mark. */
  skills?: string[];
};

export type MarksheetPupil = {
  id: string;
  name: string;
  number: string;
  photoPath: string | null;
  href: string;
  roll: number;
  stream: string;
  papers: MarksheetPaper[];
  marks: MarksheetMark[];
};

export type MarksheetIdentity = {
  termId: string;
  name: string;
  kind: string;
  heldOn: string;
  classCode: string;
  stream: string;
  combine: boolean;
  campus?: string;
  /** Class-teacher multi-assessment worksheet (distinct from stream combine). */
  combined?: boolean;
  sittings?: { name: string; kind: string; heldOn: string }[];
};

export type MarksheetHeading = {
  classLabel: string;
  kindLabel: string;
  heldLabel: string;
  termLabel: string;
};

type Entry = { score: string; bandId: string; missed: boolean };

const nf = (value: number) => value.toLocaleString("en-GB");

function SkillCodes({ labels }: { labels?: string[] }) {
  if (!labels?.length) return null;
  return <span className="msh-skill-codes">{labels.join(", ")}</span>;
}

function cellKey(pupilId: string, subjectId: string) {
  return `${pupilId}|${subjectId}`;
}

function percentText(value: number | null) {
  if (value === null) return "-";
  return `${value.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`;
}

function entriesFrom(pupils: MarksheetPupil[], subjects: MarksheetSubject[]) {
  const entries: Record<string, Entry> = {};
  for (const pupil of pupils) {
    subjects.forEach((subject, index) => {
      const mark = pupil.marks[index] || { score: null, missed: false, bandId: "" };
      entries[cellKey(pupil.id, subject.id)] = {
        score: mark.missed || mark.score === null ? "" : String(mark.score),
        bandId: mark.missed ? "" : mark.bandId,
        missed: mark.missed,
      };
    });
  }
  return entries;
}

function readEntry(entry: Entry, subject: MarksheetSubject, nursery: boolean, bands: MarksheetBand[]) {
  if (entry.missed) return { score: null as number | null, missed: true, invalid: false, bandId: "" };
  if (nursery) {
    if (!entry.bandId) return { score: null, missed: false, invalid: false, bandId: "" };
    const band = bands.find((item) => item.id === entry.bandId);
    if (!band) return { score: null, missed: false, invalid: true, bandId: entry.bandId };
    return { score: band.midpoint, missed: false, invalid: false, bandId: band.id };
  }
  const raw = entry.score.trim();
  if (!raw) return { score: null, missed: false, invalid: false, bandId: "" };
  const score = Number(raw);
  if (!Number.isFinite(score) || score < 0 || score > subject.maxScore) {
    return { score: null, missed: false, invalid: true, bandId: "" };
  }
  return { score, missed: false, invalid: false, bandId: "" };
}

function markLabel(score: number | null, missed: boolean, bandId: string, nursery: boolean, bands: MarksheetBand[]) {
  if (missed) return "Abs";
  if (score === null) return "";
  if (nursery) return bands.find((band) => band.id === bandId)?.label || score.toLocaleString("en-GB", { maximumFractionDigits: 1 });
  return score.toLocaleString("en-GB", { maximumFractionDigits: 1 });
}

function shownStatus(status: MarksheetStatus, entered: number): MarksheetStatus {
  if (status === "approved") return "approved";
  if (status === "submitted" || entered > 0) return "submitted";
  return "open";
}

function stateLabel(status: MarksheetStatus, blank: number) {
  if (status === "approved") return "Locked";
  if (status === "submitted") return blank ? `Submitted · ${nf(blank)} blank` : "Submitted";
  if (blank) return `${nf(blank)} blank`;
  return "Ready";
}

export function MarksheetDesk({
  subjects,
  pupils,
  identity,
  heading,
  bands,
  office,
  nursery,
  streamCount,
  closeHref = `${ACADEMICS_BASE}/assessments/marksheet`,
  sheetHrefBase,
  exportHrefBase,
  saveAction = saveMarksheet,
  saveScoresAction = saveMarksheetScores,
  allowExport = true,
}: {
  subjects: MarksheetSubject[];
  pupils: MarksheetPupil[];
  identity: MarksheetIdentity;
  heading: MarksheetHeading;
  bands: MarksheetBand[];
  office: boolean;
  nursery: boolean;
  streamCount: number;
  closeHref?: string;
  /** When set, “All streams” links use this path instead of the academics marksheet. */
  sheetHrefBase?: string;
  /** When set, Export downloads hit this path instead of the academics export route. */
  exportHrefBase?: string;
  saveAction?: MarksheetSaveAction;
  saveScoresAction?: MarksheetSaveAction;
  allowExport?: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const thaw = useRef<number | null>(null);
  const exportRootRef = useRef<HTMLDivElement>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const exportListId = useId();
  const incoming = useMemo(() => entriesFrom(pupils, subjects), [pupils, subjects]);
  const incomingKey = JSON.stringify(incoming);
  const seenKey = useRef(incomingKey);
  const [entries, setEntries] = useState(incoming);
  const [saved, setSaved] = useState(incomingKey);
  const [search, setSearch] = useState("");
  const [gapsOnly, setGapsOnly] = useState(false);
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [sort, setSort] = useState<MarksheetSort>("roll");
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  function togglePick(id: string) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function leavePicking() {
    setPicking(false);
    setPicked([]);
  }
  const saveButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      setAutoAdvance(window.localStorage.getItem("kja-marksheet-auto-advance") === "1");
    } catch {
      /* storage unavailable */
    }
  }, []);

  function toggleAutoAdvance() {
    setAutoAdvance((current) => {
      const next = !current;
      try {
        window.localStorage.setItem("kja-marksheet-auto-advance", next ? "1" : "0");
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }

  function sittingHref(combine: boolean) {
    return marksheetHref({
      name: identity.name,
      kind: identity.kind,
      classCode: identity.classCode,
      stream: identity.stream,
      heldOn: identity.heldOn,
      combine,
      campus: identity.campus,
      basePath: sheetHrefBase,
    });
  }

  useEffect(() => {
    if (incomingKey === seenKey.current) return;
    seenKey.current = incomingKey;
    setEntries(incoming);
    setSaved(incomingKey);
  }, [incoming, incomingKey]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (thaw.current) window.clearTimeout(thaw.current);
    };
  }, []);

  useEffect(() => {
    if (!exportOpen) return;
    function onPointer(event: MouseEvent) {
      if (!exportRootRef.current?.contains(event.target as Node)) setExportOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setExportOpen(false);
        exportButtonRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [exportOpen]);

  const dirty = JSON.stringify(entries) !== saved;
  const editable = subjects.some((subject) => subject.editable);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const modeled = useMemo(() => pupils.map((pupil) => {
    const marks = subjects.map((subject, index) => {
      const paper = pupil.papers[index];
      if (!paper?.id) {
        return {
          score: null,
          missed: false,
          invalid: false,
          bandId: "",
          percent: null,
          blank: false,
          tone: "blank" as MarksheetTone,
          text: "-",
          skills: [] as string[],
        };
      }
      const entry = entries[cellKey(pupil.id, subject.id)] || { score: "", bandId: "", missed: false };
      const parsed = readEntry(entry, { ...subject, maxScore: paper.maxScore }, nursery, bands);
      const percent = markPercent(parsed.score, paper.maxScore, parsed.missed);
      const blank = !parsed.missed && parsed.score === null;
      return {
        ...parsed,
        percent,
        blank,
        tone: markTone(percent, parsed.missed, blank) as MarksheetTone,
        text: markLabel(parsed.score, parsed.missed, parsed.bandId, nursery, bands),
        skills: pupil.marks[index]?.skills || [],
      };
    });
    const markRows = marks.map((mark, index) => {
      const paper = pupil.papers[index];
      return {
        score: mark.score,
        missed: mark.missed,
        max: paper?.id ? paper.maxScore : 0,
        weight: paper?.id ? paper.weight : 0,
        kind: subjects[index]?.kind || "core",
      };
    });
    const average = weightedPercent(markRows);
    const academicAverage = weightedPercent(markRows.filter((row) => row.kind !== "cocurricular"));
    const otherAverage = weightedPercent(markRows.filter((row) => row.kind === "cocurricular"));
    const percents: Record<string, number | null> = Object.fromEntries(
      subjects.map((subject, index) => [subject.id, marks[index]?.percent ?? null]),
    );
    const byCatalogue = new Map<string, number[]>();
    subjects.forEach((subject, index) => {
      const catalogueId = subject.subjectId;
      if (!catalogueId || catalogueId === subject.id) return;
      if (!byCatalogue.has(catalogueId)) byCatalogue.set(catalogueId, []);
      const percent = marks[index]?.percent;
      if (percent === null || percent === undefined) return;
      byCatalogue.get(catalogueId)!.push(percent);
    });
    for (const [catalogueId, values] of byCatalogue) {
      percents[catalogueId] = values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null;
    }
    return {
      id: pupil.id,
      name: pupil.name,
      number: pupil.number,
      roll: pupil.roll,
      pupil,
      marks,
      average,
      academicAverage,
      otherAverage,
      gaps: marks.filter((mark) => mark.blank).length,
      percents,
    };
  }), [pupils, subjects, entries, nursery, bands]);

  const visibleIndexes = useMemo(() => {
    const visibleIds = new Set(marksheetVisibleSubjects(subjects, sort).map((subject) => subject.id));
    return subjects.flatMap((subject, index) => (visibleIds.has(subject.id) ? [index] : []));
  }, [subjects, sort]);
  const visibleSubjects = useMemo(
    () =>
      visibleIndexes.map((index) => {
        const subject = subjects[index];
        return {
          ...subject,
          groupKey: subject.groupKey || subject.sittingLabel,
          groupLabel: subject.groupLabel || subject.sittingLabel,
        };
      }),
    [subjects, visibleIndexes],
  );
  const assessmentGroups = useMemo(() => marksheetSubjectGroups(visibleSubjects), [visibleSubjects]);
  const subjectGroupTone = useMemo(() => {
    const tones = new Map<number, number>();
    for (const group of assessmentGroups) {
      for (let offset = 0; offset < group.count; offset += 1) tones.set(group.start + offset, group.paletteIndex);
    }
    return tones;
  }, [assessmentGroups]);
  const visibleIndexSet = useMemo(() => new Set(visibleIndexes), [visibleIndexes]);

  const positions = useMemo(
    () => ranks(modeled.flatMap((row) => {
      const value = marksheetDisplayAverage(row, sort);
      return value === null ? [] : [{ id: row.id, value }];
    })),
    [modeled, sort],
  );
  const arranged = useMemo(() => arrangeMarksheet(modeled, sort), [modeled, sort]);
  const sequenced = useMemo(() => {
    if (!frozen) return arranged;
    const byId = new Map(arranged.map((row) => [row.id, row]));
    const kept = frozen.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
    const seen = new Set(frozen);
    return [...kept, ...arranged.filter((row) => !seen.has(row.id))];
  }, [arranged, frozen]);

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let slot = 0;
  const lines = sequenced.map((row, index) => {
    const haystack = `${row.name} ${row.number}${identity.combine ? ` ${row.pupil.stream}` : ""}`.toLowerCase();
    const matchesSearch = !words.length || words.every((word) => haystack.includes(word));
    const viewGaps = visibleIndexes.filter((markIndex) => row.marks[markIndex]?.blank).length;
    const show = matchesSearch && (!gapsOnly || viewGaps > 0);
    const line = { row, no: index + 1, show, slot: show ? slot : -1, viewGaps, displayAverage: marksheetDisplayAverage(row, sort) };
    if (show) slot += 1;
    return line;
  });
  const visibleCount = slot;

  const subjectStats = subjects.map((_subject, index) => {
    const applicable = modeled.filter((row) => row.pupil.papers[index]?.id);
    const percents = applicable.flatMap((row) => {
      const mark = row.marks[index];
      if (!mark || mark.blank || mark.missed || mark.percent === null) return [];
      return [mark.percent];
    });
    const blank = applicable.filter((row) => row.marks[index]?.blank).length;
    const byPaper = new Map<string, { status: MarksheetStatus; blanks: number; pupils: number }>();
    for (const row of applicable) {
      const paper = row.pupil.papers[index];
      const bucket = byPaper.get(paper.id) || { status: paper.status, blanks: 0, pupils: 0 };
      bucket.pupils += 1;
      bucket.status = paper.status;
      if (row.marks[index]?.blank) bucket.blanks += 1;
      byPaper.set(paper.id, bucket);
    }
    const papers = [...byPaper.values()];
    return {
      blank,
      entered: applicable.length - blank,
      average: percents.length ? Math.round((percents.reduce((sum, value) => sum + value, 0) / percents.length) * 10) / 10 : null,
      ready: papers.filter((paper) => paper.status !== "approved" && paper.pupils > 0 && paper.blanks === 0).length,
      held: papers.filter((paper) => paper.status !== "open").length,
    };
  });
  const visibleStats = visibleIndexes.map((index) => subjectStats[index]);
  const gapCount = modeled.filter((row) => visibleIndexes.some((markIndex) => row.marks[markIndex]?.blank)).length;
  const invalidCount = modeled.reduce(
    (sum, row) => sum + visibleIndexes.filter((markIndex) => row.marks[markIndex]?.invalid).length,
    0,
  );
  const entered = visibleStats.reduce((sum, subject) => sum + subject.entered, 0);
  const places = visibleStats.reduce((sum, subject) => sum + subject.entered + subject.blank, 0);
  const readyCount = visibleStats.reduce((sum, subject) => sum + subject.ready, 0);
  const heldCount = visibleStats.reduce((sum, subject) => sum + subject.held, 0);

  // After an unlock the page refreshes with fewer held subjects; drop the selection.
  useEffect(() => {
    setPicked([]);
    if (!heldCount) setPicking(false);
  }, [heldCount]);
  const scored = modeled.flatMap((row) => {
    const value = marksheetDisplayAverage(row, sort);
    return value === null ? [] : [value];
  });
  const classAverage = scored.length
    ? Math.round((scored.reduce((sum, value) => sum + value, 0) / scored.length) * 10) / 10
    : null;
  const columns = visibleSubjects.length + 3;

  async function close() {
    if (dirty && !(await askConfirm("Leave without saving these marks?"))) return;
    router.push(closeHref);
  }

  function patch(pupilId: string, subjectId: string, next: Partial<Entry>) {
    const id = cellKey(pupilId, subjectId);
    setEntries((current) => {
      const prev = current[id] || { score: "", bandId: "", missed: false };
      return { ...current, [id]: { ...prev, ...next } };
    });
  }

  function step(from: HTMLElement, rowDelta: number, colDelta: number) {
    const row = Number(from.dataset.row);
    const col = Number(from.dataset.col);
    let nextRow = row + rowDelta;
    let nextCol = col + colDelta;
    while (nextRow >= 0 && nextRow < visibleCount && nextCol >= 0 && nextCol < visibleSubjects.length) {
      const field = gridRef.current?.querySelector<HTMLElement>(`[data-row="${nextRow}"][data-col="${nextCol}"]`);
      if (field && !field.hasAttribute("disabled")) {
        field.focus();
        if (field instanceof HTMLInputElement) field.select();
        return;
      }
      nextRow += rowDelta;
      nextCol += colDelta;
    }
  }

  /** Jump to an edge of the grid: first/last row in this column, or first/last subject in this row. */
  function edge(from: HTMLElement, toEnd: boolean, byRow: boolean) {
    const row = Number(from.dataset.row);
    const col = Number(from.dataset.col);
    const all = Array.from(gridRef.current?.querySelectorAll<HTMLElement>(".msh-field[data-row]") || []).filter(
      (field) => !field.hasAttribute("disabled") && !field.closest("tr[hidden]"),
    );
    const pool = all.filter((field) => (byRow ? Number(field.dataset.col) === col : Number(field.dataset.row) === row));
    const target = toEnd ? pool[pool.length - 1] : pool[0];
    if (!target) return;
    target.focus();
    if (target instanceof HTMLInputElement) target.select();
  }

  function nextGap() {
    const fields = Array.from(gridRef.current?.querySelectorAll<HTMLElement>(".msh-field[data-row]") || []).filter(
      (field) => !field.hasAttribute("disabled") && !field.closest("tr[hidden]"),
    );
    const blank = fields.filter((field) => {
      if (field instanceof HTMLButtonElement) return false;
      return (field as HTMLInputElement | HTMLSelectElement).value === "";
    });
    if (!blank.length) {
      setNotice("No gaps left in this view.");
      return;
    }
    const active = document.activeElement;
    const after = blank.find((field) => active instanceof Node && (active.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    const target = after || blank[0];
    target.focus();
    target.scrollIntoView({ block: "center", inline: "center" });
    if (target instanceof HTMLInputElement) target.select();
  }

  function cleanScore(raw: string) {
    const stripped = raw.replace(/[^\d.]/g, "");
    const parts = stripped.split(".");
    return parts.length > 1 ? `${parts[0]}.${parts.slice(1).join("").slice(0, 2)}` : parts[0];
  }

  /** Paste a block copied from Excel: tabs move across subjects, new lines move down pupils. */
  function onFieldPaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text");
    if (!/[\t\r\n]/.test(text.trim())) return;
    event.preventDefault();
    const startRow = Number(event.currentTarget.dataset.row);
    const startCol = Number(event.currentTarget.dataset.col);
    const lines = text.replace(/\r/g, "").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    const updates: Array<{ pupil: string; subject: string; next: Partial<Entry> }> = [];
    lines.forEach((line, r) => {
      line.split("\t").forEach((cell, c) => {
        const value = cell.trim();
        if (!value) return;
        const field = gridRef.current?.querySelector<HTMLElement>(`[data-row="${startRow + r}"][data-col="${startCol + c}"]`);
        if (!(field instanceof HTMLInputElement) || field.disabled) return;
        const pupil = field.dataset.pupil;
        const subject = field.dataset.subject;
        if (!pupil || !subject) return;
        if (/^(abs|absent|m)$/i.test(value)) updates.push({ pupil, subject, next: { missed: true, score: "", bandId: "" } });
        else {
          const score = cleanScore(value);
          if (score) updates.push({ pupil, subject, next: { score, missed: false } });
        }
      });
    });
    if (!updates.length) {
      setNotice("Nothing could be pasted here.");
      return;
    }
    setEntries((current) => {
      const out = { ...current };
      for (const update of updates) {
        const id = cellKey(update.pupil, update.subject);
        const prev = out[id] || { score: "", bandId: "", missed: false };
        out[id] = { ...prev, ...update.next };
      }
      return out;
    });
    setNotice(`Pasted ${nf(updates.length)} mark${updates.length === 1 ? "" : "s"}. Check them, then save.`);
  }

  function onFieldKeyDown(event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>, pupilId: string, subjectId: string) {
    const target = event.currentTarget;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (dirty && !saving) saveButtonRef.current?.click();
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        edge(target, event.key === "End", true);
        return;
      }
      if (!(target instanceof HTMLInputElement)) {
        event.preventDefault();
        edge(target, event.key === "End", false);
        return;
      }
    }
    if (target instanceof HTMLSelectElement && (event.key === "ArrowUp" || event.key === "ArrowDown")) return;
    if (event.key === "Enter" || event.key === "ArrowDown") {
      event.preventDefault();
      step(target, 1, 0);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      step(target, -1, 0);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (target instanceof HTMLInputElement && !event.shiftKey) {
        // Move the caret while there is text to move through; hop to the next cell at the edge
        // (or when the whole value is selected, which is how a cell opens).
        const start = target.selectionStart ?? 0;
        const end = target.selectionEnd ?? 0;
        const atEdge = event.key === "ArrowLeft" ? start === 0 : end === target.value.length;
        if (!atEdge) return;
      }
      event.preventDefault();
      step(target, 0, event.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (target instanceof HTMLButtonElement && (event.key === "Backspace" || event.key === "Delete")) {
      event.preventDefault();
      patch(pupilId, subjectId, { missed: false });
      return;
    }
    if (!(target instanceof HTMLInputElement)) return;
    if (event.key !== "-" && event.key !== "m" && event.key !== "M") return;
    if (event.key === "-" && target.value !== "") return;
    event.preventDefault();
    patch(pupilId, subjectId, { missed: true, score: "", bandId: "" });
    step(target, 1, 0);
  }

  function buildSaveData() {
    const data = new FormData();
    data.set("term_id", identity.termId);
    data.set("name", identity.name);
    data.set("kind", identity.kind);
    data.set("held_on", identity.heldOn);
    data.set("class_code", identity.classCode);
    data.set("stream", identity.stream);
    data.set("combine", identity.combine ? "1" : "");
    if (identity.campus) data.set("campus", identity.campus);
    if (identity.combined) {
      data.set("combined", "1");
      for (const sitting of identity.sittings || []) {
        data.append("sitting", `${sitting.name}|${sitting.kind}|${sitting.heldOn}`);
      }
    }
    data.set("intent", "save");
    for (const pupil of pupils) {
      subjects.forEach((subject, index) => {
        const paper = pupil.papers[index];
        if (!paper?.id || !paper.editable) return;
        const entry = entries[cellKey(pupil.id, subject.id)] || { score: "", bandId: "", missed: false };
        data.set(`score:${paper.id}:${pupil.id}`, entry.missed ? "" : nursery ? entry.bandId : entry.score.trim());
        if (entry.missed) data.set(`missed:${paper.id}:${pupil.id}`, "1");
      });
    }
    return data;
  }

  async function download(format: MarksheetExportFormat) {
    if (!allowExport) return;
    setExportOpen(false);
    setExportError("");
    setExporting(true);
    const fallback = format === "pdf" ? "marksheet.pdf" : "marksheet.xlsx";
    const fail = format === "pdf" ? "The PDF could not be prepared." : "The workbook could not be prepared.";
    try {
      if (dirty) {
        const outcome = await saveScoresAction(buildSaveData());
        if (outcome.error) {
          setExportError(outcome.error);
          return;
        }
        setSaved(JSON.stringify(entries));
      }
      const response = await fetch(marksheetExportHref({
        name: identity.name,
        kind: identity.kind,
        held: identity.heldOn,
        classCode: identity.classCode,
        stream: identity.stream,
        combine: identity.combine,
        campus: identity.campus,
        assessmentsCombined: identity.combined,
        sittings: identity.combined
          ? (identity.sittings || []).map((sitting) => ({
              name: sitting.name,
              kind: sitting.kind,
              held: sitting.heldOn,
            }))
          : undefined,
        sort,
        format,
        basePath: exportHrefBase,
      }));
      if (!response.ok) {
        setExportError((await response.text()) || fail);
        return;
      }
      const blob = await response.blob();
      const filename = filenameFromDisposition(response.headers.get("content-disposition"), fallback);
      const outcome = await saveClientDownload(blob, filename);
      if (outcome === "canceled") return;
      if (dirty) router.refresh();
    } catch {
      setExportError(fail);
    } finally {
      setExporting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="msh-screen"
      aria-labelledby="msh-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <MarksheetBar
        kicker="Assessment"
        title={heading.classLabel}
        titleId="msh-title"
        subtitle={
          identity.combined
            ? `${identity.name} · ${heading.kindLabel} · ${heading.heldLabel} · ${heading.termLabel}`
            : `${identity.name} · ${heading.kindLabel} · ${heading.heldLabel} · ${heading.termLabel}${identity.combine ? " · All streams" : ""}`
        }
        stats={[
          { label: "On roll", value: nf(pupils.length) },
          { label: "Marks in", value: <>{nf(entered)}<small> / {nf(places)}</small></> },
          { label: "To approve", value: nf(readyCount) },
          { label: "Average", value: classAverage === null ? "-" : percentText(classAverage) },
        ]}
        progress={{ percent: places ? (entered / places) * 100 : 0, label: "Marks entered" }}
        status={editable ? <DeskStatusChip dirty={dirty} saving={saving} /> : null}
        onClose={() => void close()}
      />
      <div className="msh-tools">
        <label className="asm-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <span className="msh-sr">Search this class</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search this class"
            aria-label="Search this class"
          />
        </label>
        <div className="asm-statuses" role="group" aria-label="Show pupils">
          <button type="button" className={gapsOnly ? "is-on" : ""} aria-pressed={gapsOnly} onClick={() => setGapsOnly((current) => !current)}>
            Gaps only<em>{nf(gapCount)}</em>
          </button>
          {editable ? (
            <button type="button" onClick={nextGap} title="Jump to the next blank mark">
              Next gap
            </button>
          ) : null}
          {editable && !nursery ? (
            <button
              type="button"
              className={autoAdvance ? "is-on" : ""}
              aria-pressed={autoAdvance}
              onClick={toggleAutoAdvance}
              title="Move to the next pupil automatically once a mark is complete. Leave off if marks use decimals."
            >
              Auto-next
            </button>
          ) : null}
        </div>
        <MarksheetArrange
          sort={sort}
          subjects={subjects.map((subject) => ({
            id: subject.id,
            subjectId: subject.subjectId,
            name: subject.name,
            kind: subject.kind,
          }))}
          onChange={(next) => {
            setFrozen(null);
            setSort(next);
          }}
        />
        {streamCount > 1 ? (
          <a
            className={`msh-streams${identity.combine ? " is-on" : ""}`}
            href={sittingHref(!identity.combine)}
            aria-pressed={identity.combine}
            onClick={async (event) => {
              if (!dirty) return;
              event.preventDefault();
              if (!(await askConfirm("Leave without saving these marks?"))) return;
              window.location.assign((event.currentTarget as HTMLAnchorElement).href);
            }}
          >
            <i className="fa-solid fa-layer-group" aria-hidden="true" /> All streams
          </a>
        ) : null}
        {allowExport ? (
          <div className={`msh-export${exportOpen ? " is-open" : ""}`} ref={exportRootRef}>
            <button
              ref={exportButtonRef}
              type="button"
              className="msh-export-trigger"
              aria-haspopup="listbox"
              aria-expanded={exportOpen}
              aria-controls={exportListId}
              aria-label="Export"
              disabled={exporting}
              onClick={() => setExportOpen((open) => !open)}
            >
              <span className="msh-export-ico" aria-hidden="true">
                <i className={`fa-solid ${exporting ? "fa-spinner fa-spin" : "fa-file-export"}`} />
              </span>
              <strong>{exporting ? "Preparing…" : "Export"}</strong>
              <i className={`fa-solid fa-chevron-${exportOpen ? "up" : "down"}`} aria-hidden="true" />
            </button>
            {exportOpen && !exporting ? (
              <div className="msh-export-menu" role="listbox" id={exportListId} aria-label="Export marksheet">
                <button type="button" role="option" onClick={() => void download("pdf")}>
                  <span className="msh-export-choice-ico" aria-hidden="true">
                    <i className="fa-solid fa-file-pdf" />
                  </span>
                  <span>PDF</span>
                </button>
                <button type="button" role="option" onClick={() => void download("xlsx")}>
                  <span className="msh-export-choice-ico" aria-hidden="true">
                    <i className="fa-solid fa-file-excel" />
                  </span>
                  <span>Excel</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        <button type="button" className="msh-print" onClick={() => window.print()}>
          <i className="fa-solid fa-print" aria-hidden="true" /> Print
        </button>
      </div>
      {exportError ? <p className="msh-export-error" role="alert">{exportError}</p> : null}
      {notice ? <p className="msh-notice" role="status">{notice}</p> : null}
      {editable ? (
        <ul className="msh-legend" aria-label="Column status key">
          <li><em className="msh-state is-open">Open</em> marks can still change</li>
          <li><em className="msh-state is-submitted">Submitted</em> sent to the office</li>
          <li><em className="msh-state is-approved">Locked</em> approved</li>
          <li className="msh-legend-keys">Arrows or Enter move · Ctrl+S saves · M marks absent · paste from Excel</li>
        </ul>
      ) : null}
      <DeskForm action={saveAction} className="msh-form" onPendingChange={setSaving}>
        <input type="hidden" name="term_id" value={identity.termId} />
        <input type="hidden" name="name" value={identity.name} />
        <input type="hidden" name="kind" value={identity.kind} />
        <input type="hidden" name="held_on" value={identity.heldOn} />
        <input type="hidden" name="class_code" value={identity.classCode} />
        <input type="hidden" name="stream" value={identity.stream} />
        <input type="hidden" name="combine" value={identity.combine ? "1" : ""} />
        {identity.campus ? <input type="hidden" name="campus" value={identity.campus} /> : null}
        {identity.combined ? <input type="hidden" name="combined" value="1" /> : null}
        {identity.combined
          ? (identity.sittings || []).map((sitting) => (
              <input
                key={`${sitting.name}|${sitting.kind}|${sitting.heldOn}`}
                type="hidden"
                name="sitting"
                value={`${sitting.name}|${sitting.kind}|${sitting.heldOn}`}
              />
            ))
          : null}
        <div
          className="msh-scroll"
          ref={gridRef}
          onFocus={(event) => {
            const target = event.target;
            if (!(target instanceof HTMLElement) || !target.classList.contains("msh-field")) return;
            setFrozen((current) => current ?? sequenced.map((row) => row.id));
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next instanceof Node && event.currentTarget.contains(next)) return;
            if (thaw.current) window.clearTimeout(thaw.current);
            thaw.current = window.setTimeout(() => setFrozen(null), 0);
          }}
        >
          <table className="msh-table">
            <caption className="msh-sr">{identity.name}</caption>
            <thead>
              {assessmentGroups.length ? (
                <tr className="msh-group-row">
                  <th className="msh-pupil" scope="col" />
                  {assessmentGroups.map((group) => (
                    <th
                      key={group.key}
                      className={`msh-group is-g${group.paletteIndex}`}
                      scope="colgroup"
                      colSpan={group.count}
                    >
                      {group.label}
                    </th>
                  ))}
                  <th className="msh-num msh-group-spacer" scope="col" />
                  <th className="msh-num msh-group-spacer" scope="col" />
                </tr>
              ) : null}
              <tr className={assessmentGroups.length ? "msh-subject-row" : undefined}>
                <th className="msh-pupil" scope="col">Pupil</th>
                {visibleIndexes.map((index, col) => {
                  const subject = subjects[index];
                  const stats = subjectStats[index];
                  const canApprove = office && !dirty && (stats?.ready || 0) > 0;
                  const canUnlock = office && !dirty && (stats?.held || 0) > 0;
                  const lockId = identity.combine ? `subject:${subject.subjectId}` : subject.id;
                  const tone = subjectGroupTone.get(col);
                  return (
                    <th
                      key={subject.id}
                      className={`msh-col is-${shownStatus(subject.status, stats?.entered || 0)}${tone === undefined ? "" : ` is-g${tone}`}`}
                      scope="col"
                    >
                      {subject.href ? <Link href={subject.href}>{subject.name}</Link> : <span>{subject.name}</span>}
                      <span className="msh-col-meta">
                        <em className={`msh-state is-${subject.status}`}>{stateLabel(subject.status, stats?.blank || 0)}</em>
                        <small>{stats?.average === null || stats?.average === undefined ? "-" : percentText(stats.average)}</small>
                      </span>
                      {picking && office && (stats?.held || 0) > 0 ? (
                        <label className="msh-pick">
                          <input
                            type="checkbox"
                            name="pick"
                            value={lockId}
                            checked={picked.includes(lockId)}
                            onChange={() => togglePick(lockId)}
                          />
                          <span>Unlock</span>
                        </label>
                      ) : null}
                      {!picking && (canApprove || canUnlock) ? (
                        <span className="msh-col-actions">
                          {canApprove ? <button className="msh-approve" type="submit" name="intent" value={`approve:${lockId}`}>Approve</button> : null}
                          {canUnlock ? <button className="msh-unlock" type="submit" name="intent" value={`unlock:${lockId}`}>Unlock</button> : null}
                        </span>
                      ) : null}
                    </th>
                  );
                })}
                <th className="msh-num" scope="col">Average</th>
                <th className="msh-num" scope="col">Pos</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(({ row, no, show, slot: lineSlot, displayAverage, viewGaps }) => (
                <tr key={row.id} hidden={!show}>
                  <th className="msh-pupil" scope="row">
                    <span className="msh-who">
                      <StudentFace id={row.pupil.id} name={row.pupil.name} photoPath={row.pupil.photoPath} className="msh-face" />
                      <span>
                        <Link href={row.pupil.href}>{row.pupil.name}</Link>
                        <small>{String(no).padStart(2, "0")}{row.number ? ` · ${row.number}` : ""}{identity.combine && row.pupil.stream ? ` · ${row.pupil.stream}` : ""}</small>
                        {viewGaps > 0 && editable ? (
                          <em className="msh-gap-badge" title={`${viewGaps} blank mark${viewGaps === 1 ? "" : "s"}`}>
                            {viewGaps} gap{viewGaps === 1 ? "" : "s"}
                          </em>
                        ) : null}
                      </span>
                    </span>
                  </th>
                  {visibleIndexes.map((markIndex, col) => {
                    const mark = row.marks[markIndex];
                    const subject = subjects[markIndex];
                    const paper = row.pupil.papers[markIndex];
                    const groupTone = subjectGroupTone.get(col);
                    const groupClass = groupTone === undefined ? "" : ` is-g${groupTone}`;
                    const entry = entries[cellKey(row.id, subject.id)] || { score: "", bandId: "", missed: false };
                    if (!paper?.id) {
                      return <td key={subject.id} className={`msh-mark${groupClass}`}>-</td>;
                    }
                    const lockedLook = paper.status === "approved" ? " is-locked" : paper.locked ? " is-held" : "";
                    if (!paper.editable) {
                      return (
                        <td key={subject.id} className={`msh-mark is-${mark.tone}${lockedLook}${groupClass}`}>
                          {mark.text || "-"}
                          <SkillCodes labels={mark.skills} />
                        </td>
                      );
                    }
                    const fieldProps = {
                      "data-row": lineSlot,
                      "data-col": col,
                      "data-pupil": row.id,
                      "data-subject": subject.id,
                      className: "msh-field",
                      disabled: exporting,
                    };
                    return (
                      <td key={subject.id} className={`msh-mark is-${mark.invalid ? "low" : mark.tone}${lockedLook}${mark.invalid ? " is-bad" : ""}${groupClass}`}>
                        {entry.missed ? (
                          <>
                            <button
                              type="button"
                              {...fieldProps}
                              className="msh-field msh-abs"
                              title="Absent. Tap to clear."
                              aria-label={`Absent for ${row.name} in ${subject.name}. Activate to clear.`}
                              onClick={() => patch(row.id, subject.id, { missed: false })}
                              onKeyDown={(event) => onFieldKeyDown(event, row.id, subject.id)}
                            >
                              Abs
                            </button>
                            <input type="hidden" name={`score:${paper.id}:${row.id}`} value="" />
                            <input type="hidden" name={`missed:${paper.id}:${row.id}`} value="1" />
                          </>
                        ) : nursery ? (
                          <select
                            {...fieldProps}
                            name={`score:${paper.id}:${row.id}`}
                            value={entry.bandId}
                            aria-label={`Progress for ${row.name} in ${subject.name}`}
                            onChange={(event) => {
                              if (event.target.value === "absent") patch(row.id, subject.id, { missed: true, score: "", bandId: "" });
                              else patch(row.id, subject.id, { bandId: event.target.value, missed: false });
                            }}
                            onKeyDown={(event) => onFieldKeyDown(event, row.id, subject.id)}
                          >
                            <option value="">-</option>
                            <option value="absent">Absent</option>
                            {bands.map((band) => <option key={band.id} value={band.id}>{band.label}</option>)}
                          </select>
                        ) : (
                          <input
                            {...fieldProps}
                            name={`score:${paper.id}:${row.id}`}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            enterKeyHint="next"
                            value={entry.score}
                            placeholder="-"
                            aria-label={`Mark for ${row.name} in ${subject.name}, out of ${paper.maxScore}`}
                            aria-invalid={mark.invalid || undefined}
                            title={mark.invalid ? `Above the maximum of ${paper.maxScore}. Check this mark.` : `Out of ${paper.maxScore}. Press M to mark absent.`}
                            onChange={(event) => {
                              const clean = cleanScore(event.target.value);
                              patch(row.id, subject.id, { score: clean, missed: false });
                              const max = Number(paper.maxScore);
                              if (autoAdvance && clean && !clean.includes(".") && max > 0 && Number(clean) * 10 > max) {
                                step(event.currentTarget, 1, 0);
                              }
                            }}
                            onKeyDown={(event) => onFieldKeyDown(event, row.id, subject.id)}
                            onPaste={onFieldPaste}
                            onFocus={(event) => event.currentTarget.select()}
                          />
                        )}
                        {!entry.missed && !nursery ? (
                          <button
                            type="button"
                            tabIndex={-1}
                            className="msh-abs-tap"
                            aria-label={`Mark ${row.name} absent in ${subject.name}`}
                            onClick={() => patch(row.id, subject.id, { missed: true, score: "", bandId: "" })}
                          >
                            Abs
                          </button>
                        ) : null}
                        {mark.invalid ? (
                          <small className="msh-over" role="alert">
                            Max {paper.maxScore}
                          </small>
                        ) : null}
                        <SkillCodes labels={mark.skills} />
                      </td>
                    );
                  })}
                  <td className={`msh-mark is-avg${displayAverage !== null && displayAverage < 50 ? " is-low" : ""}`}>{percentText(displayAverage)}</td>
                  <td className={`msh-mark is-pos${(positions.get(row.id) || 0) > 0 && (positions.get(row.id) || 0) <= 3 ? " is-top" : ""}`}>{positions.get(row.id) ? nf(positions.get(row.id) || 0) : "-"}</td>
                </tr>
              ))}
              {visibleCount ? null : (
                <tr>
                  <td className="msh-empty" colSpan={columns}>
                    <i className={`fa-solid ${search.trim() ? "fa-magnifying-glass" : "fa-circle-check"}`} aria-hidden="true" />
                    <span>{search.trim() ? `No pupil matches “${search.trim()}”.` : "Every pupil in this view has a mark."}</span>
                    {search.trim() || gapsOnly ? (
                      <button
                        type="button"
                        className="msh-ghost"
                        onClick={() => {
                          setSearch("");
                          setGapsOnly(false);
                        }}
                      >
                        {search.trim() ? "Clear search" : "Show every pupil"}
                      </button>
                    ) : null}
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th className="msh-pupil" scope="row">Class average</th>
                {visibleIndexes.map((index, col) => {
                  const subject = subjects[index];
                  const tone = subjectGroupTone.get(col);
                  const locked = subject.status === "approved" ? " is-locked" : subject.locked ? " is-held" : "";
                  const groupClass = tone === undefined ? "" : ` is-g${tone}`;
                  return (
                    <td key={subject.id} className={`${locked.trim()}${groupClass}`.trim() || undefined}>{percentText(subjectStats[index]?.average ?? null)}</td>
                  );
                })}
                <td>{percentText(classAverage)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
          {/* Keep filtered-out marks in the save payload. */}
          {pupils.flatMap((pupil) =>
            subjects.flatMap((subject, index) => {
              if (visibleIndexSet.has(index)) return [];
              const paper = pupil.papers[index];
              if (!paper?.id || !paper.editable) return [];
              const entry = entries[cellKey(pupil.id, subject.id)] || { score: "", bandId: "", missed: false };
              return [
                <input
                  key={`score:${paper.id}:${pupil.id}`}
                  type="hidden"
                  name={`score:${paper.id}:${pupil.id}`}
                  value={entry.missed ? "" : nursery ? entry.bandId : entry.score}
                />,
                entry.missed ? (
                  <input key={`missed:${paper.id}:${pupil.id}`} type="hidden" name={`missed:${paper.id}:${pupil.id}`} value="1" />
                ) : null,
              ];
            }),
          )}
        </div>
        <footer className="msh-foot">
          <p>
            {picking
              ? picked.length
                ? `${nf(picked.length)} ${picked.length === 1 ? "subject" : "subjects"} ticked. Marks can be edited again once unlocked.`
                : "Tick the locked subjects to unlock, in the column headings."
              : confirmUnlock
              ? `Unlock ${nf(heldCount)} ${heldCount === 1 ? "subject" : "subjects"}? Marks can be edited again.`
              : gapCount
                ? `${nf(gapCount)} ${gapCount === 1 ? "pupil is" : "pupils are"} still missing a mark.`
                : "Every pupil has a mark in every subject."}
            {confirmUnlock || picking ? "" : nursery ? " Averages use the band midpoints." : " Averages are weighted."}
            {invalidCount ? ` ${nf(invalidCount)} ${invalidCount === 1 ? "mark is" : "marks are"} above the maximum.` : ""}
            {dirty ? " Save before approving." : ""}
          </p>
          {office || editable ? (
            <div>
              {editable ? (
                <button ref={saveButtonRef} className={dirty ? "msh-go" : "msh-ghost"} type="submit" name="intent" value="save" disabled={!dirty || exporting}>
                  Save marks
                </button>
              ) : null}
              {office && heldCount && picking ? (
                <>
                  <button
                    className="msh-go"
                    type="submit"
                    name="intent"
                    value="unlock:selected"
                    disabled={dirty || !picked.length}
                  >
                    Unlock selected{picked.length ? ` · ${nf(picked.length)}` : ""}
                  </button>
                  <button className="msh-ghost" type="button" onClick={leavePicking}>Cancel</button>
                </>
              ) : office && heldCount && confirmUnlock ? (
                <>
                  <button className="msh-go" type="submit" name="intent" value="unlock:all" disabled={dirty}>Unlock all · {nf(heldCount)}</button>
                  <button className="msh-ghost" type="button" onClick={() => setConfirmUnlock(false)}>Cancel</button>
                </>
              ) : office && heldCount ? (
                <>
                  <button
                    className="msh-ghost"
                    type="button"
                    onClick={() => setPicking(true)}
                    disabled={dirty}
                    title={dirty ? "Save marks first." : "Tick several locked subjects, then unlock them together."}
                  >
                    Select subjects
                  </button>
                  <button
                    className="msh-ghost"
                    type="button"
                    onClick={() => setConfirmUnlock(true)}
                    disabled={dirty}
                    title={dirty ? "Save marks first." : "Unlock every submitted and approved subject on this sheet."}
                  >
                    Unlock all · {nf(heldCount)}
                  </button>
                </>
              ) : null}
              {office ? (
                <button
                  className={dirty ? "msh-ghost" : "msh-go"}
                  type="submit"
                  name="intent"
                  value="approve:all"
                  disabled={dirty || !readyCount || exporting}
                  title={dirty ? "Save marks first." : readyCount ? "Lock every subject that has a mark for each pupil." : "A subject can be approved once every pupil has a mark or is marked absent."}
                >
                  Approve ready{readyCount ? ` · ${nf(readyCount)}` : ""}
                </button>
              ) : null}
            </div>
          ) : <p>The office approves and locks marks from this sheet.</p>}
        </footer>
      </DeskForm>
    </dialog>
  );
}
