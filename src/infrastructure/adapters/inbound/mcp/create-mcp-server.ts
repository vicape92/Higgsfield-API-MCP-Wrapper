import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { SUPPORTED_UPLOAD_CONTENT_TYPES } from '../../../../domain/entities/generation.js';
import {
  DomainError,
  HiggsfieldApiError,
} from '../../../../domain/errors/domain-errors.js';
import type { CancelGenerationUseCase } from '../../../../application/use-cases/cancel-generation.use-case.js';
import type { CreateUploadUrlUseCase } from '../../../../application/use-cases/create-upload-url.use-case.js';
import type { DeleteGenerationUseCase } from '../../../../application/use-cases/delete-generation.use-case.js';
import type { FetchModelDocsUseCase } from '../../../../application/use-cases/fetch-model-docs.use-case.js';
import type { GetGenerationStatusUseCase } from '../../../../application/use-cases/get-generation-status.use-case.js';
import type { ListModelsUseCase } from '../../../../application/use-cases/list-models.use-case.js';
import type { SearchDocsUseCase } from '../../../../application/use-cases/search-docs.use-case.js';
import type { SubmitGenerationUseCase } from '../../../../application/use-cases/submit-generation.use-case.js';
import type { WaitGenerationUseCase } from '../../../../application/use-cases/wait-generation.use-case.js';

export interface McpUseCases {
  submitGeneration: SubmitGenerationUseCase;
  getGenerationStatus: GetGenerationStatusUseCase;
  waitGeneration: WaitGenerationUseCase;
  cancelGeneration: CancelGenerationUseCase;
  deleteGeneration: DeleteGenerationUseCase;
  createUploadUrl: CreateUploadUrlUseCase;
  fetchModelDocs: FetchModelDocsUseCase;
  searchDocs: SearchDocsUseCase;
  listModels: ListModelsUseCase;
}

const SERVER_INSTRUCTIONS = [
  'Servidor MCP para la API de pago por uso de Open Higgsfield (api.higgsfield.ai).',
  'Reglas obligatorias antes de ejecutar una generación (que consume saldo):',
  '1. Nunca inventes un model_id ni nombres de parámetros.',
  '2. Descubre modelos con higgsfield_list_models o busca capacidades/modelos específicos con higgsfield_search_docs.',
  '3. Abre la página de la familia del modelo y después el .md del workflow concreto (ej. text-to-image.md, edit.md) usando higgsfield_get_docs para verificar el endpoint exacto (sin el prefijo POST /) y el esquema JSON de entrada.',
  '4. Distingue modelos preview de production; no sustituyas silenciosamente modelos ni entornos.',
  '5. Si higgsfield_submit_generation devuelve HTTP 400 o 422, inspecciona "details" en el error y corrige el payload sin cambiar de modelo salvo indicación del usuario.',
  '6. Usa higgsfield_wait_for_result (polling acotado) o higgsfield_get_status para recuperar URLs finales.',
].join('\n');

function toJsonToolResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toErrorToolResult(err: unknown) {
  if (err instanceof HiggsfieldApiError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: err.message,
              code: err.code,
              statusCode: err.statusCode,
              correlationId: err.correlationId,
              details: err.details,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (err instanceof DomainError) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: `[${err.code}] ${err.message}` }],
    };
  }

  const message = err instanceof Error ? err.message : 'Error interno inesperado';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}

