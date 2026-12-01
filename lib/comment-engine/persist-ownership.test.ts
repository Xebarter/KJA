import { describe, expect, it } from "vitest";
import { activityCommentReplaceable, engineOwnsRemark } from "./persist";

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
