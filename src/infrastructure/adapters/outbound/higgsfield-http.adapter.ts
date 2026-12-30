import type {
  GenerationResult,
  GenerationStatusValue,
  MediaAsset,
  SubmissionReceipt,
  SupportedUploadContentType,
  UploadTicket,
} from '../../../domain/entities/generation.js';
import { HiggsfieldApiError } from '../../../domain/errors/domain-errors.js';
import type {
  HiggsfieldGatewayPort,
  SubmitGenerationCommand,
} from '../../../domain/ports/higgsfield-gateway.port.js';

interface HiggsfieldHttpConfig {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
}

export class HiggsfieldHttpAdapter implements HiggsfieldGatewayPort {
  constructor(private readonly config: HiggsfieldHttpConfig) {}

  async submitGeneration(
    command: SubmitGenerationCommand,
  ): Promise<SubmissionReceipt> {
    const headers: Record<string, string> = {};
    if (command.idempotencyKey) {
      headers['Idempotency-Key'] = command.idempotencyKey;
    }

    const data = await this.request<Record<string, unknown>>(
      'POST',
      `/${command.modelId}`,
      command.input,
      headers,
    );

    if (typeof data?.request_id !== 'string' || !data.request_id) {
      throw new HiggsfieldApiError(
        'Respuesta inesperada de Higgsfield: falta request_id',
        502,
        undefined,
        data,
      );
    }

    return {
      status: String(data.status ?? 'queued') as GenerationStatusValue,
      requestId: data.request_id,
      statusUrl: typeof data.status_url === 'string' ? data.status_url : undefined,
      cancelUrl: typeof data.cancel_url === 'string' ? data.cancel_url : undefined,
    };
  }

  async getRequestStatus(requestId: string): Promise<GenerationResult> {
    const data = await this.request<Record<string, unknown>>(
      'GET',
      `/requests/${encodeURIComponent(requestId)}/status`,
    );

    return {
      requestId: String(data.request_id ?? requestId),
      status: String(data.status) as GenerationStatusValue,
      statusUrl: typeof data.status_url === 'string' ? data.status_url : undefined,
      cancelUrl: typeof data.cancel_url === 'string' ? data.cancel_url : undefined,
      error: typeof data.error === 'string' ? data.error : null,
      images: Array.isArray(data.images) ? (data.images as MediaAsset[]) : undefined,
      video:
        data.video && typeof data.video === 'object'
          ? (data.video as MediaAsset)
          : null,
      audio:
        data.audio && typeof data.audio === 'object'
          ? (data.audio as MediaAsset)
          : null,
      audios: Array.isArray(data.audios) ? (data.audios as MediaAsset[]) : undefined,
      expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null,
      raw: data,
    };
  }

  async cancelRequest(requestId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      'POST',
      `/requests/${encodeURIComponent(requestId)}/cancel`,
    );
  }

  async deleteRequestData(requestId: string): Promise<void> {
    await this.request<void>('DELETE', `/requests/${encodeURIComponent(requestId)}`);
  }

  async createUploadUrl(
    contentType: SupportedUploadContentType,
  ): Promise<UploadTicket> {
    const data = await this.request<Record<string, unknown>>(
      'POST',
      '/files/generate-upload-url',
      { content_type: contentType },
    );

    if (
      typeof data?.public_url !== 'string' ||
      typeof data?.upload_url !== 'string'
    ) {
      throw new HiggsfieldApiError(
        'Respuesta inesperada de Higgsfield: faltan public_url o upload_url',
        502,
        undefined,
        data,
      );
    }

    return {
      publicUrl: data.public_url,
      uploadUrl: data.upload_url,
      contentType: String(data.content_type ?? contentType),
      uploadHeaders:
        data.upload_headers && typeof data.upload_headers === 'object'
          ? (data.upload_headers as Record<string, string>)
          : {},
    };
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<T> {
    const url = `${this.config.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Key ${this.config.apiKey}`,
      Accept: 'application/json',
      ...extraHeaders,
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    const correlationId = response.headers.get('x-correlation-id') ?? undefined;
    const rawText = await response.text();
    const parsedBody = this.safeJsonParse(rawText);

    if (!response.ok) {
      const detail =
        (parsedBody &&
          typeof parsedBody === 'object' &&
          ('detail' in parsedBody
            ? String((parsedBody as Record<string, unknown>).detail)
            : 'error' in parsedBody
              ? String((parsedBody as Record<string, unknown>).error)
              : undefined)) ||
        rawText ||
        response.statusText;

      throw new HiggsfieldApiError(
        `Higgsfield HTTP ${response.status}: ${detail}`,
        response.status,
        correlationId,
        parsedBody,
      );
    }

    if (response.status === 204 || !rawText) {
      return undefined as T;
    }

    return parsedBody as T;
  }

  private safeJsonParse(raw: string): unknown {
    if (!raw) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return { raw };
    }
  }
}
