import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { embedMarksheetFonts } from "@/lib/marksheet-fonts";
import { className, displayPhone } from "@/lib/students";
import type { SupabaseClient } from "@supabase/supabase-js";

const SCHOOL = "Kampala Junior Academy";
const GOLD = rgb(0.992, 0.639, 0.106);
const GOLD_DEEP = rgb(0.769, 0.463, 0.016);
const RED = rgb(0.894, 0.141, 0.208);
const INK = rgb(0.098, 0.137, 0.169);
const MUTED = rgb(0.435, 0.396, 0.353);
const LINE = rgb(0.91, 0.87, 0.79);
const HEAD_FILL = rgb(0.973, 0.949, 0.902);
const ZEBRA = rgb(0.992, 0.976, 0.945);
const PAPER = rgb(0.996, 0.992, 0.984);
const IVORY = rgb(0.988, 0.973, 0.945);

/** Landscape A4 */
const W = 841.89;
const H = 595.28;
const M = 28;
const CW = W - M * 2;
const HEADER_H = 52;
const FOOT_Y = 18;
const COL_HEAD_H = 18;
const BASE_ROW = 24;
const EXTRA_LINE = 11;

export type StudentsPdfRow = {
  id: string;
  full_name: string;
  student_number: string;
  class_code: string | null;
  stream: string | null;
  family_id: string | null;
  father_name: string | null;
  father_phone: string | null;
  mother_name: string | null;
  mother_phone: string | null;
};

export type SiblingPdfEntry = { name: string; classLabel: string };

export const STUDENTS_PDF_SELECT =
  "id, full_name, student_number, class_code, stream, family_id, father_name, father_phone, mother_name, mother_phone";

const COLS = {
  no: 28,
  pupil: 158,
  klass: 108,
  contact: 176,
  role: 58,
  siblings: 128,
  sibClass: 130,
} as const;

