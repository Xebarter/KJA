import type {
  GeneratedUnit,
  GenerationResult,
  LearnerPromotion,
  NurserySkillLineInput,
  PerformanceProfile,
  ReportInput,
} from "./types";
import { subjectPercent } from "./bands";
import { countSentences, countWords, splitSentences } from "./validate";

export const GROK_ENGINE_VERSION = "grok-1.0";
/** Every unit written by Grok starts its explanation with this text (see isGrokUnit). */
export const GROK_EXPLANATION_PREFIX = "Generated with Grok AI";

const DEFAULT_GROK_URL = "https://api.x.ai/v1/chat/completions";
const DEFAULT_GROK_MODEL = "grok-3-mini";
const BATCH_SIZE = 6;
const CONCURRENCY = 3;
/** One request. Replies carry activity and summary sentences too, so allow longer than the old 25 seconds. */
const REQUEST_TIMEOUT_MS = 45_000;
/**
 * Total time for one generation run, across all batches and retries. The report pages allow 300 seconds
 * (maxDuration), so this leaves room for preparing the cards and saving the comments afterwards.
 */
const RUN_BUDGET_MS = 240_000;
/** First request, then two retries. The last retry asks for one learner at a time (remarks only). */
const MAX_ATTEMPTS = 3;

export type GrokCommentPair = {
  classTeacher: string | null;
  principal: string | null;
  /** Overall co-curricular comment for the report card (primary learners with activities). */
  cocurricular?: string | null;
  /** One comment per co-curricular activity row, keyed by activity slot. */
  activities?: Record<number, string>;
};

export type GrokLearnerRequest = {
  input: ReportInput;
  profile: PerformanceProfile;
  /** "activities" asks only for the co-curricular comments (the card's other remarks are kept). */
  scope?: "full" | "activities";
};

export type GrokActivityTarget = {
  slot: number;
  name: string;
  percent: number | null;
  level: string | null;
  acquiredSkills: string[];
  missingSkills: string[];
};

/** The named co-curricular activities that need an AI comment. Nursery learners have none. */
export function grokActivityTargets(input: ReportInput): GrokActivityTarget[] {
  if (input.nursery) return [];
  const targets: GrokActivityTarget[] = [];
  for (const activity of input.activities || []) {
    const name = activity.activityName?.trim();
    if (!name || !Number.isInteger(activity.slot) || activity.slot < 1) continue;
    const percent = subjectPercent(activity.score ?? null, activity.maxScore ?? null);
    const skills = activity.skills || [];
    targets.push({
      slot: activity.slot,
      name,
      percent: percent == null ? null : Math.round(percent),
      level: activity.level || null,
      acquiredSkills: skills.filter((skill) => skill.acquired).map((skill) => skill.label.trim()).filter(Boolean).slice(0, 6),
      missingSkills: skills.filter((skill) => !skill.acquired).map((skill) => skill.label.trim()).filter(Boolean).slice(0, 4),
    });
  }
  return targets;
}

export function isGrokUnit(unit: GeneratedUnit | null | undefined) {
  return Boolean(unit?.explanation?.startsWith(GROK_EXPLANATION_PREFIX));
}

export type GrokBatchResult = {
  comments: Map<string, GrokCommentPair>;
  /** True only when no API key is set, or every request failed before Grok could answer. */
  offline: boolean;
};

export function grokApiKey(): string | null {
  const key = (process.env.XAI_API_KEY || process.env.GROK_API_KEY || "").trim();
  return key || null;
}

export function grokModel(): string {
  return (process.env.XAI_MODEL || DEFAULT_GROK_MODEL).trim() || DEFAULT_GROK_MODEL;
}

function grokEndpoint(): string {
  return (process.env.XAI_API_URL || DEFAULT_GROK_URL).trim() || DEFAULT_GROK_URL;
}

function pronounsFor(sex: string | null | undefined): string {
  const code = (sex || "").trim().toUpperCase();
  if (code === "F" || code === "FEMALE" || code === "GIRL") return "she/her";
  if (code === "M" || code === "MALE" || code === "BOY") return "he/him";
  return "use first name (gender not specified, do not guess he or she)";
}