export function createHiggsfieldMcpServer(useCases: McpUseCases): McpServer {
  const server = new McpServer(
    {
      name: 'open-higgsfield-mcp',
      version: '1.2.0',
    },
    {
      instructions: SERVER_INSTRUCTIONS,
    },
  );

  server.registerResource(
    'higgsfield-docs-index',
    'higgsfield://docs/llms-index',
    {
      title: 'Higgsfield API Documentation Index',
      description: 'Índice oficial /docs/llms.txt con modelos y rutas de documentación.',
      mimeType: 'text/plain',
    },
    async (uri) => {
      const doc = await useCases.fetchModelDocs.execute('/docs/llms.txt');
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/plain',
            text: doc.content,
          },
        ],
      };
    },
  );

  server.registerTool(
    'higgsfield_list_models',
    {
      title: 'Listar familias de modelos documentadas en Higgsfield',
      description:
        'Devuelve una lista compacta de modelos de imagen y vídeo publicados en /docs/llms.txt con su URL .md y marca preview. Úsalo como primer paso antes de abrir el .md de un modelo o workflow.',
      inputSchema: z.object({
        modality: z
          .enum(['all', 'image', 'video', 'other'])
          .optional()
          .describe('Filtrar por modalidad (por defecto "all").'),
        query: z
          .string()
          .optional()
          .describe('Filtro opcional por texto sobre nombre o descripción (ej. "4K", "edit", "muse").'),
        refresh: z
          .boolean()
          .optional()
          .describe('Si es true, ignora la caché TTL y recarga /docs/llms.txt en vivo.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ modality, query, refresh }) => {
      try {
        const catalog = await useCases.listModels.execute({
          modality,
          query,
          refresh,
        });
        return toJsonToolResult(catalog);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_search_docs',
    {
      title: 'Buscar en la documentación oficial de Higgsfield',
      description:
        'Consulta la API oficial de búsqueda para agentes (GET /docs/.well-known/search?q=...) y devuelve resultados en Markdown. Úsalo para descubrir modelos, workflows, parámetros soportados o guías sin rastrear páginas a mano.',
      inputSchema: z.object({
        query: z
          .string()
          .min(2)
          .max(300)
          .describe('Palabras clave o consulta natural (ej. "image to video duration", "muse edit parameters").'),
        refresh: z
          .boolean()
          .optional()
          .describe('Si es true, omite la caché TTL para esta consulta.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ query, refresh }) => {
      try {
        const result = await useCases.searchDocs.execute(query, Boolean(refresh));
        return toJsonToolResult(result);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_get_docs',
    {
      title: 'Leer página Markdown de documentación o workflow de un modelo',
      description:
        'Obtiene una página .md concreta de docs.higgsfield.ai (acepta tanto URL completa de docs.higgsfield.ai como ruta relativa). Úsalo para leer la tabla de workflows de un modelo y luego el .md del workflow exacto con su endpoint y esquema JSON.',
      inputSchema: z.object({
        path_or_url: z
          .string()
          .optional()
          .describe(
            'URL completa dentro de docs.higgsfield.ai o ruta relativa (ej. "https://docs.higgsfield.ai/docs/models/muse-image-2-0/text-to-image.md" o "/docs/llms.txt").',
          ),
        refresh: z
          .boolean()
          .optional()
          .describe('Si es true, omite la caché TTL.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ path_or_url, refresh }) => {
      try {
        const doc = await useCases.fetchModelDocs.execute(
          path_or_url,
          Boolean(refresh),
        );
        return toJsonToolResult(doc);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_submit_generation',
    {
      title: 'Enviar solicitud de generación a Higgsfield',
      description:
        'Envía un job asíncrono de imagen o vídeo a POST /{model_id}. Verifica antes el endpoint exacto y el esquema de entrada con higgsfield_get_docs. Nota: consume saldo de la cuenta.',
      inputSchema: z.object({
        model_id: z
          .string()
          .min(2)
          .describe(
            'Path del endpoint del modelo/workflow sin dominio ni verbo HTTP (ej. "meta/muse-image-2.0/text-to-image").',
          ),
        input: z
          .record(z.string(), z.unknown())
          .describe('Payload JSON específico del workflow (prompt, image_url, resolution, aspect_ratio, duration, etc.).'),
        idempotency_key: z
          .string()
          .max(255)
          .optional()
          .describe('Clave opcional Idempotency-Key para reintentos seguros.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ model_id, input, idempotency_key }) => {
      try {
        const receipt = await useCases.submitGeneration.execute({
          modelId: model_id,
          input,
          idempotencyKey: idempotency_key,
        });
        return toJsonToolResult(receipt);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_get_status',
    {
      title: 'Consultar estado y resultado de una generación',
      description:
        'Consulta GET /requests/{request_id}/status. Devuelve estado (queued, in_progress, completed, failed, nsfw, canceled) y URLs de salida cuando finaliza.',
      inputSchema: z.object({
        request_id: z.string().min(8).describe('UUID/ID devuelto por higgsfield_submit_generation.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id }) => {
      try {
        const result = await useCases.getGenerationStatus.execute(request_id);
        return toJsonToolResult(result);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_wait_for_result',
    {
      title: 'Esperar resultado de una generación (polling acotado)',
      description:
        'Hace polling hasta alcanzar un estado terminal o agotar timeout_ms. Si caduca el timeout, devuelve error con el request_id para seguir consultando.',
      inputSchema: z.object({
        request_id: z.string().min(8),
        poll_interval_ms: z.number().int().min(1500).max(15000).optional(),
        timeout_ms: z.number().int().min(5000).max(300000).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id, poll_interval_ms, timeout_ms }) => {
      try {
        const result = await useCases.waitGeneration.execute({
          requestId: request_id,
          pollIntervalMs: poll_interval_ms,
          timeoutMs: timeout_ms,
        });
        return toJsonToolResult(result);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_cancel_request',
    {
      title: 'Cancelar solicitud en cola',
      description:
        'Cancela una solicitud que aún esté en estado queued (POST /requests/{request_id}/cancel).',
      inputSchema: z.object({
        request_id: z.string().min(8),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id }) => {
      try {
        const res = await useCases.cancelGeneration.execute(request_id);
        return toJsonToolResult(res ?? { canceled: true, request_id });
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_delete_request_data',
    {
      title: 'Eliminar datos de una solicitud finalizada',
      description:
        'Borra inmediatamente archivos, prompt y parámetros de una solicitud terminada (DELETE /requests/{request_id}). Devuelve 409 si sigue activa.',
      inputSchema: z.object({
        request_id: z.string().min(8),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id }) => {
      try {
        await useCases.deleteGeneration.execute(request_id);
        return toJsonToolResult({ deleted: true, request_id });
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_create_upload_url',
    {
      title: 'Generar URL prefirmada para subir media',
      description:
        'Solicita a POST /files/generate-upload-url una URL prefirmada (caduca en 1h). Sube el archivo con HTTP PUT usando upload_headers (sin credenciales de Higgsfield) y usa public_url en la generación.',
      inputSchema: z.object({
        content_type: z.enum(SUPPORTED_UPLOAD_CONTENT_TYPES),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ content_type }) => {
      try {
        const ticket = await useCases.createUploadUrl.execute(content_type);
        return toJsonToolResult(ticket);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  return server;
}