function latin(text: string | null | undefined) {
  return String(text ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .trim();
}

function fit(text: string, font: PDFFont, size: number, width: number) {
  let value = latin(text);
  if (!value) return "";
  if (font.widthOfTextAtSize(value, size) <= width) return value;
  while (value.length > 1 && font.widthOfTextAtSize(`${value}...`, size) > width) value = value.slice(0, -1);
  return `${value.trimEnd()}...`;
}

function classLabel(code: string | null | undefined, stream: string | null | undefined) {
  return [code ? className(code) : "", stream].filter(Boolean).join(" · ");
}

function contactLines(row: StudentsPdfRow) {
  const lines: { role: string; contact: string }[] = [];
  const father = [latin(row.father_name), displayPhone(row.father_phone)].filter(Boolean).join(" · ");
  const mother = [latin(row.mother_name), displayPhone(row.mother_phone)].filter(Boolean).join(" · ");
  if (father) lines.push({ role: "Father", contact: father });
  if (mother) lines.push({ role: "Mother", contact: mother });
  return lines;
}

function rowHeight(contacts: { role: string; contact: string }[]) {
  return contacts.length > 1 ? BASE_ROW + EXTRA_LINE : BASE_ROW;
}

function colStarts() {
  let x = M;
  const starts = {
    no: x,
    pupil: (x += COLS.no),
    klass: (x += COLS.pupil),
    contact: (x += COLS.klass),
    role: (x += COLS.contact),
    siblings: (x += COLS.role),
    sibClass: (x += COLS.siblings),
  };
  return starts;
}

/**
 * One batched family lookup for sibling names and classes.
 * Active siblings are listed first.
 */
export async function loadSiblingRegister(
  supabase: SupabaseClient,
  rows: Array<{ id: string; family_id: string | null }>,
): Promise<Map<string, SiblingPdfEntry[]>> {
  const result = new Map<string, SiblingPdfEntry[]>();
  for (const row of rows) result.set(row.id, []);

  const familyIds = [...new Set(rows.map((row) => row.family_id).filter((id): id is string => Boolean(id)))];
  if (!familyIds.length) return result;

  type SibRow = {
    id: string;
    family_id: string;
    full_name: string;
    class_code: string | null;
    stream: string | null;
    status: string;
  };
  const byFamily = new Map<string, SibRow[]>();

  for (let index = 0; index < familyIds.length; index += 200) {
    const slice = familyIds.slice(index, index + 200);
    const { data, error } = await supabase
      .from("students")
      .select("id, family_id, full_name, class_code, stream, status")
      .in("family_id", slice);
    if (error) throw new Error(error.message);
    for (const member of (data || []) as SibRow[]) {
      const list = byFamily.get(member.family_id) || [];
      list.push(member);
      byFamily.set(member.family_id, list);
    }
  }

  for (const row of rows) {
    if (!row.family_id) continue;
    const members = byFamily.get(row.family_id) || [];
    const siblings = members
      .filter((member) => member.id !== row.id)
      .sort((a, b) => {
        const rank = (status: string) => (status === "active" ? 0 : 1);
        const byStatus = rank(a.status) - rank(b.status);
        if (byStatus) return byStatus;
        return latin(a.full_name).localeCompare(latin(b.full_name));
      })
      .map((member) => {
        const label = classLabel(member.class_code, member.stream);
        return {
          name: latin(member.full_name) || "—",
          classLabel: label || (member.status !== "active" ? latin(member.status) || "—" : "—"),
        };
      });
    result.set(row.id, siblings);
  }

  return result;
}

function drawHeader(page: PDFPage, fonts: { bold: PDFFont; regular: PDFFont }, title: string, subtitle: string) {
  const bandBottom = H - HEADER_H;
  page.drawRectangle({ x: 0, y: bandBottom, width: W, height: HEADER_H, color: IVORY });
  page.drawRectangle({ x: 0, y: bandBottom - 2.5, width: W, height: 2.5, color: GOLD });
  page.drawRectangle({ x: 0, y: bandBottom - 4, width: W, height: 1.25, color: RED });

  page.drawText(SCHOOL.toUpperCase(), {
    x: M,
    y: H - 22,
    size: 11,
    font: fonts.bold,
    color: INK,
  });
  page.drawText(fit(title, fonts.bold, 10, CW * 0.55), {
    x: M,
    y: H - 38,
    size: 10,
    font: fonts.bold,
    color: GOLD_DEEP,
  });
  page.drawText(fit(subtitle, fonts.regular, 8.5, CW * 0.55), {
    x: M,
    y: H - 50,
    size: 8.5,
    font: fonts.regular,
    color: MUTED,
  });
}

function drawFooter(page: PDFPage, font: PDFFont, pageNo: number, pages: number) {
  page.drawLine({
    start: { x: M, y: FOOT_Y + 12 },
    end: { x: W - M, y: FOOT_Y + 12 },
    thickness: 0.6,
    color: LINE,
  });
  page.drawText(`Page ${pageNo} of ${pages}`, {
    x: M,
    y: FOOT_Y,
    size: 7.5,
    font,
    color: MUTED,
  });
  page.drawText(new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }), {
    x: W - M - 78,
    y: FOOT_Y,
    size: 7.5,
    font,
    color: MUTED,
  });
}

function drawColumnHeads(page: PDFPage, font: PDFFont, y: number) {
  const x = colStarts();
  page.drawRectangle({ x: M - 2, y: y - 5, width: CW + 4, height: COL_HEAD_H, color: HEAD_FILL });
  const labelY = y + 1;
  const size = 7.5;
  page.drawText("No.", { x: x.no, y: labelY, size, font, color: MUTED });
  page.drawText("Pupil's name", { x: x.pupil, y: labelY, size, font, color: MUTED });
  page.drawText("Class", { x: x.klass, y: labelY, size, font, color: MUTED });
  page.drawText("Contact", { x: x.contact, y: labelY, size, font, color: MUTED });
  page.drawText("Role", { x: x.role, y: labelY, size, font, color: MUTED });
  page.drawText("Sibling(s)", { x: x.siblings, y: labelY, size, font, color: MUTED });
  page.drawText("Class", { x: x.sibClass, y: labelY, size, font, color: MUTED });
  page.drawLine({
    start: { x: M - 2, y: y - 5 },
    end: { x: W - M + 2, y: y - 5 },
    thickness: 0.8,
    color: LINE,
  });
}

function packPages(rows: StudentsPdfRow[]) {
  const top = H - HEADER_H - 14;
  const avail = top - (FOOT_Y + 20) - COL_HEAD_H - 6;
  const pages: StudentsPdfRow[][] = [];
  let current: StudentsPdfRow[] = [];
  let used = 0;

  for (const row of rows) {
    const height = rowHeight(contactLines(row));
    if (current.length && used + height > avail) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(row);
    used += height;
  }
  if (current.length || !pages.length) pages.push(current);
  return pages;
}

