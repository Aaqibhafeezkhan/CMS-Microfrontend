export interface CoverAltMetadata {
  coverMediaAlt?: string;
  coverMediaDecorative?: boolean;
}

export function isDecorative(value: unknown): boolean;
export function normalizeCoverAlt(raw: CoverAltMetadata | null | undefined): { coverMediaAlt: string; coverMediaDecorative: boolean };
export function selectionCoverFields(selection: unknown): { coverMediaAlt: string; coverMediaDecorative: boolean };
export function coverImageAlt(metadata: CoverAltMetadata | null | undefined, fallback?: string): string;
