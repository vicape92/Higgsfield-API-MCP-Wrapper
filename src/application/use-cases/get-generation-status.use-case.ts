import type { GenerationResult } from '../../domain/entities/generation.js';
import { ValidationError } from '../../domain/errors/domain-errors.js';
import type { HiggsfieldGatewayPort } from '../../domain/ports/higgsfield-gateway.port.js';

const REQUEST_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export function assertValidRequestId(requestId: string): string {
  const trimmed = requestId.trim();
  if (!REQUEST_ID_REGEX.test(trimmed)) {
    throw new ValidationError(`requestId inválido: "${requestId}"`);
  }
  return trimmed;
}

export class GetGenerationStatusUseCase {
  constructor(private readonly gateway: HiggsfieldGatewayPort) {}

  async execute(requestId: string): Promise<GenerationResult> {
    return this.gateway.getRequestStatus(assertValidRequestId(requestId));
  }
}
