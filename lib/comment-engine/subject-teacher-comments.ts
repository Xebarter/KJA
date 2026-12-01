/**
 * Primary subject "Teacher's comment" on the academic record.
 * One phrase for the mark. Class and head remarks keep their own bands.
 */
export const SUBJECT_TEACHER_SCALE = [
  { min: 97, max: 100, phrase: "Outstanding" },
  { min: 93, max: 96, phrase: "Excellent" },
  { min: 83, max: 92, phrase: "Very Good" },
  { min: 73, max: 82, phrase: "Good" },
  { min: 60, max: 72, phrase: "Quite Good" },
  { min: 50, max: 59, phrase: "Fair" },
  { min: 0, max: 49, phrase: "Improve" },
] as const;

/** Word window for a subject teacher's comment (one or two words). */
export const SUBJECT_TEACHER_WORDS = { min_words: 1, max_words: 2 } as const;

/** Phrase for a subject total. Decimals use the same cuts, so 92.6 stays Very Good. No mark stays blank. */
export function subjectTeacherComment(percent: number | null | undefined): string | null {
  if (percent == null || !Number.isFinite(percent) || percent < 0) return null;
  const match = SUBJECT_TEACHER_SCALE.find((row) => percent >= row.min);
  return match?.phrase ?? null;
}

/**
 * Teacher's comment cell on a primary academic record.
 * The mark decides the phrase. Nursery rows and a primary line with no total keep the stored remark.
 */
export function academicRecordTeacherComment(
  score: number | null | undefined,
  stored: string | null | undefined,
  nursery: boolean,
): string {
  if (!nursery) {
    const phrase = subjectTeacherComment(score);
    if (phrase) return phrase;
  }
  return (stored || "").trim();
}