function summarizeNurserySkills(skillLines: NurserySkillLineInput[]) {
  const byDomain = new Map<string, { strong: string[]; developing: string[]; other: string[] }>();
  for (const row of skillLines) {
    const domain = (row.domain_name || "Learning").trim();
    const desc = (row.skill_description || "").trim();
    const rating = (row.progress_label || row.progress_code || "").trim();
    if (!desc || !rating) continue;
    const bucket = byDomain.get(domain) || { strong: [], developing: [], other: [] };
    const lower = rating.toLowerCase();
    if (/exceed|master|outstand|very good|secure|consisten|independen|a\b|e\b|s\b/i.test(lower)) {
      bucket.strong.push(`${desc} (${rating})`);
    } else if (/begin|emerg|develop|support|help|need|d\b|b\b/i.test(lower)) {
      bucket.developing.push(`${desc} (${rating})`);
    } else {
      bucket.other.push(`${desc} (${rating})`);
    }
    byDomain.set(domain, bucket);
  }
  return [...byDomain.entries()].slice(0, 6).map(([domain, bucket]) => ({
    domain,
    strong: bucket.strong.slice(0, 3),
    developing: bucket.developing.slice(0, 2),
    other: bucket.strong.length || bucket.developing.length ? [] : bucket.other.slice(0, 2),
  }));
}

/** Term 3 next-class info for the prompt. Omitted (undefined) on Terms 1 and 2. */
function promotionPayload(promotion: LearnerPromotion | null | undefined) {
  if (!promotion) return undefined;
  return {
    fromClass: promotion.fromClassName || promotion.fromClass,
    toClass: promotion.toClass,
    toClassName: promotion.toClassName,
    graduating: promotion.graduating,
  };
}

export function buildLearnerPromptPayload(item: GrokLearnerRequest) {
  const { input, profile } = item;
  const clubs = (input.clubs || []).map((c) => c.trim()).filter(Boolean).slice(0, 8);
  const conduct = input.conduct?.trim() || null;
  const promotion = promotionPayload(input.promotion);

  if (input.nursery) {
    return {
      reportId: input.reportId,
      firstName: input.firstName.trim(),
      pronouns: pronounsFor(input.sex),
      section: "Nursery",
      classCode: input.classCode,
      conduct,
      clubs,
      developmentalProgress: summarizeNurserySkills(input.skillLines || []),
      promotion,
    };
  }

  if (item.scope === "activities") {
    return {
      reportId: input.reportId,
      firstName: input.firstName.trim(),
      pronouns: pronounsFor(input.sex),
      activities: grokActivityTargets(input),
      only: "cocurricular",
    };
  }

  return {
    reportId: input.reportId,
    firstName: input.firstName.trim(),
    pronouns: pronounsFor(input.sex),
    section: "Primary",
    classCode: input.classCode,
    overallPercent: profile.overallPercent == null ? null : Math.round(profile.overallPercent),
    academicBand: profile.academicBand,
    subjects: input.subjects
      .filter((s) => s.status === "assessed" && s.percent != null)
      .map((s) => ({
        name: s.subjectName,
        percent: Math.round(s.percent!),
      })),
    strongestSubjects: profile.strongestSubjects.map((s) => s.subjectName),
    focusSubjects: profile.weakestSubjects.map((s) => s.subjectName),
    cocurricularActivities: profile.assessedActivities.map((a) => a.activityName),
    activities: grokActivityTargets(input),
    conduct,
    clubs,
    promotion,
  };
}

