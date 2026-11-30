import type { CommentBandCode } from "./types";

/**
 * Primary subject "Teacher's comment": short, plain remarks chosen by the pupil's band.
 * One to two words each. Several options per band so neighbouring subjects can differ.
 */
export const SUBJECT_TEACHER_COMMENTS: Readonly<Record<Exclude<CommentBandCode, "incomplete">, readonly string[]>> = {
  excellent: ["Excellent", "Outstanding", "Excellent work"],
  very_good: ["Very good", "Commendable", "Well done"],
  good: ["Good work", "Good progress", "Good effort"],
  fair: ["Fair progress", "Fair effort", "Fair work"],
  needs_improvement: ["Needs improvement", "Try harder", "More effort"],
  weak: ["Needs support", "Needs guidance", "Keep trying"],
};

/** Word window for a subject teacher's comment (one or two words). */
export const SUBJECT_TEACHER_WORDS = { min_words: 1, max_words: 2 } as const;
