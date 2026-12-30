import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SubmitGenerationUseCase } from '../src/application/use-cases/submit-generation.use-case.js';
import { GetGenerationStatusUseCase } from '../src/application/use-cases/get-generation-status.use-case.js';
import { ValidationError } from '../src/domain/errors/domain-errors.js';
import type {
  HiggsfieldGatewayPort,
  SubmitGenerationCommand,
} from '../src/domain/ports/higgsfield-gateway.port.js';

function createFakeGateway(): HiggsfieldGatewayPort {
  return {
    async submitGeneration(cmd: SubmitGenerationCommand) {
      return {
        status: 'queued',
        requestId: 'req_12345678',
        statusUrl: `https://api.higgsfield.ai/requests/req_12345678/status`,
      };
    },
    async getRequestStatus(requestId: string) {
      return { requestId, status: 'completed' };
    },
    async cancelRequest() {
      return { canceled: true };
    },
    async deleteRequestData() {},
    async createUploadUrl(contentType) {
      return {
        publicUrl: 'https://cdn.example.com/file.png',
        uploadUrl: 'https://upload.example.com/presigned',
        contentType,
        uploadHeaders: { 'Content-Type': contentType },
      };
    },
  };
}

describe('Use cases validation', () => {
  it('normaliza barras iniciales en modelId y envía el job', async () => {
    let capturedModelId = '';
    const gateway = createFakeGateway();
    gateway.submitGeneration = async (cmd) => {
      capturedModelId = cmd.modelId;
      return { status: 'queued', requestId: 'req_12345678' };
    };

    const uc = new SubmitGenerationUseCase(gateway);
    const res = await uc.execute({
      modelId: '/higgsfield-ai/soul/v2/standard',
      input: { prompt: 'studio product shot' },
    });

    assert.equal(capturedModelId, 'higgsfield-ai/soul/v2/standard');
    assert.equal(res.requestId, 'req_12345678');
  });

  it('rechaza path traversal en modelId', async () => {
    const uc = new SubmitGenerationUseCase(createFakeGateway());
    await assert.rejects(
      () => uc.execute({ modelId: '../requests/secret', input: {} }),
      ValidationError,
    );
  });

  it('rechaza requestId con caracteres inválidos', async () => {
    const uc = new GetGenerationStatusUseCase(createFakeGateway());
    await assert.rejects(
      () => uc.execute('../../etc/passwd'),
      ValidationError,
    );
  });
});