const SYSTEM_PROMPT = `You write end-of-term school report card comments for Kampala Junior Academy (Primary and Nursery).

Write in warm, natural, simple everyday English that parents can easily read and appreciate.
Avoid robotic phrasing, clichés, stiff jargon, exclamation marks, or repeating the same opening across different learners in the batch.
Always use the learner's exact firstName and match their pronouns accurately. Never guess gender if not specified.

For EACH learner in the input JSON array, produce these fields (the co-curricular fields only when the learner has activities):
1. "classTeacher" (Class Teacher's comment):
   - 2 to 3 short, natural sentences (about 25 to 45 words total, up to 55 when "promotion" is provided) so it fits cleanly in a 3-line report box.
   - Cover academic performance first (for Primary: overall progress, naturally naming 1-2 strong subjects and 1-2 subjects to work on if any; for Nursery: developmental progress across domains and a gentle next step).
   - Include discipline/conduct naturally ONLY if "conduct" is provided (not null). If conduct is "Needs Help" or "Fair", stay kind, constructive, and encouraging. Never invent conduct if null.
   - Include a light, natural mention of the learner's club involvement ONLY if "clubs" is non-empty (e.g. participating in Chess and Debate clubs). Never invent clubs if empty.
   - Next class (ONLY if "promotion" is provided, which happens in Term 3): include ONE natural sentence near the end.
     - If "promotion.graduating" is false, say the learner is promoted to "promotion.toClassName" next year and wish them all the best (e.g. "She is promoted to Primary Four for next year, and we wish her all the best.").
     - If "promotion.graduating" is true, congratulate them on completing "promotion.fromClass" and wish them well in their next school.
     - Promotion is not final until the new year, so write "is promoted" or "will move up", never "was promoted".
     - Never mention promotion when "promotion" is missing. Never invent a class name.
2. "principal" (Principal's comment):
   - 1 to 2 short, warm, encouraging sentences (about 10 to 22 words total) so it fits cleanly in a 2-line report box.
   - Give a concise, supportive head-of-school remark reflecting the learner's overall term and encouraging them for next term.
   - Do not repeat the Class Teacher's sentences or wording.
3. "activities" (ONLY when the learner's "activities" array is not empty; otherwise return an empty array):
   - One object per entry of the learner's "activities": {"slot": <exact slot number from the input>, "comment": "<comment>"}.
   - Each comment is exactly ONE simple, professional sentence of 12 to 22 words about that single activity, using the learner's firstName.
   - Base the tone on "percent" without writing the number: 80 or more is outstanding, 70 to 79 very good, 60 to 69 good, 50 to 59 fair, 40 to 49 needs closer support, below 40 needs patient help. When "percent" is null, describe participation only and do not rate the work.
   - When "acquiredSkills" is not empty, name one or two of those skills as what the learner showed. Never invent a skill and never name a skill that is not in the list.
   - Close the same sentence with a next step. When "missingSkills" is not empty, that next step is practising one of those skills. When it is empty, keep the next step general for that activity.
   - Vary the opening and wording between the activities of the same learner.
4. "cocurricular" (ONLY when the learner's "activities" array is not empty; otherwise return an empty string):
   - 1 to 2 sentences, about 18 to 35 words, summing up the learner's overall co-curricular term across the activities and naming one or two of them.
   - Do not copy the single-activity sentences word for word.

When a learner has "only": "cocurricular", return empty strings for "classTeacher" and "principal" and write only "activities" and "cocurricular".

Return STRICT JSON matching this exact shape and nothing else:
{
  "comments": [
    {
      "reportId": "<exact reportId from input>",
      "classTeacher": "<comment>",
      "principal": "<comment>",
      "cocurricular": "<comment or empty string>",
      "activities": [{ "slot": 1, "comment": "<comment>" }]
    }
  ]
}`;

export function sanitizeGrokComment(
  raw: unknown,
  limits: { minWords: number; maxWords: number; maxChars: number; trimOverflow?: boolean },
): string | null {
  if (typeof raw !== "string") return null;
  let text = raw
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
  if (!text) return null;
  if (!/[.!?]$/.test(text)) text = `${text}.`;
  if (countWords(text) < limits.minWords) return null;
  if (countWords(text) <= limits.maxWords && text.length <= limits.maxChars) return text;

  const kept: string[] = [];
  for (const sentence of splitSentences(text)) {
    const candidate = [...kept, sentence].join(" ");
    if (countWords(candidate) > limits.maxWords || candidate.length > limits.maxChars) break;
    kept.push(sentence);
  }
  const fitted = kept.join(" ").trim();
  if (fitted && countWords(fitted) >= limits.minWords && countWords(fitted) <= limits.maxWords && fitted.length <= limits.maxChars) {
    return fitted;
  }
  if (!limits.trimOverflow) return null;
  const words = text.replace(/[.!?]+$/g, "").split(/\s+/).filter(Boolean).slice(0, limits.maxWords);
  if (words.length < limits.minWords) return null;
  const trimmed = `${words.join(" ")}.`;
  return trimmed.length <= limits.maxChars ? trimmed : null;
}

