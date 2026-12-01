export { ENGINE_VERSION } from "./types";
export type {
  ActivityInput,
  ActivityLevel,
  ActivitySkill,
  CommentConfig,
  CommentSettings,
  CommentTemplate,
  CommentType,
  GeneratedUnit,
  GenerationResult,
  PerformanceProfile,
  ReportInput,
} from "./types";

export { learnerFirstName } from "./names";
export { countWords, countSentences, validateComment, containsFirstName } from "./validate";
export { classifyPercentage, classifyLevel, mergeSettings, DEFAULT_SETTINGS, subjectPercent } from "./bands";
export { buildPerformanceProfile, levelFromBand } from "./analyse";
export { generateCommentsForReport } from "./generate";
export {
  GROK_ENGINE_VERSION,
  grokApiKey,
  grokModel,
  buildLearnerPromptPayload,
  sanitizeGrokComment,
  parseGrokBatchResponse,
  generateGrokCommentsBatch,
  applyGrokToGenerationResult,
  resolveReportRemarks,
} from "./grok";
export type { GrokCommentPair, GrokLearnerRequest, GrokBatchResult } from "./grok";
export { loadActiveCommentConfig, validateConfiguration } from "./config";
export { defaultCommentConfig } from "./defaults";
export { parseSkillLabels, mergeActivitySkills, skillsFromJson, joinSkillNames } from "./skills";
export {
  buildNurseryDevProfile,
  nurseryTierForCode,
  parentPhraseForSkill,
  shortNurserySkillLabel,
} from "./nursery-analyse";
export { composeNurseryClassTeacherComment, generateNurseryClassTeacherUnit } from "./nursery-compose";
export { nurseryClassTeacherTemplates, NURSERY_COMMENT_RULES } from "./nursery-defaults";
export { commentGenderSlots, nurseryGenderSlots, primaryGenderSlots } from "./nursery-gender";
export {
  loadReportInput,
  applyGeneration,
  generateAndSaveReportComments,
  generateClassReportComments,
  commentFailureNote,
  draftNeedsComments,
  ensureDraftReportComments,
} from "./persist";
export type { ClassCommentOptions, ClassCommentSummary } from "./persist";
