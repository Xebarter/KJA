import { describe, expect, it } from "vitest";
import { buildPerformanceProfile } from "./analyse";
import { defaultCommentConfig } from "./defaults";
import { generateCommentsForReport } from "./generate";
import {
  applyGrokToGenerationResult,
  buildLearnerPromptPayload,
  generateGrokCommentsBatch,
  GROK_ENGINE_VERSION,
  isGrokUnit,
  parseGrokBatchResponse,
  resolveReportRemarks,
  sanitizeGrokComment,
} from "./grok";
import type { ReportInput } from "./types";

function samplePrimaryInput(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    reportId: "rep-primary-1",
    studentId: "stu-1",
    firstName: "Amina",
    sex: "F",
    classCode: "P5",
    stream: "A",
    termId: "term-1",
    conduct: "Excellent",
    clubs: ["Chess", "Debate"],
    subjects: [
      { subjectId: "sub-1", subjectName: "Mathematics", score: 88, maxScore: 100, percent: 88, status: "assessed", sortOrder: 1 },
      { subjectId: "sub-2", subjectName: "English", score: 82, maxScore: 100, percent: 82, status: "assessed", sortOrder: 2 },
      { subjectId: "sub-3", subjectName: "Science", score: 54, maxScore: 100, percent: 54, status: "assessed", sortOrder: 3 },
    ],
    activities: [],
    ...overrides,
  };
}

