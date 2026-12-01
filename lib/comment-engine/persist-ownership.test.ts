import { describe, expect, it } from "vitest";
import { activityCommentReplaceable, cardRemarksBlank, commentFailureNote, engineOwnsRemark } from "./persist";

describe("engineOwnsRemark", () => {
  it("owns blank remarks", () => {
    expect(engineOwnsRemark(null, "old ai", "template")).toBe(true);
    expect(engineOwnsRemark("   ", null, null)).toBe(true);
  });

  it("owns the last AI text so it can be rewritten", () => {
    expect(engineOwnsRemark("Amina works hard.", "Amina works hard.", "Template text.")).toBe(true);
  });

  it("owns legacy template text from before AI was wired in", () => {
    expect(engineOwnsRemark("Template text.", null, "Template text.")).toBe(true);
  });

  it("never owns a manually typed or uploaded remark", () => {
    expect(engineOwnsRemark("Typed by the class teacher.", "Old AI text.", "Template text.")).toBe(false);
    expect(engineOwnsRemark("Typed by the class teacher.", null, null)).toBe(false);
  });
});

describe("activityCommentReplaceable", () => {
  it("fills a blank co-curricular row", () => {
    expect(activityCommentReplaceable("", null, "Template.", true)).toBe(true);
    expect(activityCommentReplaceable("   ", null, null, false)).toBe(true);
  });

  it("replaces the composed sentence with the first AI sentence", () => {
    expect(activityCommentReplaceable("Amina has excelled in Music this term.", null, "A different template.", true)).toBe(true);
  });

  it("keeps a comment edited after an AI sentence was stored", () => {
    expect(activityCommentReplaceable("Typed by the teacher.", "Amina showed rhythm in Music this term.", "Template.", true)).toBe(false);
  });

  it("does not wipe an existing sentence when Grok returned nothing", () => {
    expect(activityCommentReplaceable("Amina has excelled in Music this term.", null, "Template.", false)).toBe(false);
  });
});

describe("cardRemarksBlank", () => {
  it("treats a card with no class, principal or co-curricular remark as blank", () => {
    expect(cardRemarksBlank({ class_teacher_comment: null, head_comment: "  ", cocurricular_comment: "" })).toBe(true);
  });

  it("is not blank once any card-level remark exists", () => {
    expect(cardRemarksBlank({ class_teacher_comment: "Well done.", head_comment: null, cocurricular_comment: null })).toBe(false);
    expect(cardRemarksBlank({ class_teacher_comment: null, head_comment: "Keep going.", cocurricular_comment: null })).toBe(false);
    expect(cardRemarksBlank({ class_teacher_comment: null, head_comment: null, cocurricular_comment: "Great in Music." })).toBe(false);
  });

  it("only looks at the class and principal remarks for nursery cards", () => {
    expect(cardRemarksBlank({ class_teacher_comment: null, head_comment: null, cocurricular_comment: "ignored" }, true)).toBe(true);
    expect(cardRemarksBlank({ class_teacher_comment: "Well done.", head_comment: null }, true)).toBe(false);
  });
});

describe("commentFailureNote", () => {
  it("is silent when every card was handled", () => {
    expect(commentFailureNote({ failed: 0, errors: [] })).toBeNull();
  });

  it("names the number of cards and how to retry", () => {
    const note = commentFailureNote({ failed: 3, errors: [{ reportId: "r1", messages: ["Grok did not return a co-curricular comment."] }] });
    expect(note).toContain("3 report cards still need a comment review");
    expect(note).toContain("Grok did not return a co-curricular comment");
    expect(note).toContain("Run Generate comments again to retry them.");
  });

  it("uses the singular for one card", () => {
    expect(commentFailureNote({ failed: 1, errors: [] })).toBe("1 report card still needs a comment review. Run Generate comments again to retry it.");
  });
});
