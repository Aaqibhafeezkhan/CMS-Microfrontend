export type ArticleStatus = 'Draft' | 'Review' | 'Published' | 'Archived';
export type CmsRole = 'Administrator' | 'Editor' | 'Contributor';

export function isValidArticleTransition(current: ArticleStatus, target: ArticleStatus): boolean;
export function canPerformArticleTransition(role: CmsRole | string, current: ArticleStatus, target: ArticleStatus): boolean;
export const DECISION_NOTE_MAX_LENGTH: number;
export function isReturnForChanges(current: ArticleStatus, target: ArticleStatus): boolean;
export function validateDecisionNote(current: ArticleStatus, target: ArticleStatus, note: unknown): { valid: boolean; note: string; reason?: string };