describe("Grok AI comment engine", () => {
  it("builds a structured prompt payload with academics, discipline, and clubs", () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput();
    const profile = buildPerformanceProfile(input, config.settings);
    const payload = buildLearnerPromptPayload({ input, profile });

    expect(payload.reportId).toBe("rep-primary-1");
    expect(payload.firstName).toBe("Amina");
    expect(payload.pronouns).toBe("she/her");
    expect(payload.conduct).toBe("Excellent");
    expect(payload.clubs).toEqual(["Chess", "Debate"]);
    expect("strongestSubjects" in payload && payload.strongestSubjects).toContain("Mathematics");
    expect("focusSubjects" in payload && payload.focusSubjects).toContain("Science");
  });

  it("builds a nursery prompt payload with developmental domains, conduct, and clubs", () => {
    const config = defaultCommentConfig();
    const input: ReportInput = {
      reportId: "rep-nursery-1",
      studentId: "stu-2",
      firstName: "Liam",
      sex: "M",
      classCode: "C3",
      stream: "",
      termId: "term-1",
      conduct: "Good",
      clubs: ["Music"],
      nursery: true,
      subjects: [],
      activities: [],
      skillLines: [
        {
          skill_id: "sk-1",
          domain_id: "dom-1",
          domain_name: "Literacy",
          skill_description: "Identifies letter sounds",
          progress_code: "E",
          progress_label: "Exceeding",
        },
        {
          skill_id: "sk-2",
          domain_id: "dom-2",
          domain_name: "Numeracy",
          skill_description: "Counts up to twenty",
          progress_code: "D",
          progress_label: "Developing",
        },
      ],
    };
    const profile = buildPerformanceProfile({ ...input, subjects: [], activities: [] }, config.settings);
    const payload = buildLearnerPromptPayload({ input, profile });

    expect(payload.section).toBe("Nursery");
    expect(payload.pronouns).toBe("he/him");
    expect(payload.conduct).toBe("Good");
    expect(payload.clubs).toEqual(["Music"]);
    expect("developmentalProgress" in payload && payload.developmentalProgress).toHaveLength(2);
  });

  it("sanitizes and parses strict JSON batch responses", () => {
    const raw = JSON.stringify({
      comments: [
        {
          reportId: "rep-primary-1",
          classTeacher: "\"Amina worked very hard this term, especially in Mathematics and English. She is polite and well-behaved in class, and she also enjoyed taking part in Chess and Debate clubs\"",
          principal: "Well done Amina on a strong term. Keep up this great spirit next term",
        },
      ],
    });
    const map = parseGrokBatchResponse(raw);
    const pair = map.get("rep-primary-1");
    expect(pair?.classTeacher).toMatch(/^Amina worked very hard/);
    expect(pair?.classTeacher).toMatch(/\.$/);
    expect(pair?.principal).toBe("Well done Amina on a strong term. Keep up this great spirit next term.");
  });

  it("rejects overly short comments and a single sentence that cannot be trimmed", () => {
    expect(sanitizeGrokComment("Good.", { minWords: 10, maxWords: 75, maxChars: 420 })).toBeNull();
    expect(sanitizeGrokComment("word ".repeat(90), { minWords: 10, maxWords: 75, maxChars: 420 })).toBeNull();
  });

  it("trims an over-long comment to the last full sentence that fits", () => {
    const first = "Well done Amina for a strong and steady term.";
    const second = "She should keep reading widely and ask for help whenever a new topic still feels difficult in class.";
    expect(sanitizeGrokComment(`${first} ${second}`, { minWords: 5, maxWords: 12, maxChars: 220 })).toBe(first);
  });

  it("reports offline when the API key is missing or every request fails", async () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput();
    const profile = buildPerformanceProfile(input, config.settings);

    const noKey = await generateGrokCommentsBatch([{ input, profile }], { apiKey: null });
    expect(noKey.offline).toBe(true);
    expect(noKey.comments.size).toBe(0);

    const failingFetch: typeof fetch = async () => new Response("rate limited", { status: 429 });
    const failed = await generateGrokCommentsBatch([{ input, profile }], { apiKey: "test-key", fetchImpl: failingFetch });
    expect(failed.offline).toBe(true);
    expect(failed.comments.size).toBe(0);
  });

  it("stays online when a failed request is followed by a successful one", async () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput();
    const profile = buildPerformanceProfile(input, config.settings);
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("unavailable", { status: 500 });
      return new Response(
        JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                comments: [{
                  reportId: input.reportId,
                  classTeacher: "Amina did well in Mathematics and English this term and Science still needs steady practice.",
                  principal: "Well done Amina for a promising term overall.",
                }],
              }),
            },
          }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await generateGrokCommentsBatch([{ input, profile }], { apiKey: "test-key", fetchImpl });
    expect(calls).toBe(2);
    expect(result.offline).toBe(false);
    expect(result.comments.get(input.reportId)?.principal).toBe("Well done Amina for a promising term overall.");
  });

  it("asks again for a learner omitted from the first reply, one at a time on the last pass", async () => {
    const config = defaultCommentConfig();
    const first = samplePrimaryInput();
    const second = samplePrimaryInput({ reportId: "rep-primary-2", firstName: "Ben", sex: "M" });
    const profile = buildPerformanceProfile(first, config.settings);
    const sizes: number[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      const payload = JSON.parse(request.messages[1].content) as { learners: { reportId: string }[] };
      const ids = payload.learners.map((row) => row.reportId);
      sizes.push(ids.length);
      const comments = ids.length === 1
        ? ids.map((reportId) => ({
          reportId,
          classTeacher: "Amina did well in Mathematics and English this term and Science still needs steady practice.",
          principal: "Well done Amina for a promising term overall.",
        }))
        : [];
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ comments }) } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const result = await generateGrokCommentsBatch(
      [{ input: first, profile }, { input: second, profile }],
      { apiKey: "test-key", fetchImpl },
    );
    expect(sizes.slice(0, 2)).toEqual([2, 2]);
    expect(sizes.slice(2)).toEqual([1, 1]);
    expect(result.offline).toBe(false);
    expect(result.comments.get(first.reportId)?.classTeacher).toMatch(/Mathematics/);
    expect(result.comments.get(second.reportId)?.principal).toMatch(/promising term/);
  });

  it("drops template class and principal remarks when Grok is online but did not answer", () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput();
    const base = generateCommentsForReport(input, config);
    const templateClass = base.units.find((unit) => unit.commentType === "class_teacher")?.text;

    const onlineMiss = resolveReportRemarks(base, undefined, false);
    expect(onlineMiss.units.find((unit) => unit.commentType === "class_teacher")?.text).toBeNull();
    expect(onlineMiss.units.find((unit) => unit.commentType === "headteacher")?.text).toBeNull();
    expect(onlineMiss.units.find((unit) => unit.commentType === "class_teacher")?.status).toBe("failed");

    const offline = resolveReportRemarks(base, undefined, true);
    expect(offline.units.find((unit) => unit.commentType === "class_teacher")?.text).toBe(templateClass);
  });

  it("falls back to the template for a learner Grok skipped, but keeps the AI text for one it answered", () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput();
    const base = generateCommentsForReport(input, config);
    const templateClass = base.units.find((unit) => unit.commentType === "class_teacher")?.text;
    const templateHead = base.units.find((unit) => unit.commentType === "headteacher")?.text;
    expect(templateClass).toBeTruthy();

    // Grok answered other learners (online) but nothing came back for this one.
    const skipped = resolveReportRemarks(base, undefined, false, { templateRemarks: true });
    expect(skipped.units.find((unit) => unit.commentType === "class_teacher")?.text).toBe(templateClass);
    expect(skipped.units.find((unit) => unit.commentType === "headteacher")?.text).toBe(templateHead);

    // Only the principal remark came back: the class remark is the template, the principal remark is AI.
    const principalOnly = resolveReportRemarks(
      base,
      { classTeacher: null, principal: "Well done Amina for a promising term overall." },
      false,
      { templateRemarks: true },
    );
    expect(principalOnly.units.find((unit) => unit.commentType === "class_teacher")?.text).toBe(templateClass);
    const principal = principalOnly.units.find((unit) => unit.commentType === "headteacher");
    expect(principal?.text).toBe("Well done Amina for a promising term overall.");
    expect(isGrokUnit(principal)).toBe(true);
  });

  it("keeps co-curricular comments AI-only even when remarks fall back to the template", () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput({
      activities: [{ slot: 1, activityName: "Music", level: null, score: 82, maxScore: 100, skills: [] }],
    });
    const base = generateCommentsForReport(input, config);
    const resolved = resolveReportRemarks(base, undefined, false, { templateRemarks: true });
    for (const unit of resolved.units.filter((row) => row.commentType === "cocurricular")) {
      expect(unit.text).toBeNull();
    }
  });

  it("shortens an over-long remark from Grok instead of dropping it", () => {
    const longRemark = Array.from({ length: 8 }, (_, index) =>
      `Amina made steady progress in area number ${index} of her class work and should keep it up with daily practice at home.`,
    ).join(" ");
    const pair = parseGrokBatchResponse(JSON.stringify({
      comments: [{ reportId: "rep-long", classTeacher: longRemark, principal: "Well done Amina on a strong term overall." }],
    })).get("rep-long");
    expect(pair?.classTeacher).toBeTruthy();
    expect(pair?.classTeacher?.split(/\s+/).length).toBeLessThanOrEqual(75);
    expect(pair?.classTeacher?.length).toBeLessThanOrEqual(420);
  });

  it("merges Grok comments into a deterministic result while keeping subject remarks", async () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput();
    const base = generateCommentsForReport(input, config);

    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  comments: [
                    {
                      reportId: input.reportId,
                      classTeacher: "Amina did well in Mathematics and English this term, though Science needs more practice. She showed excellent discipline and also enjoyed Chess and Debate clubs.",
                      principal: "Well done Amina for a promising term. Keep working steadily next term.",
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const grokMap = await generateGrokCommentsBatch([{ input, profile: base.profile }], {
      apiKey: "test-key",
      fetchImpl: mockFetch,
    });
    expect(grokMap.offline).toBe(false);
    const merged = applyGrokToGenerationResult(base, grokMap.comments.get(input.reportId));

    expect(merged.engineVersion).toBe(GROK_ENGINE_VERSION);
    expect(merged.units.find((u) => u.commentType === "class_teacher")?.text).toContain("Chess and Debate");
    expect(merged.units.find((u) => u.commentType === "headteacher")?.text).toContain("Well done Amina");
    // Deterministic 2-word subject comments stay intact
    expect(merged.units.filter((u) => u.commentType === "subject_teacher")).toHaveLength(3);
  });

  describe("co-curricular comments", () => {
    const activities = [
      { slot: 1, activityName: "Music", level: null, score: 82, maxScore: 100, skills: [{ label: "Rhythm", acquired: true }, { label: "Pitch", acquired: false }] },
      { slot: 2, activityName: "Art and Design", level: null, score: null, maxScore: null, skills: [] },
    ];
    const reply = {
      reportId: "rep-primary-1",
      classTeacher: "Amina did well in Mathematics and English this term, though Science needs more practice.",
      principal: "Well done Amina for a promising term overall.",
      cocurricular: "Amina took part with real enthusiasm in Music and Art this term, and keeps growing in confidence.",
      activities: [
        { slot: 1, comment: "Amina showed steady rhythm in Music this term and should keep practising her pitch next term." },
        { slot: 2, comment: "Amina joined every Art and Design session willingly this term and should keep trying new techniques next term." },
      ],
    };

    it("sends each named activity with its percent and skills", () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const payload = buildLearnerPromptPayload({ input, profile: buildPerformanceProfile(input, config.settings) });
      expect("activities" in payload && payload.activities).toEqual([
        { slot: 1, name: "Music", percent: 82, level: null, acquiredSkills: ["Rhythm"], missingSkills: ["Pitch"] },
        { slot: 2, name: "Art and Design", percent: null, level: null, acquiredSkills: [], missingSkills: [] },
      ]);
    });

    it("parses the activity and summary comments", () => {
      const pair = parseGrokBatchResponse(JSON.stringify({ comments: [reply] })).get("rep-primary-1");
      expect(pair?.cocurricular).toMatch(/Music and Art/);
      expect(pair?.activities?.[1]).toMatch(/steady rhythm/);
      expect(pair?.activities?.[2]).toMatch(/Art and Design/);
    });

    it("replaces template activity and summary comments with AI text when Grok answered", () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const base = generateCommentsForReport(input, config);
      const pair = parseGrokBatchResponse(JSON.stringify({ comments: [reply] })).get("rep-primary-1");
      const resolved = resolveReportRemarks(base, pair, false);
      const slot1 = resolved.units.find((unit) => unit.commentType === "cocurricular" && unit.activitySlot === 1);
      const slot2 = resolved.units.find((unit) => unit.commentType === "cocurricular" && unit.activitySlot === 2);
      const summary = resolved.units.find((unit) => unit.commentType === "cocurricular" && !unit.activitySlot);
      expect(slot1?.text).toMatch(/steady rhythm/);
      expect(slot2?.text).toMatch(/Art and Design/);
      expect(summary?.text).toMatch(/Music and Art/);
      expect([slot1, slot2, summary].every((unit) => isGrokUnit(unit))).toBe(true);
    });

    it("never falls back to template co-curricular text while Grok is online", () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const base = generateCommentsForReport(input, config);
      const online = resolveReportRemarks(base, undefined, false);
      for (const unit of online.units.filter((row) => row.commentType === "cocurricular")) {
        expect(unit.text).toBeNull();
        expect(unit.status).toBe("failed");
      }
      const offline = resolveReportRemarks(base, undefined, true);
      expect(offline.units.find((unit) => unit.commentType === "cocurricular" && unit.activitySlot === 1)?.text).toBeTruthy();
    });

    it("asks again when a reply leaves an activity out", async () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const profile = buildPerformanceProfile(input, config.settings);
      let calls = 0;
      const fetchImpl: typeof fetch = async () => {
        calls += 1;
        const partial = calls === 1 ? { ...reply, activities: [reply.activities[0]] } : reply;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify({ comments: [partial] }) } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };
      const result = await generateGrokCommentsBatch([{ input, profile }], { apiKey: "test-key", fetchImpl });
      expect(calls).toBe(2);
      expect(Object.keys(result.comments.get(input.reportId)?.activities || {})).toEqual(["1", "2"]);
    });

    it("retries a whole class in batches, not one learner at a time, when only activity sentences are missing", async () => {
      const config = defaultCommentConfig();
      const learners = Array.from({ length: 12 }, (_, index) =>
        samplePrimaryInput({ reportId: `rep-${index}`, firstName: `Pupil${index}`, activities }),
      );
      const requests: number[] = [];
      const fetchImpl: typeof fetch = async (_url, init) => {
        const request = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
        const payload = JSON.parse(request.messages[1].content) as { learners: { reportId: string }[] };
        requests.push(payload.learners.length);
        const comments = payload.learners.map((row) => ({
          reportId: row.reportId,
          classTeacher: "Amina did well in Mathematics and English this term, though Science needs more practice.",
          principal: "Well done Amina for a promising term overall.",
          // The first reply leaves out every activity sentence; the retry supplies them.
          cocurricular: requests.length > 2 ? reply.cocurricular : "",
          activities: requests.length > 2 ? reply.activities : [],
        }));
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify({ comments }) } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };
      const items = learners.map((input) => ({ input, profile: buildPerformanceProfile(input, config.settings) }));
      const result = await generateGrokCommentsBatch(items, { apiKey: "test-key", fetchImpl });
      // 12 learners in batches of 6: two requests first, then two again for the activity sentences.
      expect(requests).toEqual([6, 6, 6, 6]);
      expect(result.offline).toBe(false);
      expect(result.comments.get("rep-11")?.activities?.[1]).toMatch(/steady rhythm/);
    });

    it("never starts a request once the run's time budget is spent", async () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const profile = buildPerformanceProfile(input, config.settings);
      let calls = 0;
      const fetchImpl: typeof fetch = async () => {
        calls += 1;
        return new Response("{}", { status: 200 });
      };
      const result = await generateGrokCommentsBatch([{ input, profile }], { apiKey: "test-key", fetchImpl, budgetMs: 500 });
      expect(calls).toBe(0);
      expect(result.offline).toBe(true);
    });

    it("asks the mini model for low reasoning effort and falls back if the API refuses it", async () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const profile = buildPerformanceProfile(input, config.settings);
      const bodies: Record<string, unknown>[] = [];
      const fetchImpl: typeof fetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        bodies.push(body);
        if (body.reasoning_effort) return new Response("unsupported parameter: reasoning_effort", { status: 400 });
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify({ comments: [reply] }) } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };
      const result = await generateGrokCommentsBatch([{ input, profile }], { apiKey: "test-key", fetchImpl });
      expect(bodies[0].reasoning_effort).toBe("low");
      expect(bodies[1].reasoning_effort).toBeUndefined();
      expect(result.offline).toBe(false);
      expect(result.comments.get(input.reportId)?.activities?.[1]).toMatch(/steady rhythm/);
    });

    it("can ask for the co-curricular comments only", async () => {
      const config = defaultCommentConfig();
      const input = samplePrimaryInput({ activities });
      const profile = buildPerformanceProfile(input, config.settings);
      const bodies: string[] = [];
      const fetchImpl: typeof fetch = async (_url, init) => {
        bodies.push(String(init?.body));
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ comments: [{ ...reply, classTeacher: "", principal: "" }] }) } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };
      const result = await generateGrokCommentsBatch([{ input, profile, scope: "activities" }], { apiKey: "test-key", fetchImpl });
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toContain('\\"only\\":\\"cocurricular\\"');
      expect(result.offline).toBe(false);
      expect(result.comments.get(input.reportId)?.activities?.[1]).toMatch(/steady rhythm/);
    });
  });

  it("adds the next-class promotion to the payload only on Term 3", () => {
    const config = defaultCommentConfig();
    const termTwo = samplePrimaryInput();
    const termThree = samplePrimaryInput({
      termNumber: 3,
      promotion: { fromClass: "P5", fromClassName: "Primary Five", toClass: "P6", toClassName: "Primary Six", graduating: false },
    });

    const profileTwo = buildPerformanceProfile(termTwo, config.settings);
    const payloadTwo = buildLearnerPromptPayload({ input: termTwo, profile: profileTwo });
    expect("promotion" in payloadTwo ? payloadTwo.promotion : undefined).toBeUndefined();

    const profileThree = buildPerformanceProfile(termThree, config.settings);
    const payloadThree = buildLearnerPromptPayload({ input: termThree, profile: profileThree });
    expect("promotion" in payloadThree && payloadThree.promotion).toEqual({
      fromClass: "Primary Five",
      toClass: "P6",
      toClassName: "Primary Six",
      graduating: false,
    });
  });

  it("passes the graduating flag for Primary Seven on Term 3", () => {
    const config = defaultCommentConfig();
    const input = samplePrimaryInput({
      classCode: "P7",
      termNumber: 3,
      promotion: { fromClass: "P7", fromClassName: "Primary Seven", toClass: null, toClassName: null, graduating: true },
    });
    const profile = buildPerformanceProfile(input, config.settings);
    const payload = buildLearnerPromptPayload({ input, profile });
    expect("promotion" in payload && payload.promotion).toMatchObject({ graduating: true, fromClass: "Primary Seven" });
  });
});
