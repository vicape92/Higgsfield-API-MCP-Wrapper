import type { SubmissionReceipt } from '../../domain/entities/generation.js';
import { ValidationError } from '../../domain/errors/domain-errors.js';
import type {
  HiggsfieldGatewayPort,
  SubmitGenerationCommand,
} from '../../domain/ports/higgsfield-gateway.port.js';

const MODEL_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{1,160}$/;

export class SubmitGenerationUseCase {
  constructor(private readonly gateway: HiggsfieldGatewayPort) {}

  async execute(command: SubmitGenerationCommand): Promise<SubmissionReceipt> {
    const normalizedModelId = command.modelId.replace(/^\/+/, '').trim();

    if (
      !MODEL_ID_REGEX.test(normalizedModelId) ||
      normalizedModelId.includes('..') ||
      normalizedModelId.includes('//')
    ) {
      throw new ValidationError(
        `modelId inválido: "${command.modelId}". Usa el path del endpoint sin dominio ni verbo HTTP (ej. "meta/muse-image-2.0/text-to-image").`,
      );
    }

    return this.gateway.submitGeneration({
      modelId: normalizedModelId,
      input: command.input,
      idempotencyKey: command.idempotencyKey,
    });
  }
}
