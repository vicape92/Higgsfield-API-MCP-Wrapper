import type {
  GenerationResult,
  SubmissionReceipt,
  SupportedUploadContentType,
  UploadTicket,
} from '../entities/generation.js';

export interface SubmitGenerationCommand {
  modelId: string;
  input: Record<string, unknown>;
  idempotencyKey?: string;
}

export interface HiggsfieldGatewayPort {
  submitGeneration(command: SubmitGenerationCommand): Promise<SubmissionReceipt>;
  getRequestStatus(requestId: string): Promise<GenerationResult>;
  cancelRequest(requestId: string): Promise<Record<string, unknown>>;
  deleteRequestData(requestId: string): Promise<void>;
  createUploadUrl(contentType: SupportedUploadContentType): Promise<UploadTicket>;
}