export async function buildStudentsPdf(input: {
  title?: string;
  subtitle?: string;
  rows: StudentsPdfRow[];
  siblings?: Map<string, SiblingPdfEntry[]>;
}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(input.title || "Student register");
  pdf.setAuthor(SCHOOL);
  pdf.setCreator(SCHOOL);
  const fonts = await embedMarksheetFonts(pdf);
  const siblings = input.siblings || new Map<string, SiblingPdfEntry[]>();

  const title = input.title || "Student register";
  const subtitle = input.subtitle || `${input.rows.length} pupil${input.rows.length === 1 ? "" : "s"}`;
  const pageRows = packPages(input.rows);
  const pageCount = pageRows.length;
  const x = colStarts();

  pageRows.forEach((slice, pageIndex) => {
    const page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
    drawHeader(page, fonts, title, subtitle);

    let y = H - HEADER_H - 14;
    drawColumnHeads(page, fonts.bold, y);
    y -= COL_HEAD_H + 2;

    let indexOffset = 0;
    for (let p = 0; p < pageIndex; p += 1) indexOffset += pageRows[p].length;

    slice.forEach((row, index) => {
      const contacts = contactLines(row);
      const height = rowHeight(contacts);
      const top = y;
      const bottom = top - height;
      if (index % 2 === 1) {
        page.drawRectangle({ x: M - 2, y: bottom, width: CW + 4, height: height, color: ZEBRA });
      }

      const sibs = siblings.get(row.id) || [];
      const sibNames = sibs.map((entry) => entry.name).join(", ") || "—";
      const sibClasses = sibs.map((entry) => entry.classLabel).join(", ") || "—";
      const klass = classLabel(row.class_code, row.stream) || "—";

      const firstY = top - 14;
      const secondY = firstY - EXTRA_LINE;

      page.drawText(String(indexOffset + index + 1).padStart(2, "0"), {
        x: x.no,
        y: firstY,
        size: 8,
        font: fonts.regular,
        color: MUTED,
      });

      page.drawText(fit(row.full_name, fonts.bold, 9, COLS.pupil - 6), {
        x: x.pupil,
        y: firstY,
        size: 9,
        font: fonts.bold,
        color: INK,
      });
      page.drawText(fit(row.student_number || "", fonts.regular, 7.5, COLS.pupil - 6), {
        x: x.pupil,
        y: firstY - 10,
        size: 7.5,
        font: fonts.regular,
        color: MUTED,
      });

      page.drawText(fit(klass, fonts.regular, 8, COLS.klass - 6), {
        x: x.klass,
        y: firstY,
        size: 8,
        font: fonts.regular,
        color: INK,
      });

      if (!contacts.length) {
        page.drawText("—", { x: x.contact, y: firstY, size: 8, font: fonts.regular, color: MUTED });
        page.drawText("—", { x: x.role, y: firstY, size: 8, font: fonts.regular, color: MUTED });
      } else {
        contacts.forEach((entry, line) => {
          const lineY = line === 0 ? firstY : secondY;
          page.drawText(fit(entry.contact, fonts.regular, 8, COLS.contact - 6), {
            x: x.contact,
            y: lineY,
            size: 8,
            font: fonts.regular,
            color: INK,
          });
          page.drawText(fit(entry.role, fonts.regular, 8, COLS.role - 4), {
            x: x.role,
            y: lineY,
            size: 8,
            font: fonts.regular,
            color: MUTED,
          });
        });
      }

      page.drawText(fit(sibNames, fonts.regular, 8, COLS.siblings - 6), {
        x: x.siblings,
        y: firstY,
        size: 8,
        font: fonts.regular,
        color: INK,
      });
      page.drawText(fit(sibClasses, fonts.regular, 8, COLS.sibClass - 4), {
        x: x.sibClass,
        y: firstY,
        size: 8,
        font: fonts.regular,
        color: INK,
      });

      page.drawLine({
        start: { x: M - 2, y: bottom },
        end: { x: W - M + 2, y: bottom },
        thickness: 0.4,
        color: LINE,
      });

      y = bottom;
    });

    drawFooter(page, fonts.regular, pageIndex + 1, pageCount);
  });

  return Buffer.from(await pdf.save());
}

export function studentsPdfFileName(label?: string) {
  const date = new Date().toISOString().slice(0, 10);
  const slug = (label || "register").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "register";
  return `kja-students-${slug}-${date}.pdf`;
}
