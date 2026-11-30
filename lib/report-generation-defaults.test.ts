import { describe, expect, it } from "vitest";
import type { ReportSitting } from "@/lib/academics-reports";
import {
  applyDefaultToSittings,
  matchesSavedDefault,
  parseDefaultSets,
  type ReportGenerationDefault,
} from "@/lib/report-generation-defaults";

const bot: ReportSitting = {
  key: "bot|beginning of term",
  label: "Beginning of Term",
  kind: "bot",
  kindLabel: "Beginning of term",
  share: 20,
  papers: 4,
};

const mid: ReportSitting = {
  key: "midterm|midterm exam",
  label: "Midterm Exam",
  kind: "midterm",
  kindLabel: "Midterm",
  share: 30,
  papers: 4,
};

const end: ReportSitting = {
  key: "endterm|end of term",
  label: "End of Term",
  kind: "endterm",
  kindLabel: "End of term",
  share: 50,
  papers: 4,
};

const quiz: ReportSitting = {
  key: "test|weekly quiz",
  label: "Weekly Quiz",
  kind: "test",
  kindLabel: "Test",
  share: 10,
  papers: 2,
};

const saved: ReportGenerationDefault = {
  campus: "Kitante",
  reportTitle: "End of Term II Report",
  sets: [
    { key: end.key, share: 60 },
    { key: mid.key, share: 40 },
    { key: bot.key, share: 0 },
  ],
};

describe("report generation defaults", () => {
  it("reorders, picks, and applies shares when all default sittings match", () => {
    const applied = applyDefaultToSittings([bot, mid, end], saved);
    expect(applied.applied).toBe(true);
    expect(applied.order).toEqual([end.key, mid.key, bot.key]);
    expect([...applied.picked]).toEqual([end.key, mid.key, bot.key]);
    expect(applied.shares).toEqual({
      [end.key]: "60",
      [mid.key]: "40",
      [bot.key]: "0",
    });
  });

  it("leaves extra class sittings unchecked at the end and skips missing default sittings", () => {
    const applied = applyDefaultToSittings([quiz, mid, end], saved);
    expect(applied.applied).toBe(true);
    expect(applied.order).toEqual([end.key, mid.key, quiz.key]);
    expect([...applied.picked]).toEqual([end.key, mid.key]);
    expect(applied.shares[end.key]).toBe("60");
    expect(applied.shares[mid.key]).toBe("40");
    expect(applied.shares[quiz.key]).toBe("10");
  });

  it("falls back to class defaults when no saved sitting matches or no default exists", () => {
    const noMatch = applyDefaultToSittings([quiz], saved);
    expect(noMatch.applied).toBe(false);
    expect(noMatch.order).toEqual([quiz.key]);
    expect([...noMatch.picked]).toEqual([quiz.key]);
    expect(noMatch.shares[quiz.key]).toBe("10");

    const noDefault = applyDefaultToSittings([bot, mid], null);
    expect(noDefault.applied).toBe(false);
    expect(noDefault.order).toEqual([bot.key, mid.key]);
    expect([...noDefault.picked]).toEqual([bot.key, mid.key]);
  });

  it("detects when current dialog values match or diverge from the saved default", () => {
    expect(
      matchesSavedDefault(
        {
          title: "End of Term II Report",
          chosen: [
            { key: end.key, share: 60 },
            { key: mid.key, share: 40 },
            { key: bot.key, share: 0 },
          ],
        },
        [bot, mid, end],
        saved,
      ),
    ).toBe(true);

    expect(
      matchesSavedDefault(
        {
          title: "Different Title",
          chosen: [
            { key: end.key, share: 60 },
            { key: mid.key, share: 40 },
            { key: bot.key, share: 0 },
          ],
        },
        [bot, mid, end],
        saved,
      ),
    ).toBe(false);

    expect(
      matchesSavedDefault(
        {
          title: "End of Term II Report",
          chosen: [
            { key: mid.key, share: 40 },
            { key: end.key, share: 60 },
            { key: bot.key, share: 0 },
          ],
        },
        [bot, mid, end],
        saved,
      ),
    ).toBe(false);
  });

  it("parses and sanitises stored jsonb sets", () => {
    expect(
      parseDefaultSets([
        { key: "midterm|mid", share: 30.04 },
        { key: "midterm|mid", share: 70 },
        { key: "", share: 10 },
        { key: "bad", share: -5 },
        { key: "endterm|end", share: 70 },
      ]),
    ).toEqual([
      { key: "midterm|mid", share: 30 },
      { key: "endterm|end", share: 70 },
    ]);
  });
});
