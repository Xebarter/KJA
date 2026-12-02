import { describe, expect, it } from "vitest";
import { buildPerformanceProfile } from "./analyse";
import { classifyPercentage, DEFAULT_SETTINGS } from "./bands";
import { defaultCommentConfig } from "./defaults";
import { generateCommentsForReport } from "./generate";
import { hasStaleIncompleteRemark } from "./persist";
import { SUBJECT_TEACHER_SCALE, academicRecordTeacherComment, subjectTeacherComment } from "./subject-teacher-comments";
import { buildSamplePreview } from "./preview";
import { learnerFirstName } from "./names";
import type { ReportInput } from "./types";
import { containsFirstName, countSentences, countWords, validateComment } from "./validate";

function sampleInput(over: Partial<ReportInput> = {}): ReportInput {
  return {
    reportId: "r1",
    studentId: "s1",
    firstName: "Amina",
    classCode: "P4",
    stream: "A",
    termId: "t1",
    subjects: [
      { subjectId: "math", subjectName: "Mathematics", score: 85, maxScore: 100, percent: 85, status: "assessed", sortOrder: 1 },
      { subjectId: "eng", subjectName: "English", score: 78, maxScore: 100, percent: 78, status: "assessed", sortOrder: 2 },
      { subjectId: "sci", subjectName: "Science", score: 42, maxScore: 100, percent: 42, status: "assessed", sortOrder: 3 },
    ],
    activities: [
      { slot: 1, activityName: "Music", level: "Excellent", score: 88, maxScore: 100, skills: [
        { label: "rhythm", acquired: true },
        { label: "ensemble", acquired: true },
        { label: "notation", acquired: false },
      ] },
      { slot: 2, activityName: "Sports", level: "Good", score: 72, maxScore: 100, skills: [
        { label: "teamwork", acquired: true },
      ] },
      { slot: 3, activityName: null, level: null },
      { slot: 4, activityName: null, level: null },
    ],
    ...over,
  };
}

describe("learnerFirstName", () => {
  it("uses the middle name from Surname Given Names", () => {
    expect(learnerFirstName({ full_name: "Nakato Amina Grace", preferred_name: "Ami" })).toBe("Grace");
  });
  it("uses the middle name from given_names", () => {
    expect(learnerFirstName({ given_names: "Amina Grace" })).toBe("Grace");
  });
  it("falls back to the only given name when there is no middle name", () => {
    expect(learnerFirstName({ full_name: "Nakato Amina" })).toBe("Amina");
  });
});

describe("validators", () => {
  it("counts words and sentences", () => {
    expect(countWords("Very good")).toBe(2);
    expect(countWords("Evidence remains incomplete so further careful review of this report is required.")).toBe(12);
    expect(countSentences("One. Two. Three.")).toBe(3);
  });
  it("requires first name in co-curricular comments", () => {
    const sample =
      "Amina has shown good involvement in co-curricular activities this term and should keep that positive attitude next term.";
    const ok = validateComment(sample, {
      minWords: 12,
      maxWords: 22,
      exactSentences: 1,
      requireFirstName: true,
      firstName: "Amina",
    });
    expect(ok.ok).toBe(true);
    expect(containsFirstName(sample, "Amina")).toBe(true);
    const bad = validateComment(
      "Has shown good involvement in co-curricular activities this term and should keep that positive attitude next term.",
      {
        minWords: 12,
        maxWords: 22,
        exactSentences: 1,
        requireFirstName: true,
        firstName: "Amina",
      },
    );
    expect(bad.ok).toBe(false);
  });
});

describe("bands", () => {
  it("classifies boundaries without treating missing as zero", () => {
    expect(classifyPercentage(80, DEFAULT_SETTINGS.academic_bands)).toBe("excellent");
    expect(classifyPercentage(79.9, DEFAULT_SETTINGS.academic_bands)).toBe("very_good");
    expect(classifyPercentage(null, DEFAULT_SETTINGS.academic_bands)).toBeNull();
  });
});