export function parseGrokBatchResponse(content: string): Map<string, GrokCommentPair> {
  const out = new Map<string, GrokCommentPair>();
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return out;
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { comments?: unknown }).comments)
      ? (parsed as { comments: unknown[] }).comments
      : [];

  for (const row of list) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const reportId = typeof record.reportId === "string" ? record.reportId.trim() : "";
    if (!reportId) continue;
    // An over-long reply is shortened to fit rather than thrown away, so a learner is not left without a remark.
    const classTeacher = sanitizeGrokComment(record.classTeacher, {
      minWords: 10,
      maxWords: 75,
      maxChars: 420,
      trimOverflow: true,
    });
    const principal = sanitizeGrokComment(record.principal, {
      minWords: 5,
      maxWords: 40,
      maxChars: 220,
      trimOverflow: true,
    });
    const cocurricular = sanitizeGrokComment(record.cocurricular, {
      minWords: 8,
      maxWords: 55,
      maxChars: 360,
      trimOverflow: true,
    });
    const activities: Record<number, string> = {};
    const activityRows = Array.isArray(record.activities)
      ? record.activities
      : record.activities && typeof record.activities === "object"
        ? Object.entries(record.activities as Record<string, unknown>).map(([slot, comment]) => ({
            slot,
            comment: typeof comment === "string" ? comment : (comment as { comment?: unknown; text?: unknown } | null)?.comment ?? (comment as { text?: unknown } | null)?.text,
          }))
        : [];
    for (const entry of activityRows) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const slot = Number(item.slot);
      if (!Number.isInteger(slot) || slot < 1) continue;
      const comment = sanitizeGrokComment(item.comment ?? item.text, { minWords: 8, maxWords: 28, maxChars: 220, trimOverflow: true });
      if (comment) activities[slot] = comment;
    }
    const hasActivities = Object.keys(activities).length > 0;
    if (classTeacher || principal || cocurricular || hasActivities) {
      out.set(reportId, {
        classTeacher,
        principal,
        ...(cocurricular ? { cocurricular } : {}),
        ...(hasActivities ? { activities } : {}),
      });
    }
  }
  return out;
}

type GrokCall = {
  /** True when Grok answered. Network errors, timeouts, 429, and 5xx do not count. */
  reached: boolean;
  comments: Map<string, GrokCommentPair>;
};

/** A learner is done once every comment asked for (remarks, activity rows and the summary) came back. */
function pairComplete(pair: GrokCommentPair | undefined, item: GrokLearnerRequest) {
  if (!pair) return false;
  if (item.scope !== "activities" && !(pair.classTeacher && pair.principal)) return false;
  const targets = grokActivityTargets(item.input);
  if (!targets.length) return true;
  return Boolean(pair.cocurricular) && targets.every((target) => Boolean(pair.activities?.[target.slot]));
}

function absorbComments(into: Map<string, GrokCommentPair>, incoming: Map<string, GrokCommentPair>) {
  for (const [id, pair] of incoming) {
    const prev = into.get(id);
    const activities = { ...(prev?.activities || {}), ...(pair.activities || {}) };
    const cocurricular = pair.cocurricular || prev?.cocurricular || null;
    into.set(id, {
      classTeacher: pair.classTeacher || prev?.classTeacher || null,
      principal: pair.principal || prev?.principal || null,
      ...(cocurricular ? { cocurricular } : {}),
      ...(Object.keys(activities).length ? { activities } : {}),
    });
  }
}

function waitingLearners(items: GrokLearnerRequest[], comments: Map<string, GrokCommentPair>) {
  return items.filter((item) => !pairComplete(comments.get(item.input.reportId), item));
}

/** Class Teacher / Principal still missing. These learners get the strict one-at-a-time last retry. */
function remarksMissing(item: GrokLearnerRequest, comments: Map<string, GrokCommentPair>) {
  if (item.scope === "activities") return false;
  const pair = comments.get(item.input.reportId);
  return !(pair?.classTeacher && pair?.principal);
}

/** grok-3-mini "thinks" before it answers. Low effort cuts the wait a lot for short report comments. */
function supportsReasoningEffort(model: string) {
  return /mini/i.test(model);
}
let reasoningEffortRejected = false;

