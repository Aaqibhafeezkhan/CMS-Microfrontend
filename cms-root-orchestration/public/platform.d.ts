export type CmsEventName =
  | 'auth:login' | 'auth:logout'
  | 'article:created' | 'article:updated' | 'article:status_changed' | 'article:published' | 'article:deleted'
  | 'comment:created' | 'comment:updated' | 'comment:resolved' | 'comment:deleted'
  | 'media:uploaded' | 'media:updated' | 'media:selected' | 'media:deleted';

export interface CmsEventDetail {
  version?: number;
  occurredAt?: string;
  source?: string;
  contractValid?: boolean;
  contractError?: string;
  user?: { id: string; name?: string; email?: string; role?: string };
  articleId?: string;
  commentId?: string;
  assetId?: string;
  id?: string;
  status?: string;
  /** Editorial alt text for a selected media asset. Optional for legacy payloads. */
  altText?: string;
  /** True when the selected media asset adds no information and uses an empty alt attribute. */
  decorative?: boolean;
  [key: string]: unknown;
}

export interface CmsMediaSelectionDetail extends CmsEventDetail {
  assetId: string;
  reference: string;
  name?: string;
  type?: string;
  altText?: string;
  decorative?: boolean;
}

export type CmsCollectionStatus = 'ok' | 'missing' | 'malformed' | 'non-array' | 'unavailable' | 'invalid';

export interface CmsCollectionState {
  key: string;
  status: CmsCollectionStatus;
  value: unknown[];
  raw: string | null;
  message: string;
}

export interface CmsRecoveryEntry {
  key: string;
  collection: string;
  status: CmsCollectionStatus;
  raw: string | null;
  message: string;
}

export type CmsRecoveryAction = 'backup-and-reset' | 'reset' | 'keep';

export interface CmsRecoveryResult {
  ok: boolean;
  status?: CmsCollectionStatus;
  reason?: string;
}

export interface CmsPlatform {
  readonly version: number;
  readonly events: readonly CmsEventName[];
  readonly storageKeys: Readonly<Record<string, string>>;
  readonly collectionStatus: Readonly<Record<string, CmsCollectionStatus>>;
  validateEvent(name: string, detail: CmsEventDetail): { valid: boolean; reason?: string };
  publish(name: CmsEventName, detail: CmsEventDetail): boolean;
  subscribe(name: CmsEventName, handler: (event: CustomEvent<CmsEventDetail>) => void): () => void;
  read<T>(key: string, fallback: T): T;
  write(key: string, value: unknown): boolean;
  getSession(): { user: CmsEventDetail['user']; issuedAt: number; expiresAt: number } | null;
  initializeCollection(key: string, seed: unknown[]): unknown[];
  inspectCollection(key: string): CmsCollectionState;
  getRecoveryState(): CmsRecoveryEntry[];
  recoverCollection(key: string, action: CmsRecoveryAction): CmsRecoveryResult;
  getSnapshot(): {
    session: ReturnType<CmsPlatform['getSession']>;
    articles: unknown[];
    comments: unknown[];
    activity: unknown[];
    media: unknown[];
    recovery: CmsRecoveryEntry[];
  };
}

declare global { interface Window { CMSPlatform?: CmsPlatform; } }