describe("stale incomplete remarks", () => {
  const staleClassRemark =
    "Academic results for Amina are incomplete this term. Comments will be completed once all subject results are recorded. Regular practice and support will help Amina improve.";
  const staleHeadRemark = "Evidence remains incomplete so further careful review of this report is required.";

  it("flags a class remark written while results were incomplete, once every result is in", () => {
    const input = sampleInput();
    const base = generateCommentsForReport(input, defaultCommentConfig());
    expect(base.profile.academicComplete).toBe(true);
    expect(hasStaleIncompleteRemark({ class_teacher_comment: staleClassRemark, head_comment: null }, base, defaultCommentConfig(), input)).toBe(true);
  });

  it("keeps an incomplete class remark while subject results are still missing", () => {
    const input = sampleInput({
      subjects: [{ subjectId: "math", subjectName: "Mathematics", score: null, maxScore: 100, percent: null, status: "missing", sortOrder: 1 }],
    });
    const base = generateCommentsForReport(input, defaultCommentConfig());
    expect(base.profile.academicComplete).toBe(false);
    expect(hasStaleIncompleteRemark({ class_teacher_comment: staleClassRemark, head_comment: null }, base, defaultCommentConfig(), input)).toBe(false);
  });

  it("flags a headteacher remark that says evidence is incomplete once the report is complete", () => {
    const input = sampleInput();
    const base = generateCommentsForReport(input, defaultCommentConfig());
    expect(base.profile.overallComplete).toBe(true);
    expect(hasStaleIncompleteRemark({ class_teacher_comment: null, head_comment: staleHeadRemark }, base, defaultCommentConfig(), input)).toBe(true);
  });

  it("leaves remarks that do not use incomplete wording alone", () => {
    const input = sampleInput();
    const base = generateCommentsForReport(input, defaultCommentConfig());
    expect(
      hasStaleIncompleteRemark(
        { class_teacher_comment: "Amina has produced strong academic results this term.", head_comment: "Keep it up." },
        base,
        defaultCommentConfig(),
        input,
      ),
    ).toBe(false);
  });
});

describe("analysis", () => {
  it("names strengths only above threshold and weaknesses only at support", () => {
    const profile = buildPerformanceProfile(sampleInput(), DEFAULT_SETTINGS);
    expect(profile.strongestSubjects.map((row) => row.subjectName)).toContain("Mathematics");
    expect(profile.weakestSubjects.map((row) => row.subjectName)).toContain("Science");
    expect(profile.cocurricularComplete).toBe(true);
    expect(profile.academicBand).toBeTruthy();
  });
  it("does not call the class remark incomplete when one subject has no mark yet", () => {
    const input = sampleInput({
      subjects: [
        { subjectId: "math", subjectName: "Mathematics", score: 85, maxScore: 100, percent: 85, status: "assessed", sortOrder: 1 },
        { subjectId: "eng", subjectName: "English", score: 78, maxScore: 100, percent: 78, status: "assessed", sortOrder: 2 },
        { subjectId: "music", subjectName: "Music", score: null, maxScore: 100, percent: null, status: "missing", sortOrder: 3 },
      ],
    });
    const profile = buildPerformanceProfile(input, DEFAULT_SETTINGS);
    expect(profile.academicComplete).toBe(true);
    expect(profile.overallComplete).toBe(false);
    expect(profile.missingSubjectCount).toBe(1);
    expect(profile.warnings).toContain("1 subject without a mark.");

    const result = generateCommentsForReport(input, defaultCommentConfig());
    const classRemark = result.units.find((unit) => unit.commentType === "class_teacher");
    expect(classRemark?.text).toBeTruthy();
    expect(classRemark?.text).not.toMatch(/incomplete|will be completed/i);
  });

  it("still calls the class remark incomplete when no subject has a mark", () => {
    const input = sampleInput({
      subjects: [
        { subjectId: "math", subjectName: "Mathematics", score: null, maxScore: 100, percent: null, status: "missing", sortOrder: 1 },
      ],
    });
    const profile = buildPerformanceProfile(input, DEFAULT_SETTINGS);
    expect(profile.academicComplete).toBe(false);
  });

  it("does not invent co-curricular weakness when empty", () => {
    const profile = buildPerformanceProfile(
      sampleInput({ activities: [1, 2, 3, 4].map((slot) => ({ slot, activityName: null, level: null })) }),
      DEFAULT_SETTINGS,
    );
    expect(profile.cocurricularComplete).toBe(false);
    expect(profile.cocurricularBand).toBeNull();
  });

  it("prefers numeric marks and tracks term skills", () => {
    const profile = buildPerformanceProfile(sampleInput(), DEFAULT_SETTINGS);
    expect(profile.hasAcquiredSkills).toBe(true);
    expect(profile.acquiredSkills).toEqual(expect.arrayContaining(["rhythm", "ensemble", "teamwork"]));
    expect(profile.hasSkillGaps).toBe(true);
    expect(profile.skillFocus).toContain("notation");
    expect(profile.assessedActivities[0]?.percent).toBe(88);
  });
});

