import { CancelGenerationUseCase } from './application/use-cases/cancel-generation.use-case.js';
import { CreateUploadUrlUseCase } from './application/use-cases/create-upload-url.use-case.js';
import { DeleteGenerationUseCase } from './application/use-cases/delete-generation.use-case.js';
import { FetchModelDocsUseCase } from './application/use-cases/fetch-model-docs.use-case.js';
import { GetGenerationStatusUseCase } from './application/use-cases/get-generation-status.use-case.js';
import { ListModelsUseCase } from './application/use-cases/list-models.use-case.js';
import { SearchDocsUseCase } from './application/use-cases/search-docs.use-case.js';
import { SubmitGenerationUseCase } from './application/use-cases/submit-generation.use-case.js';
import { WaitGenerationUseCase } from './application/use-cases/wait-generation.use-case.js';
import { startMcpHttpServer } from './infrastructure/adapters/inbound/mcp/http-server.js';
import { HiggsfieldDocsAdapter } from './infrastructure/adapters/outbound/higgsfield-docs.adapter.js';
import { HiggsfieldHttpAdapter } from './infrastructure/adapters/outbound/higgsfield-http.adapter.js';
import { loadConfig } from './infrastructure/config/env.js';

function bootstrap(): void {
  const config = loadConfig();

  const higgsfieldGateway = new HiggsfieldHttpAdapter({
    apiKey: config.higgsfieldApiKey,
    baseUrl: config.higgsfieldApiBaseUrl,
    timeoutMs: config.httpTimeoutMs,
  });

  const docsCatalog = new HiggsfieldDocsAdapter(
    config.higgsfieldDocsBaseUrl,
    config.httpTimeoutMs,
    config.docsCacheTtlMs,
  );

  const useCases = {
    submitGeneration: new SubmitGenerationUseCase(higgsfieldGateway),
    getGenerationStatus: new GetGenerationStatusUseCase(higgsfieldGateway),
    waitGeneration: new WaitGenerationUseCase(
      higgsfieldGateway,
      config.maxPollTimeoutMs,
    ),
    cancelGeneration: new CancelGenerationUseCase(higgsfieldGateway),
    deleteGeneration: new DeleteGenerationUseCase(higgsfieldGateway),
    createUploadUrl: new CreateUploadUrlUseCase(higgsfieldGateway),
    fetchModelDocs: new FetchModelDocsUseCase(docsCatalog),
    searchDocs: new SearchDocsUseCase(docsCatalog),
    listModels: new ListModelsUseCase(docsCatalog),
  };

  const httpServer = startMcpHttpServer(config, useCases);

  const shutdown = (signal: string) => {
    console.log(`[higgsfield-mcp] Señal ${signal} recibida, cerrando servidor...`);
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap();
