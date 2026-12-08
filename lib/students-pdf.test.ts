import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildStudentsPdf, type StudentsPdfRow } from "./students-pdf";

function sample(overrides: Partial<StudentsPdfRow> = {}): StudentsPdfRow {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    full_name: "Doe John",
    student_number: "KJA-001",
    class_code: "P3",
    stream: "A",
    family_id: "22222222-2222-2222-2222-222222222222",
    father_name: "Doe Peter",
    father_phone: "0700123456",
    mother_name: "Doe Mary",
    mother_phone: "0700654321",
    ...overrides,
  };
}

describe("students PDF", () => {
  it("builds a landscape contact sheet without photos", async () => {
    const siblings = new Map([
      [
        "11111111-1111-1111-1111-111111111111",
        [
          { name: "Doe Ann", classLabel: "Primary One · A" },
          { name: "Doe Tom", classLabel: "Primary Five · B" },
        ],
      ],
    ]);

    const bytes = await buildStudentsPdf({
      title: "Student register",
      subtitle: "3 pupils",
      rows: [
        sample(),
        sample({
          id: "33333333-3333-3333-3333-333333333333",
          full_name: "Nakato Sarah",
          student_number: "KJA-002",
          father_name: null,
          father_phone: null,
          mother_name: "Nakato Grace",
          mother_phone: "0777000111",
        }),
        sample({
          id: "44444444-4444-4444-4444-444444444444",
          full_name: "Okello Brian",
          student_number: "KJA-003",
          father_name: null,
          father_phone: null,
          mother_name: null,
          mother_phone: null,
          family_id: null,
        }),
      ],
      siblings,
    });

    expect(bytes.byteLength).toBeGreaterThan(1000);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const page = pdf.getPage(0);
    const { width, height } = page.getSize();
    expect(width).toBeCloseTo(841.89, 1);
    expect(height).toBeCloseTo(595.28, 1);
  });
});
