import {
  isTerminalStatus,
  type GenerationResult,
} from '../../domain/entities/generation.js';
import { PollingTimeoutError } from '../../domain/errors/domain-errors.js';
import type { HiggsfieldGatewayPort } from '../../domain/ports/higgsfield-gateway.port.js';
import { assertValidRequestId } from './get-generation-status.use-case.js';

export interface WaitGenerationInput {
  requestId: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

export class WaitGenerationUseCase {
  constructor(
    private readonly gateway: HiggsfieldGatewayPort,
    private readonly maxTimeoutMs: number,
  ) {}

  async execute(input: WaitGenerationInput): Promise<GenerationResult> {
    const requestId = assertValidRequestId(input.requestId);
    const intervalMs = Math.min(Math.max(input.pollIntervalMs ?? 3000, 1500), 15000);
    const timeoutMs = Math.min(
      Math.max(input.timeoutMs ?? 90000, 5000),
      this.maxTimeoutMs,
    );

    const startedAt = Date.now();
    let lastStatus = 'unknown';

    while (true) {
      const current = await this.gateway.getRequestStatus(requestId);
      lastStatus = current.status;

      if (isTerminalStatus(current.status)) {
        return current;
      }

      const elapsed = Date.now() - startedAt;
      if (elapsed + intervalMs > timeoutMs) {
        throw new PollingTimeoutError(requestId, lastStatus, elapsed);
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}