async function callGrokBatch(
  items: GrokLearnerRequest[],
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  deadline = Number.POSITIVE_INFINITY,
): Promise<GrokCall> {
  const empty: GrokCall = { reached: false, comments: new Map() };
  const remaining = deadline - Date.now();
  // Out of time for this run: do not start another request.
  if (remaining < 3_000) return empty;
  const payloads = items.map(buildLearnerPromptPayload);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(REQUEST_TIMEOUT_MS, remaining));

  try {
    const model = grokModel();
    const send = (withEffort: boolean) =>
      fetchImpl(grokEndpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.65,
          response_format: { type: "json_object" },
          ...(withEffort ? { reasoning_effort: "low" } : {}),
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: JSON.stringify({ learners: payloads }),
            },
          ],
        }),
        signal: controller.signal,
      });

    const useEffort = supportsReasoningEffort(model) && !reasoningEffortRejected;
    let response = await send(useEffort);
    if (useEffort && response.status === 400) {
      const detail = await response.clone().text().catch(() => "");
      if (/reasoning/i.test(detail)) {
        // This model or account does not take reasoning_effort: remember it and ask again without.
        reasoningEffortRejected = true;
        response = await send(false);
      }
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.warn(`[comment-engine/grok] API ${response.status}: ${detail.slice(0, 200)}`);
      const down = response.status === 429 || response.status >= 500;
      return { reached: !down, comments: new Map() };
    }

    const body = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) return { reached: true, comments: new Map() };
    return { reached: true, comments: parseGrokBatchResponse(content) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[comment-engine/grok] request failed: ${message}`);
    return empty;
  } finally {
    clearTimeout(timer);
  }
}

async function runBatches(
  items: GrokLearnerRequest[],
  apiKey: string,
  fetchImpl: typeof fetch,
  batchSize: number,
  deadline: number,
): Promise<GrokCall> {
  const comments = new Map<string, GrokCommentPair>();
  const batches: GrokLearnerRequest[][] = [];
  for (let index = 0; index < items.length; index += batchSize) {
    batches.push(items.slice(index, index + batchSize));
  }
  let reached = false;
  let cursor = 0;
  const workerCount = Math.min(CONCURRENCY, batches.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < batches.length) {
        const batch = batches[cursor++];
        if (!batch) break;
        const call = await callGrokBatch(batch, apiKey, fetchImpl, deadline);
        if (call.reached) reached = true;
        absorbComments(comments, call.comments);
      }
    }),
  );
  return { reached, comments };
}

/** Generate natural Class Teacher and Principal comments via xAI/Grok in small batches. */
export async function generateGrokCommentsBatch(
  items: GrokLearnerRequest[],
  options: { fetchImpl?: typeof fetch; apiKey?: string | null; budgetMs?: number } = {},
): Promise<GrokBatchResult> {
  const comments = new Map<string, GrokCommentPair>();
  const key = options.apiKey !== undefined ? options.apiKey : grokApiKey();
  if (!items.length) return { comments, offline: false };
  if (!key) return { comments, offline: true };

  let reached = false;
  const fetchImpl = options.fetchImpl ?? fetch;
  // One run never waits longer than this, however slow or unreachable the API is.
  const deadline = Date.now() + (options.budgetMs ?? RUN_BUDGET_MS);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    if (Date.now() >= deadline) break;
    const waiting = waitingLearners(items, comments);
    if (!waiting.length) break;
    const lastPass = attempt === MAX_ATTEMPTS - 1;
    // Only learners missing their remarks go one at a time on the last pass. A learner who is only
    // missing an activity or summary sentence is asked again in normal batches, so a class never
    // turns into dozens of single requests.
    const remarks = waiting.filter((item) => remarksMissing(item, comments));
    // Once the class and principal remarks are in, ask only for the activity
    // sentences so the reply is about each score and skill list.
    const rest = waiting
      .filter((item) => !remarksMissing(item, comments))
      .map((item) => {
        const pair = comments.get(item.input.reportId);
        const remarksDone = item.scope === "activities" || Boolean(pair?.classTeacher && pair?.principal);
        return remarksDone ? { ...item, scope: "activities" as const } : item;
      });
    // Run the two groups one after the other so the API never sees more than CONCURRENCY requests at once.
    if (remarks.length) {
      const outcome = await runBatches(remarks, key, fetchImpl, lastPass ? 1 : BATCH_SIZE, deadline);
      if (outcome.reached) reached = true;
      absorbComments(comments, outcome.comments);
    }
    if (rest.length) {
      const outcome = await runBatches(rest, key, fetchImpl, BATCH_SIZE, deadline);
      if (outcome.reached) reached = true;
      absorbComments(comments, outcome.comments);
    }
  }

  return { comments, offline: !reached };
}

type GrokUnitType = "class_teacher" | "headteacher" | "cocurricular";

function makeGrokUnit(commentType: GrokUnitType, text: string, activitySlot: number | null = null): GeneratedUnit {
  return {
    commentType,
    subjectId: null,
    activitySlot,
    text,
    status: "draft",
    ruleIds: [],
    templateIds: [],
    explanation: `${GROK_EXPLANATION_PREFIX} (${grokModel()}).`,
    validation: {
      ok: true,
      words: countWords(text),
      sentences: countSentences(text),
      errors: [],
    },
  };
}

function replaceOrPush(units: GeneratedUnit[], next: GeneratedUnit) {
  const idx = units.findIndex(
    (u) => u.commentType === next.commentType && (u.activitySlot ?? null) === (next.activitySlot ?? null),
  );
  if (idx >= 0) units[idx] = next;
  else units.push(next);
}

/** Merge Grok comments (remarks, co-curricular rows and summary) into a deterministic GenerationResult. */
export function applyGrokToGenerationResult(
  base: GenerationResult,
  grok: GrokCommentPair | undefined,
): GenerationResult {
  const slots = Object.entries(grok?.activities || {});
  if (!grok || (!grok.classTeacher && !grok.principal && !grok.cocurricular && !slots.length)) return base;

  const units = [...base.units];
  if (grok.classTeacher) replaceOrPush(units, makeGrokUnit("class_teacher", grok.classTeacher));
  if (grok.principal) replaceOrPush(units, makeGrokUnit("headteacher", grok.principal));
  if (grok.cocurricular) replaceOrPush(units, makeGrokUnit("cocurricular", grok.cocurricular));
  for (const [slot, text] of slots) {
    const number = Number(slot);
    if (Number.isInteger(number) && number >= 1 && text) replaceOrPush(units, makeGrokUnit("cocurricular", text, number));
  }

  return {
    ...base,
    units,
    engineVersion: GROK_ENGINE_VERSION,
  };
}

function missingGrokUnit(unit: GeneratedUnit): GeneratedUnit {
  const label =
    unit.commentType === "class_teacher"
      ? "Class Teacher"
      : unit.commentType === "headteacher"
        ? "Principal"
        : unit.activitySlot
          ? `co-curricular activity ${unit.activitySlot}`
          : "co-curricular";
  return {
    ...unit,
    text: null,
    status: "failed",
    templateIds: [],
    explanation: `Grok did not return a ${label} comment.`,
    validation: { ok: false, words: 0, sentences: 0, errors: [`Grok did not return a ${label} comment.`] },
  };
}

/**
 * Class Teacher, Principal and co-curricular text come from Grok whenever the API answered.
 * Template sentences are kept only when Grok is offline, or, with `templateRemarks`, for a Class Teacher
 * or Principal remark Grok did not return for this learner (so a card is never left without one).
 * Co-curricular text stays AI-only while Grok is online.
 */
export function resolveReportRemarks(
  base: GenerationResult,
  grok: GrokCommentPair | undefined,
  offline: boolean,
  options: { templateRemarks?: boolean } = {},
): GenerationResult {
  if (offline) return applyGrokToGenerationResult(base, grok);
  // Co-curricular comments are only AI-owned when the learner has named activities.
  const hasActivities = base.units.some((unit) => unit.commentType === "cocurricular" && unit.activitySlot);
  const units = base.units.map((unit) => {
    if (unit.commentType === "class_teacher" || unit.commentType === "headteacher") {
      return options.templateRemarks ? unit : missingGrokUnit(unit);
    }
    if (unit.commentType === "cocurricular" && hasActivities) return missingGrokUnit(unit);
    return unit;
  });
  return applyGrokToGenerationResult({ ...base, units }, grok);
}

