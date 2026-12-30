import type {
  SupportedUploadContentType,
  UploadTicket,
} from '../../domain/entities/generation.js';
import type { HiggsfieldGatewayPort } from '../../domain/ports/higgsfield-gateway.port.js';

export class CreateUploadUrlUseCase {
  constructor(private readonly gateway: HiggsfieldGatewayPort) {}

  async execute(contentType: SupportedUploadContentType): Promise<UploadTicket> {
    return this.gateway.createUploadUrl(contentType);
  }
}
