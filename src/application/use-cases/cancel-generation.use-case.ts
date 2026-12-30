import type { HiggsfieldGatewayPort } from '../../domain/ports/higgsfield-gateway.port.js';
import { assertValidRequestId } from './get-generation-status.use-case.js';

export class CancelGenerationUseCase {
  constructor(private readonly gateway: HiggsfieldGatewayPort) {}

  async execute(requestId: string): Promise<Record<string, unknown>> {
    return this.gateway.cancelRequest(assertValidRequestId(requestId));
  }
}
