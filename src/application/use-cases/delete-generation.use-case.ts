import type { HiggsfieldGatewayPort } from '../../domain/ports/higgsfield-gateway.port.js';
import { assertValidRequestId } from './get-generation-status.use-case.js';

export class DeleteGenerationUseCase {
  constructor(private readonly gateway: HiggsfieldGatewayPort) {}

  async execute(requestId: string): Promise<void> {
    await this.gateway.deleteRequestData(assertValidRequestId(requestId));
  }
}