describe("generateCommentsForReport", () => {
  const config = defaultCommentConfig();

  it("gives every mark from 1 to 100 the teacher's comment for its range", () => {
    for (let mark = 1; mark <= 100; mark++) {
      const result = generateCommentsForReport(
        sampleInput({
          subjects: [
            {
              subjectId: "math",
              subjectName: "Mathematics",
              score: mark,
              maxScore: 100,
              percent: mark,
              status: "assessed",
              sortOrder: 1,
            },
          ],
          activities: [1, 2, 3, 4].map((slot) => ({ slot, activityName: null, level: null })),
        }),
        config,
      );
      const subject = result.units.find((unit) => unit.commentType === "subject_teacher" && unit.text);
      expect(subject?.text).toBe(subjectTeacherComment(mark));
      expect(countWords(subject!.text!)).toBeGreaterThanOrEqual(1);
      expect(countWords(subject!.text!)).toBeLessThanOrEqual(2);
    }
  });

  it("uses Outstanding, Excellent, Very Good, Good, Quite Good, Fair and Improve", () => {
    const pick = (mark: number) =>
      generateCommentsForReport(
        sampleInput({
          subjects: [{ subjectId: "math", subjectName: "Mathematics", score: mark, maxScore: 100, percent: mark, status: "assessed", sortOrder: 1 }],
          activities: [1, 2, 3, 4].map((slot) => ({ slot, activityName: null, level: null })),
        }),
        defaultCommentConfig(),
      ).units.find((unit) => unit.commentType === "subject_teacher" && unit.text)?.text;
    expect(SUBJECT_TEACHER_SCALE.map((row) => row.phrase)).toEqual([
      "Outstanding",
      "Excellent",
      "Very Good",
      "Good",
      "Quite Good",
      "Fair",
      "Improve",
    ]);
    expect(pick(100)).toBe("Outstanding");
    expect(pick(97)).toBe("Outstanding");
    expect(pick(96)).toBe("Excellent");
    expect(pick(93)).toBe("Excellent");
    expect(pick(92)).toBe("Very Good");
    expect(pick(83)).toBe("Very Good");
    expect(pick(82)).toBe("Good");
    expect(pick(73)).toBe("Good");
    expect(pick(72)).toBe("Quite Good");
    expect(pick(60)).toBe("Quite Good");
    expect(pick(59)).toBe("Fair");
    expect(pick(50)).toBe("Fair");
    expect(pick(49)).toBe("Improve");
    expect(pick(12)).toBe("Improve");
    expect(subjectTeacherComment(92.6)).toBe("Very Good");
    expect(subjectTeacherComment(null)).toBeNull();
    expect(academicRecordTeacherComment(85, "Typed remark", false)).toBe("Very Good");
    expect(academicRecordTeacherComment(null, "Typed remark", false)).toBe("Typed remark");
    expect(academicRecordTeacherComment(85, "Typed remark", true)).toBe("Typed remark");
  });

  it("gives the same teacher's comment when two subjects share the same total", () => {
    const result = generateCommentsForReport(
      sampleInput({
        subjects: [
          { subjectId: "math", subjectName: "Mathematics", score: 85, maxScore: 100, percent: 85, status: "assessed", sortOrder: 1 },
          { subjectId: "eng", subjectName: "English", score: 85, maxScore: 100, percent: 85, status: "assessed", sortOrder: 2 },
          { subjectId: "sci", subjectName: "Science", score: 85, maxScore: 100, percent: 85, status: "assessed", sortOrder: 3 },
        ],
        activities: [1, 2, 3, 4].map((slot) => ({ slot, activityName: null, level: null })),
      }),
      config,
    );
    const subjects = result.units.filter((unit) => unit.commentType === "subject_teacher" && unit.text);
    expect(subjects).toHaveLength(3);
    expect(subjects.map((unit) => unit.text)).toEqual(["Very Good", "Very Good", "Very Good"]);
  });

  it("produces short subject comments and first-name co-curricular", () => {
    const result = generateCommentsForReport(sampleInput(), config);
    const subjects = result.units.filter((unit) => unit.commentType === "subject_teacher" && unit.text);
    expect(subjects.length).toBe(3);
    for (const unit of subjects) {
      expect(countWords(unit.text!)).toBeLessThanOrEqual(2);
      expect(unit.validation.ok).toBe(true);
    }
    const coco = result.units.find((unit) => unit.commentType === "cocurricular" && !unit.activitySlot);
    expect(coco?.text).toBeTruthy();
    expect(containsFirstName(coco!.text!, "Amina")).toBe(true);
    expect(coco!.validation.ok).toBe(true);
    expect(coco!.text).toMatch(/\b(has |excelled|participated)\b/i);
    expect(coco!.text).toMatch(/\b(next term|moving forward|should keep|should continue)\b/i);
    const activityUnits = result.units.filter((unit) => unit.commentType === "cocurricular" && unit.activitySlot);
    expect(activityUnits.length).toBe(2);
    for (const unit of activityUnits) {
      expect(unit.text).toBeTruthy();
      expect(containsFirstName(unit.text!, "Amina")).toBe(true);
      expect(unit.text).toMatch(/\b(has |excelled|participated|needed)\b/i);
      expect(unit.text).toMatch(/\b(next term|moving forward|should keep|should continue|should practise)\b/i);
    }
  });

  it("produces exactly three class-teacher sentences and twelve headteacher words", () => {
    const result = generateCommentsForReport(sampleInput(), config);
    const classUnit = result.units.find((unit) => unit.commentType === "class_teacher");
    const head = result.units.find((unit) => unit.commentType === "headteacher");
    expect(classUnit?.validation.ok).toBe(true);
    expect(countSentences(classUnit!.text!)).toBe(3);
    expect(head?.validation.ok).toBe(true);
    expect(countWords(head!.text!)).toBe(12);
  });

  it("uses gendered wording for a girl in primary class-teacher comments", () => {
    const result = generateCommentsForReport(sampleInput({ sex: "F", firstName: "Amina" }), config);
    const classUnit = result.units.find((unit) => unit.commentType === "class_teacher");
    expect(classUnit?.validation.ok).toBe(true);
    expect(classUnit?.text).toMatch(/\bgirl\b|\bShe\b|\bher\b/);
    expect(classUnit?.text?.toLowerCase()).not.toMatch(/\bboy\b/);
  });

  it("uses gendered wording for a boy in primary class-teacher comments", () => {
    const result = generateCommentsForReport(
      sampleInput({
        sex: "M",
        firstName: "Joel",
        subjects: [
          { subjectId: "math", subjectName: "Mathematics", score: 45, maxScore: 100, percent: 45, status: "assessed", sortOrder: 1 },
          { subjectId: "eng", subjectName: "English", score: 42, maxScore: 100, percent: 42, status: "assessed", sortOrder: 2 },
          { subjectId: "sci", subjectName: "Science", score: 40, maxScore: 100, percent: 40, status: "assessed", sortOrder: 3 },
        ],
      }),
      config,
    );
    const classUnit = result.units.find((unit) => unit.commentType === "class_teacher");
    expect(classUnit?.validation.ok).toBe(true);
    expect(classUnit?.text).toMatch(/\bboy\b|\bHe\b|\bhis\b/);
    expect(classUnit?.text?.toLowerCase()).not.toMatch(/\btheir feet\b/);
  });

  it("still produces three valid sentences when primary sex is unknown", () => {
    const result = generateCommentsForReport(sampleInput({ sex: null, firstName: "Alex" }), config);
    const classUnit = result.units.find((unit) => unit.commentType === "class_teacher");
    expect(classUnit?.validation.ok).toBe(true);
    expect(countSentences(classUnit!.text!)).toBe(3);
    expect(classUnit?.text?.toLowerCase()).not.toMatch(/\bgirl\b|\bboy\b/);
  });

  it("is deterministic for the same input", () => {
    const a = generateCommentsForReport(sampleInput(), config);
    const b = generateCommentsForReport(sampleInput(), config);
    expect(a.units.map((unit) => unit.text)).toEqual(b.units.map((unit) => unit.text));
  });

  it("never selects strong-both when co-curricular is missing", () => {
    const result = generateCommentsForReport(
      sampleInput({
        subjects: [
          { subjectId: "math", subjectName: "Mathematics", score: 90, maxScore: 100, percent: 90, status: "assessed", sortOrder: 1 },
          { subjectId: "eng", subjectName: "English", score: 88, maxScore: 100, percent: 88, status: "assessed", sortOrder: 2 },
        ],
        activities: [1, 2, 3, 4].map((slot) => ({ slot, activityName: null, level: null })),
      }),
      config,
    );
    const head = result.units.find((unit) => unit.commentType === "headteacher");
    expect(head?.text).toBeTruthy();
    expect(head?.text?.toLowerCase()).not.toContain("deserves our warm congratulations");
  });

  it("curates co-curricular comments from the mark, activity, and skills", () => {
    const pastCue = /\b(has |excelled|participated|shown|made |acquired|demonstrated|grown|stood out|needed)\b/i;
    const forwardCue = /\b(next term|moving forward|should keep|should continue|should practise|should join|should take|should aim|should build|should develop|should cooperate|should follow|should sustain|should work|should contribute|should participate|should make)\b/i;

    const result = generateCommentsForReport(sampleInput(), config);
    const coco = result.units.find((unit) => unit.commentType === "cocurricular" && !unit.activitySlot);
    expect(coco?.validation.ok).toBe(true);
    expect(containsFirstName(coco!.text!, "Amina")).toBe(true);
    expect(coco?.text?.toLowerCase()).toMatch(/music|rhythm|ensemble|co-curricular/);
    expect(coco?.text).toMatch(pastCue);
    expect(coco?.text).toMatch(forwardCue);
    expect(coco?.explanation).toMatch(/mark and term skills|composed/i);

    const music = result.units.find((unit) => unit.activitySlot === 1);
    expect(music?.validation.ok).toBe(true);
    expect(containsFirstName(music!.text!, "Amina")).toBe(true);
    expect(music?.text?.toLowerCase()).toContain("music");
    expect(music?.text?.toLowerCase()).toMatch(/rhythm|ensemble/);
    expect(music?.text).toMatch(pastCue);
    expect(music?.text).toMatch(forwardCue);
    expect(music?.explanation).toMatch(/composed|mark and skills/i);

    const sports = result.units.find((unit) => unit.activitySlot === 2);
    expect(sports?.text?.toLowerCase()).toContain("sports");
    expect(sports?.text).toMatch(pastCue);
    expect(sports?.text).toMatch(forwardCue);
    expect(sports?.text).not.toEqual(music?.text);
  });

  it("names skill gaps when the mark is weak", () => {
    const result = generateCommentsForReport(
      sampleInput({
        activities: [
          {
            slot: 1,
            activityName: "Music",
            level: "Needs support",
            score: 35,
            maxScore: 100,
            skills: [
              { label: "rhythm", acquired: false },
              { label: "notation", acquired: false },
            ],
          },
          { slot: 2, activityName: null, level: null },
          { slot: 3, activityName: null, level: null },
          { slot: 4, activityName: null, level: null },
        ],
      }),
      config,
    );
    const music = result.units.find((unit) => unit.activitySlot === 1);
    expect(music?.text).toBeTruthy();
    expect(music?.text?.toLowerCase()).toContain("music");
    expect(music?.text?.toLowerCase()).toMatch(/rhythm|notation/);
  });
});

describe("desk sample", () => {
  it("shows a complete comment for the sample learner", () => {
    const sample = buildSamplePreview(defaultCommentConfig());
    expect(sample.learner).toBe("Amina");
    expect(sample.klass).toContain("Primary Four");
    expect(sample.sections.map((section) => section.id)).toEqual(["subject_teacher", "cocurricular", "class_teacher", "headteacher"]);
    const failed = sample.sections.flatMap((section) => section.lines.filter((line) => line.tone === "bad").map((line) => `${section.id}: ${line.text}`));
    expect(failed).toEqual([]);
  });
});
