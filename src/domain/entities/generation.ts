export const TERMINAL_STATUSES = [
  'completed',
  'failed',
  'nsfw',
  'canceled',
] as const;

export const GENERATION_STATUSES = [
  'queued',
  'in_progress',
  ...TERMINAL_STATUSES,
] as const;

export type GenerationStatusValue = (typeof GENERATION_STATUSES)[number];

export const SUPPORTED_UPLOAD_CONTENT_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/wav',
  'audio/x-wav',
  'video/mp4',
] as const;

export type SupportedUploadContentType =
  (typeof SUPPORTED_UPLOAD_CONTENT_TYPES)[number];

export interface MediaAsset {
  url: string;
  content_type?: string;
  width?: number;
  height?: number;
  duration?: number;
  [key: string]: unknown;
}

export interface SubmissionReceipt {
  status: GenerationStatusValue;
  requestId: string;
  statusUrl?: string;
  cancelUrl?: string;
}

export interface GenerationResult {
  requestId: string;
  status: GenerationStatusValue;
  statusUrl?: string;
  cancelUrl?: string;
  error?: string | null;
  images?: MediaAsset[];
  video?: MediaAsset | null;
  audio?: MediaAsset | null;
  audios?: MediaAsset[];
  expiresAt?: string | null;
  raw?: Record<string, unknown>;
}

export interface UploadTicket {
  publicUrl: string;
  uploadUrl: string;
  contentType: string;
  uploadHeaders: Record<string, string>;
}

export function isTerminalStatus(status: GenerationStatusValue): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status);
}
